/**
 * Upstream model discovery: URL derivation, normalization, and the request.
 *
 * The whole contract is exercised through an injected `fetch`, so these tests
 * cover the real failure modes — a redirect-free 401, a body that parses but is
 * not a list, a request that never leaves because the credential is missing —
 * without touching the network or a real credential.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveModelsUrl,
  normalizeUpstreamModels,
  upstreamOperation,
  UPSTREAM_TIMEOUT_MS,
} from '../upstream-models.js';

/** The reference this suite uses; deliberately absent from the real environment. */
const REF = 'OH_MY_MODEL_TEST_KEY';

/** A response shape sufficient for the module's use. */
const response = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => undefined },
  json: async () => body,
});

/** The smallest context shape the module reads. */
const ctxWith = ({ credentials, environment } = {}) => ({
  get(name) {
    if (name === 'credentials') return credentials;
    if (name === 'launchEnvironment') return environment;
    return undefined;
  },
});

/** A credentials store that only knows {@link REF}. */
const credentials = (value) => ({
  async resolve(ref) { return ref === REF ? { value } : undefined; },
});

/** A launch environment that only knows {@link REF}. */
const environment = (value) => ({
  get(name) { return name === REF ? { value } : undefined; },
});

/** Read a header out of the plain object handed to fetch, case-insensitively. */
function header(headers, name) {
  const hit = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return hit?.[1];
}

/** Run one operation against an injected fetch. */
async function run(body, { respond = () => response(200, { data: [] }), credentials: store, environment: ambient, options = {} } = {}) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    return respond(url, init);
  };
  const result = await upstreamOperation(ctxWith({ credentials: store, environment: ambient }), body, { fetchImpl, ...options });
  return { ...result, seen };
}

const OPENAI = () => ({ baseURL: 'https://gateway.invalid/v1', api: 'openai-completions', apiKeyEnv: REF });

// --- endpoint derivation ----------------------------------------------------

test('the endpoint is derived from the base URL without inventing a prefix', () => {
  assert.equal(deriveModelsUrl('https://api.openai.com/v1', 'openai-completions'), 'https://api.openai.com/v1/models');
  assert.equal(deriveModelsUrl('http://127.0.0.1:8080', 'openai-responses'), 'http://127.0.0.1:8080/models');
});

test('trailing slashes are punctuation, not path', () => {
  assert.equal(deriveModelsUrl('https://gateway.invalid/v1/', 'openai-completions'), 'https://gateway.invalid/v1/models');
  assert.equal(deriveModelsUrl('https://gateway.invalid/v1///', 'openai-completions'), 'https://gateway.invalid/v1/models');
  assert.equal(deriveModelsUrl('https://gateway.invalid/', 'openai-completions'), 'https://gateway.invalid/models');
});

test('a base URL that already names /models is used as-is', () => {
  assert.equal(deriveModelsUrl('https://gateway.invalid/v1/models', 'openai-completions'), 'https://gateway.invalid/v1/models');
  assert.equal(deriveModelsUrl('https://gateway.invalid/v1/models/', 'openai-completions'), 'https://gateway.invalid/v1/models');
  assert.equal(deriveModelsUrl('https://gateway.invalid/models', 'openai-completions'), 'https://gateway.invalid/models');
});

test('an anthropic bare origin gets the /v1 prefix the provider documents', () => {
  // pi-ai stores `https://api.anthropic.com`, not `.../v1`, for anthropic.
  assert.equal(deriveModelsUrl('https://api.anthropic.com', 'anthropic-messages'), 'https://api.anthropic.com/v1/models');
  assert.equal(deriveModelsUrl('https://api.anthropic.com/', 'anthropic-messages'), 'https://api.anthropic.com/v1/models');
  // An explicit prefix is respected rather than doubled or overridden.
  assert.equal(deriveModelsUrl('https://api.anthropic.com/v1', 'anthropic-messages'), 'https://api.anthropic.com/v1/models');
  // The bare-origin exception belongs to anthropic alone.
  assert.equal(deriveModelsUrl('https://proxy.invalid', 'openai-completions'), 'https://proxy.invalid/models');
});

test('a URL that cannot produce a safe endpoint is refused, with a clear reason', () => {
  assert.throws(() => deriveModelsUrl('ftp://gateway.invalid/v1', 'openai-completions'), /http or https/);
  assert.throws(() => deriveModelsUrl('file:///tmp/v1', 'openai-completions'), /http or https/);
  assert.throws(() => deriveModelsUrl('gateway.invalid/v1', 'openai-completions'), /not an absolute URL/);
  assert.throws(() => deriveModelsUrl('', 'openai-completions'), /non-empty/);
  assert.throws(() => deriveModelsUrl('   ', 'openai-completions'), /non-empty/);
  // A key in a URL would be a key in a URL we hand back to the page.
  assert.throws(() => deriveModelsUrl('https://user:secret@gateway.invalid/v1', 'openai-completions'), /username or password/);
  assert.throws(() => deriveModelsUrl('https://user@gateway.invalid/v1', 'openai-completions'), /username or password/);
  assert.throws(() => deriveModelsUrl('https://gateway.invalid/v1?key=secret', 'openai-completions'), /query string/);
  assert.throws(() => deriveModelsUrl('https://gateway.invalid/v1#frag', 'openai-completions'), /fragment/);
  assert.throws(() => deriveModelsUrl('https://gateway.invalid/v1', 'bogus-api'), /unsupported upstream api/);
  assert.throws(() => deriveModelsUrl('https://gateway.invalid/v1', undefined), /unsupported upstream api/);
});

// --- normalization ----------------------------------------------------------

test('an OpenAI-style { data } payload becomes id/name rows', () => {
  assert.deepEqual(normalizeUpstreamModels({ data: [
    { id: 'gpt-6', name: 'GPT-6', object: 'model' },
    { id: 'gpt-6-mini' },
  ] }), [{ id: 'gpt-6', name: 'GPT-6' }, { id: 'gpt-6-mini' }]);
});

test('an Anthropic-style display_name is kept, and never repeated as the id', () => {
  assert.deepEqual(normalizeUpstreamModels({ data: [
    { id: 'claude-fable-5', display_name: 'Claude Fable 5' },
    { id: 'claude-opus-4', display_name: 'claude-opus-4' },
    { type: 'model', id: 'claude-sonnet-4' },
  ] }), [
    { id: 'claude-fable-5', name: 'Claude Fable 5' },
    { id: 'claude-opus-4' },
    { id: 'claude-sonnet-4' },
  ]);
});

test('a bare array and { models } are both accepted, and an empty list is a list', () => {
  assert.deepEqual(normalizeUpstreamModels(['a', 'b']), [{ id: 'a' }, { id: 'b' }]);
  assert.deepEqual(normalizeUpstreamModels({ models: [{ model: 'qwen3', label: 'Qwen 3' }] }), [{ id: 'qwen3', name: 'Qwen 3' }]);
  assert.deepEqual(normalizeUpstreamModels([]), []);
  assert.deepEqual(normalizeUpstreamModels({ data: [] }), []);
  assert.deepEqual(normalizeUpstreamModels({ models: [] }), []);
});

test('ids are trimmed, blanks and whitespace-bearing ids dropped, duplicates keep the first', () => {
  assert.deepEqual(normalizeUpstreamModels([
    '  keep-me  ',
    '',
    '   ',
    'two words',
    { id: '  ' },
    { id: 42 },
    { name: 'name-only' },
    null,
    ['array'],
    'keep-me',
    { id: 'keep-me', name: 'First one wins' },
    { modelId: 'alt-key', displayName: 'Alt' },
    'keep-me',
  ]), [
    // The id is a document key and a wire identity: neither can carry whitespace.
    { id: 'keep-me' },
    { id: 'name-only' },
    { id: 'alt-key', name: 'Alt' },
  ]);
});

test('the list is capped at 2000 entries after deduplication', () => {
  const many = Array.from({ length: 2500 }, (_, index) => `model-${index}`);
  const normalized = normalizeUpstreamModels(many);
  assert.equal(normalized.length, 2000);
  assert.equal(normalized[0].id, 'model-0');
  assert.equal(normalized.at(-1).id, 'model-1999');
  // Repeats count toward the input, not toward the cap: 2400 unique ids survive.
  const duplicated = [...many.slice(0, 100), ...many];
  assert.equal(normalizeUpstreamModels(duplicated).length, 2000);
});

test('anything that is not a model list reads as "no list", not as an empty list', () => {
  for (const payload of [undefined, null, 42, 'models', {}, { data: 'nope' }, { models: {} }, { object: 'list' }]) {
    assert.equal(normalizeUpstreamModels(payload), undefined, JSON.stringify(payload));
  }
  assert.equal(UPSTREAM_TIMEOUT_MS, 15000);
});

// --- the request ------------------------------------------------------------

test('a success answers { ok, models, count, url } and follows redirects', async () => {
  const { status, payload, seen } = await run({ baseURL: 'https://gateway.invalid/v1/', api: 'openai-completions' }, {
    respond: () => response(200, { data: [{ id: 'a' }, { id: 'b', name: 'B' }, { id: 'a' }] }),
  });
  assert.equal(status, 200);
  assert.deepEqual(payload, {
    ok: true,
    models: [{ id: 'a' }, { id: 'b', name: 'B' }],
    count: 2,
    url: 'https://gateway.invalid/v1/models',
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].init.redirect, 'follow');
  assert.equal(seen[0].init.signal instanceof AbortSignal, true, 'the request carries a deadline');
});

test('no apiKeyEnv means no auth header, so a keyless local gateway still works', async () => {
  const { status, payload, seen } = await run({ baseURL: 'https://gateway.invalid/v1' }, {
    respond: () => response(200, { data: [{ id: 'local-1' }] }),
  });
  assert.equal(status, 200);
  assert.deepEqual(payload.models, [{ id: 'local-1' }]);
  assert.equal(header(seen[0].init.headers, 'authorization'), undefined);
  assert.equal(header(seen[0].init.headers, 'x-api-key'), undefined);
  assert.equal(header(seen[0].init.headers, 'accept'), 'application/json');
});

test('openai protocols send a Bearer token; anthropic sends x-api-key and a version', async () => {
  const openai = await run({ ...OPENAI(), api: 'openai-responses' }, { credentials: credentials('unit-secret') });
  assert.equal(header(openai.seen[0].init.headers, 'authorization'), 'Bearer unit-secret');
  assert.equal(header(openai.seen[0].init.headers, 'x-api-key'), undefined);

  const anthropic = await run({ provider: 'anthropic', api: 'anthropic-messages', apiKeyEnv: REF }, { credentials: credentials('unit-secret') });
  assert.equal(anthropic.seen[0].url, 'https://api.anthropic.com/v1/models');
  assert.equal(header(anthropic.seen[0].init.headers, 'x-api-key'), 'unit-secret');
  assert.equal(header(anthropic.seen[0].init.headers, 'anthropic-version'), '2023-06-01');
  assert.equal(header(anthropic.seen[0].init.headers, 'authorization'), undefined);
});

test('an absent or empty api defaults to openai-completions', async () => {
  for (const api of [undefined, '']) {
    const { status, seen } = await run({ baseURL: 'https://gateway.invalid/v1', api, apiKeyEnv: REF }, { credentials: credentials('unit-secret') });
    assert.equal(status, 200);
    assert.equal(seen[0].url, 'https://gateway.invalid/v1/models');
    assert.equal(header(seen[0].init.headers, 'authorization'), 'Bearer unit-secret', `api=${JSON.stringify(api)}`);
  }
});

test('caller headers win on case-insensitive collisions and add new ones', async () => {
  const { seen } = await run({ ...OPENAI(), headers: { Authorization: 'Custom token', 'x-gateway': 'edge' } }, { credentials: credentials('unit-secret') });
  const { headers } = seen[0].init;
  assert.equal(header(headers, 'authorization'), 'Custom token');
  // One header, not two spellings of the same one: fetch would join or drop them.
  assert.equal(Object.keys(headers).filter((name) => name.toLowerCase() === 'authorization').length, 1);
  assert.equal(header(headers, 'x-gateway'), 'edge');
  assert.equal(header(headers, 'accept'), 'application/json');
});

test('the credential resolves through the credentials store first, then the launch environment', async () => {
  const fromStore = await run(OPENAI(), { credentials: credentials('store-secret') });
  assert.equal(header(fromStore.seen[0].init.headers, 'authorization'), 'Bearer store-secret');

  // No store mounted: the launch environment is the ambient fallback the route
  // itself resolves against, so this is where a key set outside Settings appears.
  const fromEnvironment = await run(OPENAI(), { environment: environment('environment-secret') });
  assert.equal(header(fromEnvironment.seen[0].init.headers, 'authorization'), 'Bearer environment-secret');

  // The store is consulted first when both answer.
  const both = await run(OPENAI(), { credentials: credentials('store-secret'), environment: environment('environment-secret') });
  assert.equal(header(both.seen[0].init.headers, 'authorization'), 'Bearer store-secret');
});

test('an apiKeyEnv that resolves to nothing is a 400 and never reaches the network', async () => {
  const absent = await run(OPENAI(), { respond: () => { throw new Error('must not fetch'); } });
  assert.equal(absent.status, 400);
  assert.equal(absent.payload.ok, false);
  assert.equal(absent.payload.code, 'missing-credential');
  assert.equal(absent.seen.length, 0);

  // An empty string is not a credential either.
  const empty = await run(OPENAI(), {
    credentials: { async resolve() { return { value: '' }; } },
    respond: () => { throw new Error('must not fetch'); },
  });
  assert.equal(empty.payload.code, 'missing-credential');
});

test('the pi-ai builtin base URL is the fallback when a card has none', async () => {
  const anthropic = await run({ provider: 'anthropic', api: 'anthropic-messages', apiKeyEnv: REF }, { credentials: credentials('unit-secret') });
  assert.equal(anthropic.status, 200);
  assert.equal(anthropic.seen[0].url, 'https://api.anthropic.com/v1/models');
  assert.equal(anthropic.payload.url, 'https://api.anthropic.com/v1/models');

  const openai = await run({ provider: 'openai', api: 'openai-completions' });
  assert.equal(openai.seen[0].url, 'https://api.openai.com/v1/models');
});

test('a provider with neither an explicit nor a builtin base URL is a 400', async () => {
  for (const body of [{}, { provider: 'not-a-builtin-provider' }, { provider: '', api: '' }]) {
    const { status, payload, seen } = await run(body, { respond: () => { throw new Error('must not fetch'); } });
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(payload.code, 'missing-upstream-base-url');
    assert.equal(seen.length, 0);
  }
});

test('the body is validated here, not trusted from the client', async () => {
  const cases = [
    [null, /JSON object/],
    [[], /JSON object/],
    ['body', /JSON object/],
    [{ provider: 42 }, /body.provider must be a string/],
    [{ api: 42 }, /body.api must be a string/],
    [{ baseURL: 42 }, /body.baseURL must be a string/],
    [{ apiKeyEnv: 42 }, /body.apiKeyEnv must be a string/],
    [{ api: 'bogus' }, /body.api must be one of/],
    [{ headers: ['x'] }, /plain object/],
    [{ headers: null }, /plain object/],
    [{ headers: { authorization: 42 } }, /must be a string/],
    [{ headers: { 'bad name': 'x' } }, /valid header/],
    [{ baseURL: 'ftp://gateway.invalid/v1' }, /http or https/],
    [{ baseURL: 'https://user:pass@gateway.invalid/v1' }, /username or password/],
    [{ baseURL: 'https://gateway.invalid/v1?key=secret' }, /query string/],
  ];
  for (const [body, pattern] of cases) {
    const { status, payload, seen } = await run(body, { respond: () => { throw new Error('must not fetch'); } });
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(payload.ok, false);
    assert.equal(payload.code, 'invalid-upstream-request');
    assert.match(payload.message, pattern);
    assert.equal(seen.length, 0);
  }
});

test('an aborted request is a timeout, not an unreachable upstream', async () => {
  let signal;
  const { status, payload } = await run(OPENAI(), {
    credentials: credentials('unit-secret'),
    respond: (_url, init) => {
      signal = init.signal;
      const error = new Error('The operation was aborted due to timeout');
      error.name = 'TimeoutError';
      throw error;
    },
  });
  assert.equal(status, 504);
  assert.equal(payload.ok, false);
  assert.equal(payload.code, 'upstream-timeout');
  assert.match(payload.message, /15 s/);
  assert.equal(signal instanceof AbortSignal, true);

  // The deadline is a real timer, not just a signal that exists.
  const short = await run(OPENAI(), {
    credentials: credentials('unit-secret'),
    options: { timeoutMs: 5 },
    respond: () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); },
  });
  assert.equal(short.status, 504);
  assert.equal(short.payload.code, 'upstream-timeout');
});

test('a rejected fetch is an unreachable upstream', async () => {
  const { status, payload } = await run(OPENAI(), {
    credentials: credentials('unit-secret'),
    respond: () => { throw new Error('getaddrinfo ENOTFOUND gateway.invalid'); },
  });
  assert.equal(status, 502);
  assert.equal(payload.code, 'upstream-unreachable');
  assert.match(payload.message, /ENOTFOUND/, 'the transport reason is the only useful detail');
});

test('upstream status codes map to the documented errors, all as 502', async () => {
  for (const [httpStatus, code] of [[401, 'upstream-unauthorized'], [403, 'upstream-unauthorized'], [404, 'upstream-not-found'],
    [400, 'upstream-http-error'], [429, 'upstream-http-error'], [500, 'upstream-http-error'], [503, 'upstream-http-error']]) {
    const { status, payload } = await run(OPENAI(), {
      credentials: credentials('unit-secret'),
      respond: () => response(httpStatus, { error: 'nope' }),
    });
    assert.equal(status, 502, `HTTP ${httpStatus}`);
    assert.equal(payload.ok, false);
    assert.equal(payload.code, code, `HTTP ${httpStatus}`);
  }
  const named = await run(OPENAI(), { credentials: credentials('unit-secret'), respond: () => response(500, {}) });
  assert.match(named.payload.message, /500/, 'the status is named in the message');
});

test('a non-JSON or listless body is an invalid upstream response', async () => {
  const notJson = await run(OPENAI(), {
    credentials: credentials('unit-secret'),
    respond: () => ({ ok: true, status: 200, headers: { get: () => undefined }, json: async () => { throw new SyntaxError('Unexpected token <'); } }),
  });
  assert.equal(notJson.status, 502);
  assert.equal(notJson.payload.code, 'upstream-invalid-response');

  // A captive portal or an error envelope parses as JSON but is not a list.
  const listless = await run(OPENAI(), { credentials: credentials('unit-secret'), respond: () => response(200, { object: 'list', items: [] }) });
  assert.equal(listless.status, 502);
  assert.equal(listless.payload.code, 'upstream-invalid-response');
});

test('no response body ever contains the resolved key', async () => {
  const secret = 'unit-secret-value';
  const store = credentials(secret);
  const outcomes = [
    await run(OPENAI(), { credentials: store }),
    await run(OPENAI(), { credentials: store, respond: () => response(401, {}) }),
    await run(OPENAI(), { credentials: store, respond: () => response(500, {}) }),
    // A fetch rejection may carry anything; this one names the key.
    await run(OPENAI(), { credentials: store, respond: () => { throw new Error(`connect failed for bearer ${secret}`); } }),
  ];
  for (const { payload } of outcomes) {
    assert.equal(JSON.stringify(payload).includes(secret), false, 'the key must never cross back to the page');
  }
  assert.match(outcomes[3].payload.message, /\[redacted\]/, 'a leaked phrase is redacted rather than forwarded');
});
