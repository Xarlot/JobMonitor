/**
 * The two job-list switches: Grid/Tree and All/Failed.
 *
 * Both are remembered across restarts, independently of each other, and the old single "Compact"
 * switch carries over into the Failed filter. The table tests drive the real JobsTable through the
 * provider, the same path a click on the toolbar takes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, BaseStyles } from '@primer/react';
import { ViewModeProvider, useViewMode } from '../context/ViewModeContext';
import { JobViewSwitches } from '../components/JobViewSwitches';
import { JobsTable } from '../components/JobsTable';
import { CheckRunsTable } from '../components/CheckRunsTable';
import type { CheckRun, Job, RunConclusion, RunStatus } from '../api/types';

// Its own providers (failures, navigation, config) are beside the point here.
vi.mock('../components/ShowInFailuresButton', () => ({ ShowInFailuresButton: () => null }));

function wrap(ui: React.ReactNode) {
  return render(
    <ThemeProvider>
      <BaseStyles>
        <ViewModeProvider>{ui}</ViewModeProvider>
      </BaseStyles>
    </ThemeProvider>,
  );
}

/** Shows the current state, so persistence can be read without a table. */
function Probe() {
  const { layout, filter } = useViewMode();
  return <output data-testid="state">{`${layout}/${filter}`}</output>;
}

const state = () => screen.getByTestId('state').textContent;

let nextId = 1;
function job(name: string, conclusion: RunConclusion = 'success', status: RunStatus = 'completed'): Job {
  return {
    id: nextId++,
    run_id: 1,
    name,
    status,
    conclusion,
    started_at: '2026-01-01T10:00:00Z',
    completed_at: status === 'completed' ? '2026-01-01T10:05:00Z' : null,
    html_url: null,
    steps: [],
  };
}

function table(jobs: Job[]) {
  return (
    <>
      <JobViewSwitches noun="jobs" />
      <JobsTable entry={{ jobs, fetchedFp: '', loading: false, error: null }} owner="o" repo="r" />
    </>
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const shown = (text: string) => screen.queryByText(text) !== null;

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
});

describe('persistence', () => {
  it('starts on Grid and All jobs', () => {
    wrap(<Probe />);
    expect(state()).toBe('grid/all');
  });

  it('remembers each switch on its own across a restart', () => {
    const first = wrap(
      <>
        <JobViewSwitches noun="jobs" />
        <Probe />
      </>,
    );
    click('Tree');
    expect(state()).toBe('tree/all');
    click('Failed jobs');
    expect(state()).toBe('tree/failed');
    first.unmount();

    wrap(<Probe />);
    expect(state()).toBe('tree/failed');
  });

  it('keeps one switch when only the other was changed', () => {
    localStorage.setItem('job-monitor.jobFilter', 'failed');
    wrap(<Probe />);
    expect(state()).toBe('grid/failed');
  });

  it('carries the old Compact choice over into Failed jobs', () => {
    localStorage.setItem('job-monitor.compact', '1');
    wrap(<Probe />);
    expect(state()).toBe('grid/failed');
  });

  it('prefers the new setting over the old one', () => {
    localStorage.setItem('job-monitor.compact', '1');
    localStorage.setItem('job-monitor.jobFilter', 'all');
    wrap(<Probe />);
    expect(state()).toBe('grid/all');
  });

  it('ignores a value it does not know', () => {
    localStorage.setItem('job-monitor.jobLayout', 'cards');
    localStorage.setItem('job-monitor.jobFilter', 'some');
    wrap(<Probe />);
    expect(state()).toBe('grid/all');
  });

  it('still works when storage throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    try {
      wrap(
        <>
          <JobViewSwitches noun="jobs" />
          <Probe />
        </>,
      );
      expect(state()).toBe('grid/all');
      click('Tree');
      expect(state()).toBe('tree/all');
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

describe('JobsTable', () => {
  const matrix = () => [
    job('lint'),
    job('test (ubuntu, 21)'),
    job('test (windows, 21)', 'failure'),
    job('test (macos, 21)'),
  ];

  it('Grid lists every job under its full name', () => {
    wrap(table(matrix()));
    expect(shown('test (ubuntu, 21)')).toBe(true);
    expect(shown('test (windows, 21)')).toBe(true);
    expect(screen.queryByRole('row', { expanded: true })).toBeNull();
  });

  it('Tree folds the matrix under one row and labels members by their values', () => {
    wrap(table(matrix()));
    click('Tree');
    expect(shown('test')).toBe(true);
    expect(shown('test (ubuntu, 21)')).toBe(false);
    fireEvent.click(screen.getByRole('row', { expanded: false }));
    expect(shown('ubuntu, 21')).toBe(true);
    expect(shown('lint')).toBe(true);
  });

  it('keeps every group closed until it is clicked, even one with a failure', () => {
    wrap(table(matrix()));
    click('Tree');
    const header = screen.getByRole('row', { expanded: false });
    expect(shown('windows, 21')).toBe(false);
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(shown('windows, 21')).toBe(true);
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(shown('windows, 21')).toBe(false);
  });

  /** The group's name cell: name and count, without the status, duration and time columns. */
  const headerText = () =>
    (screen.getByRole('row', { expanded: false }) as HTMLTableRowElement).cells[1].textContent;

  it('shows the member count alone when nothing failed', () => {
    wrap(table([job('test (a)'), job('test (b)')]));
    click('Tree');
    expect(headerText()).toBe('test2');
    expect(screen.queryByTitle(/failed/)).toBeNull();
  });

  it('shows failed out of total as one count when some failed', () => {
    wrap(table([job('test (a)'), job('test (b)'), job('test (c)', 'failure')]));
    click('Tree');
    expect(headerText()).toBe('test1 / 3');
    expect(screen.getByTitle('1 of 3 failed')).toBeInTheDocument();
  });

  it('shows the count once when every member failed', () => {
    wrap(table([job('test (a)', 'failure'), job('test (b)', 'failure')]));
    click('Tree');
    expect(headerText()).toBe('test2');
    expect(screen.getByTitle('all 2 failed')).toBeInTheDocument();
  });

  it('shows how far a collapsed group has got while members run', () => {
    wrap(
      table([
        job('test (a)'),
        job('test (b)', 'failure'),
        job('test (c)', null, 'in_progress'),
        job('test (d)', null, 'queued'),
      ]),
    );
    click('Tree');
    expect(headerText()).toBe('test1 / 42 / 4');
    expect(screen.getByTitle('2 of 4 finished · 1 running · 1 queued')).toBeInTheDocument();
  });

  it('drops the progress once every member has finished', () => {
    wrap(table([job('test (a)'), job('test (b)')]));
    click('Tree');
    expect(screen.queryByTitle(/finished/)).toBeNull();
  });

  it('Failed jobs hides what passed, and combines with Tree', () => {
    wrap(table(matrix()));
    click('Failed jobs');
    expect(shown('lint')).toBe(false);
    expect(shown('test (windows, 21)')).toBe(true);
    expect(shown('test (ubuntu, 21)')).toBe(false);
    expect(shown('3 passed/skipped jobs hidden (Failed only)')).toBe(true);

    click('Tree');
    // One failing member left: not a group of one, an ordinary row under its full name.
    expect(shown('test (windows, 21)')).toBe(true);
    expect(screen.queryByRole('row', { expanded: false })).toBeNull();
    expect(screen.queryByRole('row', { expanded: true })).toBeNull();
  });

  it('Failed jobs drops a group none of whose members failed', () => {
    wrap(table([job('lint', 'failure'), job('test (a)'), job('test (b)')]));
    click('Tree');
    click('Failed jobs');
    expect(shown('lint')).toBe(true);
    expect(shown('test')).toBe(false);
  });

  it('Failed jobs keeps a group while two or more of its members are left', () => {
    wrap(table([job('test (a)', 'failure'), job('test (b)', 'failure'), job('test (c)')]));
    click('Tree');
    click('Failed jobs');
    const header = screen.getByRole('row', { expanded: false }) as HTMLTableRowElement;
    expect(header.cells[1].textContent).toBe('test2 / 3');
    fireEvent.click(header);
    expect(shown('a')).toBe(true);
    expect(shown('b')).toBe(true);
    expect(shown('c')).toBe(false);
  });

  it('Failed jobs keeps what is still running', () => {
    wrap(table([job('build'), job('deploy', null, 'in_progress')]));
    click('Failed jobs');
    expect(shown('deploy')).toBe(true);
    expect(shown('build')).toBe(false);
  });
});

describe('CheckRunsTable', () => {
  const check = (name: string, conclusion: RunConclusion = 'success'): CheckRun => ({
    id: nextId++,
    name,
    status: 'completed',
    conclusion,
    started_at: '2026-01-01T10:00:00Z',
    completed_at: '2026-01-01T10:05:00Z',
    html_url: null,
    details_url: null,
    app: { slug: 'github-actions', name: 'GitHub Actions' },
  });

  it('folds a matrix of checks the same way, and filters them', () => {
    wrap(
      <>
        <JobViewSwitches noun="checks" />
        <CheckRunsTable
          checkRuns={[check('build (linux)'), check('build (windows)', 'failure'), check('lint')]}
          combined={null}
          owner="o"
          repo="r"
        />
      </>,
    );
    click('Tree');
    expect(shown('build')).toBe(true);
    expect(shown('build (windows)')).toBe(false);
    fireEvent.click(screen.getByRole('row', { expanded: false }));
    expect(shown('windows')).toBe(true);
    expect(shown('linux')).toBe(true);

    click('Failed checks');
    expect(shown('lint')).toBe(false);
    expect(shown('build (windows)')).toBe(true);
    expect(screen.queryByRole('row', { expanded: true })).toBeNull();
  });
});

describe('JobsTable with a nested split', () => {
  it('opens each level on its own', () => {
    const jobs = ['L / Excel/1', 'L / Excel/2', 'L / Doc/1', 'L / Doc/2'].map((n) => job(n));
    wrap(
      <>
        <JobViewSwitches noun="jobs" />
        <JobsTable
          entry={{ jobs, fetchedFp: '', loading: false, error: null }}
          owner="o"
          repo="r"
          split={{ by: 'slash' }}
        />
      </>,
    );
    click('Tree');
    expect(shown('Excel')).toBe(false);
    fireEvent.click(screen.getByRole('row', { expanded: false }));
    expect(shown('Excel')).toBe(true);
    expect(shown('Doc')).toBe(true);
    expect(screen.queryAllByText('1')).toHaveLength(0);
    fireEvent.click(screen.getByText('Excel').closest('tr')!);
    expect(screen.queryAllByText('1')).toHaveLength(1);
  });
});
