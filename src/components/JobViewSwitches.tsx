import { SegmentedControl } from '@primer/react';
import { useViewMode } from '../context/ViewModeContext';

/** The two job-list switches — Grid/Tree and All/Failed — shared by the Flows and PR toolbars. */
export function JobViewSwitches({ noun }: { noun: 'jobs' | 'checks' }) {
  const { layout, setLayout, filter, setFilter } = useViewMode();
  return (
    <>
      <SegmentedControl aria-label={`${noun === 'jobs' ? 'Job' : 'Check'} layout`}>
        <SegmentedControl.Button selected={layout === 'grid'} onClick={() => setLayout('grid')}>
          Grid
        </SegmentedControl.Button>
        <SegmentedControl.Button selected={layout === 'tree'} onClick={() => setLayout('tree')}>
          Tree
        </SegmentedControl.Button>
      </SegmentedControl>
      <SegmentedControl aria-label={`Which ${noun} to show`}>
        <SegmentedControl.Button selected={filter === 'all'} onClick={() => setFilter('all')}>
          {`All ${noun}`}
        </SegmentedControl.Button>
        <SegmentedControl.Button selected={filter === 'failed'} onClick={() => setFilter('failed')}>
          {`Failed ${noun}`}
        </SegmentedControl.Button>
      </SegmentedControl>
    </>
  );
}
