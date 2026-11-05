/**
 * Where the catalog dataset comes from: a disk cache plus a conditional
 * refetch.
 *
 * This module is I/O only — read, fetch, write, and the ETag dance. *When* to
 * refresh, what to do when a refresh fails, and what to recompile afterwards is
 * policy, and belongs to the caller.
 *
 * The cache is what makes the plugin usable offline and on a cold start: the
 * document can be compiled from the last known dataset with no network at all.
 * A refresh that fails is therefore not an error condition, only a missed
 * update.
 * @module dsh-oh-my-model/catalog-source
 */

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Where the dataset is fetched from, in order.
 *
 * models.dev is the source of truth. `models.opencode.ai` is opencode's mirror
 * of the same file — verified identical in provider and model counts, and
 * differing in content for only two providers — so it is a genuine second
 * origin rather than a different dataset.
 */
export const CATALOG_SOURCES = Object.freeze([
  'https://models.dev/api.json',
  'https://models.opencode.ai/api.json',
]);

/** How long to wait on one origin before moving to the next. */
const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Read the cached dataset.
 *
 * A cache file that is missing, unreadable, or unparseable is reported as
 * `undefined` rather than thrown: it is a cache, and losing it costs one
 * network fetch.
 * @param cachePath - the JSON file written by {@link writeCatalogCache}.
 * @returns `{ dataset, etag, fetchedAt, url }`, or `undefined`.
 */
export function readCatalogCache(cachePath) {
  let text;
  try {
    text = readFileSync(cachePath, 'utf8');
  } catch {
    return undefined;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== 'object') return undefined;
  const dataset = parsed.dataset;
  if (dataset === null || typeof dataset !== 'object' || Array.isArray(dataset)) return undefined;
  if (Object.keys(dataset).length === 0) return undefined;
  return {
    dataset,
    etag: typeof parsed.etag === 'string' ? parsed.etag : undefined,
    fetchedAt: typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt : undefined,
    url: typeof parsed.url === 'string' ? parsed.url : undefined,
  };
}

/**
 * Write the cache atomically, so a reader never sees a half-written file.
 * @param cachePath - destination.
 * @param value - `{ dataset, etag, url }`.
 */
export function writeCatalogCache(cachePath, value) {
  const payload = JSON.stringify({
    url: value.url,
    etag: value.etag,
    fetchedAt: new Date().toISOString(),
    dataset: value.dataset,
  });
  mkdirSync(dirname(cachePath), { recursive: true });
  const temporary = `${cachePath}.tmp`;
  writeFileSync(temporary, payload, 'utf8');
  renameSync(temporary, cachePath);
}

/**
 * Check that a parsed body really is a provider table.
 *
 * A captive portal, a rate-limit notice, or a proxy error page all parse as
 * JSON, and caching one would leave the plugin holding a catalog that resolves
 * nothing — silently, which is the worst way to fail. So the test is structural:
 * at least one entry must be a provider with a `models` object, which is what
 * every real provider record has and what none of those pages does.
 *
 * Deliberately not stricter than that. The dataset is a live document we do not
 * control, and refusing an update because a new provider is shaped oddly would
 * be worse than accepting it.
 * @param value - the parsed body.
 * @returns a description of what is wrong, or `undefined` when it looks right.
 */
function datasetShape(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'not a JSON object';
  const entries = Object.entries(value);
  if (entries.length === 0) return 'an empty object';
  const providers = entries.filter(([, record]) => (
    record !== null && typeof record === 'object' && !Array.isArray(record)
    && record.models !== null && typeof record.models === 'object' && !Array.isArray(record.models)
  ));
  if (providers.length === 0) return 'no provider record in it';
  return undefined;
}

/**
 * Fetch the dataset, trying each origin in turn.
 *
 * `etag` makes it conditional: an origin that answers `304` means the caller's
 * dataset is already current, which is reported as `notModified` so no
 * recompile is needed.
 * @param options - `{ fetchImpl?, etag?, timeoutMs? }`.
 * @returns `{ notModified: true }`, or `{ dataset, etag, url, notModified: false }`.
 * @throws when every origin fails — the caller decides whether that matters.
 */
export async function fetchCatalog(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const failures = [];

  for (const url of CATALOG_SOURCES) {
    try {
      const headers = { accept: 'application/json' };
      if (options.etag !== undefined) headers['if-none-match'] = options.etag;
      const response = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 304) return { notModified: true, url };
      if (!response.ok) {
        failures.push(`${url}: HTTP ${response.status}`);
        continue;
      }
      const dataset = await response.json();
      const shape = datasetShape(dataset);
      if (shape !== undefined) {
        failures.push(`${url}: ${shape}`);
        continue;
      }
      const etag = response.headers?.get?.('etag') ?? undefined;
      return { dataset, etag, url, notModified: false };
    } catch (error) {
      failures.push(`${url}: ${error?.message ?? error}`);
    }
  }

  throw new Error(`model-split: no catalog origin answered — ${failures.join('; ')}`);
}
