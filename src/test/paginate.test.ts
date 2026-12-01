import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearEtagCache, setFetchImpl, setTokenProvider } from '../api/githubClient';
import { __resetRateLimit } from '../api/rateLimit';
import { ghGetPages, pagedCachePaths } from '../api/paginate';
import { fetchAllCheckRuns } from '../api/checkRuns';

interface Item {
  id: number;
}
const items = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

/**
 * GitHub stand-in serving `list` in pages, with an ETag per page body so the
 * client's conditional GET gets a 304 when a page has not changed.
 */
function fakeGitHub(getList: () => Item[], opts: { wrap?: boolean; status404?: boolean } = {}) {
  const seen: { page: number; status: number }[] = [];
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const perPage = Number(u.searchParams.get('per_page'));
    const page = Number(u.searchParams.get('page') ?? '1');
    const list = getList();
    if (opts.status404 && list.length === 0) {
      seen.push({ page, status: 404 });
      return new Response('{"message":"Not Found"}', { status: 404 });
    }
    const slice = list.slice((page - 1) * perPage, page * perPage);
    const body = opts.wrap ? { total_count: list.length, check_runs: slice } : slice;
    const etag = `"${JSON.stringify(body).length}-${slice.map((i) => i.id).join(',')}"`;
    const inm = new Headers(init?.headers).get('If-None-Match');
    if (inm === etag) {
      seen.push({ page, status: 304 });
      return new Response(null, { status: 304, headers: { etag } });
    }
    seen.push({ page, status: 200 });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json', etag },
    });
  });
  setFetchImpl(fetchMock as unknown as typeof fetch);
  return seen;
}

type Wrapped = { total_count: number; check_runs: Item[] };
const path = (page: number) => `/x?per_page=10${page > 1 ? `&page=${page}` : ''}`;

describe('ghGetPages', () => {
  beforeEach(() => {
    clearEtagCache();
    __resetRateLimit();
    setTokenProvider(() => 'test-token');
  });

  it('with a total, reads every page and keeps their order', async () => {
    fakeGitHub(() => items(35), { wrap: true });
    const res = await ghGetPages({
      path,
      items: (r: Wrapped) => r.check_runs,
      total: (r: Wrapped) => r.total_count,
      perPage: 10,
      maxPages: 10,
    });
    expect(res.items.map((i) => i.id)).toEqual(items(35).map((i) => i.id));
    expect(res.pages).toBe(4);
    expect(res.truncated).toBe(false);
  });

  it('without a total, stops at the first short page', async () => {
    const seen = fakeGitHub(() => items(25));
    const res = await ghGetPages({ path, items: (r: Item[]) => r, perPage: 10, maxPages: 10 });
    expect(res.items).toHaveLength(25);
    expect(seen.map((s) => s.page)).toEqual([1, 2, 3]);
  });

  it('stops early when the caller has enough', async () => {
    const seen = fakeGitHub(() => items(50));
    const res = await ghGetPages({
      path,
      items: (r: Item[]) => r,
      perPage: 10,
      maxPages: 10,
      enough: (soFar) => soFar.length >= 20,
    });
    expect(res.items).toHaveLength(20);
    expect(seen.map((s) => s.page)).toEqual([1, 2]);
  });

  it('reports truncation at the page cap', async () => {
    fakeGitHub(() => items(50));
    const res = await ghGetPages({ path, items: (r: Item[]) => r, perPage: 10, maxPages: 3 });
    expect(res.items).toHaveLength(30);
    expect(res.truncated).toBe(true);
  });

  it('de-duplicates by key when the list shifts between pages', async () => {
    let list = items(20);
    let reads = 0;
    fakeGitHub(() => {
      // An item lands at the front after page 1 was read, pushing #10 onto page 2.
      if (reads++ === 1) list = [{ id: 100 }, ...list];
      return list;
    });
    const res = await ghGetPages({
      path,
      items: (r: Item[]) => r,
      key: (i) => i.id,
      perPage: 10,
      maxPages: 10,
    });
    expect(res.items.filter((i) => i.id === 10)).toHaveLength(1);
  });

  it('treats an isEnd error as an empty list', async () => {
    fakeGitHub(() => [], { status404: true });
    const res = await ghGetPages({
      path,
      items: (r: Item[]) => r,
      perPage: 10,
      maxPages: 10,
      isEnd: () => true,
    });
    expect(res.items).toEqual([]);
  });

  it('ETag: re-reading an unchanged list is all 304s and notModified', async () => {
    const seen = fakeGitHub(() => items(25), { wrap: true });
    const q = {
      path,
      items: (r: Wrapped) => r.check_runs,
      total: (r: Wrapped) => r.total_count,
      perPage: 10,
      maxPages: 10,
    };
    const first = await ghGetPages(q);
    expect(first.notModified).toBe(false);
    seen.length = 0;
    const again = await ghGetPages(q);
    expect(again.notModified).toBe(true);
    expect(again.items).toEqual(first.items);
    expect(seen.every((s) => s.status === 304)).toBe(true);
  });

  it('pagedCachePaths lists every page key up to the cap', () => {
    expect(pagedCachePaths({ path, maxPages: 3 })).toEqual([path(1), path(2), path(3)]);
  });
});

describe('fetchAllCheckRuns', () => {
  beforeEach(() => {
    clearEtagCache();
    __resetRateLimit();
    setTokenProvider(() => 'test-token');
  });

  it('sees in-progress check-runs past the first page', async () => {
    // A re-run's live check-runs sat on page 3 of 4; reading page 1 only showed all green.
    const runs = Array.from({ length: 357 }, (_, i) => ({
      id: i + 1,
      status: i >= 280 && i < 300 ? 'in_progress' : 'completed',
    }));
    fakeGitHub(() => runs as unknown as Item[], { wrap: true });
    const res = await fetchAllCheckRuns('o', 'r', 'sha');
    expect(res.items).toHaveLength(357);
    expect(res.items.filter((c) => c.status === 'in_progress')).toHaveLength(20);
  });
});
