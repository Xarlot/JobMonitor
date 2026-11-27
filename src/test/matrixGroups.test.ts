import { describe, expect, it } from 'vitest';
import { groupMatrix, groupSpan, parseMatrixName } from '../lib/matrixGroups';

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
