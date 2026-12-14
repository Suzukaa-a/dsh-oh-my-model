import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createModels } from '@earendil-works/pi-ai';
import { apply } from '../index.js';

const DOCUMENT = { version: 1, providers: { gateway: {
  api: 'openai-responses', baseURL: 'https://gateway.invalid/v1', apiKeyEnv: 'GATEWAY_API_KEY',
  models: {
    base: { contextWindow: 100000, maxTokens: 1000, reasoningEfforts: { off: null, high: 'high' } },
    fast: { aliasOf: 'base', upstreamId: 'base', samplingParams: { service_tier: 'priority' } },
  },
} } };
const AUTH = { 'x-test-cookie': 'yes' };
const JSON_HEADERS = { ...AUTH, 'content-type': 'application/json' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 25));

async function mount(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'model-split-host-'));
  const path = join(dir, 'models.json');
  const catalogPath = join(dir, 'catalog.json');
  const statePath = options.recordFails ? dir : join(dir, 'model-split-managed.json');
  const settingsPath = join(dir, 'cordis.patch.yml');
  if (options.documentText !== undefined) await writeFile(path, options.documentText);
  else if (!options.absent) await writeFile(path, JSON.stringify(options.document ?? DOCUMENT));
  await writeFile(catalogPath, JSON.stringify({ url: 'fixture', dataset: {} }));
  const ownershipScope = JSON.stringify({ v: 1, entry: 'llm-pi-ai', document: settingsPath, patch: settingsPath });
  if (options.managed !== undefined) await writeFile(join(dir, 'model-split-managed.json'), JSON.stringify({
    version: 2, scope: options.scope ?? ownershipScope, providers: options.managed,
  }));
  const user = structuredClone(options.profileProviders ?? {});
  const adapters = new Map();
  const routes = new Map();
  const services = new Map();
  if (options.credentials !== undefined) services.set('credentials', options.credentials);
  const effects = [];
  const writes = [];
  const events = new Map();
  let revision = 0;
  let registrations = 0;
  let replacements = 0;
  let failRegistration = false;
  let settingsReady;
  let present = options.namespacePresent !== false;
  const settings = {
    documentPath: settingsPath,
    describe: () => present ? [{ ns: 'llm-pi-ai', user: { providers: structuredClone(user) }, revision }] : [],
    mutate: async (_ns, ops, expected) => {
      assert.equal(expected, revision);
      writes.push(ops);
      if (options.failMutation) throw new Error('fixture mutation failed');
      for (const op of ops) {
        assert.equal(op.op, 'unset', 'private routes must never be written into native settings');
        Reflect.deleteProperty(user, op.path[1]);
      }
      revision += 1;
    },
  };
  function assertRoutes(ids, owner) {
    if (failRegistration || ids.some((id) => Object.hasOwn(user, id) || (adapters.has(id) && adapters.get(id) !== owner))) {
      const error = new Error('duplicate adapter fixture');
      error.code = 'DUPLICATE_ADAPTER';
      throw error;
    }
  }
  const ctx = {
    llm: {
      registerAdapter(ids, adapter) {
        assertRoutes(ids, adapter);
        registrations += 1;
        for (const id of ids) adapters.set(id, adapter);
        const dispose = () => { for (const [id, current] of adapters) if (current === adapter) adapters.delete(id); };
        dispose.replace = (next) => { assertRoutes(next, adapter); replacements += 1; dispose(); for (const id of next) adapters.set(id, adapter); };
        return dispose;
      },
    },
    get: (name) => services.get(name),
    provide(name, service) { services.set(name, service); effects.push(() => services.delete(name)); return () => services.delete(name); },
    effect(factory) { effects.push(factory()); return () => {}; },
    // The service store a real context exposes for cross-realm lookup. Fixtures
    // may register `compaction` engines here through `exposeCompaction`, which
    // is how the per-model policy installation is exercised.
    reflect: {
      store: Object.create(null),
      notify() { return []; },
    },
    on(event, listener) {
      const listeners = events.get(event) ?? [];
      listeners.push(listener);
      events.set(event, listeners);
      return () => {};
    },
    inject(deps, callback) {
      if (deps[0] === 'agents') return { dispose() {} };
      assert.deepEqual(deps, ['settings']);
      settingsReady = () => callback({ settings });
      if (!options.noSettings) settingsReady();
      return { dispose() {} };
    },
    logger: { info() {}, debug() {}, warn() {}, error() {} },
    webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path); } },
    connection: options.connection ?? { requestRejection(req) {
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== 'http://127.0.0.1')) return 403;
      return req.headers['x-test-cookie'] === 'yes' ? undefined : 401;
    } },
  };
  apply(ctx, { path, catalogPath, statePath, refreshCatalog: false });
  await settle();
  let disposed = false;
  async function dispose() {
    if (disposed) return;
    disposed = true;
    for (const effect of effects.reverse()) if (typeof effect === 'function') await effect();
    await rm(dir, { recursive: true, force: true });
  }
  t.after(dispose);
  async function call(suffix, { method = 'GET', headers = AUTH, body, prefix = 'model-split' } = {}) {
    const route = routes.get(`/${prefix}/${suffix}`);
    assert.ok(route, `missing ${suffix} route`);
    const req = { method, headers, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(body); }, resume() {} };
    let text = '';
    const res = { statusCode: 0, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(chunk) { if (chunk) text += chunk; } };
    await route.handler(req, res);
    return { status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) };
  }
  return { path, dir, writes, user, adapters, services, routes, call, dispose, ownershipScope,
    stats: () => ({ registrations, replacements }),
    failRegistration: () => { failRegistration = true; },
    settingsReady: () => { present = true; settingsReady(); },
    /**
     * Mount one fake `compaction` engine into the shared store, the way a real
     * preset group does in its isolation realm, and return it.
     * @param options - `name` overrides the realm symbol label, `config`
     * overrides the engine's initial configuration.
     * @returns the engine, plus a `policies` reader for its current table.
     */
    mountEngine({ name = 'preset-standard', config = {} } = {}) {
      const engine = {
        config: { modelPolicies: [], ...config },
        compactIfNeeded() {},
      };
      ctx.reflect.store[Symbol(name)] = { name: 'compaction', value: engine, fiber: null };
      return engine;
    },
    /** Remove one engine from the store, as a preset disposal does. */
    unmountEngine(engine) {
      for (const key of Reflect.ownKeys(ctx.reflect.store)) {
        if (ctx.reflect.store[key]?.value === engine) delete ctx.reflect.store[key];
      }
    },
    /** Fire one process-local lifecycle event the plugin subscribes to. */
    emit(event, payload) {
      for (const listener of events.get(event) ?? []) listener(payload);
    },
    async reload(document) {
      await writeFile(path, typeof document === 'string' ? document : JSON.stringify(document));
      return call('reload', { method: 'POST', headers: JSON_HEADERS, body: '{}' });
    },
  };
}

async function state(host) { return (await host.call('describe')).json().snapshot; }

for (const options of [{ namespacePresent: false }, { noSettings: true }]) {
  test(`private routes register independently of ${options.noSettings ? 'the settings service' : 'the native namespace'}`, async (t) => {
    const host = await mount(t, options);
    assert.equal((await state(host)).applied.state, 'applied');
    assert.deepEqual([...host.adapters.keys()], ['gateway']);
    assert.equal(host.writes.length, 0);
    assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast').wireId, 'base');
  });
}

test('editor routes stay usable on a 0.3 Connection without requestRejection', async (t) => {
  // DSH 0.3 WebServer authorizes routes before dispatch and the Connection
  // service no longer exposes requestRejection; the handler must not crash with
  // a TypeError (which the server turns into an empty HTTP 400).
  const host = await mount(t, { connection: {} });
  const described = await host.call('describe');
  assert.equal(described.status, 200);
  assert.equal(described.json().ok, true);
  const catalog = await host.call('catalog');
  assert.equal(catalog.status, 200);
  const validated = await host.call('validate', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ document: DOCUMENT }) });
  assert.equal(validated.status, 200);
  const reloaded = await host.call('reload', { method: 'POST', headers: JSON_HEADERS, body: '{}' });
  assert.equal(reloaded.status, 200);
});

test('only guarded editor routes are registered and private routes never alter native settings', async (t) => {
  const host = await mount(t);
  assert.equal(host.routes.size, 14);
  for (const prefix of ['dsh-oh-my-model', 'model-split']) {
    for (const suffix of ['describe', 'catalog', 'validate', 'save', 'reload', 'credential', 'models']) {
      assert.ok(host.routes.has(`/${prefix}/${suffix}`));
    }
  }
  assert.equal(host.stats().registrations, 1);
  assert.equal(host.writes.length, 0);
  assert.deepEqual(host.user, {});
  assert.deepEqual((await state(host)).routed[0].models, ['base', 'fast']);
});

test('an unchanged document does not replace a registration', async (t) => {
  const host = await mount(t);
  await host.reload(DOCUMENT);
  assert.deepEqual(host.stats(), { registrations: 1, replacements: 0 });
});

test('a missing document leaves all routes untouched', async (t) => {
  const host = await mount(t, { absent: true, profileProviders: { native: { api: 'openai-responses' } } });
  assert.equal((await state(host)).applied.state, 'absent');
  assert.equal(host.adapters.size, 0);
  assert.equal(host.writes.length, 0);
  assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'base'), undefined);
});

test('foreign native providers remain untouched and a same-name conflict is reported', async (t) => {
  const host = await mount(t, { profileProviders: { gateway: { models: [{ id: 'foreign' }] }, native: {} } });
  assert.equal((await state(host)).applied.state, 'rejected');
  assert.equal(host.adapters.size, 0);
  assert.deepEqual(Object.keys(host.user), ['gateway', 'native']);
  assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast'), undefined);
});

test('legacy migration only removes the exact managed raw profile and revokes ownership first', async (t) => {
  const profile = { api: 'openai-responses', models: [{ id: 'old' }] };
  const host = await mount(t, { profileProviders: { gateway: profile, native: {} }, managed: { gateway: JSON.stringify(profile) } });
  assert.deepEqual(host.writes, [[{ op: 'unset', path: ['providers', 'gateway'] }]]);
  assert.deepEqual(Object.keys(host.user), ['native']);
  assert.equal(host.adapters.has('gateway'), true);
  const managed = JSON.parse(await readFile(join(host.dir, 'model-split-managed.json'), 'utf8'));
  assert.deepEqual(managed.providers, {});
});

for (const options of [
  { scope: 'another-profile' },
  { profileProviders: { gateway: { models: [{ id: 'edited' }] } } },
  { recordFails: true },
]) {
  test(`legacy ownership fails closed: ${JSON.stringify(options)}`, async (t) => {
    const profile = { api: 'openai-responses', models: [{ id: 'old' }] };
    const host = await mount(t, { profileProviders: { gateway: profile }, managed: { gateway: JSON.stringify(profile) }, ...options });
    assert.equal(host.writes.length, 0);
    assert.equal(host.adapters.has('gateway'), false);
    assert.equal(Object.hasOwn(host.user, 'gateway'), true);
    assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast'), undefined);
  });
}

test('route resolver returns detached accepted metadata and no credential values', async (t) => {
  const host = await mount(t);
  const resolver = host.services.get('modelSplitRoutes');
  const entry = resolver.resolve('gateway', 'fast');
  assert.equal(entry.profile.apiKeyEnv, 'GATEWAY_API_KEY');
  assert.equal(entry.model.id, 'fast');
  assert.equal(entry.wireId, 'base');
  assert.deepEqual(entry.samplingParams, { service_tier: 'priority' });
  entry.profile.baseURL = 'https://mutated.invalid';
  entry.model.contextWindow = 1;
  entry.samplingParams.service_tier = 'flex';
  const next = resolver.resolve('gateway', 'fast');
  assert.equal(next.profile.baseURL, 'https://gateway.invalid/v1');
  assert.equal(next.model.contextWindow, 100000);
  assert.equal(next.samplingParams.service_tier, 'priority');
  assert.equal(resolver.resolve('foreign', 'fast'), undefined);
  assert.equal(resolver.resolve('gateway', 'unknown'), undefined);
});

test('resolver and adapter retain the accepted version when a changed policy is invalid', async (t) => {
  const host = await mount(t);
  const changed = structuredClone(DOCUMENT);
  changed.providers.gateway.retryPolicy = { mode: 'normal', maxRetries: -1 };
  changed.providers.gateway.baseURL = 'https://changed.invalid/v1';
  await host.reload(changed);
  assert.equal((await state(host)).applied.state, 'rejected');
  assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast').profile.baseURL, 'https://gateway.invalid/v1');
  assert.equal((await host.adapters.get('gateway').resolveModel('gateway', 'fast')).context.contextWindow, 100000);
});

test('resolver and adapter retain old routes on registration conflicts', async (t) => {
  const host = await mount(t);
  host.failRegistration();
  const changed = structuredClone(DOCUMENT);
  changed.providers.other = structuredClone(changed.providers.gateway);
  changed.providers.gateway.models.fast.upstreamId = 'new';
  await host.reload(changed);
  const resolver = host.services.get('modelSplitRoutes');
  assert.equal(resolver.resolve('gateway', 'fast').wireId, 'base');
  assert.equal(resolver.resolve('other', 'fast'), undefined);
  assert.equal((await state(host)).applied.state, 'rejected');
});

test('request-only saves change the accepted resolver without native settings writes', async (t) => {
  const host = await mount(t);
  const snapshot = await state(host);
  const changed = structuredClone(DOCUMENT);
  changed.providers.gateway.models.fast.upstreamId = 'new';
  changed.providers.gateway.models.fast.samplingParams.service_tier = 'flex';
  const response = await host.call('save', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ revision: snapshot.revision, document: changed }) });
  assert.equal(response.status, 200);
  assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast').wireId, 'new');
  assert.equal(host.writes.length, 0);
});

test('multiple providers preserve independent credentials and per-model prompts on prompt-only saves', async (t) => {
  const document = structuredClone(DOCUMENT);
  document.providers.gateway.models.base.systemPrompt = 'First instructions';
  document.providers.second = {
    api: 'anthropic-messages', baseURL: 'https://second.invalid/v1', apiKeyEnv: 'SECOND_API_KEY',
    models: { base: { systemPrompt: 'Second instructions' } },
  };
  const host = await mount(t, { document });
  assert.deepEqual([...host.adapters.keys()], ['gateway', 'second']);
  let snapshot = await state(host);
  assert.equal(snapshot.effective['gateway/fast'].systemPrompt, 'First instructions');
  assert.equal(snapshot.effective['second/base'].systemPrompt, 'Second instructions');
  document.providers.gateway.models.base.systemPrompt = 'Updated instructions';
  const response = await host.call('save', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ revision: snapshot.revision, document }) });
  assert.equal(response.status, 200);
  snapshot = response.json().snapshot;
  assert.equal(snapshot.applied.state, 'applied');
  assert.equal(snapshot.effective['gateway/fast'].systemPrompt, 'Updated instructions');
  assert.equal(host.stats().replacements, 1, 'prompt-only saves must reach the accepted runtime table');
  assert.equal(host.services.get('modelSplitRoutes').resolve('second', 'base').profile.apiKeyEnv, 'SECOND_API_KEY');
});

test('blank and unparseable edits retain the last accepted routes', async (t) => {
  const host = await mount(t);
  for (const text of ['', '{broken']) {
    await host.reload(text);
    assert.equal((await state(host)).applied.state, 'invalid');
    assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast').wireId, 'base');
  }
  await host.reload(DOCUMENT);
  assert.equal((await state(host)).applied.state, 'applied');
  assert.deepEqual(host.stats(), { registrations: 1, replacements: 0 });
});

test('explicit empty and disabled documents unregister routes and resolver entries', async (t) => {
  const host = await mount(t);
  const disabled = structuredClone(DOCUMENT);
  disabled.providers.gateway.disabled = true;
  await host.reload(disabled);
  assert.equal(host.adapters.size, 0);
  assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'fast'), undefined);
  await host.reload(DOCUMENT);
  assert.equal(host.adapters.has('gateway'), true);
  await host.reload({ version: 1, providers: {} });
  assert.equal(host.adapters.size, 0);
});

test('private model adjustments never change a process-global pi-ai prototype', async (t) => {
  const prototype = Object.getPrototypeOf(createModels({}));
  const before = prototype.streamSimple;
  const host = await mount(t);
  assert.equal(prototype.streamSimple, before);
  await host.dispose();
  assert.equal(prototype.streamSimple, before);
});

test('disposed route services return undefined even when a caller retains the old object', async (t) => {
  const host = await mount(t);
  const resolver = host.services.get('modelSplitRoutes');
  await host.dispose();
  assert.equal(resolver.resolve('gateway', 'fast'), undefined);
  assert.equal(host.services.has('modelSplitRoutes'), false);
  assert.equal(host.adapters.size, 0);
});

test('a late settings service may migrate exact old entries without being required for registration', async (t) => {
  const profile = { api: 'openai-responses', models: [{ id: 'legacy' }] };
  const host = await mount(t, { noSettings: true, profileProviders: { legacy: profile }, managed: { legacy: JSON.stringify(profile) } });
  assert.equal(host.adapters.has('gateway'), true);
  host.settingsReady();
  await settle();
  assert.equal(Object.hasOwn(host.user, 'legacy'), false);
  assert.equal(host.writes.length, 1);
});

test('all editor routes authenticate before reading bodies or touching files', async (t) => {
  const host = await mount(t);
  for (const prefix of ['dsh-oh-my-model', 'model-split']) {
    for (const suffix of ['describe', 'catalog', 'validate', 'save', 'reload', 'credential', 'models']) {
      assert.equal((await host.call(suffix, { prefix, headers: {}, body: '{bad' })).status, 401);
      assert.equal((await host.call(suffix, { prefix, headers: { ...AUTH, 'sec-fetch-site': 'cross-site' } })).status, 403);
      assert.equal((await host.call(suffix, { prefix, headers: { ...AUTH, origin: 'http://foreign.invalid' } })).status, 403);
    }
    assert.equal((await host.call('describe', { prefix })).status, 200);
  }
  assert.equal(host.writes.length, 0);
});

test('methods, content type, malformed JSON and request body limits are enforced', async (t) => {
  const host = await mount(t);
  const wrong = await host.call('save');
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.allow, 'POST');
  assert.equal((await host.call('save', { method: 'POST', body: '{}' })).status, 415);
  for (const body of ['not-json', '[]', 'null', '{}']) {
    assert.equal((await host.call('save', { method: 'POST', headers: JSON_HEADERS, body })).status, 400);
  }
  assert.equal((await host.call('save', { method: 'POST', headers: JSON_HEADERS, body: ' '.repeat(1024 * 1024 + 1) })).status, 413);
});

test('validation reports compiler errors without changing the accepted routes', async (t) => {
  const host = await mount(t);
  const response = await host.call('validate', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ document: { providers: { gateway: { models: { bad: { aliasOf: 'missing' } } } } } }) });
  assert.equal(response.status, 200);
  assert.ok(response.json().diagnostics.some((entry) => entry.severity === 'error'));
  assert.deepEqual(host.stats(), { registrations: 1, replacements: 0 });
});

test('save revisions refuse overwriting concurrent file edits', async (t) => {
  const host = await mount(t);
  const previous = await state(host);
  const changed = structuredClone(DOCUMENT);
  changed.providers.gateway.displayName = 'Changed';
  await host.reload(changed);
  const response = await host.call('save', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ revision: previous.revision, document: DOCUMENT }) });
  assert.equal(response.status, 409);
  assert.equal(host.services.get('modelSplitRoutes').resolve('gateway', 'base').profile.displayName, 'Changed');
});

test('credential endpoint stores secrets separately and reports fallback after removal', async (t) => {
  const stored = new Map();
  const credentials = {
    async set(ref, value) { stored.set(ref, value); },
    async unset(ref) { stored.delete(ref); },
    async describe(ref) { return { configured: true, writable: true, source: stored.has(ref) ? 'store' : 'environment' }; },
  };
  const host = await mount(t, { credentials });
  const before = await readFile(host.path, 'utf8');
  const call = (body) => host.call('credential', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  const response = await call({ action: 'set', ref: 'GATEWAY_API_KEY', value: 'credential-fixture-secret' });
  assert.equal(response.status, 200);
  assert.equal(response.json().info.source, 'store');
  assert.equal(response.text.includes('credential-fixture-secret'), false);
  assert.equal(stored.get('GATEWAY_API_KEY'), 'credential-fixture-secret');
  const removed = await call({ action: 'unset', ref: 'GATEWAY_API_KEY' });
  assert.deepEqual(removed.json().info, { configured: true, writable: true, source: 'environment' });
  assert.equal(await readFile(host.path, 'utf8'), before);
  assert.equal((await call({ action: 'set', ref: 'bad/ref', value: 'private' })).status, 400);
});

// --- upstream model discovery ----------------------------------------------

/** Run a stub as the global fetch for exactly one call, restoring it after. */
async function withFetch(stub, body) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await body();
  } finally {
    globalThis.fetch = original;
  }
}

const discoverModels = (host, body) => host.call('models', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });

test('the models route fetches the derived endpoint and never echoes the credential', async (t) => {
  const credentials = { async resolve(ref) { return ref === 'GATEWAY_API_KEY' ? { value: 'host-fixture-secret' } : undefined; } };
  const host = await mount(t, { credentials });
  const seen = [];
  const response = await withFetch(async (url, init) => {
    seen.push({ url, init });
    return {
      ok: true, status: 200, headers: { get: () => undefined },
      json: async () => ({ data: [{ id: 'gpt-6', name: 'GPT 6' }, { id: 'gpt-6-mini' }, 'gpt-6-nano'] }),
    };
  }, () => discoverModels(host, {
    provider: 'gateway', api: 'openai-responses', baseURL: 'https://gateway.invalid/v1', apiKeyEnv: 'GATEWAY_API_KEY',
  }));
  assert.equal(response.status, 200);
  const body = response.json();
  assert.equal(body.ok, true);
  assert.equal(body.url, 'https://gateway.invalid/v1/models');
  assert.equal(body.count, 3);
  assert.deepEqual(body.models, [{ id: 'gpt-6', name: 'GPT 6' }, { id: 'gpt-6-mini' }, { id: 'gpt-6-nano' }]);
  assert.equal(seen.length, 1, 'the route makes exactly one upstream request, because refreshCatalog is off');
  assert.equal(seen[0].url, 'https://gateway.invalid/v1/models');
  assert.equal(seen[0].init.headers.authorization, 'Bearer host-fixture-secret');
  assert.equal(seen[0].init.redirect, 'follow');
  assert.equal(response.text.includes('host-fixture-secret'), false, 'the key never crosses back to the page');
});

test('the models route reports a missing base URL and an upstream rejection as documented', async (t) => {
  const credentials = { async resolve(ref) { return ref === 'GATEWAY_API_KEY' ? { value: 'host-fixture-secret' } : undefined; } };
  const host = await mount(t, { credentials });

  const missing = await withFetch(async () => { throw new Error('no request may be made without a base URL'); },
    () => discoverModels(host, { provider: 'not-a-builtin-provider', api: 'openai-completions' }));
  assert.equal(missing.status, 400);
  assert.equal(missing.json().ok, false);
  assert.equal(missing.json().code, 'missing-upstream-base-url');

  const rejected = await withFetch(async () => ({
    ok: false, status: 401, headers: { get: () => undefined }, json: async () => ({ error: 'bad key' }),
  }), () => discoverModels(host, { api: 'anthropic-messages', baseURL: 'https://api.anthropic.com', apiKeyEnv: 'GATEWAY_API_KEY' }));
  assert.equal(rejected.status, 502);
  assert.equal(rejected.json().code, 'upstream-unauthorized');
  assert.equal(rejected.text.includes('host-fixture-secret'), false, 'an error reply never carries the key either');

  // The URL is validated before any request is attempted, so no fetch is needed.
  const invalid = await discoverModels(host, { baseURL: 'ftp://gateway.invalid/v1' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json().code, 'invalid-upstream-request');
});

test('catalog and describe keep the editor response contract', async (t) => {
  const host = await mount(t);
  const described = (await host.call('describe')).json();
  assert.equal(described.namespace, 'llm-pi-ai');
  assert.equal(described.limits.maxBodyBytes, 1024 * 1024);
  assert.equal(described.snapshot.effective['gateway/fast'].upstreamId, 'base');
  assert.deepEqual((await host.call('catalog')).json().providers, []);
  assert.ok((await host.call('catalog')).json().protocols.includes('openai-responses'));
});

// --- per-model compaction policy installation -------------------------------

const COMPACTION_DOCUMENT = { version: 1, providers: { gateway: {
  api: 'openai-responses', baseURL: 'https://gateway.invalid/v1', apiKeyEnv: 'GATEWAY_API_KEY',
  models: {
    base: { contextWindow: 100000, maxTokens: 1000 },
    tuned: { contextWindow: 372000, compaction: { thresholdRatio: 0.85, headroomTokens: 8192, retainTokens: 16384 } },
  },
} } };

test('a model that declares no compaction policy contributes no policy entry', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  const engine = host.mountEngine();
  host.emit('agent/created', { agent: {} });
  assert.deepEqual(engine.config.modelPolicies, [
    { provider: 'gateway', model: 'tuned', thresholdRatio: 0.85, headroomTokens: 8192, retainTokens: 16384 },
  ]);
});

test('an engine mounted after the document load still receives the current table', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  // Mounted only after the initial flush has already run, which is the real
  // ordering: a preset mounts compaction when an Agent is composed.
  const engine = host.mountEngine();
  assert.deepEqual(engine.config.modelPolicies, [], 'nothing may be applied before the sweep');
  host.emit('agent/created', { agent: {} });
  assert.equal(engine.config.modelPolicies.length, 1);
  assert.equal(engine.config.modelPolicies[0].model, 'tuned');
});

test('a reload retunes the live engine and a removed model drops its policy', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  const engine = host.mountEngine();
  host.emit('agent/created', { agent: {} });
  assert.equal(engine.config.modelPolicies.length, 1);

  const retuned = structuredClone(COMPACTION_DOCUMENT);
  retuned.providers.gateway.models.tuned.compaction.retainTokens = 4096;
  await host.reload(retuned);
  assert.equal(engine.config.modelPolicies[0].retainTokens, 4096, 'a retune must reach the live engine');

  const dropped = structuredClone(COMPACTION_DOCUMENT);
  delete dropped.providers.gateway.models.tuned.compaction;
  await host.reload(dropped);
  assert.deepEqual(engine.config.modelPolicies, [], 'a removed policy must not linger');
});

test('removing every tunable restores the engine configuration it was created with', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  const declared = [{ provider: 'gateway', model: 'handwritten', headroomTokens: 111 }];
  const engine = host.mountEngine({ config: { modelPolicies: declared } });
  host.emit('agent/created', { agent: {} });
  // The document's entry replaces nothing here, so the hand-declared row is
  // kept alongside the compiled one rather than silently dropped.
  assert.deepEqual(engine.config.modelPolicies, [
    ...declared,
    { provider: 'gateway', model: 'tuned', thresholdRatio: 0.85, headroomTokens: 8192, retainTokens: 16384 },
  ]);

  const cleared = structuredClone(COMPACTION_DOCUMENT);
  delete cleared.providers.gateway.models.tuned.compaction;
  await host.reload(cleared);
  assert.deepEqual(engine.config.modelPolicies, declared, 'the engine returns to its own table');
});

test('an unrelated plugin service in the store is never touched', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  // Not a compaction engine: no compactIfNeeded, so it must be ignored even
  // though it exposes a same-named service.
  const impostor = { config: { modelPolicies: [] } };
  host.services.set('reflection', impostor);
  const engine = host.mountEngine({ name: 'preset-ptc' });
  host.emit('agent/created', { agent: {} });
  assert.equal(engine.config.modelPolicies.length, 1, 'the real engine is configured');
  assert.deepEqual(impostor.config.modelPolicies, [], 'a non-engine service is left alone');
});

test('disposal restores every engine to its original configuration', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  const engine = host.mountEngine();
  host.emit('agent/created', { agent: {} });
  assert.equal(engine.config.modelPolicies.length, 1);
  const before = engine.config;
  await host.dispose();
  assert.deepEqual(engine.config.modelPolicies, [], 'the applied table is removed on unload');
  assert.notEqual(engine.config, before, 'configuration is restored, not left pointing at the overlay');
});

test('describe reports the effective policy per model', async (t) => {
  const host = await mount(t, { document: COMPACTION_DOCUMENT });
  const effective = (await host.call('describe')).json().snapshot.effective;
  assert.deepEqual(effective['gateway/tuned'].compaction, { thresholdRatio: 0.85, headroomTokens: 8192, retainTokens: 16384 });
  assert.equal(effective['gateway/base'].compaction, null, 'an untuned model reports null rather than a phantom default');
});
