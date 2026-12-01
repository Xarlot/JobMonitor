/**
 * Every check-run of a commit, not just the first 100. A big PR easily has more
 * (a monorepo's workflows, plus every re-run attempt keeps its own check-runs —
 * one head had 357), and GitHub orders the list so a re-run's in-progress
 * check-runs land on a later page. Reading only the first page showed every
 * check green while the run was still going.
 */

import { checkRunsPath } from './endpoints';
import { ghGetPages, type Paged } from './paginate';
import type { CheckRun, CheckRunsResponse } from './types';

const MAX_CHECK_RUN_PAGES = 10;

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
