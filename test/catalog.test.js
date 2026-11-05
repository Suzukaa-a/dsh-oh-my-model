/**
 * The catalog adapter: models.dev normalized into the entry shape the compiler
 * consumes.
 *
 * These are mostly unit tests over a small hand-written dataset, because the
 * adapter's job is precisely to turn a schema we do not control into one we do —
 * and the interesting cases are the malformed and the absent, which the real
 * dataset contains plenty of.
 *
 * One test runs the adapter over the real 8133-model dataset when a copy is on
 * disk, since totals over real records catch things a fixture cannot. It skips
 * when there is no copy, so the suite never needs the network.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  createCatalogFromDataset,
  emptyCatalog,
  catalogSummary,
  protocolFromNpm,
} from '../catalog.js';

/**
 * A copy of the live dataset. Its path is in the environment so the tests that
 * walk it can run where a cache exists and skip where it does not — the suite
 * must not require the network.
 */
const REAL_DATASET = process.env.MODEL_SPLIT_TEST_DATASET ?? '/tmp/oc-catalog.json';

/** A dataset in models.dev's shape, including the shapes it really contains. */
const DATASET = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    npm: '@ai-sdk/openai',
    models: {
      'gpt-5': {
        id: 'gpt-5',
        name: 'GPT-5',
        limit: { context: 400000, input: 272000, output: 128000 },
        modalities: { input: ['text', 'image', 'pdf'], output: ['text'] },
        reasoning: true,
        reasoning_options: [{ type: 'effort', values: ['minimal', 'low', 'medium', 'high'] }],
        cost: { input: 1.25, output: 10 },
        tool_call: true,
        release_date: '2025-08-07',
      },
      'txt-model': {
        id: 'txt-model',
        name: 'Text Only',
        // No `limit`, no `modalities`, no `reasoning` — all optional upstream.
      },
    },
  },
  zai: {
    id: 'zai',
    name: 'Z.ai',
    npm: '@ai-sdk/openai-compatible',
    api: 'https://api.z.ai/api/paas/v4',
    models: {
      'glm-5.3': {
        id: 'glm-5.3',
        name: 'GLM-5.3',
        limit: { context: 1000000, output: 131072 },
        modalities: { input: ['text'], output: ['text'] },
        reasoning: true,
        reasoning_options: [{ type: 'effort', values: ['low', 'high', 'max'] }],
      },
    },
  },
  google: {
    id: 'google',
    name: 'Google',
    npm: '@ai-sdk/google',
    models: {
      'gemini-3-pro': { id: 'gemini-3-pro', name: 'Gemini 3 Pro', limit: { context: 1000000, output: 65536 } },
    },
  },
  broken: {
    id: 'broken',
    name: 'Broken',
    npm: '@ai-sdk/openai-compatible',
    models: {
      'no-id': { name: 'Has no id field' },
      'bad-limit': { id: 'bad-limit', limit: { context: -1, output: 'lots' }, modalities: { input: [] } },
      'bad-effort': { id: 'bad-effort', reasoning: true, reasoning_options: [{ type: 'budget', values: [1000] }, null] },
    },
  },
};

test('the protocol comes from the SDK package, and only where it is conclusive', () => {
  assert.equal(protocolFromNpm('@ai-sdk/anthropic'), 'anthropic-messages');
  assert.equal(protocolFromNpm('@ai-sdk/openai'), 'openai-responses');
  assert.equal(protocolFromNpm('@ai-sdk/openai-compatible'), 'openai-completions');
  assert.equal(protocolFromNpm(' @ai-sdk/openai '), 'openai-responses', 'whitespace is tolerated');

  // Anything else says nothing about the wire dialect, and guessing would route
  // a request to the wrong one. `undefined` makes the document state it.
  assert.equal(protocolFromNpm('@ai-sdk/google'), undefined);
  assert.equal(protocolFromNpm('@openrouter/ai-sdk-provider'), undefined);
  assert.equal(protocolFromNpm('@ai-sdk/azure'), undefined);
  assert.equal(protocolFromNpm(undefined), undefined);
  assert.equal(protocolFromNpm(42), undefined);
});

test('a model is normalized into the entry shape the compiler expects', () => {
  const catalog = createCatalogFromDataset(DATASET);
  assert.deepEqual(catalog.getModel('openai', 'gpt-5'), {
    id: 'gpt-5',
    name: 'GPT-5',
    contextWindow: 400000,
    maxTokens: 128000,
    // `pdf` is a real models.dev modality and not one pi-ai can describe, so it
    // is dropped rather than forwarded into a field that would reject it.
    input: ['text', 'image'],
    reasoning: true,
    thinkingLevelMap: { off: null, minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
    // The cache rates are always present: pi-ai multiplies all four while
    // pricing a response, so a missing one yields a NaN total.
    cost: { input: 1.25, output: 10, cacheRead: 0, cacheWrite: 0 },
    api: 'openai-responses',
  });
});

test('models.dev fields the compiler has no place for do not leak through', () => {
  const entry = createCatalogFromDataset(DATASET).getModel('openai', 'gpt-5');
  for (const foreign of ['tool_call', 'release_date', 'limit', 'modalities', 'reasoning_options', 'attachment', 'knowledge']) {
    assert.equal(foreign in entry, false, `${foreign} must not appear in a catalog entry`);
  }
});

test('cost is carried, in pi-ai\'s spelling', () => {
  // models.dev prices per million with snake_case keys; pi-ai reads camelCase
  // ones. Both are per-million, so only the names change.
  const entry = createCatalogFromDataset(DATASET).getModel('openai', 'gpt-5');
  assert.deepEqual(entry.cost, { input: 1.25, output: 10, cacheRead: 0, cacheWrite: 0 });
});

test('a cost record without both rates is reported as absent, not as free', () => {
  // Absent, because zero would claim the model is free — a different statement.
  const catalog = createCatalogFromDataset({
    p: {
      models: {
        half: { id: 'half', cost: { input: 1 } },
        none: { id: 'none', cost: { cache_read: 0.1 } },
        bad: { id: 'bad', cost: { input: 'free', output: 2 } },
      },
    },
  });
  for (const id of ['half', 'none', 'bad']) {
    assert.equal('cost' in catalog.getModel('p', id), false, `${id} must carry no cost`);
  }
});

test('an entry with neither limits nor modalities still compiles to something usable', () => {
  const entry = createCatalogFromDataset(DATASET).getModel('openai', 'txt-model');
  assert.equal(entry.name, 'Text Only');
  assert.equal(entry.contextWindow, undefined, 'no limit means no claim, not zero');
  assert.equal(entry.maxTokens, undefined);
  assert.deepEqual(entry.input, ['text'], 'a model accepting nothing pi-ai can name is a text model');
  assert.equal(entry.reasoning, undefined);
  assert.equal(entry.thinkingLevelMap, undefined);
});

test('unusable values are dropped rather than copied', () => {
  const catalog = createCatalogFromDataset(DATASET);
  const bad = catalog.getModel('broken', 'bad-limit');
  assert.equal(bad.contextWindow, undefined, 'a negative limit is not a limit');
  assert.equal(bad.maxTokens, undefined, 'a string is not a token count');
  assert.deepEqual(bad.input, ['text'], 'an empty modality list falls back to text');

  const noId = catalog.getModel('broken', 'no-id');
  assert.equal(noId.id, 'no-id', 'the map key supplies the id when the record omits it');

  const noEffort = catalog.getModel('broken', 'bad-effort');
  assert.equal(noEffort.reasoning, true, 'the model is a reasoning model');
  assert.equal(noEffort.thinkingLevelMap, undefined, 'but with no usable effort value there is no map');
});

test('effort levels map to themselves and off sends nothing', () => {
  const entry = createCatalogFromDataset(DATASET).getModel('zai', 'glm-5.3');
  assert.deepEqual(entry.thinkingLevelMap, { off: null, low: 'low', high: 'high', max: 'max' });
});

test('a provider that takes a "none" effort is described with no wire spelling for off', () => {
  // pi-ai sends `thinkingLevelMap.off ?? "none"` on every request that names no
  // effort at all, so inheriting a "none" spelling turns "no preference" into a
  // value gateways reject. off stays null: send no reasoning field.
  const catalog = createCatalogFromDataset({
    gateway: { id: 'gateway', npm: '@ai-sdk/openai', models: {
      sol: { id: 'sol', reasoning: true, reasoning_options: [{ type: 'effort', values: ['none', 'low', 'high'] }] },
      offonly: { id: 'offonly', reasoning: true, reasoning_options: [{ type: 'effort', values: ['none'] }] },
    } },
  });
  assert.deepEqual(catalog.getModel('gateway', 'sol').thinkingLevelMap,
    { off: null, low: 'low', high: 'high' });
  assert.equal(catalog.getModel('gateway', 'offonly').thinkingLevelMap, undefined,
    'a model with nothing beyond off is a non-reasoning model');
});

test('the provider protocol is exposed for the editor and the compiler', () => {
  const catalog = createCatalogFromDataset(DATASET);
  assert.equal(catalog.protocolFor('openai'), 'openai-responses');
  assert.equal(catalog.protocolFor('zai'), 'openai-completions');
  assert.equal(catalog.protocolFor('google'), undefined, 'no mapping, so nothing is claimed');
  assert.equal(catalog.protocolFor('nonexistent'), undefined);
});

test('the catalog reports what it holds', () => {
  const catalog = createCatalogFromDataset(DATASET);
  assert.equal(catalog.hasProvider('openai'), true);
  assert.equal(catalog.hasProvider('not-a-provider'), false);
  assert.equal(catalog.getModel('not-a-provider', 'x'), undefined, 'an unknown provider has no models');
  assert.equal(catalog.getModel('openai', 'not-a-model'), undefined);
  assert.equal(catalog.modelCount('openai'), 2);
  assert.equal(catalog.modelCount('not-a-provider'), 0);
  assert.equal(catalog.providerCount(), 4);
  assert.deepEqual(catalog.modelIds('openai'), ['gpt-5', 'txt-model'], 'declaration order is preserved');
  assert.deepEqual(catalog.modelIds('not-a-provider'), []);
});

test('an empty catalog resolves nothing and breaks nothing', () => {
  const catalog = emptyCatalog();
  assert.equal(catalog.hasProvider('openai'), false);
  assert.equal(catalog.getModel('openai', 'gpt-5'), undefined);
  assert.deepEqual(catalog.providerIds(), []);
  assert.equal(catalog.protocolFor('openai'), undefined);
  assert.deepEqual(catalogSummary(catalog), []);
});

test('a malformed dataset degrades to an empty catalog instead of throwing', () => {
  // This runs on whatever the network returned, so it must not be able to take
  // the plugin down.
  for (const value of [null, [], 'not a dataset', 42, { openai: null }, { openai: { models: null } }]) {
    const catalog = createCatalogFromDataset(value);
    assert.equal(catalog.providerCount() >= 0, true);
    assert.equal(catalog.getModel('openai', 'gpt-5'), undefined);
  }
});

test('the summary carries what the picker and the editor need, and no more', () => {
  const summary = catalogSummary(createCatalogFromDataset(DATASET));
  const openai = summary.find((provider) => provider.id === 'openai');
  assert.deepEqual(openai.models[0], {
    id: 'gpt-5',
    name: 'GPT-5',
    api: 'openai-responses',
    contextWindow: 400000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoning: true,
    // Carried because the editor resolves a draft's `inherit` in the browser: the
    // picker shows labels, but the placeholder for a moved `inherit` needs the
    // levels that entry derives.
    reasoningEfforts: { off: null, minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' },
  });
  // The catalog's own field name does not leak; the summary speaks the compiler's
  // vocabulary so one shape serves both.
  assert.equal('thinkingLevelMap' in openai.models[0], false);
  assert.equal('cost' in openai.models[0], false, 'cost is per-route, not per-picker entry');
});

test('a non-reasoning model carries no level table in the summary', () => {
  const summary = catalogSummary(createCatalogFromDataset(DATASET));
  const text = summary.find((provider) => provider.id === 'openai').models[1];
  assert.equal(text.reasoningEfforts, null);
  assert.equal(text.reasoning, false);
});

test('a provider whose models are missing is summarized as empty, not absent', () => {
  const summary = catalogSummary(createCatalogFromDataset({ p: { id: 'p', models: {} } }));
  assert.deepEqual(summary, [{ id: 'p', models: [] }]);
});

test('the shipped example document compiles cleanly against the real dataset', { skip: !existsSync(REAL_DATASET) ? `no dataset at ${REAL_DATASET}` : false }, async () => {
  // The README calls it a working example, so it has to be one: a provider that
  // declares neither a derivable protocol nor an explicit one compiles to a
  // diagnostic, and an example that produces an error teaches the wrong thing.
  const { compileModelsFile } = await import('../core.js');
  const dataset = JSON.parse(readFileSync(REAL_DATASET, 'utf8'));
  const example = JSON.parse(readFileSync(new URL('../models.example.json', import.meta.url), 'utf8'));

  const { providers, diagnostics } = compileModelsFile(example, createCatalogFromDataset(dataset));
  assert.deepEqual(diagnostics, [], 'the example must compile without a single diagnostic');
  assert.deepEqual(
    Object.keys(providers).sort(),
    ['anthropic', 'claude-gateway', 'gateway', 'openrouter'],
    'and every provider it declares must survive',
  );
});

//#region against the real dataset
test('the adapter is total over the real 8133-model dataset', { skip: !existsSync(REAL_DATASET) ? `no dataset at ${REAL_DATASET}` : false }, () => {
  const dataset = JSON.parse(readFileSync(REAL_DATASET, 'utf8'));
  const catalog = createCatalogFromDataset(dataset);
  assert.ok(catalog.providerCount() > 200, 'the real dataset has hundreds of providers');

  let models = 0;
  let withProtocol = 0;
  for (const providerId of catalog.providerIds()) {
    for (const modelId of catalog.modelIds(providerId)) {
      const entry = catalog.getModel(providerId, modelId);
      assert.ok(entry !== undefined, `${providerId}/${modelId} must adapt`);
      // The compiler rejects these outright, so the adapter must never emit them.
      assert.equal(typeof entry.id, 'string');
      assert.ok(entry.id.length > 0, `${providerId}/${modelId} needs a non-empty id`);
      if (entry.contextWindow !== undefined) assert.ok(Number.isInteger(entry.contextWindow) && entry.contextWindow > 0);
      if (entry.maxTokens !== undefined) assert.ok(Number.isInteger(entry.maxTokens) && entry.maxTokens > 0);
      assert.ok(Array.isArray(entry.input) && entry.input.length > 0, `${providerId}/${modelId} needs at least one modality`);
      for (const modality of entry.input) assert.ok(['text', 'image'].includes(modality));
      if (entry.name !== undefined) assert.ok(typeof entry.name === 'string' && entry.name.length > 0);
      models += 1;
    }
    if (catalog.protocolFor(providerId) !== undefined) withProtocol += 1;
  }
  assert.ok(models > 8000, `expected thousands of models, adapted ${models}`);

  // A protocol is derived for most providers but deliberately not all of them:
  // the ones whose SDK package is not a dialect must be told, not guessed.
  assert.ok(withProtocol > catalog.providerCount() * 0.7, `derived a protocol for ${withProtocol} providers`);
  assert.ok(withProtocol < catalog.providerCount(), 'and some genuinely cannot be derived');
});
//#endregion
