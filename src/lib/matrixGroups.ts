/**
 * Grouping the jobs of a matrix under one row.
 *
 * GitHub's jobs API says nothing about a matrix — no job key, no matrix values — so the only signal
 * is the name. Two shapes are recognised:
 *
 *  - `[group] rest` — an explicit marker at the start of `name:`, for a job whose name is customised
 *    or that should be grouped with others on purpose. Wins over the suffix.
 *  - `name (values…)` — the trailing parenthesis GitHub itself appends to a matrix job's name
 *    (`build (ubuntu-latest, 18)`, or `ci / test (net8)` through a reusable workflow).
 *
 * A key that only one item carries is not a group: a lone `Deploy (prod)` stays an ordinary row.
 */

export interface MatrixName {
  /** What the group is called: `build`, `ci / test`, or the text inside a leading `[…]`. */
  group: string;
  /** What the member is called inside its group: the matrix values, or the rest of the name. */
  label: string;
}

export function parseMatrixName(name: string): MatrixName | null {
  const trimmed = name.trim();

  const marker = /^\[([^\]]+)\]\s*(.*)$/.exec(trimmed);
  if (marker) {
    const group = marker[1].trim();
    if (group) return { group, label: marker[2].trim() || trimmed };
  }

  if (!trimmed.endsWith(')')) return null;
  // Walk back to the parenthesis that opens the trailing one, so values that carry their own
  // parentheses — `test (windows (arm64), 8)` — keep them.
  let depth = 0;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const c = trimmed[i];
    if (c === ')') depth++;
    else if (c === '(') {
      depth--;
      if (depth === 0) {
        const group = trimmed.slice(0, i).trim();
        const label = trimmed.slice(i + 1, -1).trim();
        return group && label ? { group, label } : null;
      }
    }
  }
  return null;
}

export type MatrixEntry<T> =
  | { kind: 'item'; item: T }
  | { kind: 'group'; key: string; name: string; members: { item: T; label: string }[] };

/**
 * Fold items that share a matrix key into one group, placed where its first member was so the
 * order GitHub returned is kept.
 */
export function groupMatrix<T>(items: readonly T[], nameOf: (item: T) => string): MatrixEntry<T>[] {
  const parsed = items.map((item) => ({ item, parsed: parseMatrixName(nameOf(item)) }));
  const counts = new Map<string, number>();
  for (const p of parsed) {
    if (p.parsed) counts.set(p.parsed.group, (counts.get(p.parsed.group) ?? 0) + 1);
  }

  const out: MatrixEntry<T>[] = [];
  const groups = new Map<string, Extract<MatrixEntry<T>, { kind: 'group' }>>();
  for (const { item, parsed: p } of parsed) {
    if (!p || (counts.get(p.group) ?? 0) < 2) {
      out.push({ kind: 'item', item });
      continue;
    }
    let group = groups.get(p.group);
    if (!group) {
      group = { kind: 'group', key: p.group, name: p.group, members: [] };
      groups.set(p.group, group);
      out.push(group);
    }
    group.members.push({ item, label: p.label });
  }
  return out;
}

/** The span a group covers: earliest start to latest end, open-ended while any member runs. */
export function groupSpan(
  members: readonly { started_at: string | null; completed_at: string | null }[],
): { start: string | null; end: string | null } {
  let start: string | null = null;
  let end: string | null = null;
  let running = false;
  for (const m of members) {
    if (m.started_at && (!start || Date.parse(m.started_at) < Date.parse(start))) start = m.started_at;
    if (!m.completed_at) running = true;
    else if (!end || Date.parse(m.completed_at) > Date.parse(end)) end = m.completed_at;
  }
  return { start, end: running ? null : end };
}
