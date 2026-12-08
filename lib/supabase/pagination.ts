import { mapDatabaseError } from "@/lib/errors/db-error";

export const POSTGREST_PAGE_SIZE = 1000;
export const DEFAULT_MAX_PAGES = 250;

export interface PaginatedFetchResult<T> {
  data: T[] | null;
  error: unknown;
}

/**
 * Fetches all rows from a PostgREST query using deterministic `.range(from, to)` chunking.
 *
 * - Never silently truncates at PostgREST's default 1,000-row limit.
 * - Fails closed on any page error (initial or subsequent).
 * - Deduplicates by `dedupeKey` (when provided) so concurrent inserts shifting page offsets
 *   cannot introduce duplicate financial records.
 */
export async function fetchAllPaginated<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PaginatedFetchResult<T>>,
  options: {
    pageSize?: number;
    maxPages?: number;
    errorMessage?: string;
    dedupeKey?: (row: T) => string;
  } = {}
): Promise<T[]> {
  const pageSize = Math.max(1, options.pageSize ?? POSTGREST_PAGE_SIZE);
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_MAX_PAGES);
  const errorMessage = options.errorMessage ?? "Unable to load complete dataset.";
  const seenKeys = options.dedupeKey ? new Set<string>() : null;
  const collected: T[] = [];

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const from = pageIndex * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error) {
      throw mapDatabaseError(error, errorMessage);
    }

    const rows = data ?? [];
    for (const row of rows) {
      if (seenKeys && options.dedupeKey) {
        const key = options.dedupeKey(row);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
      }
      collected.push(row);
    }

    if (rows.length < pageSize) {
      return collected;
    }
  }

  throw new Error(`${errorMessage} (exceeded maximum pagination guard of ${maxPages} pages).`);
}

/**
 * Fetches all rows from a PostgREST table using monotonic keyset pagination (`id > afterId`).
 *
 * Strictly superior to offset `.range()` for complete ledger hydration:
 * - Zero skipped rows if concurrent inserts or deletes occur before the cursor.
 * - Zero duplicate rows across page boundaries.
 * - O(1) B-tree primary-key index seek instead of O(offset) Postgres scan.
 *
 * Note: Individual HTTP calls still run as separate PostgREST transactions (not REPEATABLE READ
 * snapshot isolation). Financial engines still validate cross-table completeness and fail closed.
 */
export async function fetchAllByKeyset<T extends { id: string }>(
  fetchChunk: (afterId: string | null, limit: number) => PromiseLike<PaginatedFetchResult<T>>,
  options: {
    pageSize?: number;
    maxPages?: number;
    errorMessage?: string;
  } = {}
): Promise<T[]> {
  const pageSize = Math.max(1, options.pageSize ?? POSTGREST_PAGE_SIZE);
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_MAX_PAGES);
  const errorMessage = options.errorMessage ?? "Unable to load complete dataset.";
  const collected: T[] = [];
  const seenIds = new Set<string>();
  let afterId: string | null = null;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const { data, error } = await fetchChunk(afterId, pageSize);

    if (error) {
      throw mapDatabaseError(error, errorMessage);
    }

    const rows = data ?? [];
    let advanced = false;
    for (const row of rows) {
      if (seenIds.has(row.id)) continue;
      seenIds.add(row.id);
      collected.push(row);
      afterId = row.id;
      advanced = true;
    }

    if (rows.length < pageSize) {
      return collected;
    }
    if (!advanced) {
      throw new Error(`${errorMessage} (keyset cursor failed to advance).`);
    }
  }

  throw new Error(`${errorMessage} (exceeded maximum pagination guard of ${maxPages} pages).`);
}

/**
 * Splits large `.in(...)` ID arrays into bounded chunks to avoid PostgREST URL length limits.
 */
export function chunkIds(ids: ReadonlyArray<string>, chunkSize: number = 200): string[][] {
  if (ids.length === 0) return [];
  const size = Math.max(1, chunkSize);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}
