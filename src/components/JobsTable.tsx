import { Fragment, useState } from 'react';
import { Flash, IconButton, Spinner, Text } from '@primer/react';
import { InfoIcon, LinkExternalIcon, TerminalIcon } from '@primer/octicons-react';
import type { Job } from '../api/types';
import type { JobsCacheEntry } from '../hooks/useFlows';
import { statusToOverall } from '../lib/status';
import { groupMatrix, groupSpan } from '../lib/matrixGroups';
import { isQuietStatus, useViewMode } from '../context/ViewModeContext';
import { StatusBadge } from './StatusBadge';
import { MatrixGroupRow, matrixStyles, useMatrixExpand } from './MatrixGroupRow';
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
}: {
  entry: JobsCacheEntry | undefined;
  owner: string;
  repo: string;
}) {
  const [dialog, setDialog] = useState<OpenDialog>(null);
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

  const renderJob = (job: Job, label?: string) => (
    <tr key={job.id}>
      <td className={styles.px2Small}>
        <StatusBadge status={statusToOverall(job.status, job.conclusion)} />
      </td>
      <td className={label === undefined ? styles.px2Small2 : `${styles.px2Small2} ${matrixStyles.nested}`}>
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
            ? groupMatrix(entry.jobs, (j) => j.name).map((e) => {
                if (e.kind === 'item') return shown.has(e.item) ? renderJob(e.item) : null;
                // Counted and coloured from the whole matrix; the filter only decides which
                // members are listed under it.
                const visible = e.members.filter((m) => shown.has(m.item));
                if (visible.length === 0) return null;
                // One member left after the filter is not a group: list it as it is named.
                if (visible.length === 1) return renderJob(visible[0].item);
                const statuses = e.members.map((m) => statusToOverall(m.item.status, m.item.conclusion));
                const open = expand.isOpen(e.key);
                const span = groupSpan(e.members.map((m) => m.item));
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
                    {open && visible.map((m) => renderJob(m.item, m.label))}
                  </Fragment>
                );
              })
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
