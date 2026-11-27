import { describe, expect, it } from 'vitest';
import { groupJobTree, groupMatrix, groupSpan, jobNameSplitter, parseMatrixName, splitJobPath } from '../lib/matrixGroups';

describe('parseMatrixName', () => {
  it('reads the matrix values GitHub appends in parentheses', () => {
    expect(parseMatrixName('build (ubuntu-latest, 18)')).toEqual({ group: 'build', label: 'ubuntu-latest, 18' });
  });

  it('keeps a reusable workflow caller in the group name', () => {
    expect(parseMatrixName('ci / test (net8, x64)')).toEqual({ group: 'ci / test', label: 'net8, x64' });
  });

  it('keeps parentheses nested inside a value', () => {
    expect(parseMatrixName('test (windows (arm64), 8)')).toEqual({ group: 'test', label: 'windows (arm64), 8' });
  });

  it('takes an explicit [group] marker over the suffix', () => {
    expect(parseMatrixName('[tests] Test on ubuntu')).toEqual({ group: 'tests', label: 'Test on ubuntu' });
    expect(parseMatrixName('[tests] unit (fast)')).toEqual({ group: 'tests', label: 'unit (fast)' });
  });

  it('falls back to the whole name when a marker has nothing after it', () => {
    expect(parseMatrixName('[tests]')).toEqual({ group: 'tests', label: '[tests]' });
  });

  it('does not group names without either shape', () => {
    expect(parseMatrixName('lint')).toBeNull();
    expect(parseMatrixName('(ubuntu)')).toBeNull();
    expect(parseMatrixName('build ()')).toBeNull();
    expect(parseMatrixName('broken )')).toBeNull();
    expect(parseMatrixName('[] build')).toBeNull();
  });
});

describe('groupMatrix', () => {
  const names = (...n: string[]) => n.map((name) => ({ name }));

  it('folds members under one group placed at its first member', () => {
    const out = groupMatrix(names('lint', 'build (a)', 'docs', 'build (b)'), (x) => x.name);
    expect(out.map((e) => (e.kind === 'item' ? e.item.name : `group:${e.name}`))).toEqual([
      'lint',
      'group:build',
      'docs',
    ]);
    const group = out[1];
    expect(group.kind === 'group' && group.members.map((m) => m.label)).toEqual(['a', 'b']);
  });

  it('leaves a key that only one item carries as an ordinary row', () => {
    const out = groupMatrix(names('Deploy (prod)', 'build (a)', 'build (b)'), (x) => x.name);
    expect(out[0]).toEqual({ kind: 'item', item: { name: 'Deploy (prod)' } });
    expect(out[1].kind).toBe('group');
  });

  it('puts marked and suffixed jobs with the same key in one group', () => {
    const out = groupMatrix(names('[build] custom', 'build (a)'), (x) => x.name);
    expect(out).toHaveLength(1);
    expect(out[0].kind === 'group' && out[0].members.map((m) => m.label)).toEqual(['custom', 'a']);
  });
});

describe('groupSpan', () => {
  it('runs from the earliest start to the latest end', () => {
    expect(
      groupSpan([
        { started_at: '2026-01-01T10:05:00Z', completed_at: '2026-01-01T10:20:00Z' },
        { started_at: '2026-01-01T10:00:00Z', completed_at: '2026-01-01T10:10:00Z' },
      ]),
    ).toEqual({ start: '2026-01-01T10:00:00Z', end: '2026-01-01T10:20:00Z' });
  });

  it('stays open while any member is unfinished', () => {
    expect(
      groupSpan([
        { started_at: '2026-01-01T10:00:00Z', completed_at: '2026-01-01T10:10:00Z' },
        { started_at: null, completed_at: null },
      ]),
    ).toEqual({ start: '2026-01-01T10:00:00Z', end: null });
  });
});

describe('jobNameSplitter', () => {
  it('defaults to the matrix suffix', () => {
    expect(jobNameSplitter()('test (0)')).toEqual({ group: 'test', label: '0' });
    expect(jobNameSplitter({ by: 'matrix' })('RichEdit / Tests')).toBeNull();
  });

  it('splits at the last slash, with or without spaces', () => {
    const split = jobNameSplitter({ by: 'slash' });
    expect(split('PrintLayout WIN Layout/28')).toEqual({ group: 'PrintLayout WIN Layout', label: '28' });
    expect(split('RichEdit / Tests on Windows')).toEqual({ group: 'RichEdit', label: 'Tests on Windows' });
    expect(split('ci / test / unit')).toEqual({ group: 'ci / test', label: 'unit' });
    expect(split('test (0)')).toBeNull();
    expect(split('trailing/')).toBeNull();
    expect(split('[pack] whatever')).toEqual({ group: 'pack', label: 'whatever' });
  });

  it('groups with the chosen splitter', () => {
    const out = groupMatrix(
      [{ name: 'Rich / a' }, { name: 'Rich / b' }, { name: 'lint' }],
      (x) => x.name,
      jobNameSplitter({ by: 'slash' }),
    );
    expect(out.map((e) => e.kind)).toEqual(['group', 'item']);
  });
});


describe('groupJobTree', () => {
  const slash = jobNameSplitter({ by: 'slash' });
  type N = { name: string };
  const names = (...n: string[]): N[] => n.map((name) => ({ name }));
  /** The tree as text: groups as `name[children]`, items by label (or full name at the top). */
  const show = (entries: ReturnType<typeof groupJobTree<N>>): string =>
    entries
      .map((e) => (e.kind === 'item' ? (e.label ?? e.item.name) : `${e.name}(${e.members.length})[${show(e.children)}]`))
      .join(', ');

  it('splits every level', () => {
    expect(splitJobPath('LoadSave Xlsb→OpenXml / LoadExcel Xlsb→OpenXml Xlsb/3', slash)).toEqual([
      'LoadSave Xlsb→OpenXml',
      'LoadExcel Xlsb→OpenXml Xlsb',
      '3',
    ]);
    expect(splitJobPath('lint', slash)).toBeNull();
  });

  it('nests to any depth', () => {
    const tree = groupJobTree(
      names(
        'LoadSave / LoadExcel/1',
        'LoadSave / LoadExcel/2',
        'LoadSave / LoadDoc/1',
        'LoadSave / LoadDoc/2',
        'Print/1',
        'Print/2',
        'lint',
      ),
      (x) => x.name,
      slash,
    );
    expect(show(tree)).toBe('LoadSave(4)[LoadExcel(2)[1, 2], LoadDoc(2)[1, 2]], Print(2)[1, 2], lint');
  });

  it('merges a group whose only child is a group', () => {
    const tree = groupJobTree(names('A / B/1', 'A / B/2'), (x) => x.name, slash);
    expect(show(tree)).toBe('A / B(2)[1, 2]');
  });

  it('shows a lone member as a row, labelled from its group', () => {
    const tree = groupJobTree(names('A / B/1', 'A / B/2', 'A / C/1', 'Solo/1'), (x) => x.name, slash);
    expect(show(tree)).toBe('A(3)[B(2)[1, 2], C / 1], Solo/1');
  });

  it('lists only what is shown but counts every member', () => {
    const items = names('A / B/1', 'A / B/2', 'A / C/1', 'A / C/2');
    const tree = groupJobTree(items, (x) => x.name, slash, (x) => x.name.endsWith('1'));
    expect(show(tree)).toBe('A(4)[B / 1, C / 1]');
  });

  it('keeps the matrix split one level deep', () => {
    expect(show(groupJobTree(names('test (a)', 'test (b)', 'lint'), (x) => x.name))).toBe('test(2)[a, b], lint');
  });
});

describe('jobSplitSchema', () => {
  it('falls back to the matrix split for a mode it does not know', async () => {
    const { jobSplitSchema } = await import('../storage/configStore');
    expect(jobSplitSchema.parse({ by: 'regex', pattern: '^(.+)-' })).toEqual({ by: 'matrix' });
    expect(jobSplitSchema.parse({ by: 'slash' })).toEqual({ by: 'slash' });
    expect(jobSplitSchema.parse({})).toEqual({ by: 'matrix' });
  });
});
