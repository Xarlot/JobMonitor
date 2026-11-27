import { Fragment, useMemo, useState } from 'react';
import { Flash, IconButton, Spinner, Text } from '@primer/react';
import { InfoIcon, LinkExternalIcon, TerminalIcon } from '@primer/octicons-react';
import type { Job } from '../api/types';
import type { JobsCacheEntry } from '../hooks/useFlows';
import { statusToOverall } from '../lib/status';
import { groupJobTree, groupSpan, jobNameSplitter, type JobSplit, type JobTreeEntry } from '../lib/matrixGroups';
import { isQuietStatus, useViewMode } from '../context/ViewModeContext';
import { StatusBadge } from './StatusBadge';
import { MatrixGroupRow, nestIndent, useMatrixExpand } from './MatrixGroupRow';
import { JobSummaryDialog } from './JobSummaryDialog';
import { JobLogsDialog } from './JobLogsDialog';
import { ShowInFailuresButton } from './ShowInFailuresButton';
import { formatDuration, formatRelative } from '../lib/format';
import styles from './JobsTable.module.css';

type OpenDialog = { job: Job; kind: 'summary' | 'logs' } | null;

export function JobsTable({
  entry,
  owner,
  repo,
  split,
}: {
  entry: JobsCacheEntry | undefined;
  owner: string;
  repo: string;
  /** The flow's rule for folding jobs into groups in the Tree view; the matrix suffix by default. */
  split?: JobSplit;
}) {
  const [dialog, setDialog] = useState<OpenDialog>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields, not the object
  const parseName = useMemo(() => jobNameSplitter(split), [split?.by]);
  const { compact, grouped } = useViewMode();
  const expand = useMatrixExpand();

  if (!entry || (entry.loading && entry.jobs.length === 0)) {
    return (
      <div className={styles.flexCenter}>
        <Spinner size="small" /> <Text className={styles.small}>Loading jobs…</Text>
      </div>
    );
  }
  if (entry.error && entry.jobs.length === 0) {
    return (
      <Flash variant="danger" className={styles.m2Small}>
        Failed to load jobs: {entry.error}
      </Flash>
    );
  }
  if (entry.jobs.length === 0) {
    return <Text className={styles.smallFgMuted}>No jobs for this run.</Text>;
  }

  const jobs = compact
    ? entry.jobs.filter((j) => !isQuietStatus(statusToOverall(j.status, j.conclusion)))
    : entry.jobs;
  const hidden = entry.jobs.length - jobs.length;
  const shown = new Set<Job>(jobs);

  const renderJob = (job: Job, label?: string, depth = 0) => (
    <tr key={job.id}>
      <td className={styles.px2Small}>
        <StatusBadge status={statusToOverall(job.status, job.conclusion)} />
      </td>
      <td className={styles.px2Small2} style={nestIndent(depth)}>
        <Text className={styles.bold}>{label ?? job.name}</Text>
        {job.steps.length > 0 && (
          <Text className={styles.fgMutedMl2}>{job.steps.length} steps</Text>
        )}
      </td>
      <td className={styles.px2Small3}>
        {formatDuration(job.started_at, job.completed_at)}
      </td>
      <td className={styles.px2Small3}>
        {formatRelative(job.started_at)}
      </td>
      <td className={styles.px2Small4}>
        <ShowInFailuresButton jobId={job.id} />
        <IconButton
          size="small"
          variant="invisible"
          icon={InfoIcon}
          aria-label="Job summary"
          onClick={() => {
            setDialog({ job, kind: 'summary' });
          }}
          className={styles.mr1}
        />
        <IconButton
          size="small"
          variant="invisible"
          icon={TerminalIcon}
          aria-label="Job logs"
          onClick={() => {
            setDialog({ job, kind: 'logs' });
          }}
          className={styles.mr1}
        />
        <IconButton
          size="small"
          variant="invisible"
          icon={LinkExternalIcon}
          aria-label="Open job on GitHub"
          disabled={!job.html_url}
          onClick={() => job.html_url && window.open(job.html_url, '_blank', 'noopener')}
        />
      </td>
    </tr>
  );

  // Groups are counted and coloured from the whole run; the filter only decides which jobs are listed.
  const renderTree = (entries: JobTreeEntry<Job>[], depth: number): React.ReactNode[] =>
    entries.map((e) => {
      if (e.kind === 'item') return renderJob(e.item, e.label, depth);
      const statuses = e.members.map((m) => statusToOverall(m.status, m.conclusion));
      const open = expand.isOpen(e.key);
      const span = groupSpan(e.members);
      return (
        <Fragment key={`group:${e.key}`}>
          <MatrixGroupRow
            name={e.name}
            statuses={statuses}
            open={open}
            onToggle={() => expand.toggle(e.key)}
            duration={formatDuration(span.start, span.end)}
            started={formatRelative(span.start)}
            depth={depth}
          />
          {open && renderTree(e.children, depth + 1)}
        </Fragment>
      );
    });

  return (
    <>
      {hidden > 0 && (
        <Text className={styles.smallFgMuted2}>
          {hidden} passed/skipped {hidden === 1 ? 'job' : 'jobs'} hidden (Failed only)
        </Text>
      )}
      {jobs.length === 0 ? (
        <Text className={styles.smallFgMuted}>
          All {entry.jobs.length} jobs passed — nothing failed.
        </Text>
      ) : (
      <table className={styles.width}>
        <tbody>
          {grouped
            ? renderTree(groupJobTree(entry.jobs, (j) => j.name, parseName, (j) => shown.has(j)), 0)
            : jobs.map((job) => renderJob(job))}
        </tbody>
      </table>
      )}

      {dialog?.kind === 'summary' && (
        <JobSummaryDialog owner={owner} repo={repo} job={dialog.job} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'logs' && (
        <JobLogsDialog owner={owner} repo={repo} job={dialog.job} onClose={() => setDialog(null)} />
      )}
    </>
  );
}
