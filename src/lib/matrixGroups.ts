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
 * A flow can split at `/` instead (`jobSplit` in its config), every one a level of the tree. The
 * `[group]` marker wins in every mode.
 *
 * A key that only one item carries is not a group: a lone `Deploy (prod)` stays an ordinary row.
 */

export interface MatrixName {
  /** What the group is called: `build`, `ci / test`, or the text inside a leading `[…]`. */
  group: string;
  /** What the member is called inside its group: the matrix values, or the rest of the name. */
  label: string;
}

function parseMarker(trimmed: string): MatrixName | null {
  const marker = /^\[([^\]]+)\]\s*(.*)$/.exec(trimmed);
  if (!marker) return null;
  const group = marker[1].trim();
  return group ? { group, label: marker[2].trim() || trimmed } : null;
}

export function parseMatrixName(name: string): MatrixName | null {
  const trimmed = name.trim();

  const marked = parseMarker(trimmed);
  if (marked) return marked;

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

/** A flow's `jobSplit` setting (see configStore). */
export interface JobSplit {
  by: 'matrix' | 'slash';
}

/** The last `/` of a name; spaces around it are trimmed. `splitJobPath` takes the rest level by level. */
function parseSlashName(name: string): MatrixName | null {
  const trimmed = name.trim();
  const marked = parseMarker(trimmed);
  if (marked) return marked;
  const at = trimmed.lastIndexOf('/');
  if (at < 0) return null;
  const group = trimmed.slice(0, at).trim();
  const label = trimmed.slice(at + 1).trim();
  return group && label ? { group, label } : null;
}

/** The name parser a flow's split setting asks for; the matrix suffix when none is given. */
export function jobNameSplitter(split?: JobSplit): (name: string) => MatrixName | null {
  return split?.by === 'slash' ? parseSlashName : parseMatrixName;
}

export type MatrixEntry<T> =
  | { kind: 'item'; item: T }
  | { kind: 'group'; key: string; name: string; members: { item: T; label: string }[] };

/**
 * Fold items that share a matrix key into one group, placed where its first member was so the
 * order GitHub returned is kept.
 */
export function groupMatrix<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
  parse: (name: string) => MatrixName | null = parseMatrixName,
): MatrixEntry<T>[] {
  const parsed = items.map((item) => ({ item, parsed: parse(nameOf(item)) }));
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

/**
 * Every level a name splits into: the splitter is applied again to the group part until it no
 * longer splits, so `A / B / C` with the slash split reads as `A` › `B` › `C`. Null when the name
 * does not split at all.
 */
export function splitJobPath(name: string, parse: (name: string) => MatrixName | null): string[] | null {
  const first = parse(name);
  if (!first) return null;
  const path = [first.label];
  let group = first.group;
  // Bounded: a splitter that hands back its input would otherwise never stop.
  for (let depth = 0; depth < 32; depth++) {
    const next = parse(group);
    if (!next || next.group === group) break;
    path.unshift(next.label);
    group = next.group;
  }
  path.unshift(group);
  return path;
}

export type JobTreeEntry<T> =
  | {
      kind: 'item';
      item: T;
      /** Name inside its group; undefined at the top level, where a job shows its own name. */
      label?: string;
    }
  | {
      kind: 'group';
      /** Unique within the table, for the open/closed state. */
      key: string;
      name: string;
      /** Every job under this group, at any depth — counts, status and span come from these. */
      members: T[];
      children: JobTreeEntry<T>[];
    };

interface TrieNode<T> {
  entries: ({ kind: 'item'; item: T; label: string } | { kind: 'node'; name: string; node: TrieNode<T> })[];
  nodes: Map<string, TrieNode<T>>;
  members: T[];
}

const newNode = <T,>(): TrieNode<T> => ({ entries: [], nodes: new Map(), members: [] });

/**
 * Fold jobs into a tree of any depth, each group placed where its first member was.
 *
 * Groups are built from every job, so their counts are the whole run's; `shown` only decides which
 * jobs are listed. A group with one job left in it is that job's ordinary row, and a group whose only
 * child is another group merges with it (`A / B`), so no level is a click that reveals one row.
 */
export function groupJobTree<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
  parse: (name: string) => MatrixName | null = parseMatrixName,
  shown: (item: T) => boolean = () => true,
): JobTreeEntry<T>[] {
  const root = newNode<T>();
  for (const item of items) {
    const path = splitJobPath(nameOf(item), parse) ?? [nameOf(item)];
    let node = root;
    for (const segment of path.slice(0, -1)) {
      let child = node.nodes.get(segment);
      if (!child) {
        child = newNode<T>();
        node.nodes.set(segment, child);
        node.entries.push({ kind: 'node', name: segment, node: child });
      }
      child.members.push(item);
      node = child;
    }
    node.entries.push({ kind: 'item', item, label: path[path.length - 1] });
  }

  const relabel = (item: T, prefix: string[]): string | undefined => {
    if (prefix.length === 0) return undefined;
    const path = splitJobPath(nameOf(item), parse) ?? [nameOf(item)];
    return path.slice(prefix.length).join(' / ') || nameOf(item);
  };

  const fold = (node: TrieNode<T>, prefix: string[]): JobTreeEntry<T>[] => {
    const out: JobTreeEntry<T>[] = [];
    for (const e of node.entries) {
      if (e.kind === 'item') {
        if (shown(e.item)) out.push({ kind: 'item', item: e.item, label: prefix.length ? e.label : undefined });
        continue;
      }
      const visible = e.node.members.filter(shown);
      if (visible.length === 0) continue;
      if (e.node.members.length === 1 || visible.length === 1) {
        out.push({ kind: 'item', item: visible[0], label: relabel(visible[0], prefix) });
        continue;
      }
      // Merge a chain of single-child groups into one header.
      const names = [e.name];
      let inner = e.node;
      while (inner.entries.length === 1 && inner.entries[0].kind === 'node') {
        names.push(inner.entries[0].name);
        inner = inner.entries[0].node;
      }
      const path = [...prefix, ...names];
      out.push({
        kind: 'group',
        key: path.join('\u0000'),
        name: names.join(' / '),
        members: e.node.members,
        children: fold(inner, path),
      });
    }
    return out;
  };

  return fold(root, []);
}
