import test from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import LlmRuntime, { resolveRetryPolicy } from '@deepseek-ai/dsh-llm';
import { apply as applyRetry } from '@deepseek-ai/dsh-llm-retry';
import { createModels, createProvider } from '@earendil-works/pi-ai';
import * as responsesApi from '@earendil-works/pi-ai/api/openai-responses';
import { createLaunchEnvironmentSnapshot } from '@deepseek-ai/dsh-launch-environment';
import { createCustomAdapter } from '../custom.js';
import { createOutboundStreams as adjustedApi } from '../outbound.js';
import { createPiAuthInjection } from '../custom-auth.js';
import { parseModelsText } from '../core.js';
import { createCatalogFromDataset } from '../catalog.js';

const completed = [
  { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'msg', role: 'assistant', content: [] } },
  { type: 'response.output_text.delta', output_index: 0, delta: 'hello' },
  { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'msg', role: 'assistant', content: [{ type: 'output_text', text: 'hello' }] } },
  { type: 'response.completed', response: { id: 'r', status: 'completed', usage: { input_tokens: 100, output_tokens: 20 } } },
].map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
const messages = [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }];
const route = (extra = {}) => ({
  api: 'openai-responses', baseURL: 'https://gateway.invalid/v1',
  models: [{ id: 'fast', contextWindow: 100000, maxTokens: 1000 }], ...extra,
});
const context = (credentials, values = {}) => ({
  get: (name) => name === 'credentials' ? credentials : name === 'launchEnvironment'
    ? createLaunchEnvironmentSnapshot([{ source: 'process', values }]) : undefined,
});

function interceptFetch(t) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.match(String(url), /^https:\/\/[a-z-]+\.invalid\//, 'tests must never leave fixture endpoints');
    requests.push({ url: String(url), body: JSON.parse(init.body), headers: new Headers(init.headers) });
    return new Response(completed, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  return requests;
}

async function consume(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.equal(chunks.at(-1)?.type, 'finish');
  assert.equal(chunks.at(-1)?.reason.kind, 'stop');
  return chunks;
}

async function runtime(t, adapter, providers = ['gateway']) {
  const ctx = new Context();
  const fiber = ctx.plugin(LlmRuntime);
  await fiber.await();
  ctx.llm.registerAdapter(providers, adapter);
  t.after(() => ctx.fiber.dispose());
  return ctx.llm;
}

test('real adapter keeps aliases selectable and sends upstream id and priority through stream()', async (t) => {
  const requests = interceptFetch(t);
  const { adapter, update } = createCustomAdapter(context(undefined, { TEST_KEY: 'fixture' }));
  update({ gateway: route({ apiKeyEnv: 'TEST_KEY' }) }, {
    'gateway/fast': { wireId: 'base', samplingParams: { service_tier: 'priority' } },
  });
  assert.deepEqual((await adapter.listModels('gateway')).map((model) => model.id), ['fast']);
  await consume(adapter.stream({ provider: 'gateway', model: 'fast', messages }));
  assert.equal(requests[0].body.model, 'base');
  assert.equal(requests[0].body.service_tier, 'priority');
  assert.equal(requests[0].headers.get('authorization'), 'Bearer fixture');
  assert.equal(Object.hasOwn(adapter, 'current'), false, 'no private method monkey patch');
});

test('prepared adapter call keeps endpoint, id, headers and adjustments across updates', async (t) => {
  const requests = interceptFetch(t);
  const { adapter, update } = createCustomAdapter(context(undefined, { TEST_KEY: 'fixture' }));
  const providers = { gateway: route({ apiKeyEnv: 'TEST_KEY', headers: { 'x-fixture': 'old' } }) };
  const outbound = { 'gateway/fast': { wireId: 'old', samplingParams: { service_tier: 'priority' } } };
  update(providers, outbound);
  const previous = await adapter.prepareCall('gateway', 'fast');
  providers.gateway.baseURL = 'https://changed.invalid/v1';
  providers.gateway.headers['x-fixture'] = 'new';
  outbound['gateway/fast'].wireId = 'new';
  outbound['gateway/fast'].samplingParams.service_tier = 'flex';
  update(providers, outbound);
  await consume(previous.stream({ provider: 'gateway', model: 'fast', messages }));
  await consume(adapter.stream({ provider: 'gateway', model: 'fast', messages }));
  assert.equal(requests[0].url, 'https://gateway.invalid/v1/responses');
  assert.equal(requests[0].body.model, 'old');
  assert.equal(requests[0].body.service_tier, 'priority');
  assert.equal(requests[0].headers.get('x-fixture'), 'old');
  assert.equal(requests[1].url, 'https://changed.invalid/v1/responses');
  assert.equal(requests[1].body.model, 'new');
  assert.equal(requests[1].body.service_tier, 'flex');
  assert.equal(requests[1].headers.get('x-fixture'), 'new');
});

test('LLM preflight preserves explicit reasoning offers and rejects undeclared effort before I/O', async (t) => {
  const requests = interceptFetch(t);
  const { adapter, update } = createCustomAdapter(context(undefined, { TEST_KEY: 'fixture' }));
  update({ gateway: route({ apiKeyEnv: 'TEST_KEY', reasoning: 'high', models: [{
    id: 'fast', maxTokens: 1200, reasoningEfforts: { off: null, high: 'high' },
  }] }) });
  const llm = await runtime(t, adapter);
  const info = await llm.resolveModelInfo('gateway', 'fast');
  assert.deepEqual(info.reasoning.efforts.map((effort) => effort.id), ['high'],
    'off means "send no reasoning field", so pi-ai has no level to offer for it');
  assert.equal(info.reasoning.defaultEffort, 'high');
  assert.equal(info.defaultMaxTokens, 1200);
  const config = await llm.resolveCallConfig({ provider: 'gateway', model: 'fast' });
  assert.equal(config.reasoningEffort, 'high');
  assert.equal(config.maxTokens, 1200);
  await assert.rejects(llm.resolveCallConfig({ provider: 'gateway', model: 'fast', reasoningEffort: 'low' }),
    { code: 'UNSUPPORTED_REASONING_EFFORT' });
  assert.equal(requests.length, 0);
  await assert.rejects(consume(adapter.stream({ provider: 'gateway', model: 'fast', reasoningEffort: 'off', messages })),
    { code: 'UNSUPPORTED_REASONING_EFFORT' }, 'a level with no wire value is refused rather than sent as "none"');
  assert.equal(requests.length, 0, 'the refusal happens before any request leaves');
});

test('a request that names no effort sends no reasoning field at all', async (t) => {
  const requests = interceptFetch(t);
  const { adapter, update } = createCustomAdapter(context(undefined, { TEST_KEY: 'fixture' }));
  update({ gateway: route({ apiKeyEnv: 'TEST_KEY', models: [{
    id: 'fast', maxTokens: 1200, reasoningEfforts: { off: null, high: 'high' },
  }] }) });
  await consume(adapter.stream({ provider: 'gateway', model: 'fast', messages }));
  assert.equal(Object.hasOwn(requests[0].body, 'reasoning'), false,
    'pi-ai would otherwise fall back to reasoning.effort "none", which gateways reject');
  await consume(adapter.stream({ provider: 'gateway', model: 'fast', reasoningEffort: 'high', messages }));
  assert.deepEqual(requests[1].body.reasoning, { effort: 'high', summary: 'auto' });
});

test('a route that inherits a provider accepting a "none" effort still omits reasoning until asked', async (t) => {
  // models.dev says the vendor takes an effort of "none" (turns reasoning off).
  // Inheriting that as a wire spelling is what turned every no-effort request
  // into `reasoning: {"effort":"none"}` — which the sub2api gateway answered
  // with 400 unsupported_value for gpt-6.1-sol.
  const requests = interceptFetch(t);
  const dataset = { openai: { npm: '@ai-sdk/openai', models: {
    'gpt-6-sol': {
      id: 'gpt-6-sol', name: 'GPT-6 Sol', reasoning: true,
      limit: { context: 100000, output: 1000 }, modalities: { input: ['text'] },
      reasoning_options: [{ type: 'effort', values: ['none', 'low', 'high'] }],
    },
  } } };
  const { config } = parseModelsText(JSON.stringify({
    version: 1,
    providers: { gateway: { baseURL: 'https://gateway.invalid/v1', apiKeyEnv: 'TEST_KEY', models: {
      'gpt-6-sol': { inherit: 'openai/gpt-6-sol' },
      'gpt-6.1-sol': { aliasOf: 'gpt-6-sol' },
    } } },
  }), createCatalogFromDataset(dataset));
  const { adapter, update } = createCustomAdapter(context(undefined, { TEST_KEY: 'fixture' }));
  update(config.providers);
  for (const model of ['gpt-6-sol', 'gpt-6.1-sol']) {
    await consume(adapter.stream({ provider: 'gateway', model, messages }));
  }
  assert.equal(Object.hasOwn(requests[0].body, 'reasoning'), false);
  assert.equal(Object.hasOwn(requests[1].body, 'reasoning'), false);
  assert.equal(requests[0].body.model, 'gpt-6-sol');
  assert.equal(requests[1].body.model, 'gpt-6.1-sol', 'the aliased key must reach the upstream id that rejects "none"');
  await consume(adapter.stream({ provider: 'gateway', model: 'gpt-6.1-sol', reasoningEffort: 'high', messages }));
  assert.equal(requests[2].body.reasoning?.effort, 'high');
});

test('a document that spells the "none" effort out keeps it', async (t) => {
  const requests = interceptFetch(t);
  const { adapter, update } = createCustomAdapter(context(undefined, { TEST_KEY: 'fixture' }));
  update({ gateway: route({ apiKeyEnv: 'TEST_KEY', models: [{
    id: 'fast', maxTokens: 1000, reasoningEfforts: { off: 'none', high: 'high' },
  }] }) });
  await consume(adapter.stream({ provider: 'gateway', model: 'fast', reasoningEffort: 'off', messages }));
  assert.equal(requests[0].body.reasoning?.effort, 'none', 'the document asked for this wire value, so it is sent');
  await consume(adapter.stream({ provider: 'gateway', model: 'fast', messages }));
  assert.equal(requests[1].body.reasoning?.effort, 'none');
});

test('resolved retry policy defaults survive LLM registration and prepared call', async (t) => {
  const { adapter, update } = createCustomAdapter(context());
  update({ gateway: route({ retryPolicy: { mode: 'normal', maxRetries: 2 } }) });
  const llm = await runtime(t, adapter);
  assert.deepEqual(llm.providerRetryPolicy('gateway'), resolveRetryPolicy({ mode: 'normal', maxRetries: 2 }, 'fixture'));
  const call = await llm.prepareCall({ provider: 'gateway', model: 'fast' });
  assert.equal(call.retryPolicy.initialDelayMs, 500);
  assert.equal(call.retryPolicy.maxDelayMs, 10000);
  assert.ok(call.retryPolicy.retryableCodes.includes('TIMEOUT'));
  update({ gateway: route({ retryPolicy: { mode: 'always', backoff: { initialDelayMs: 3 } } }) });
  assert.equal(call.retryPolicy.mode, 'normal', 'prepared call owns its captured policy');
  assert.equal(adapter.providerRetryPolicy('gateway').initialDelayMs, 3);
});

test('real retry executor consumes default normal policy without missing-field exceptions', async () => {
  const { adapter, update } = createCustomAdapter(context());
  update({ gateway: route() });
  const definitions = new Map();
  const events = [];
  let listener;
  let cleanup;
  const ctx = {
    // Cordis 4.1 (dsh 0.2.2) gives every fiber a `uid` and dsh-llm-retry treats a
    // null one as "disposed"; the executor under test reads it before retrying.
    fiber: { uid: 1 },
    sessionProjections: {
      // dsh 0.2.2 made projection registration asynchronous and hands back a
      // handle that owns `stateOf()`. The returned value is a thenable carrying
      // that method, so it satisfies both that contract and the older one, where
      // `register()` returned the handle synchronously.
      register: (definition) => {
        definitions.set(definition.key, definition);
        const stateOf = () => ({});
        const handle = { stateOf };
        // Resolve to a PLAIN object: resolving to `handle` itself would re-enter
        // this thenable and never settle.
        handle.then = (onFulfilled, onRejected) => Promise.resolve({ stateOf }).then(onFulfilled, onRejected);
        return handle;
      },
      stateOf: () => ({}),
    },
    logger: { warn() {} },
    on: (_event, callback) => { listener = callback; return () => {}; },
    effect: (factory) => { cleanup = factory(); },
  };
  applyRetry(ctx, {}, { random: () => 0.5 });
  const abort = new AbortController();
  const result = await listener({
    agent: { session: { append: (type, data) => { events.push({ type, data }); abort.abort(); } } },
    turn: 1, step: 1, provider: 'gateway', failure: { code: 'TIMEOUT', message: 'fixture timeout' },
    retryPolicy: adapter.providerRetryPolicy('gateway'), signal: abort.signal,
  }, async () => undefined);
  assert.equal(result, undefined);
  assert.equal(events[0].type, 'llm/retry');
  assert.equal(events[0].data.delayMs, 500);
  assert.equal(events[0].data.maxRetries, 5);
  assert.equal(definitions.has('llmRetry'), true);
  await cleanup();
});

test('named credential overrides ambient auth, is reread per call and refuses missing keys', async (t) => {
  const requests = interceptFetch(t);
  let key = ' first ';
  const credentials = { resolve: async () => key === undefined ? undefined : { value: key } };
  const { adapter, update } = createCustomAdapter(context(credentials, { OPENAI_API_KEY: 'ambient' }));
  update({ openai: route({ baseURL: 'https://openai.invalid/v1', apiKeyEnv: 'NAMED_KEY' }) });
  await consume(adapter.stream({ provider: 'openai', model: 'fast', messages }));
  key = 'second';
  await consume(adapter.stream({ provider: 'openai', model: 'fast', messages }));
  key = undefined;
  await assert.rejects(consume(adapter.stream({ provider: 'openai', model: 'fast', messages })), { code: 'MISSING_CREDENTIAL' });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].headers.get('authorization'), 'Bearer first');
  assert.equal(requests[1].headers.get('authorization'), 'Bearer second');
});

test('built-in ambient auth sees Harness stored references rather than only process.env', async (t) => {
  const requests = interceptFetch(t);
  const credentials = { readRecord: async () => undefined, resolve: async (ref) => {
    assert.equal(ref, 'OPENAI_API_KEY');
    return { value: 'ambient-store' };
  } };
  const { adapter, update } = createCustomAdapter(context(credentials));
  update({ openai: route({ baseURL: 'https://openai.invalid/v1' }) });
  await consume(adapter.stream({ provider: 'openai', model: 'fast', messages }));
  assert.equal(requests[0].headers.get('authorization'), 'Bearer ambient-store');
});

test('existing built-in OAuth grant reaches real adapter stream without login or refresh', async (t) => {
  const requests = interceptFetch(t);
  const credentials = { readRecord: async (key) => {
    assert.equal(key, 'llm-pi-ai/anthropic');
    return { kind: 'grant', payload: { type: 'oauth', access: 'fixture-oauth', refresh: 'unused', expires: Date.now() + 3600000 } };
  } };
  const { adapter, update } = createCustomAdapter(context(credentials));
  update({ anthropic: route({ baseURL: 'https://anthropic.invalid/v1' }) });
  await consume(adapter.stream({ provider: 'anthropic', model: 'fast', messages }));
  assert.equal(requests[0].headers.get('authorization'), 'Bearer fixture-oauth');
});

test('public provider wrapper prices real pi usage and lets per-request defaults win', async (t) => {
  const requests = interceptFetch(t);
  const models = createModels({});
  const model = { id: 'fast', name: 'Fast', provider: 'gateway', api: 'openai-responses',
    baseUrl: 'https://gateway.invalid/v1', contextWindow: 100000, maxTokens: 1000,
    input: ['text'], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  models.setProvider(createProvider({ id: 'gateway', models: [model],
    auth: { apiKey: { name: 'fixture', resolve: async () => ({ auth: { apiKey: 'fixture' } }) } },
    api: adjustedApi(responsesApi, 'gateway', { 'gateway/fast': {
      wireId: 'base', samplingParams: { service_tier: 'priority' },
      cost: { input: 2, output: 8, cacheRead: 0, cacheWrite: 0 },
    } }),
  }));
  const result = await models.streamSimple(model, { messages }, { samplingParams: { service_tier: 'flex' } }).result();
  assert.equal(result.stopReason, 'stop');
  assert.equal(requests[0].body.model, 'base');
  assert.equal(requests[0].body.service_tier, 'flex');
  assert.ok(Math.abs(result.usage.cost.total - 0.00036) < 1e-12);
  assert.equal(model.cost.input, 0, 'the selectable descriptor stays untouched');
});

test('invalid policies, headers, timers and modelOverrides reject atomically without replacing routes', async () => {
  const { adapter, update } = createCustomAdapter(context());
  update({ gateway: route() });
  for (const extra of [
    { retryPolicy: { mode: 'normal', maxRetries: -1 } },
    { streamIdleTimeoutMs: 0 },
    { requestImagePixelBudget: -1 },
    { modelOverrides: { fast: { maxTokens: 3 } } },
    { apiKeyEnv: 'not-a-ref' },
    { headers: null },
    { headers: [] },
    { headers: 'invalid' },
    { headers: { 'x-fixture': 42 } },
    { headers: { 'x-fixture': {} } },
    { headers: { 'x-fixture': null } },
    { headers: { 'x-fixture': 'broken\nvalue' } },
  ]) {
    assert.throws(() => update({ other: route(extra) }));
    assert.equal((await adapter.listModels('gateway'))[0].id, 'fast');
  }
});

test('auth bridge preserves grant payload JSON, record exclusion and safe unstorable routes', async () => {
  const stored = new Map([['llm-pi-ai/gateway', { kind: 'api-key', key: 'fixture', env: { REGION: 'test' } }]]);
  const credentials = {
    readRecord: async (key) => stored.get(key),
    listRecords: async () => [{ key: 'llm-pi-ai/gateway', kind: 'api-key' }, { key: 'another/route', kind: 'grant' }],
    modifyRecord: async (key, mutate) => { const next = await mutate(stored.get(key)); if (next !== undefined) stored.set(key, next); return stored.get(key); },
    deleteRecord: async (key) => stored.delete(key),
  };
  const auth = createPiAuthInjection(context(credentials));
  assert.deepEqual(await auth.credentials.list(), [{ providerId: 'gateway', type: 'api_key' }]);
  assert.deepEqual(await auth.credentials.read('gateway'), { type: 'api_key', key: 'fixture', env: { REGION: 'test' } });
  await auth.credentials.modify('gateway', async () => ({ type: 'oauth', access: 'fixture', refresh: 'fixture', expires: 99, optional: undefined, values: [undefined] }));
  assert.deepEqual(stored.get('llm-pi-ai/gateway').payload, { type: 'oauth', access: 'fixture', refresh: 'fixture', expires: 99, values: [null] });
  assert.equal(await auth.credentials.read('Gateway.With.Dots'), undefined);
  await assert.rejects(auth.credentials.modify('Gateway.With.Dots', async () => undefined), { code: 'UNSTORABLE_PROVIDER_ID' });
  await auth.credentials.delete('gateway');
  assert.equal(stored.size, 0);
});
