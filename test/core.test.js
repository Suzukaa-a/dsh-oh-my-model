import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ModelSplitError,
  compileModelsFile,
  createCatalog,
  deepEqualJson,
  normalizeModelsFile,
  parseModelsText,
} from '../core.js';

/** A miniature stand-in for the installed pi-ai table. */
const CATALOG = createCatalog({
  openai: [
    {
      id: 'gpt-5',
      name: 'GPT-5',
      api: 'openai-responses',
      contextWindow: 400000,
      maxTokens: 128000,
      input: ['text', 'image'],
      reasoning: true,
      thinkingLevelMap: { off: null, low: 'low', medium: 'medium', high: 'high', xhigh: null },
      compat: { supportsStrictMode: true },
    },
  ],
  anthropic: [
    {
      id: 'claude-sonnet-4-5',
      name: 'Claude Sonnet 4.5',
      api: 'anthropic-messages',
      contextWindow: 200000,
      maxTokens: 64000,
      input: ['text', 'image'],
      reasoning: true,
      thinkingLevelMap: { off: null, low: 'low', high: 'high' },
    },
  ],
});

const errors = (diagnostics) => diagnostics.filter((entry) => entry.severity === 'error');

test('inherits installed catalog metadata into a custom route', () => {
  const { providers, diagnostics } = compileModelsFile({
    providers: {
      gateway: {
        baseURL: 'https://gateway.example/v1',
        models: { 'gpt-5': { inherit: 'openai/gpt-5' } },
      },
    },
  }, CATALOG);

  assert.deepEqual(errors(diagnostics), []);
  assert.equal(providers.gateway.api, 'openai-responses');
  assert.equal(providers.gateway.baseURL, 'https://gateway.example/v1');
  const [model] = providers.gateway.models;
  assert.deepEqual(model, {
    id: 'gpt-5',
    name: 'GPT-5',
    contextWindow: 400000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high' },
  });
});

test('catalog compat is never inherited, but an explicit compat is emitted', () => {
  // The installed entry carries compat; the route must not restate it, because
  // the plugin refuses vendor-specific switches on a route config.
  const inherited = compileModelsFile({
    providers: { gateway: { baseURL: 'https://gateway.example/v1', models: { 'gpt-5': { inherit: 'openai/gpt-5' } } } },
  }, CATALOG);
  assert.equal(inherited.providers.gateway.models[0].compat, undefined);

  const declared = compileModelsFile({
    providers: {
      gateway: {
        baseURL: 'https://gateway.example/v1',
        models: { 'gpt-5': { inherit: 'openai/gpt-5', compat: { supportsDeveloperRole: false } } },
      },
    },
  }, CATALOG);
  assert.deepEqual(declared.providers.gateway.models[0].compat, { supportsDeveloperRole: false });
});

test('a model field the route profile cannot carry is warned about, not copied', () => {
  // `reasoning` is a provider-level field in pi-ai, so a model-level one is
  // meaningless here; saying so beats dropping it in silence.
  const { providers, diagnostics } = compileModelsFile({
    providers: { gateway: { api: 'openai-responses', baseURL: 'https://x/v1', models: { 'gpt-5': { reasoning: true } } } },
  }, CATALOG);
  assert.deepEqual(providers.gateway.models, [{ id: 'gpt-5' }]);
  assert.deepEqual(diagnostics.map((entry) => [entry.severity, entry.path]), [
    ['warning', 'providers.gateway.models.gpt-5.reasoning'],
  ]);
});

test('a declared cost is resolved but kept out of the compiled profile', () => {
  // The route profile has no `cost` key and the adapter sets cost from its own
  // catalog, so a compiled cost would be a field nothing reads. It travels in
  // the request-time table instead.
  const { providers, outbound, diagnostics } = compileModelsFile({
    providers: {
      gateway: {
        api: 'openai-responses',
        baseURL: 'https://x/v1',
        models: { 'gpt-5': { cost: { input: 1.25, output: 10 } } },
      },
    },
  }, CATALOG);
  assert.deepEqual(providers.gateway.models, [{ id: 'gpt-5' }]);
  // All four rates: pi-ai multiplies every one while pricing a response, so an
  // omitted cache rate would yield a NaN total rather than a free one.
  assert.deepEqual(outbound['gateway/gpt-5'], { cost: { input: 1.25, output: 10, cacheRead: 0, cacheWrite: 0 } });
  assert.deepEqual(diagnostics, []);
});

test('an unusable cost is reported and drops only its own model', () => {
  const compile = (cost) => compileModelsFile({
    providers: { gateway: { api: 'openai-responses', models: { bad: { cost }, good: {} } } },
  }, CATALOG);

  for (const [cost, expected] of [
    [{ input: 1 }, /both "input" and "output"/],
    [{ input: -1, output: 2 }, /not negative/],
    [{ input: 'cheap', output: 2 }, /finite number/],
    ['free', /must be an object/],
  ]) {
    const { providers, diagnostics } = compile(cost);
    const reported = diagnostics.find((entry) => entry.path.startsWith('providers.gateway.models.bad.cost'));
    assert.ok(reported, `${JSON.stringify(cost)} must be reported`);
    assert.equal(reported.severity, 'error');
    assert.match(reported.message, expected);
    assert.deepEqual(providers.gateway.models, [{ id: 'good' }], 'its sibling survives');
  }
});

test('entry overrides beat inherited metadata without touching the source', () => {
  const source = {
    providers: {
      gateway: {
        baseURL: 'https://gateway.example/v1',
        models: { 'gpt-5': { inherit: 'openai/gpt-5', name: 'House GPT', maxTokens: 4096, input: ['text'] } },
      },
    },
  };
  const frozen = JSON.stringify(source);
  const { providers } = compileModelsFile(source, CATALOG);
  const [model] = providers.gateway.models;
  assert.equal(model.name, 'House GPT');
  assert.equal(model.maxTokens, 4096);
  assert.deepEqual(model.input, ['text']);
  assert.equal(model.contextWindow, 400000);
  assert.equal(JSON.stringify(source), frozen, 'the compiler must not mutate its input');
});

test('aliases compose overrides over a sibling entry', () => {
  const { providers, diagnostics } = compileModelsFile({
    providers: {
      gateway: {
        baseURL: 'https://gateway.example/v1',
        models: {
          base: { inherit: 'openai/gpt-5', name: 'Base' },
          fast: { aliasOf: 'base', name: 'Fast', maxTokens: 4096 },
          faster: { aliasOf: 'fast', name: 'Faster' },
        },
      },
    },
  }, CATALOG);

  assert.deepEqual(errors(diagnostics), []);
  assert.deepEqual(providers.gateway.models.map((model) => model.name), ['Base', 'Fast', 'Faster']);
  assert.equal(providers.gateway.models[0].maxTokens, 128000);
  assert.equal(providers.gateway.models[1].maxTokens, 4096);
  assert.equal(providers.gateway.models[2].maxTokens, 4096, 'chained aliases compose');
});

test('a model key is the upstream model id and stays in declaration order', () => {
  const { providers } = compileModelsFile({
    providers: {
      openai: {
        models: {
          'gpt-5': {},
          'gpt-5-mini': { name: 'Mini', contextWindow: 128000, maxTokens: 8192 },
        },
      },
    },
  }, CATALOG);
  assert.deepEqual(providers.openai.models.map((model) => model.id), ['gpt-5', 'gpt-5-mini']);
});

test('disabled entries disappear and a fully disabled provider is omitted with a warning', () => {
  const { providers, diagnostics } = compileModelsFile({
    providers: {
      openai: {
        models: {
          'gpt-5': {},
          hidden: { inherit: 'openai/gpt-5', disabled: true },
        },
      },
      retired: { disabled: true, models: { 'gpt-5': {} } },
      empty: { api: 'openai-responses', models: { 'gpt-5': { disabled: true } } },
    },
  }, CATALOG);

  assert.deepEqual(Object.keys(providers), ['openai']);
  assert.deepEqual(providers.openai.models.map((model) => model.id), ['gpt-5']);
  assert.deepEqual(diagnostics, [{
    severity: 'warning',
    path: 'providers.empty.models',
    message: 'no enabled model, so this provider is omitted',
  }]);
});

test('a broken entry becomes a diagnostic and leaves its siblings intact', () => {
  const { providers, diagnostics } = compileModelsFile({
    providers: {
      gateway: {
        baseURL: 'https://gateway.example/v1',
        models: {
          good: { inherit: 'openai/gpt-5' },
          missing: { inherit: 'openai/not-real' },
          ghost: { inherit: 'nope/gpt-5' },
          brokenType: { inherit: 'openai/gpt-5', maxTokens: -1 },
        },
      },
    },
  }, CATALOG);

  assert.deepEqual(providers.gateway.models.map((model) => model.id), ['good']);
  assert.deepEqual(errors(diagnostics).map((entry) => entry.path), [
    'providers.gateway.models.missing.inherit',
    'providers.gateway.models.ghost.inherit',
    'providers.gateway.models.brokenType.maxTokens',
  ]);
  assert.match(errors(diagnostics)[0].message, /the catalog has no model "openai\/not-real"/);
});

test('alias cycles are reported once and drop only the participating entries', () => {
  const { diagnostics } = compileModelsFile({
    providers: {
      x: { api: 'openai-responses', models: { a: { aliasOf: 'b' }, b: { aliasOf: 'a' }, c: { aliasOf: 'c' } } },
    },
  }, CATALOG);
  const messages = errors(diagnostics).map((entry) => `${entry.path} ${entry.message}`);
  assert.equal(messages.length, 3);
  assert.ok(messages.some((message) => /a\.aliasOf.*alias cycle through "a"/.test(message)));
  assert.ok(messages.some((message) => /b\.aliasOf.*alias cycle through "b"/.test(message)));
  assert.ok(messages.some((message) => /c\.aliasOf.*must not refer to itself/.test(message)));
});

test('a custom provider must declare a protocol it cannot infer', () => {
  const noApi = compileModelsFile({
    providers: { gateway: { baseURL: 'https://gateway.example/v1', models: { x: { name: 'X' } } } },
  }, CATALOG);
  assert.deepEqual(Object.keys(noApi.providers), []);
  assert.match(errors(noApi.diagnostics)[0].message, /no wire protocol for "gateway"/);
  assert.match(errors(noApi.diagnostics)[0].message, /set "api" on the provider/, 'the message must say what to do');

  const mixed = compileModelsFile({
    providers: {
      gateway: {
        baseURL: 'https://gateway.example/v1',
        models: { a: { inherit: 'openai/gpt-5' }, b: { inherit: 'anthropic/claude-sonnet-4-5' } },
      },
    },
  }, CATALOG);
  assert.deepEqual(Object.keys(mixed.providers), []);
  assert.match(errors(mixed.diagnostics)[0].message, /different protocols \(anthropic-messages, openai-responses\)/);

  const declared = compileModelsFile({
    providers: {
      gateway: {
        api: 'openai-responses',
        baseURL: 'https://gateway.example/v1',
        models: { a: { inherit: 'openai/gpt-5' }, b: { inherit: 'anthropic/claude-sonnet-4-5' } },
      },
    },
  }, CATALOG);
  assert.deepEqual(Object.keys(declared.providers), ['gateway']);
});

test('a catalog provider gets its protocol without the document stating it', () => {
  // The compiled route states what it resolved, so it does not depend on the
  // adapter's own table — which now describes a different catalog.
  const { providers, apiSources } = compileModelsFile({ providers: { anthropic: { models: { 'claude-sonnet-4-5': {} } } } }, CATALOG);
  assert.equal(providers.anthropic.api, 'anthropic-messages');
  assert.deepEqual(providers.anthropic.models, [{ id: 'claude-sonnet-4-5' }]);
  assert.deepEqual(apiSources.anthropic, { source: 'derived', api: 'anthropic-messages' });
});

test('a protocol arriving only through inherit is reported as inherited', () => {
  const { providers, apiSources } = compileModelsFile({
    providers: { gateway: { baseURL: 'https://x/v1', models: { a: { inherit: 'anthropic/claude-sonnet-4-5' } } } },
  }, CATALOG);
  assert.equal(providers.gateway.api, 'anthropic-messages');
  assert.deepEqual(apiSources.gateway, { source: 'inherited', api: 'anthropic-messages' });
});

test('a route that can derive nothing reports it as missing', () => {
  const { apiSources } = compileModelsFile({
    providers: { gateway: { api: 'openai-responses', models: { a: {} } } },
  }, CATALOG);
  assert.deepEqual(apiSources.gateway, { source: 'missing', api: null });
});

test('a declared protocol outranks anything the catalog would derive', () => {
  // A gateway that resells OpenAI models over the Responses API while the SDK
  // package suggests chat-completions is exactly the case that matters.
  const { providers, apiSources } = compileModelsFile({
    providers: { anthropic: { api: 'openai-completions', models: { 'claude-sonnet-4-5': {} } } },
  }, CATALOG);
  assert.equal(providers.anthropic.api, 'openai-completions', 'the document wins');
  assert.deepEqual(apiSources.anthropic, { source: 'derived', api: 'anthropic-messages' }, 'and the fallback is still reported');
});

test('reasoningEfforts inherit only the levels the catalog spells out', () => {
  const { providers } = compileModelsFile({
    providers: { gateway: { baseURL: 'https://x/v1', models: { c: { inherit: 'anthropic/claude-sonnet-4-5' } } } },
  }, CATALOG);
  assert.deepEqual(providers.gateway.models[0].reasoningEfforts, { off: null, low: 'low', high: 'high' });
});

test('a snake_case reasoning_effort names the pi-ai spelling instead of doing nothing', () => {
  const { diagnostics } = compileModelsFile({
    providers: {
      gateway: { apiKeyEnv: 'GATEWAY_KEY', reasoning_effort: 'high', models: { 'gpt-5': { inherit: 'openai/gpt-5' } } },
    },
  }, CATALOG);
  const warning = diagnostics.find((entry) => entry.path === 'providers.gateway.reasoning_effort');
  assert.equal(warning.severity, 'warning');
  assert.match(warning.message, /"reasoning"/, 'the hint must name the field that does set a route-wide default');
});

test('unknown fields are warned about rather than silently dropped', () => {
  const { diagnostics } = compileModelsFile({
    providers: {
      openai: { displayname: 'typo', models: { 'gpt-5': { contextWindow: 1000, maxOutput: 5 } } },
    },
  }, CATALOG);
  assert.deepEqual(diagnostics.map((entry) => [entry.severity, entry.path]), [
    ['warning', 'providers.openai.displayname'],
    ['warning', 'providers.openai.models.gpt-5.maxOutput'],
  ]);
});

test('structural damage throws instead of degrading to a diagnostic', () => {
  assert.throws(() => compileModelsFile({}, CATALOG), ModelSplitError);
  assert.throws(() => compileModelsFile({ providers: [] }, CATALOG), /providers: must be an object/);
  assert.throws(() => compileModelsFile({ version: 2, providers: {} }, CATALOG), /only|must be 1/);
  assert.throws(
    () => compileModelsFile({ providers: { a: { models: { b: 'text' } } } }, CATALOG),
    /providers\.a\.models\.b: must be an object/,
  );
  assert.throws(() => compileModelsFile({ providers: { 'a b': { models: {} } } }, CATALOG), /provider ids/);
});

test('normalization defaults the version and compiles an empty document to no routes', () => {
  assert.deepEqual(normalizeModelsFile({ providers: {} }), { version: 1, providers: {} });
  const { providers, diagnostics } = compileModelsFile({ providers: {} }, CATALOG);
  assert.deepEqual(providers, {});
  assert.deepEqual(diagnostics, []);
  assert.throws(() => compileModelsFile({ providers: {} }), /requires a catalog/);
});

test('parseModelsText reports invalid JSON as a structural error', () => {
  assert.throws(() => parseModelsText('{', CATALOG), /not valid JSON/);
  const parsed = parseModelsText(JSON.stringify({ version: 1, providers: { openai: { models: { 'gpt-5': {} } } } }), CATALOG);
  assert.deepEqual(parsed.file, { version: 1, providers: { openai: { models: { 'gpt-5': {} } } } });
  assert.deepEqual(parsed.config.providers.openai.models, [{ id: 'gpt-5' }]);
});

test('deepEqualJson compares parsed JSON structurally', () => {
  assert.ok(deepEqualJson({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
  assert.ok(!deepEqualJson({ a: 1 }, { a: 1, b: 2 }));
  assert.ok(!deepEqualJson([1, 2], [2, 1]));
});

test('a provider named __proto__ compiles like any other provider', () => {
  // The same hazard `setKey` exists for, on the provider level. It was fixed for
  // model keys and missed here, so a provider named `__proto__` compiled to
  // nothing at all — silently, with no diagnostic, which is the worst shape a
  // data-loss bug can take in a compiler.
  const { providers, diagnostics } = compileModelsFile({
    version: 1,
    providers: {
      ['__proto__']: {
        api: 'openai-completions',
        baseURL: 'https://proto.example/v1',
        models: { m: { name: 'M' } },
      },
    },
  }, CATALOG);

  assert.equal(Object.hasOwn(providers, '__proto__'), true, 'the provider must be an own key');
  assert.equal(providers['__proto__'].baseURL, 'https://proto.example/v1');
  assert.deepEqual(providers['__proto__'].models.map((model) => model.id), ['m']);
  assert.deepEqual(errors(diagnostics), []);
  // The prototype must stay ordinary: consumers compare these documents by value.
  assert.equal(Object.getPrototypeOf(providers), Object.prototype);
  // And the key must survive serialization, which is how it reaches the adapter.
  assert.equal(JSON.parse(JSON.stringify(providers))['__proto__'].baseURL, 'https://proto.example/v1');
});

test('a malformed provider key cannot inject a loader entry', () => {
  // Provider ids land in `cordis.patch.yml` as YAML mapping keys, so an id with
  // a newline could terminate the scalar and forge a second loader row. The
  // compiler refuses such an id rather than escaping it downstream.
  assert.throws(
    () => compileModelsFile({
      version: 1,
      providers: { 'evil\n  - id: injected': { api: 'openai-completions', models: {} } },
    }, CATALOG),
    /must not contain whitespace/,
  );
});

test('a non-finite number is refused rather than silently written back as null', () => {
  // A hand-edited file may contain `1e309`, which is a legal JSON literal that
  // parses to Infinity. Left alone it survives to the next save as `null`, so a
  // number field silently becomes "unset" — and a rate reaching pi-ai's pricing
  // multiplication turns every cost into NaN.
  assert.throws(
    () => compileModelsFile({
      version: 1,
      providers: {
        p: {
          api: 'openai-completions',
          baseURL: 'https://example.invalid',
          thinkingBudgets: { high: Infinity },
          models: { m: {} },
        },
      },
    }, CATALOG),
    /not a finite JSON number/,
  );
  assert.throws(
    () => compileModelsFile({
      version: 1,
      providers: { p: { api: 'openai-completions', models: { m: { contextWindow: NaN } } } },
    }, CATALOG),
    /not a finite JSON number/,
  );
  // Nested inside an array too, since the walk has to reach every value.
  assert.throws(
    () => compileModelsFile({
      version: 1,
      providers: { p: { api: 'openai-completions', models: { m: { input: [Infinity] } } } },
    }, CATALOG),
    /not a finite JSON number/,
  );
});

test('a straight alias chain is bounded instead of exhausting the stack', () => {
  // `visiting` catches a cycle, but a straight chain never repeats a key, so it
  // recursed once per link. 3,000 shallow links crashed with a RangeError while
  // adopting a save — *after* the file had been replaced, destroying the working
  // document. The guard has to be a bound, not just a cycle check.
  const models = {};
  for (let index = 0; index < 3000; index += 1) {
    models[`m${index}`] = index === 2999 ? { name: 'end' } : { aliasOf: `m${index + 1}` };
  }
  const { diagnostics } = compileModelsFile({
    version: 1,
    providers: { p: { api: 'openai-completions', models } },
  }, CATALOG);
  const errors = diagnostics.filter((entry) => entry.severity === 'error');
  assert.ok(errors.length > 0, 'the chain must be refused with a diagnostic');
  assert.match(errors[0].message, /more than \d+ aliases/);
});

// --- per-model compaction policy compilation --------------------------------

/** Compile one provider whose single model states `compaction`. */
function compileWith(compaction) {
  return compileModelsFile({
    version: 1,
    providers: { gateway: { api: 'openai-responses', models: { tuned: { contextWindow: 372000, compaction } } } },
  }, CATALOG);
}

test('a compaction block compiles into a per-model policy table', () => {
  const { compaction, providers, diagnostics } = compileWith({
    thresholdRatio: 0.85, headroomTokens: 8192, retainTokens: 16384,
  });
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(compaction, { 'gateway/tuned': { thresholdRatio: 0.85, headroomTokens: 8192, retainTokens: 16384 } });
  // Kept out of the compiled route profile: the adapter rebuilds a model from a
  // fixed field list and would drop it, so emitting it would describe an effect
  // it does not have.
  assert.equal(providers.gateway.models[0].compaction, undefined);
});

test('a model without a compaction block contributes no entry', () => {
  const { compaction } = compileModelsFile({
    version: 1,
    providers: { gateway: { api: 'openai-responses', models: { plain: { contextWindow: 1000 } } } },
  }, CATALOG);
  assert.deepEqual(compaction, {});
});

test('compaction is a known entry field, not an ignored one', () => {
  const { diagnostics } = compileWith({ headroomTokens: 8192 });
  assert.deepEqual(diagnostics.filter((entry) => entry.path.endsWith('.compaction')), []);
});

test('an unknown compaction field is reported and ignored', () => {
  const { compaction, diagnostics } = compileWith({ headroomTokens: 8192, nonsense: 1 });
  assert.deepEqual(compaction['gateway/tuned'], { headroomTokens: 8192 });
  assert.ok(diagnostics.some((entry) => entry.path === 'providers.gateway.models.tuned.compaction.nonsense'
    && entry.severity === 'warning'));
});

test('retainTokens with retainRatio is refused where the model can be named', () => {
  const { compaction, diagnostics } = compileWith({ retainTokens: 8192, retainRatio: 0.16 });
  assert.deepEqual(compaction, {}, 'a refused pair contributes nothing');
  const found = diagnostics.find((entry) => entry.path === 'providers.gateway.models.tuned.compaction.retainTokens');
  assert.equal(found?.severity, 'error');
  assert.match(found.message, /retainRatio/);
});

test('retainRatio at or above thresholdRatio is refused', () => {
  const { diagnostics } = compileWith({ thresholdRatio: 0.5, retainRatio: 0.5 });
  assert.ok(diagnostics.some((entry) => entry.severity === 'error' && /thresholdRatio/.test(entry.message)));
});

test('a half-declared summarization target is refused', () => {
  const { diagnostics } = compileWith({ summarizationProvider: 'other' });
  assert.ok(diagnostics.some((entry) => entry.severity === 'error' && /set together/.test(entry.message)));
});

test('an explicitly cleared summarization target is accepted as a pair', () => {
  const { compaction, diagnostics } = compileWith({ summarizationProvider: '', summarizationModel: '' });
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(compaction['gateway/tuned'], { summarizationProvider: '', summarizationModel: '' });
});

test('invalid scalar shapes are refused with their exact path', () => {
  const cases = [
    [{ thresholdRatio: 0 }, 'thresholdRatio'],
    [{ thresholdRatio: 1.5 }, 'thresholdRatio'],
    [{ headroomTokens: -1 }, 'headroomTokens'],
    [{ headroomTokens: 1.5 }, 'headroomTokens'],
    [{ retainTokens: -1 }, 'retainTokens'],
    [{ maxTokens: 0 }, 'maxTokens'],
    [{ compactionRetries: -1 }, 'compactionRetries'],
    [{ maxOverflowRetries: 1.5 }, 'maxOverflowRetries'],
  ];
  for (const [compaction, field] of cases) {
    const { diagnostics } = compileWith(compaction);
    const expected = `providers.gateway.models.tuned.compaction.${field}`;
    assert.ok(diagnostics.some((entry) => entry.path === expected && entry.severity === 'error'),
      `${field} must be refused at ${expected}`);
  }
});

test('retention above the window-fraction cap warns but still compiles', () => {
  const { compaction, diagnostics } = compileWith({ thresholdRatio: 0.85, retainTokens: 320000 });
  assert.deepEqual(compaction['gateway/tuned'], { thresholdRatio: 0.85, retainTokens: 320000 });
  assert.ok(diagnostics.some((entry) => entry.severity === 'warning' && /nothing to compact/.test(entry.message)));
});

test('an empty compaction block warns rather than silently doing nothing', () => {
  const { compaction, diagnostics } = compileWith({});
  assert.deepEqual(compaction, {});
  assert.ok(diagnostics.some((entry) => entry.severity === 'warning' && /empty/.test(entry.message)));
});

test('parseModelsText carries the compaction table through', () => {
  const text = JSON.stringify({
    version: 1,
    providers: { gateway: { api: 'openai-responses', models: { tuned: { contextWindow: 372000, compaction: { retainTokens: 8192 } } } } },
  });
  const { compaction } = parseModelsText(text, CATALOG);
  assert.deepEqual(compaction, { 'gateway/tuned': { retainTokens: 8192 } });
});

test('an inherited model compiles compaction against its own resolved window', () => {
  const { compaction, diagnostics } = compileModelsFile({
    version: 1,
    providers: { gateway: {
      api: 'openai-responses',
      models: {
        base: { inherit: 'openai/gpt-5' },
        // 400000 * 0.85 = 340000, so this retention is under the cap and must
        // not warn even though the entry itself declares no window.
        fast: { aliasOf: 'base', contextWindow: 400000, compaction: { thresholdRatio: 0.85, retainTokens: 16000 } },
      },
    } },
  }, CATALOG);
  assert.deepEqual(diagnostics.filter((entry) => entry.severity === 'error'), []);
  assert.deepEqual(compaction['gateway/fast'], { thresholdRatio: 0.85, retainTokens: 16000 });
});

test('a retainRatio override without a restated cap warns about the engine default', () => {
  const { compaction, diagnostics } = compileWith({ retainRatio: 0.9 });
  // Accepted: the value is legal for a higher thresholdRatio, and only the
  // document's author knows whether they meant to raise that too.
  assert.deepEqual(compaction['gateway/tuned'], { retainRatio: 0.9 });
  assert.ok(diagnostics.some((entry) => entry.severity === 'warning' && /default thresholdRatio/.test(entry.message)));
});

test('a retainRatio below the engine default does not warn', () => {
  const { diagnostics } = compileWith({ retainRatio: 0.1 });
  assert.deepEqual(diagnostics, []);
});

test('the retention cap uses the engine default when no ratio is declared', () => {
  // 372000 * 0.8 = 297600, so this is over the cap even though the block
  // declares no thresholdRatio of its own.
  const { diagnostics } = compileWith({ retainTokens: 300000 });
  assert.ok(diagnostics.some((entry) => entry.severity === 'warning' && /window-fraction cap/.test(entry.message)));
});

test('a declared thresholdRatio raises the retention cap', () => {
  // 372000 * 0.95 = 353400, so the same retention is now legal.
  const { diagnostics } = compileWith({ thresholdRatio: 0.95, retainTokens: 300000 });
  assert.deepEqual(diagnostics, []);
});
