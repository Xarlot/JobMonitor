/**
 * The check-runs of a commit that still count, as GitHub's own PR page counts them.
 *
 * `/commits/{sha}/check-runs` lists every check suite the commit ever had, and for
 * GitHub Actions each workflow *run* is its own suite. So when a workflow runs twice
 * on one head — a concurrency group cancels the first for the second, or a new run is
 * started rather than the old one re-run — the old run's check-runs stay in the list:
 * 24 cancelled jobs of a superseded "Java" run sat beside the green ones of the run
 * that replaced it, and the PR read as broken. (Re-run attempts of the *same* run are
 * not the problem: they share a suite, and the API's default `filter=latest` already
 * keeps one check-run per name in it.)
 *
 * GitHub shows only the newest run per workflow and event; this does the same. A
 * check-run whose suite is not among `runs` — another app's check, or a run the
 * runs list has not caught up with — is kept: missing a superseded failure is better
 * than hiding a live one.
 */

import type { CheckRun, WorkflowRun } from '../api/types';

/** Runs of one workflow under one trigger replace each other; different triggers don't. */
function workflowKey(run: WorkflowRun): string {
  return `${run.workflow_id ?? run.path ?? run.name ?? ''}|${run.event}`;
}

export function dropSupersededCheckRuns(
  checkRuns: readonly CheckRun[],
  runs: readonly WorkflowRun[],
): CheckRun[] {
  const keyOfSuite = new Map<number, string>();
  const newestRun = new Map<string, WorkflowRun>();
  for (const run of runs) {
    if (run.check_suite_id == null) continue;
    const key = workflowKey(run);
    keyOfSuite.set(run.check_suite_id, key);
    const prev = newestRun.get(key);
    if (!prev || run.id > prev.id) newestRun.set(key, run);
  }
  if (keyOfSuite.size === 0) return [...checkRuns];

  return checkRuns.filter((c) => {
    const suite = c.check_suite?.id;
    if (suite == null) return true;
    const key = keyOfSuite.get(suite);
    if (key === undefined) return true;
    return newestRun.get(key)?.check_suite_id === suite;
  });
}
