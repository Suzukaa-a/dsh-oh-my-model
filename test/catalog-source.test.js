/**
 * The catalog I/O layer: the disk cache and the conditional fetch.
 *
 * Network behaviour is tested through an injected `fetch`, so these cover the
 * actual failure modes — both origins down, a stale ETag, a body that parses but
 * is not a dataset — without touching the network.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CATALOG_SOURCES,
  fetchCatalog,
  readCatalogCache,
  writeCatalogCache,
} from '../catalog-source.js';

const DATASET = { openai: { id: 'openai', npm: '@ai-sdk/openai', models: { 'gpt-5': { id: 'gpt-5' } } } };

const tempPath = async () => join(await mkdtemp(join(tmpdir(), 'model-split-catalog-')), 'catalog.json');

/** A response shape sufficient for the module's use. */
const respond = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name.toLowerCase()] },
  json: async () => body,
});

test('the cache round-trips, including the ETag', async () => {
  const path = await tempPath();
  writeCatalogCache(path, { dataset: DATASET, etag: 'W/"abc"', url: CATALOG_SOURCES[0] });
  const read = readCatalogCache(path);
  assert.deepEqual(read.dataset, DATASET);
  assert.equal(read.etag, 'W/"abc"');
  assert.equal(read.url, CATALOG_SOURCES[0]);
  assert.match(read.fetchedAt, /^\d{4}-\d{2}-\d{2}T/, 'the write stamps a time');
});

test('the cache write is atomic, so a reader never sees a partial file', async () => {
  const path = await tempPath();
  writeCatalogCache(path, { dataset: DATASET, url: CATALOG_SOURCES[0] });
  // The temporary file must not be left behind.
  assert.throws(() => readFileSync(`${path}.tmp`, 'utf8'), /ENOENT/);
  assert.doesNotThrow(() => JSON.parse(readFileSync(path, 'utf8')));
});

test('a missing, empty, unparseable, or non-dataset cache reads as absent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'model-split-catalog-'));
  assert.equal(readCatalogCache(join(dir, 'nothing.json')), undefined, 'missing file');

  const cases = {
    'empty.json': '',
    'bad-json.json': '{ not json',
    'array.json': '[]',
    'no-dataset.json': JSON.stringify({ etag: 'x' }),
    'empty-dataset.json': JSON.stringify({ dataset: {} }),
    'null-dataset.json': JSON.stringify({ dataset: null }),
    'array-dataset.json': JSON.stringify({ dataset: [] }),
  };
  for (const [name, contents] of Object.entries(cases)) {
    const path = join(dir, name);
    await writeFile(path, contents, 'utf8');
    assert.equal(readCatalogCache(path), undefined, `${name} must read as absent`);
  }
});

test('the cache is written into a directory that does not exist yet', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'model-split-catalog-'));
  const path = join(dir, 'deeper', 'still', 'catalog.json');
  writeCatalogCache(path, { dataset: DATASET, url: CATALOG_SOURCES[0] });
  assert.deepEqual(readCatalogCache(path).dataset, DATASET);
});

test('a fetch returns the dataset and the origin it came from', async () => {
  const result = await fetchCatalog({
    fetchImpl: async (url) => respond(200, DATASET, { etag: 'W/"1"' }),
  });
  assert.equal(result.notModified, false);
  assert.deepEqual(result.dataset, DATASET);
  assert.equal(result.etag, 'W/"1"');
  assert.equal(result.url, CATALOG_SOURCES[0]);
});

test('a stored ETag is sent, and a 304 reports no change', async () => {
  const seen = [];
  const result = await fetchCatalog({
    etag: 'W/"1"',
    fetchImpl: async (url, init) => {
      seen.push({ url, headers: init.headers });
      return respond(304, undefined);
    },
  });
  assert.equal(result.notModified, true);
  assert.equal(seen[0].headers['if-none-match'], 'W/"1"', 'the ETag makes the request conditional');
  assert.equal(seen.length, 1, 'and a 304 needs no second origin');
});

test('no ETag means no conditional header', async () => {
  let headers;
  await fetchCatalog({ fetchImpl: async (_url, init) => { headers = init.headers; return respond(200, DATASET); } });
  assert.equal('if-none-match' in headers, false);
});

test('a failing first origin falls through to the second', async () => {
  const tried = [];
  const result = await fetchCatalog({
    fetchImpl: async (url) => {
      tried.push(url);
      if (url === CATALOG_SOURCES[0]) throw new Error('offline');
      return respond(200, DATASET, { etag: 'W/"2"' });
    },
  });
  assert.deepEqual(tried, [...CATALOG_SOURCES]);
  assert.equal(result.url, CATALOG_SOURCES[1], 'the mirror is a real fallback');
  assert.deepEqual(result.dataset, DATASET);
});

test('an HTTP error is treated like any other origin failure', async () => {
  const seen = [];
  const result = await fetchCatalog({
    fetchImpl: async (url) => {
      seen.push(url);
      return url === CATALOG_SOURCES[0] ? respond(503, undefined) : respond(200, DATASET);
    },
  });
  assert.equal(seen.length, 2);
  assert.equal(result.url, CATALOG_SOURCES[1]);
});

test('a body that parses but is not a provider table is rejected, not cached', async () => {
  const seen = [];
  // A captive portal or an error page still parses as JSON. Caching either would
  // leave the plugin with a catalog that resolves nothing, so they count as
  // origin failures — the next origin is tried, and with none left it throws,
  // leaving the caller on whatever dataset it already had.
  await assert.rejects(
    fetchCatalog({
      fetchImpl: async (url) => {
        seen.push(url);
        if (url === CATALOG_SOURCES[0]) return respond(200, { error: 'rate limited' });
        return respond(200, {});
      },
    }),
    /an empty object/,
  );
  assert.deepEqual(seen, [...CATALOG_SOURCES], 'both origins were tried');

  // And the last origin answering properly still wins.
  const good = await fetchCatalog({
    fetchImpl: async (url) => (url === CATALOG_SOURCES[0] ? respond(200, { error: 'nope' }) : respond(200, DATASET)),
  });
  assert.deepEqual(good.dataset, DATASET);
});

test('every origin failing throws, and the message names them all', async () => {
  await assert.rejects(
    fetchCatalog({ fetchImpl: async () => { throw new Error('ENOTFOUND'); } }),
    (error) => {
      for (const url of CATALOG_SOURCES) assert.match(error.message, new RegExp(url.replace(/[./]/g, '\\$&')));
      assert.match(error.message, /ENOTFOUND/);
      return true;
    },
  );
});
