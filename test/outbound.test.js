import test from 'node:test';
import assert from 'node:assert/strict';
import { createModels } from '@earendil-works/pi-ai';
import { createOutboundStreams } from '../outbound.js';
import { compileModelsFile, createCatalog } from '../core.js';

function compiler(models, catalog = createCatalog({})) {
  return compileModelsFile({ providers: { gateway: { api: 'openai-responses', models } } }, catalog);
}

for (const method of ['stream', 'streamSimple']) {
  test(`${method} applies route-local defaults without mutating the caller`, () => {
    const model = { provider: 'gateway', id: 'fast', cost: { input: 0 } };
    const context = {};
    let call;
    const api = { stream: (...args) => { call = args; return 'fixture'; }, streamSimple: (...args) => { call = args; return 'fixture'; } };
    const wrapped = createOutboundStreams(api, 'gateway', { 'gateway/fast': {
      wireId: 'base', cost: { input: 2, output: 3, cacheRead: 0, cacheWrite: 0 },
      samplingParams: { service_tier: 'priority', safety_identifier: 'model' },
    } });
    assert.equal(wrapped[method](model, context, { samplingParams: { service_tier: 'flex' } }), 'fixture');
    assert.equal(call[0].id, 'base');
    assert.equal(call[0].cost.input, 2);
    assert.deepEqual(call[2].samplingParams, { service_tier: 'flex', safety_identifier: 'model' });
    assert.equal(call[1], context);
    assert.equal(model.id, 'fast');
    assert.equal(model.cost.input, 0);
  });
}

test('independent wrappers capture their own table and never modify the shared Models prototype', () => {
  const prototype = Object.getPrototypeOf(createModels({}));
  const original = prototype.streamSimple;
  const api = { stream: (model) => model.id, streamSimple: (model) => model.id };
  const outbound = { 'gateway/fast': { wireId: 'old' } };
  const old = createOutboundStreams(api, 'gateway', outbound);
  outbound['gateway/fast'].wireId = 'new';
  const next = createOutboundStreams(api, 'gateway', outbound);
  assert.equal(old.streamSimple({ provider: 'gateway', id: 'fast' }), 'old');
  assert.equal(next.streamSimple({ provider: 'gateway', id: 'fast' }), 'new');
  assert.equal(old.streamSimple({ provider: 'gateway', id: 'neighbour' }), 'neighbour');
  assert.equal(old.streamSimple({ provider: 'other', id: 'fast' }), 'fast');
  assert.equal(prototype.streamSimple, original);
});

test('without an adjustment the exact model and options identities pass through', () => {
  let captured;
  const stream = (...args) => { captured = args; };
  const wrapped = createOutboundStreams({ stream, streamSimple: stream }, 'gateway', {});
  const model = { id: 'base', provider: 'gateway' };
  const options = {};
  wrapped.streamSimple(model, {}, options);
  assert.equal(captured[0], model);
  assert.equal(captured[2], options);
});

test('upstreamId alone controls the wire identity, not inherit or aliasOf', () => {
  const result = compiler({
    base: {}, mid: { aliasOf: 'base' }, top: { aliasOf: 'mid' },
    'base[fast]': { aliasOf: 'base', upstreamId: 'base', samplingParams: { service_tier: 'priority' } },
    'gpt-6.1-sol': { aliasOf: 'base' },
  });
  assert.deepEqual(result.outbound, { 'gateway/base[fast]': { wireId: 'base', samplingParams: { service_tier: 'priority' } } });
  assert.equal(result.providers.gateway.models.some((entry) => entry.id === 'gpt-6.1-sol'), true);
});

test('an inherited model borrows metadata and cost, never upstream identity', () => {
  const catalog = createCatalog({ vendor: [{ id: 'remote', api: 'openai-responses', contextWindow: 100000, maxTokens: 1000, cost: { input: 5, output: 20 } }] });
  const result = compiler({ local: { inherit: 'vendor/remote' } }, catalog);
  assert.deepEqual(result.outbound['gateway/local'], { cost: { input: 5, output: 20, cacheRead: 0, cacheWrite: 0 } });
  assert.equal(result.providers.gateway.models[0].id, 'local');
});

test('declared costs complete cache rates and stay outside compiled provider models', () => {
  const result = compiler({ base: { cost: { input: 1.25, output: 10 } }, alias: { aliasOf: 'base' } });
  assert.deepEqual(result.outbound['gateway/base'].cost, { input: 1.25, output: 10, cacheRead: 0, cacheWrite: 0 });
  assert.deepEqual(result.outbound['gateway/alias'].cost, result.outbound['gateway/base'].cost);
  assert.equal('cost' in result.providers.gateway.models[0], false);
});

test('declared costs override inherited rates', () => {
  const catalog = createCatalog({ vendor: [{ id: 'remote', api: 'openai-responses', cost: { input: 5, output: 20 } }] });
  const result = compiler({ local: { inherit: 'vendor/remote', cost: { input: 1, output: 2 } } }, catalog);
  assert.deepEqual(result.outbound['gateway/local'].cost, { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 });
});

test('bad upstream IDs are diagnosed and omitted while sibling models survive', () => {
  for (const upstreamId of ['', ' ', 42, null]) {
    const result = compiler({ bad: { upstreamId }, keep: {} });
    assert.ok(result.diagnostics.some((entry) => entry.path === 'providers.gateway.models.bad.upstreamId' && entry.severity === 'error'));
    assert.deepEqual(result.providers.gateway.models.map((entry) => entry.id), ['keep']);
  }
});

test('an identity upstreamId has no outbound effect and reports its redundancy', () => {
  const result = compiler({ base: { upstreamId: 'base' } });
  assert.deepEqual(result.outbound, {});
  assert.ok(result.diagnostics.some((entry) => entry.path === 'providers.gateway.models.base.upstreamId'));
});
