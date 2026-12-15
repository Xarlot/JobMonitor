/**
 * Every check-run of a commit, not just the first 100. A big PR easily has more
 * (a monorepo's workflows, plus every re-run attempt keeps its own check-runs —
 * one head had 357), and GitHub orders the list so a re-run's in-progress
 * check-runs land on a later page. Reading only the first page showed every
 * check green while the run was still going.
 */

import { checkRunsPath, repoRunsPath } from './endpoints';
import { ghGetPages, type Paged } from './paginate';
import { dropSupersededCheckRuns } from '../lib/supersededChecks';
import type { CheckRun, CheckRunsResponse, WorkflowRun, WorkflowRunsResponse } from './types';

const MAX_CHECK_RUN_PAGES = 10;
const MAX_RUN_PAGES = 5;

export function fetchAllCheckRuns(owner: string, repo: string, ref: string): Promise<Paged<CheckRun>> {
  return ghGetPages({
    path: (page) => checkRunsPath(owner, repo, ref, page),
    items: (r: CheckRunsResponse) => r.check_runs,
    total: (r) => r.total_count,
    key: (c) => c.id,
    perPage: 100,
    maxPages: MAX_CHECK_RUN_PAGES,
  });
}

/** Every workflow run of one commit, all workflows and triggers. */
export function fetchCommitRuns(owner: string, repo: string, sha: string): Promise<Paged<WorkflowRun>> {
  return ghGetPages({
    path: (page) => repoRunsPath(owner, repo, { headSha: sha, page }),
    items: (r: WorkflowRunsResponse) => r.workflow_runs,
    total: (r) => r.total_count,
    key: (r) => r.id,
    perPage: 100,
    maxPages: MAX_RUN_PAGES,
  });
}

/**
 * The check-runs of a commit that still count: without those of workflow runs a
 * newer run of the same workflow replaced — see {@link dropSupersededCheckRuns}.
 * If the runs can't be listed, every check-run is kept, as before.
 */
export async function fetchCurrentCheckRuns(
  owner: string,
  repo: string,
  sha: string,
): Promise<Paged<CheckRun>> {
  const [checks, runs] = await Promise.all([
    fetchAllCheckRuns(owner, repo, sha),
    fetchCommitRuns(owner, repo, sha).catch(() => null),
  ]);
  if (!runs) return checks;
  return {
    ...checks,
    items: dropSupersededCheckRuns(checks.items, runs.items),
    notModified: checks.notModified && runs.notModified,
  };
}
