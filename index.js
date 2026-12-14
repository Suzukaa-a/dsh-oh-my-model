/** Independent models.json routes, guarded editor endpoints and legacy ownership migration. */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { watch } from 'chokidar';
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import { supportedProtocols } from '@deepseek-ai/dsh-llm-pi-ai';
import { createCatalogFromDataset, emptyCatalog, catalogSummary } from './catalog.js';
import { fetchCatalog, readCatalogCache, writeCatalogCache } from './catalog-source.js';
import { createCapabilityCatalog, emptyCapabilityCatalog } from './capabilities.js';
import { ModelSplitError } from './core.js';
import { createCompactionInstaller, deriveCompactionPolicies } from './compaction.js';
import { ModelsDocument, RevisionConflictError } from './document.js';
import { readManagedState, writeManagedState } from './managed.js';
import { createCustomAdapter } from './custom.js';
import { credentialOperation } from './credentials.js';
import { createPromptInstaller } from './prompts.js';
import { upstreamOperation } from './upstream-models.js';

export const name = 'dsh-oh-my-model';
export const inject = ['webServer', 'connection', 'llm'];
const NAMESPACE = 'llm-pi-ai';
const MAX_BODY_BYTES = 1024 * 1024;
const RETRY_MS = 200;
const MAX_ATTEMPTS = 50;

function resolveConfig(config) {
  const raw = config ?? {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new TypeError('model-split: config must be an object');
  for (const field of ['path', 'catalogPath', 'statePath']) {
    if (raw[field] !== undefined && (typeof raw[field] !== 'string' || raw[field].trim() === '')) {
      throw new TypeError(`model-split: config.${field} must be a non-empty string`);
    }
  }
  if (raw.inheritCapabilities !== undefined && typeof raw.inheritCapabilities !== 'boolean') {
    throw new TypeError('model-split: config.inheritCapabilities must be a boolean');
  }
  const path = raw.path ?? join(resolveDshHome(raw.dshHome), 'models.json');
  return {
    path,
    catalogPath: raw.catalogPath ?? join(dirname(path), 'model-split-catalog.json'),
    statePath: raw.statePath ?? join(dirname(path), 'model-split-managed.json'),
    debounceMs: raw.debounceMs ?? 100,
    refreshCatalog: raw.refreshCatalog !== false,
    inheritCapabilities: raw.inheritCapabilities !== false,
  };
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readBoundedBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) {
      req.resume();
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

/** No settings namespace is needed to serve independent routes. Settings only migrates old ownership. */
export function apply(ctx, config) {
  const resolved = resolveConfig(config);
  let catalog = emptyCatalog();
  const cached = readCatalogCache(resolved.catalogPath);
  if (cached !== undefined) catalog = createCatalogFromDataset(cached.dataset);

  let settings;
  let managed;
  let managedLoaded = false;
  let loaded = false;
  let writing = false;
  let disposing = false;
  let attempts = 0;
  let pushed;
  let appliedOutbound;
  let appliedCompaction;
  let appliedPrompts;
  let applied = { state: 'waiting', message: null };
  let registeredProviders = {};
  let registeredOutbound = {};
  let registration;
  const timers = new Set();
  const custom = createCustomAdapter(ctx);
  // Keeps every live compaction engine's per-model policy equal to the models
  // document. Created here rather than inside `flush` because it accumulates the
  // engines it has adopted: a preset that remounts compaction publishes a new
  // instance, and only a persistent installer notices.
  const compaction = createCompactionInstaller(ctx);
  const prompts = createPromptInstaller(ctx);

  ctx.provide('modelSplitRoutes', {
    resolve(provider, modelId) {
      if (disposing || registration === undefined || !Object.hasOwn(registeredProviders, provider)) return undefined;
      const profile = registeredProviders[provider];
      const model = profile.models.find((entry) => entry.id === modelId);
      if (model === undefined) return undefined;
      const adjustment = registeredOutbound[`${provider}/${modelId}`];
      return structuredClone({
        profile, model,
        ...(adjustment?.wireId === undefined ? {} : { wireId: adjustment.wireId }),
        ...(adjustment?.samplingParams === undefined ? {} : { samplingParams: adjustment.samplingParams }),
      });
    },
  });

  ctx.effect(() => () => {
    disposing = true;
    compaction.restore();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    registration?.();
    registration = undefined;
    registeredProviders = {};
    registeredOutbound = {};
  }, 'model-split: private route lifetime');

  function row() {
    return settings?.describe?.().find((entry) => entry.ns === NAMESPACE);
  }

  function ownershipScope() {
    const path = settings?.documentPath;
    if (typeof path !== 'string' || path.length === 0) return undefined;
    return JSON.stringify({ v: 1, entry: NAMESPACE, document: path, patch: path });
  }

  function loadManaged() {
    if (managedLoaded) return;
    const scope = ownershipScope();
    if (scope === undefined) return;
    managedLoaded = true;
    managed = readManagedState(resolved.statePath, scope);
  }

  function migrationOps() {
    const providers = row()?.user?.providers;
    if (providers === null || typeof providers !== 'object' || Array.isArray(providers)) return [];
    return Object.entries(managed ?? {}).flatMap(([provider, installed]) =>
      Object.hasOwn(providers, provider) && JSON.stringify(providers[provider]) === installed
        ? [{ op: 'unset', path: ['providers', provider] }] : []);
  }

  function scheduleFlush(delay = 0) {
    if (disposing) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      flush();
    }, delay);
    timers.add(timer);
  }

  function retryConflict() {
    if (attempts++ < MAX_ATTEMPTS) scheduleFlush(RETRY_MS);
  }

  const document = new ModelsDocument({
    path: resolved.path, catalog, onChange: () => flush(),
    // Before pi-ai's table loads there is nothing to inherit from, but the switch
    // itself is known now, so a document-wide opt-out does not have to wait.
    capabilities: emptyCapabilityCatalog({ automatic: resolved.inheritCapabilities }),
  });

  // pi-ai's own provider table is what records mid-conversation capabilities
  // (`supportsMidConvoSystemMessages` and the tool-update family). It is installed
  // with the harness rather than fetched, so it is read once and never refreshed.
  // `@earendil-works/pi-ai` is an optional peer, so a profile without it still loads
  // every route — `inheritCompat` just reports itself unresolved per entry.
  ctx.effect(() => {
    let cancelled = false;
    import('@earendil-works/pi-ai/providers/all').then(({ builtinProviders }) => {
      if (cancelled || disposing) return;
      document.setCapabilities(createCapabilityCatalog(builtinProviders, { automatic: resolved.inheritCapabilities }));
      scheduleFlush();
    }, (error) => {
      ctx.logger.warn('model-split: pi-ai capability table unavailable, so `inheritCompat` resolves nothing: %s', error?.message ?? error);
    });
    return () => { cancelled = true; };
  }, 'model-split: pi-ai capability catalog');

  async function flush() {
    if (disposing || !loaded || writing) return;
    const snapshot = document.snapshot;
    if (!snapshot.present) {
      applied = { state: 'absent', message: `no ${resolved.path} yet, so the existing provider configuration is untouched` };
      return;
    }
    if (snapshot.error !== null && snapshot.error !== undefined) {
      applied = { state: 'invalid', message: `${snapshot.error}; the last good routes remain in use` };
      return;
    }
    if (snapshot.text?.trim() === '' && pushed !== undefined && pushed !== '{}') {
      applied = { state: 'invalid', message: `${resolved.path} is empty; write an explicit {"version":1,"providers":{}} to remove routes` };
      return;
    }
    writing = true;
    let retry = false;
    try {
      loadManaged();
      const providers = snapshot.config.providers;
      const outbound = snapshot.outbound ?? {};
      const compactionTable = snapshot.compaction ?? {};
      const serialized = JSON.stringify(providers);
      const serializedOutbound = JSON.stringify(outbound);
      const serializedCompaction = JSON.stringify(compactionTable);
      const promptTable = snapshot.prompts ?? {};
      const serializedPrompts = JSON.stringify(promptTable);
      const removals = migrationOps();
      // Compaction is compared here as well: an edit that only retunes a
      // per-model policy leaves the routes byte-identical, and returning early
      // would leave the engines on the previous table until something unrelated
      // moved.
      if (serialized === pushed && serializedOutbound === appliedOutbound
        && serializedCompaction === appliedCompaction && serializedPrompts === appliedPrompts && removals.length === 0) {
        applied = { state: 'applied', message: null };
        return;
      }
      applied = { state: 'pending', message: null };
      // Validate before any legacy removal, then revoke ownership durably before mutation.
      createCustomAdapter(ctx).update(providers, outbound);
      if (removals.length > 0) {
        const scope = ownershipScope();
        const revision = row()?.revision;
        writeManagedState(resolved.statePath, {}, scope);
        managed = {};
        await settings.mutate(NAMESPACE, removals, revision);
        if (disposing) return;
      }
      custom.update(providers, outbound);
      try {
        const routes = Object.keys(providers);
        if (registration === undefined) {
          if (routes.length > 0) registration = ctx.llm.registerAdapter(routes, custom.adapter);
        } else registration.replace(routes);
      } catch (error) {
        custom.update(registeredProviders, registeredOutbound);
        throw error;
      }
      registeredProviders = structuredClone(providers);
      registeredOutbound = structuredClone(outbound);
      prompts.setTable(promptTable, providers);
      // Applied last, and after the routes are live: compaction policy is a
      // secondary concern, so it must never be able to block or roll back a
      // route update. `sweep()` discovers engines lazily, which also picks up an
      // engine mounted after this load.
      const retuned = compaction.setTable(compactionTable);
      if (retuned > 0) {
        ctx.logger.info(`model-split: applied ${compaction.policyCount} compaction policy(ies) to ${retuned} engine(s)`);
      }
      pushed = serialized;
      appliedOutbound = serializedOutbound;
      appliedCompaction = serializedCompaction;
      appliedPrompts = serializedPrompts;
      attempts = 0;
      applied = { state: 'applied', message: null };
    } catch (error) {
      if (!disposing) {
        applied = { state: 'rejected', message: String(error?.message ?? error) };
        ctx.logger.error('model-split: private route update failed');
        ctx.logger.error(error);
        retry = error?.code === 'DUPLICATE_ADAPTER';
      }
    } finally {
      writing = false;
      if (!disposing) {
        if (document.snapshot !== snapshot) scheduleFlush();
        else if (retry) retryConflict();
      }
    }
  }

  ctx.inject(['settings'], (scoped) => {
    const activeSettings = scoped.settings;
    settings = activeSettings;
    managedLoaded = false;
    managed = undefined;
    flush();
    return () => {
      if (settings === activeSettings) settings = undefined;
    };
  });

  // A preset mounts `compaction` when an Agent is composed, which is later than
  // the document load and repeats on every recompose. `agent/created` is emitted
  // after that setup completes, so sweeping here is what gives a freshly mounted
  // engine the current table; the already-known engines are a no-op.
  ctx.effect(() => ctx.on('agent/created', () => {
    if (disposing) return;
    const retuned = compaction.sweep();
    if (retuned > 0) {
      ctx.logger.info(`model-split: applied ${compaction.policyCount} compaction policy(ies) to ${retuned} newly mounted engine(s)`);
    }
  }), 'model-split: compaction policy sweep');

  const watcher = watch(resolved.path, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: resolved.debounceMs, pollInterval: 10 },
  });
  const reload = () => {
    readFile(resolved.path, 'utf8').then(
      (text) => document.observe(text),
      (error) => {
        if (error?.code === 'ENOENT') document.observe(null);
        else ctx.logger.warn(`model-split: cannot read ${resolved.path}: ${error.message}`);
      },
    ).catch((error) => ctx.logger.warn(`model-split: ignoring an unusable ${resolved.path}: %s`, error?.message ?? error));
  };
  watcher.on('all', reload);
  watcher.on('error', (error) => ctx.logger.warn('model-split: watcher error: %s', error?.message ?? error));
  ctx.effect(() => () => watcher.close(), 'model-split: models file watcher');

  async function refreshCatalog() {
    try {
      const result = await fetchCatalog({ etag: cached?.etag });
      if (disposing || result.notModified) return;
      writeCatalogCache(resolved.catalogPath, { dataset: result.dataset, etag: result.etag, url: result.url });
      catalog = createCatalogFromDataset(result.dataset);
      document.setCatalog(catalog);
    } catch (error) {
      ctx.logger.warn('model-split: keeping the cached catalog: %s', error?.message ?? error);
    }
  }
  if (resolved.refreshCatalog) ctx.effect(() => { refreshCatalog(); return () => {}; }, 'model-split: catalog refresh');
  document.load().then(() => { loaded = true; flush(); }, (error) => ctx.logger.error(error));

  function snapshotView(snapshot) {
    const routed = Object.entries(snapshot.config.providers).map(([provider, profile]) => ({
      provider, api: profile.api ?? null, baseURL: profile.baseURL ?? null,
      apiKeyEnv: profile.apiKeyEnv ?? null, models: profile.models.map((model) => model.id),
    }));
    const effective = {};
    for (const [provider, profile] of Object.entries(snapshot.config.providers)) {
      for (const model of profile.models) {
        const key = `${provider}/${model.id}`;
        effective[key] = {
          api: profile.api ?? null, name: model.name ?? null,
          contextWindow: model.contextWindow ?? null, maxTokens: model.maxTokens ?? null,
          input: model.input ?? null, reasoningEfforts: model.reasoningEfforts ?? null,
          // Effective, not declared: the block the route actually carries, after
          // `inheritCompat` merged pi-ai's per-model capabilities and after the
          // document's own overrides. This is what decides the transcript update
          // modes pi-ai reports, so an editor that shows only the declared value
          // cannot tell a route that inherited a capability from one that has
          // none.
          compat: model.compat ?? null,
          upstreamId: snapshot.outbound?.[key]?.wireId ?? model.id, cost: snapshot.outbound?.[key]?.cost ?? null,
          // Effective, not declared: this is the policy compaction will actually
          // run with, so a model that declares none shows null rather than
          // looking tuned by a default it does not carry.
          compaction: snapshot.compaction?.[key] ?? null,
          systemPrompt: snapshot.prompts?.[key] ?? null,
        };
      }
    }
    return { path: snapshot.path, revision: snapshot.revision, present: snapshot.present,
      document: snapshot.document, diagnostics: snapshot.diagnostics, error: snapshot.error, routed, effective, applied };
  }

  async function guarded(req, res, method) {
    // DSH 0.2 exposed a manual cross-origin rejection helper on Connection.
    // DSH 0.3 authorizes every WebServer route before dispatch (default policy
    // "required"); the Connection service no longer offers requestRejection.
    // Keep the old guard only when a host still provides it.
    const requestRejection = ctx.connection?.requestRejection;
    if (typeof requestRejection === 'function') {
      const rejection = requestRejection.call(ctx.connection, req);
      if (rejection !== undefined) { res.statusCode = rejection; res.end(); return undefined; }
    }
    if (req.method !== method) { res.statusCode = 405; res.setHeader('allow', method); res.end(); return undefined; }
    if (method !== 'POST') return {};
    if (String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
      sendJson(res, 415, { code: 'unsupported-media-type', message: 'content-type must be application/json' });
      return undefined;
    }
    let text;
    try { text = await readBoundedBody(req); } catch {
      sendJson(res, 400, { code: 'bad-request', message: 'request body unreadable' });
      return undefined;
    }
    if (text === null) { sendJson(res, 413, { code: 'payload-too-large', message: 'request body is too large' }); return undefined; }
    let body;
    try { body = JSON.parse(text); } catch {}
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(res, 400, { code: 'bad-request', message: 'request body must be a JSON object' });
      return undefined;
    }
    return body;
  }

  function route(suffix, method, handler) {
    // Legacy URLs remain valid for already-open clients during the rename.
    for (const prefix of ['dsh-oh-my-model', 'model-split']) {
      const path = `/${prefix}/${suffix}`;
      ctx.effect(() => ctx.webServer.register({ kind: 'exact', path, handler: async (req, res) => {
        const body = await guarded(req, res, method);
        if (body !== undefined) await handler(body, res);
      } }), `dsh-oh-my-model: ${method} ${path}`);
    }
  }

  route('credential', 'POST', async (body, res) => {
    const result = await credentialOperation(ctx, body);
    sendJson(res, result.status, result.payload);
  });
  // Discovering a provider's own model list is a request the page cannot make
  // itself: it is cross-origin, it needs the credential value, and the login
  // cookie must not be sent to a third party. The operation validates its own
  // body, so this route stays transport-only.
  route('models', 'POST', async (body, res) => {
    const result = await upstreamOperation(ctx, body);
    sendJson(res, result.status, result.payload);
  });
  route('describe', 'GET', (_body, res) => sendJson(res, 200, {
    ok: true, snapshot: snapshotView(document.snapshot), namespace: NAMESPACE, limits: { maxBodyBytes: MAX_BODY_BYTES },
  }));
  route('reload', 'POST', async (_body, res) => {
    const snapshot = await document.load();
    await flush();
    sendJson(res, 200, { ok: true, snapshot: snapshotView(snapshot) });
  });
  route('catalog', 'GET', (_body, res) => sendJson(res, 200, { ok: true, protocols: supportedProtocols(), providers: catalogSummary(catalog) }));
  route('validate', 'POST', (body, res) => {
    if (body.document === undefined) { sendJson(res, 400, { code: 'bad-request', message: 'document is required' }); return; }
    sendJson(res, 200, document.compile(body.document));
  });
  route('save', 'POST', async (body, res) => {
    if (body.document === undefined) { sendJson(res, 400, { code: 'bad-request', message: 'document is required' }); return; }
    try {
      const snapshot = await document.replace({ revision: body.revision, document: body.document });
      await flush();
      sendJson(res, 200, { ok: true, snapshot: snapshotView(snapshot) });
    } catch (error) {
      if (error instanceof RevisionConflictError) {
        sendJson(res, 409, { code: 'revision-conflict', message: error.message, snapshot: snapshotView(error.snapshot) });
      } else if (error instanceof ModelSplitError) {
        sendJson(res, 400, { code: 'invalid-document', path: error.path, message: error.detail });
      } else {
        ctx.logger.error(error);
        sendJson(res, 500, { code: 'save-failed', message: String(error?.message ?? error) });
      }
    }
  });
}
