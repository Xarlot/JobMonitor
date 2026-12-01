/**
 * Reading every page of a paginated REST list — one place for what each list
 * reader used to do on its own (jobs, check-runs, workflows, pulls, refs).
 *
 * Caching. Each page goes through {@link ghGet}, so each page's path is its own
 * ETag cache key: re-polling an unchanged list costs one 304 per page (no rate
 * limit), and a list where only the last page moved re-downloads only that page.
 * `notModified` is true only when every page came back 304, so a caller can skip
 * a state update. A page's path must therefore be stable for the same page —
 * and {@link pagedCachePaths} lists every path a query can ever have cached, so
 * evicting a list evicts all of its pages, not just the first.
 *
 * Two ways to walk:
 *  - `total` given (the response carries `total_count`): page 1 first, then the
 *    rest in parallel, up to `concurrency` at a time. Needed where order matters
 *    less than not missing the tail: GitHub puts a re-run's in-progress
 *    check-runs on a later page, so a single page showed a running PR as green.
 *  - no `total` (a bare array): page by page until a short or empty page, or
 *    until `enough` says the caller has what it needs.
 *
 * Items are de-duplicated by `key` when one is given: a list that shifts between
 * page reads (an item added on page 1) repeats an entry across the boundary.
 */

import { ghGet } from './githubClient';

export interface PagedQuery<R, I> {
  /** Path of one page (1-based). Also that page's cache key, so keep it stable. */
  path: (page: number) => string;
  /** Items of one page's response. */
  items: (res: R) => readonly I[];
  /** The `per_page` the paths ask for — a shorter page is the last one. */
  perPage: number;
  /** Safety cap on pages read. */
  maxPages: number;
  /** The list's total size, when the response says it. Enables parallel reads. */
  total?: (res: R) => number;
  /** Identity for de-duplication across pages. */
  key?: (item: I) => unknown;
  /** Sequential walk only: stop once everything read so far is enough. */
  enough?: (soFar: I[]) => boolean;
  /** Parallel walk only: pages in flight at once after the first. Default 4. */
  concurrency?: number;
  /** An error that means "no (more) items" rather than a failure — e.g. a 404. */
  isEnd?: (e: unknown) => boolean;
}

export interface Paged<I> {
  items: I[];
  /** Pages read. */
  pages: number;
  /** Stopped at `maxPages` with more possibly left. */
  truncated: boolean;
  /** Every page was a 304 — nothing in the list changed since the last read. */
  notModified: boolean;
}

const DEFAULT_CONCURRENCY = 4;

export async function ghGetPages<R, I>(q: PagedQuery<R, I>): Promise<Paged<I>> {
  const pages: (readonly I[])[] = [];
  let notModified = true;
  let truncated = false;

  /** Read one page; `null` when `isEnd` says the list stops here. */
  const read = async (page: number): Promise<R | null> => {
    try {
      const res = await ghGet<R>(q.path(page));
      if (!res.notModified) notModified = false;
      return res.data;
    } catch (e) {
      if (q.isEnd?.(e)) return null;
      throw e;
    }
  };

  const first = await read(1);
  if (first !== null) {
    pages[0] = q.items(first);
    if (q.total) {
      const total = q.total(first);
      const needed = Math.max(1, Math.ceil(total / q.perPage));
      const lastPage = Math.min(needed, q.maxPages);
      truncated = needed > q.maxPages;
      let next = 2;
      const worker = async () => {
        while (next <= lastPage) {
          const page = next++;
          const res = await read(page);
          pages[page - 1] = res === null ? [] : q.items(res);
        }
      };
      const workers = Math.min(q.concurrency ?? DEFAULT_CONCURRENCY, lastPage - 1);
      await Promise.all(Array.from({ length: Math.max(0, workers) }, worker));
    } else {
      let last = pages[0];
      const soFar = () => pages.flat();
      for (let page = 2; ; page++) {
        if (last.length < q.perPage || (q.enough && q.enough(soFar()))) break;
        if (page > q.maxPages) {
          truncated = true;
          break;
        }
        const res = await read(page);
        if (res === null) break;
        last = q.items(res);
        pages.push(last);
      }
    }
  }

  const items: I[] = [];
  const seen = q.key ? new Set<unknown>() : null;
  for (const page of pages) {
    for (const item of page ?? []) {
      if (seen) {
        const k = q.key!(item);
        if (seen.has(k)) continue;
        seen.add(k);
      }
      items.push(item);
    }
  }
  return { items, pages: pages.length, truncated, notModified };
}

/** Every path a query can have cached — for evicting a whole list. */
export function pagedCachePaths(q: Pick<PagedQuery<unknown, unknown>, 'path' | 'maxPages'>): string[] {
  return Array.from({ length: q.maxPages }, (_, i) => q.path(i + 1));
}
