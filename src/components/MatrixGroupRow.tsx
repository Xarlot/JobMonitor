import { useState } from 'react';
import { Text } from '@primer/react';
import { ChevronDownIcon, ChevronRightIcon, XCircleFillIcon } from '@primer/octicons-react';
import type { OverallStatus } from '../api/types';
import { aggregateStatuses } from '../lib/status';
import { StatusBadge } from './StatusBadge';
import { Icon } from './Icon';
import styles from './MatrixGroupRow.module.css';

export { styles as matrixStyles };

/** Left padding of a name cell `depth` levels into a tree; undefined at the top. */
export function nestIndent(depth: number): React.CSSProperties | undefined {
  return depth > 0 ? { paddingLeft: `calc(var(--base-size-8) + ${depth * 24}px)` } : undefined;
}

/**
 * Open/closed state for the matrix groups of one table. Every group starts closed — the header
 * already shows the worst status and the tally — and opens only when clicked.
 */
export function useMatrixExpand() {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (key: string) => open.has(key);
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return { isOpen, toggle };
}

/**
 * One number for the group, never two: the member count, or how many of them failed. Next to each
 * other the two repeat themselves — `13 ✓13` when everything passed, `13 ✗13` when nothing did.
 */
function MemberCount({ total, failed }: { total: number; failed: number }) {
  if (failed === 0) {
    return (
      <span className={styles.counter} title={`${total} in this group`}>
        {total}
      </span>
    );
  }
  const text = failed === total ? `${total}` : `${failed} / ${total}`;
  const title = failed === total ? `all ${total} failed` : `${failed} of ${total} failed`;
  return (
    <span className={styles.failed} title={title}>
      <Icon icon={XCircleFillIcon} size={12} />
      <Text className={styles.small}>{text}</Text>
    </span>
  );
}

/**
 * How far an unfinished group has got: a thin bar and `finished / total`, so a collapsed group shows
 * its jobs moving without being opened. Nothing once every member has finished.
 */
function GroupProgress({ statuses }: { statuses: OverallStatus[] }) {
  const running = statuses.filter((s) => s === 'in_progress').length;
  const queued = statuses.filter((s) => s === 'pending').length;
  if (running + queued === 0) return null;
  const total = statuses.length;
  const finished = total - running - queued;
  const parts = [`${finished} of ${total} finished`];
  if (running) parts.push(`${running} running`);
  if (queued) parts.push(`${queued} queued`);
  return (
    <span className={styles.progress} title={parts.join(' · ')}>
      <span className={styles.progressTrack} aria-hidden="true">
        <span className={styles.progressFill} style={{ width: `${(finished / total) * 100}%` }} />
      </span>
      <Text className={styles.small}>
        {finished} / {total}
      </Text>
    </span>
  );
}

/** The header row of a matrix group: worst status, name, member count, failures and overall span. */
export function MatrixGroupRow({
  name,
  statuses,
  open,
  onToggle,
  duration,
  started,
  depth = 0,
}: {
  name: string;
  statuses: OverallStatus[];
  open: boolean;
  onToggle: () => void;
  duration: string;
  started: string;
  /** How deep in the tree this group sits, for indentation. */
  depth?: number;
}) {
  return (
    <tr
      className={styles.row}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
      tabIndex={0}
      aria-expanded={open}
    >
      <td className={styles.statusCell}>
        <StatusBadge status={aggregateStatuses(statuses)} />
      </td>
      <td className={styles.nameCell} style={nestIndent(depth)}>
        <span className={styles.name}>
          <Icon icon={open ? ChevronDownIcon : ChevronRightIcon} size={16} className={styles.chevron} />
          <Text className={styles.bold}>{name}</Text>
          <MemberCount total={statuses.length} failed={statuses.filter((s) => s === 'failure').length} />
          <GroupProgress statuses={statuses} />
        </span>
      </td>
      <td className={styles.mutedCell}>{duration}</td>
      <td className={styles.mutedCell}>{started}</td>
      <td className={styles.cell} />
    </tr>
  );
}
