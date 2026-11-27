/**
 * Shared job-list view preferences (persisted), used by both the Flows view and the PR list. Two
 * independent switches:
 *
 *  - layout `grid` | `tree` — a flat list as GitHub returns it, or the members of a matrix folded
 *    under one row (see matrixGroups);
 *  - filter `all` | `failed` — everything, or only what needs attention: success and
 *    skipped/neutral are hidden, so failures and anything still running or queued remain.
 *
 * The hook tolerates being used without a provider (grid, all) so leaf tables never crash.
 */

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { OverallStatus } from '../api/types';

export type JobLayout = 'grid' | 'tree';
export type JobFilter = 'all' | 'failed';

const LAYOUT_KEY = 'job-monitor.jobLayout';
const FILTER_KEY = 'job-monitor.jobFilter';
/** The old single switch: '1' meant the filter now called `failed`. Read once on upgrade. */
const LEGACY_COMPACT_KEY = 'job-monitor.compact';

interface ViewModeValue {
  layout: JobLayout;
  setLayout: (next: JobLayout) => void;
  filter: JobFilter;
  setFilter: (next: JobFilter) => void;
  /** Hide quiet (passed/skipped) items. */
  compact: boolean;
  /** Fold matrix members under one row. */
  grouped: boolean;
}

const ViewModeContext = createContext<ViewModeValue | null>(null);

/** With the `failed` filter these statuses are hidden (quiet / nothing to act on). */
export function isQuietStatus(status: OverallStatus): boolean {
  return status === 'success' || status === 'neutral';
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function loadLayout(): JobLayout {
  return read(LAYOUT_KEY) === 'tree' ? 'tree' : 'grid';
}

function loadFilter(): JobFilter {
  const saved = read(FILTER_KEY);
  if (saved === 'all' || saved === 'failed') return saved;
  return read(LEGACY_COMPACT_KEY) === '1' ? 'failed' : 'all';
}

export function ViewModeProvider({ children }: { children: ReactNode }) {
  const [layout, setLayoutState] = useState<JobLayout>(loadLayout);
  const [filter, setFilterState] = useState<JobFilter>(loadFilter);
  const setLayout = useCallback((next: JobLayout) => {
    setLayoutState(next);
    write(LAYOUT_KEY, next);
  }, []);
  const setFilter = useCallback((next: JobFilter) => {
    setFilterState(next);
    write(FILTER_KEY, next);
  }, []);
  const value = useMemo(
    () => ({
      layout,
      setLayout,
      filter,
      setFilter,
      compact: filter === 'failed',
      grouped: layout === 'tree',
    }),
    [layout, setLayout, filter, setFilter],
  );
  return <ViewModeContext.Provider value={value}>{children}</ViewModeContext.Provider>;
}

const DEFAULT: ViewModeValue = {
  layout: 'grid',
  setLayout: () => {},
  filter: 'all',
  setFilter: () => {},
  compact: false,
  grouped: false,
};

export function useViewMode(): ViewModeValue {
  return useContext(ViewModeContext) ?? DEFAULT;
}
