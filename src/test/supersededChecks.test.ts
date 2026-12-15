import { describe, expect, it } from 'vitest';
import { dropSupersededCheckRuns } from '../lib/supersededChecks';
import type { CheckRun, WorkflowRun } from '../api/types';

function run(id: number, suite: number, workflowId: number, event = 'pull_request'): WorkflowRun {
  return {
    id,
    check_suite_id: suite,
    workflow_id: workflowId,
    event,
    name: `wf${workflowId}`,
    display_title: 'fix demo run',
    head_branch: 'b',
    head_sha: 'sha',
    run_number: id,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
    html_url: '',
    created_at: '',
    updated_at: '',
    run_started_at: null,
  };
}

function check(id: number, suite: number | null, conclusion: CheckRun['conclusion'] = 'success'): CheckRun {
  return {
    id,
    name: `job${id}`,
    status: 'completed',
    conclusion,
    started_at: null,
    completed_at: null,
    html_url: null,
    details_url: null,
    app: { slug: 'github-actions', name: 'GitHub Actions' },
    check_suite: suite === null ? null : { id: suite },
  };
}

describe('dropSupersededCheckRuns', () => {
  it('drops the check-runs of a run a newer run of the same workflow replaced', () => {
    // The "fix demo run" head: Java ran twice, concurrency cancelled the first.
    const runs = [run(51294, 730, 1), run(37818, 694, 1), run(38687, 697, 2)];
    const checks = [check(1, 694, 'cancelled'), check(2, 694, 'cancelled'), check(3, 730), check(4, 697)];
    expect(dropSupersededCheckRuns(checks, runs).map((c) => c.id)).toEqual([3, 4]);
  });

  it('keeps runs of the same workflow under different triggers', () => {
    const runs = [run(2, 20, 1, 'push'), run(1, 10, 1, 'pull_request')];
    const checks = [check(1, 10, 'failure'), check(2, 20)];
    expect(dropSupersededCheckRuns(checks, runs)).toHaveLength(2);
  });

  it('keeps check-runs whose suite is unknown or missing', () => {
    // Another app's check, a run the runs list has not caught up with, a check with no suite.
    const runs = [run(1, 10, 1)];
    const checks = [check(1, 10), check(2, 99, 'failure'), check(3, null)];
    expect(dropSupersededCheckRuns(checks, runs).map((c) => c.id)).toEqual([1, 2, 3]);
  });

  it('keeps everything when no runs are known', () => {
    const checks = [check(1, 10, 'failure')];
    expect(dropSupersededCheckRuns(checks, [])).toEqual(checks);
  });
});
