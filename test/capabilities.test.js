/**
 * `inheritCompat`: reading a model's mid-conversation capabilities from pi-ai's
 * own catalog, and overriding them from the document.
 *
 * The capability under test is the one pi-ai 1.x added and dsh 0.2.1-rc.1
 * surfaced: a route whose `compat` declares `supportsMidConvoSystemMessages`
 * makes `resolveModel()` report `systemPromptUpdate: 'in-history'`, and the
 * tool-update flags add a `toolUpdate` mode. models.dev records none of it, so
 * before this the only way to reach the feature was to hand-write the flags —
 * and the only way to hand-write them correctly was to already know pi-ai's
 * private vocabulary.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileModelsFile, createCatalog } from '../core.js';
import { createCapabilityCatalog, emptyCapabilityCatalog, TRANSCRIPT_CAPABILITY_FIELDS } from '../capabilities.js';

/** The models.dev-shaped metadata catalog: it knows the model, not its dialect switches. */
const CATALOG = createCatalog({
  anthropic: [
    { id: 'claude-fable-5', name: 'Claude Fable 5', api: 'anthropic-messages', contextWindow: 1000000, maxTokens: 128000, input: ['text', 'image'] },
  ],
  openai: [
    { id: 'gpt-6-sol', name: 'GPT-6 Sol', api: 'openai-responses', contextWindow: 400000, maxTokens: 128000, input: ['text', 'image'] },
  ],
});

/** A stand-in for pi-ai's `builtinProviders({})` with the two models above. */
function builtinProviders() {
  return [
    {
      id: 'anthropic',
      getModels: () => [{
        id: 'claude-fable-5',
        api: 'anthropic-messages',
        compat: {
          supportsMidConvoSystemMessages: true,
          supportsMidConvoToolChanges: true,
          // Request-shaping switches that must NOT travel to a gateway route.
          forceAdaptiveThinking: true,
          supportsStrictTools: true,
        },
      }],
    },
    {
      id: 'openai',
      getModels: () => [{
        id: 'gpt-6-sol',
        api: 'openai-responses',
        compat: { supportsMidConvoSystemMessages: true, supportsAdditionalTools: true, supportsStrictMode: true },
      }],
    },
    // A provider whose model declares no capabilities at all.
    { id: 'plain', getModels: () => [{ id: 'plain-1', api: 'openai-completions' }] },
  ];
}

const CAPABILITIES = createCapabilityCatalog(builtinProviders);

/** One gateway route on the anthropic dialect. */
function gateway(models, extra = {}) {
  return {
    version: 1,
    providers: {
      sub2api: { api: 'anthropic-messages', baseURL: 'https://gateway.example/v1', apiKeyEnv: 'K', models, ...extra },
    },
  };
}

const compiled = (document, capabilities = CAPABILITIES) => compileModelsFile(document, CATALOG, capabilities);
const compatOf = (result) => result.providers.sub2api.models[0].compat;

test('a route with no inherit at all keeps no capabilities', () => {
  const result = compiled(gateway({ 'claude-fable-5': { contextWindow: 1000000, maxTokens: 128000 } }));
  assert.equal(compatOf(result), undefined);
});

test('capabilities are inherited automatically from the inherit reference', () => {
  // The document already stated the identity; no second field should be needed.
  const result = compiled(gateway({
    'claude-fable-5': { inherit: 'anthropic/claude-fable-5' },
  }));
  assert.deepEqual(compatOf(result), {
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolChanges: true,
  });
});

test('inheritCompat: false opts one entry out of the automatic inheritance', () => {
  const result = compiled(gateway({
    'claude-fable-5': { inherit: 'anthropic/claude-fable-5', inheritCompat: false },
  }));
  assert.equal(compatOf(result), undefined);
  // Opting out is a decision, not a problem: it must not warn.
  assert.equal(result.diagnostics.length, 0);
});

test('the profile switch turns the automatic part off document-wide', () => {
  const off = createCapabilityCatalog(builtinProviders, { automatic: false });
  const auto = compiled(gateway({ 'claude-fable-5': { inherit: 'anthropic/claude-fable-5' } }), off);
  assert.equal(compatOf(auto), undefined);
  // ... while an explicit reference still resolves.
  const explicit = compiled(gateway({
    'claude-fable-5': { inherit: 'anthropic/claude-fable-5', inheritCompat: 'anthropic/claude-fable-5' },
  }), off);
  assert.equal(compatOf(explicit).supportsMidConvoSystemMessages, true);
});

test('the switch defaults to on', () => {
  assert.equal(createCapabilityCatalog(builtinProviders).automatic, true);
  assert.equal(createCapabilityCatalog(builtinProviders, { automatic: false }).automatic, false);
});

test('inheritance copies only the transcript switches, never the request-shaping ones', () => {
  const result = compiled(gateway({
    'claude-fable-5': { inherit: 'anthropic/claude-fable-5' },
  }));
  assert.deepEqual(compatOf(result), {
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolChanges: true,
  });
  // `forceAdaptiveThinking`/`supportsStrictTools` belong to the vendor endpoint.
  assert.equal(compatOf(result).forceAdaptiveThinking, undefined);
  assert.equal(compatOf(result).supportsStrictTools, undefined);
});

test('an explicit compat overrides one inherited flag and keeps the rest', () => {
  const result = compiled(gateway({
    'claude-fable-5': {
      inherit: 'anthropic/claude-fable-5',
      // A gateway that does NOT accept a mid-conversation tool change, while
      // still accepting a system-prompt update.
      compat: { supportsMidConvoToolChanges: false },
    },
  }));
  assert.deepEqual(compatOf(result), {
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolChanges: false,
  });
});

test('a declared compat adds a switch pi-ai does not record for that model', () => {
  const result = compiled(gateway({
    'claude-fable-5': {
      inherit: 'anthropic/claude-fable-5',
      compat: { supportsMidConvoEffort: true },
    },
  }));
  assert.equal(compatOf(result).supportsMidConvoEffort, true);
  assert.equal(compatOf(result).supportsMidConvoSystemMessages, true);
});

test('a dialect mismatch copies nothing and says why', () => {
  // The route speaks OpenAI's dialect but names an Anthropic model: the flags
  // describe what anthropic-messages does with a mid-conversation message.
  const result = compileModelsFile({
    version: 1,
    providers: {
      sub2api: {
        api: 'openai-responses', baseURL: 'https://gateway.example/v1', apiKeyEnv: 'K',
        models: { 'claude-fable-5': { contextWindow: 1000000, maxTokens: 128000, inheritCompat: 'anthropic/claude-fable-5' } },
      },
    },
  }, CATALOG, CAPABILITIES);
  assert.equal(result.providers.sub2api.models[0].compat, undefined);
  const warning = result.diagnostics.find((entry) => entry.path.endsWith('.inheritCompat'));
  assert.match(warning.message, /speaks anthropic-messages but this route speaks openai-responses/);
  assert.match(warning.message, /were not copied/);
});

test('an unknown source model is a per-entry warning, not a rejected document', () => {
  const result = compiled(gateway({
    'claude-fable-5': { contextWindow: 1000000, maxTokens: 128000, inheritCompat: 'anthropic/no-such-model' },
  }));
  assert.equal(compatOf(result), undefined);
  assert.ok(result.diagnostics.some((entry) => entry.path.endsWith('.inheritCompat') && /declares no mid-conversation capabilities/.test(entry.message)));
});

test('inheritCompat: true resolves through the entry\'s own inherit reference', () => {
  const result = compiled(gateway({
    'claude-fable-5': { inherit: 'anthropic/claude-fable-5', inheritCompat: true },
  }));
  assert.deepEqual(compatOf(result), {
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolChanges: true,
  });
});

test('inheritCompat: true without an inherit reference explains the requirement', () => {
  const result = compiled(gateway({
    'claude-fable-5': { contextWindow: 1000000, maxTokens: 128000, inheritCompat: true },
  }));
  assert.equal(compatOf(result), undefined);
  assert.ok(result.diagnostics.some((entry) => /names no `inherit`/.test(entry.message)));
});

test('a bare true inherits for the upstreamId, not the document key', () => {
  const result = compiled(gateway({
    'claude[fast]': { inherit: 'anthropic/claude-fable-5', upstreamId: 'claude-fable-5', inherit: 'anthropic/claude-fable-5', inheritCompat: true },
  }));
  assert.equal(compatOf(result).supportsMidConvoSystemMessages, true);
});

test('an alias inherits the capability block its target resolved', () => {
  const result = compiled(gateway({
    'claude-fable-5': { inherit: 'anthropic/claude-fable-5' },
    'claude-fable-5-fast': { aliasOf: 'claude-fable-5', maxTokens: 8192 },
  }));
  assert.deepEqual(result.providers.sub2api.models[1].compat, {
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolChanges: true,
  });
});

test('inheritCompat: false is accepted and copies nothing', () => {
  const result = compiled(gateway({
    'claude-fable-5': { contextWindow: 1000000, maxTokens: 128000, inheritCompat: false },
  }));
  assert.equal(compatOf(result), undefined);
  assert.equal(result.diagnostics.length, 0);
});

test('without a capability catalog the entry still compiles and warns', () => {
  const result = compiled(
    gateway({ 'claude-fable-5': { contextWindow: 1000000, maxTokens: 128000, inheritCompat: 'anthropic/claude-fable-5' } }),
    emptyCapabilityCatalog(),
  );
  assert.equal(compatOf(result), undefined);
  assert.ok(result.diagnostics.some((entry) => /declares no mid-conversation capabilities/.test(entry.message)));
});

test('the field list is exactly the transcript switches pi-ai keys its update modes off', () => {
  assert.deepEqual([...TRANSCRIPT_CAPABILITY_FIELDS], [
    'supportsMidConvoSystemMessages',
    'supportsMidConvoToolChanges',
    'supportsMidConvoToolAdditions',
    'supportsAdditionalTools',
    'supportsToolSearch',
  ]);
});

test('an openai-responses route inherits the addition-only tool mode', () => {
  const result = compileModelsFile({
    version: 1,
    providers: {
      sub2api: {
        api: 'openai-responses', baseURL: 'https://gateway.example/v1', apiKeyEnv: 'K',
        models: { 'gpt-6-sol': { inherit: 'openai/gpt-6-sol' } },
      },
    },
  }, CATALOG, CAPABILITIES);
  assert.deepEqual(result.providers.sub2api.models[0].compat, {
    supportsMidConvoSystemMessages: true,
    supportsAdditionalTools: true,
  });
});
