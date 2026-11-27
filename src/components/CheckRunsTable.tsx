import { Fragment, useState } from 'react';
import { IconButton, Text } from '@primer/react';
import { InfoIcon, LinkExternalIcon, TerminalIcon } from '@primer/octicons-react';
import type { CheckRun, CombinedStatus, OverallStatus } from '../api/types';
import { statusToOverall } from '../lib/status';
import { groupMatrix, groupSpan } from '../lib/matrixGroups';
import { jobIdFromUrl } from '../api/endpoints';
import { isQuietStatus, useViewMode } from '../context/ViewModeContext';
import { StatusBadge } from './StatusBadge';
import { MatrixGroupRow, matrixStyles, useMatrixExpand } from './MatrixGroupRow';
import { CheckRunDialog } from './CheckRunDialog';
import { ShowInFailuresButton } from './ShowInFailuresButton';
import { formatDuration, formatRelative } from '../lib/format';
import styles from './CheckRunsTable.module.css';

interface Row {
  key: string;
  overall: OverallStatus;
  name: string;
  context: string | null;
  duration: string;
  started: string;
  /** Raw times, so a matrix group can show its overall span. */
  startedAt: string | null;
  completedAt: string | null;
  url: string | null;
  /** Actions job id (when this check-run maps to a job) — enables Summary/Logs. */
  jobId: number | null;
  /** The check-run itself, which is how a pull request's failures are keyed. */
  checkRunId: number | null;
}

function toRows(checkRuns: CheckRun[], combined: CombinedStatus | null): Row[] {
  const rows: Row[] = checkRuns.map((c) => ({
    key: `cr-${c.id}`,
    overall: statusToOverall(c.status, c.conclusion),
    name: c.name,
    context: c.app?.name ?? null,
    duration: formatDuration(c.started_at, c.completed_at),
    started: formatRelative(c.started_at),
    startedAt: c.started_at,
    completedAt: c.completed_at,
    url: c.html_url ?? c.details_url,
    jobId: jobIdFromUrl(c.details_url ?? c.html_url),
    checkRunId: c.id,
  }));
  if (combined) {
    for (const s of combined.statuses) {
      rows.push({
        key: `st-${s.id}`,
        overall: s.state === 'success' ? 'success' : s.state === 'pending' ? 'pending' : 'failure',
        name: s.context,
        context: s.description,
        duration: formatDuration(s.created_at, s.updated_at),
        started: formatRelative(s.created_at),
        startedAt: s.created_at,
        completedAt: s.state === 'pending' ? null : s.updated_at,
        url: s.target_url,
        jobId: null,
        // A commit status is not a check run and has no job, so it never reaches the
        // Failures tab and gets no jump.
        checkRunId: null,
      });
    }
  }
  return rows;
}

type OpenDialog = { jobId: number; kind: 'summary' | 'logs' } | null;

export function CheckRunsTable({
  checkRuns,
  combined,
  owner,
  repo,
}: {
  checkRuns: CheckRun[];
  combined: CombinedStatus | null;
  owner: string;
  repo: string;
}) {
  const { compact, grouped } = useViewMode();
  const expand = useMatrixExpand();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const allRows = toRows(checkRuns, combined);
  const rows = compact ? allRows.filter((r) => !isQuietStatus(r.overall)) : allRows;
  const hidden = allRows.length - rows.length;
  const shown = new Set<Row>(rows);

  const renderRow = (r: Row, label?: string) => (
    <tr key={r.key}>
      <td className={styles.px2Small}>
        <StatusBadge status={r.overall} />
      </td>
      <td className={label === undefined ? styles.px2Small2 : `${styles.px2Small2} ${matrixStyles.nested}`}>
        <Text className={styles.bold}>{label ?? r.name}</Text>
        {r.context && <Text className={styles.fgMutedMl2}>{r.context}</Text>}
      </td>
      <td className={styles.px2Small3}>
        {r.duration}
      </td>
      <td className={styles.px2Small3}>
        {r.started}
      </td>
      <td className={styles.px2Small4}>
        <ShowInFailuresButton checkRunId={r.checkRunId} jobId={r.jobId} />
        {r.jobId != null && (
          <>
            <IconButton
              size="small"
              variant="invisible"
              icon={InfoIcon}
              aria-label="Check summary"
              onClick={() => {
                setDialog({ jobId: r.jobId as number, kind: 'summary' });
              }}
              className={styles.mr1}
            />
            <IconButton
              size="small"
              variant="invisible"
              icon={TerminalIcon}
              aria-label="Check logs"
              onClick={() => {
                setDialog({ jobId: r.jobId as number, kind: 'logs' });
              }}
              className={styles.mr1}
            />
          </>
        )}
        {r.url && (
          <IconButton
            size="small"
            variant="invisible"
            icon={LinkExternalIcon}
            aria-label="Open on GitHub"
            onClick={() => {
              window.open(r.url as string, '_blank', 'noopener');
            }}
          />
        )}
      </td>
    </tr>
  );

  if (allRows.length === 0) {
    return (
      <Text className={styles.smallFgMuted}>No checks reported for this commit.</Text>
    );
  }
  if (rows.length === 0) {
    return (
      <Text className={styles.smallFgMuted}>
        All {allRows.length} checks passed — nothing failed.
      </Text>
    );
  }
  return (
    <>
      {hidden > 0 && (
        <Text className={styles.smallFgMuted2}>
          {hidden} passed/skipped hidden (Failed only)
        </Text>
      )}
      <table className={styles.width}>
        <tbody>
          {grouped
            ? groupMatrix(allRows, (r) => r.name).map((e) => {
                if (e.kind === 'item') return shown.has(e.item) ? renderRow(e.item) : null;
                // Counted and coloured from the whole matrix; the filter only decides which
                // members are listed under it.
                const visible = e.members.filter((m) => shown.has(m.item));
                if (visible.length === 0) return null;
                // One member left after the filter is not a group: list it as it is named.
                if (visible.length === 1) return renderRow(visible[0].item);
                const statuses = e.members.map((m) => m.item.overall);
                const open = expand.isOpen(e.key);
                const span = groupSpan(
                  e.members.map((m) => ({ started_at: m.item.startedAt, completed_at: m.item.completedAt })),
                );
                return (
                  <Fragment key={`group:${e.key}`}>
                    <MatrixGroupRow
                      name={e.name}
                      statuses={statuses}
                      open={open}
                      onToggle={() => expand.toggle(e.key)}
                      duration={formatDuration(span.start, span.end)}
                      started={formatRelative(span.start)}
                    />
                    {open && visible.map((m) => renderRow(m.item, m.label))}
                  </Fragment>
                );
              })
            : rows.map((r) => renderRow(r))}
        </tbody>
      </table>

      {dialog && (
        <CheckRunDialog
          owner={owner}
          repo={repo}
          jobId={dialog.jobId}
          kind={dialog.kind}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
