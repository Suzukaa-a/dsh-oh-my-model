/**
 * Upstream model discovery: derive a provider's model-list endpoint, fetch it,
 * and normalize the answer into the editor's `{ id, name? }` rows.
 *
 * This is the I/O half of the "Fetch upstream models" button, and apart from the
 * one request it is pure: the fetch implementation is injectable, exactly like
 * `catalog-source.js`, so the tests never touch the network.
 *
 * The answers are not ours. An OpenAI-compatible gateway answers
 * `{ data: [...] }`, Anthropic answers `{ data: [...] }` with a
 * `display_name`, and a local gateway cheerfully answers a bare array, so the
 * envelope is read generously. Model ids are *not* read generously: an id becomes
 * a document key that has to stay addressable as `provider/model`, and one
 * carrying whitespace would compile to a route the editor can never name.
 *
 * Two rules shape everything else here. The API key is a value this module
 * receives, puts in exactly one request header, and never returns, echoes, or
 * logs — so no response text is built from anything but the URL, a status, and
 * fixed sentences. And the provider card is hand-written configuration, not a
 * trusted caller, so the request body is validated here rather than relying on
 * the route's own guards.
 * @module dsh-oh-my-model/upstream-models
 */

import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment';

/** How long one upstream list request may take before it is abandoned. */
export const UPSTREAM_TIMEOUT_MS = 15000;

/** The protocols a provider card can carry; a card cannot configure any other. */
const SUPPORTED_APIS = Object.freeze(['openai-completions', 'openai-responses', 'anthropic-messages']);

/** Anthropic's model list lives under `/v1`, but pi-ai stores its bare origin. */
const ANTHROPIC_VERSION = '2023-06-01';

/** A hostile or broken upstream must not be able to flood the editor. */
const MAX_MODELS = 2000;

/** The keys an upstream entry may name its model with, in trust order. */
const ID_KEYS = Object.freeze(['id', 'model', 'modelId', 'slug', 'name']);

/** The human labels an upstream entry may carry, in trust order. */
const NAME_KEYS = Object.freeze(['name', 'display_name', 'displayName', 'label']);

/**
 * Derive the model-list endpoint for one provider.
 *
 * The base URL is whatever the card holds, and cards are written by hand: one
 * with a trailing slash, one that already names `/models`, and an Anthropic card
 * whose base is the bare origin (`https://api.anthropic.com`, which is what
 * pi-ai's builtin table stores) all have to land on the endpoint the provider
 * documents.
 *
 * Credentials, query strings, and fragments are refused rather than stripped. A
 * base URL is user configuration, and one carrying a key would put that key into
 * a URL that is returned to the page.
 * @param baseURL - the provider's base URL.
 * @param api - one of {@link SUPPORTED_APIS}.
 * @returns the absolute model-list URL.
 * @throws {TypeError} when the api or the URL cannot produce a safe endpoint.
 */
export function deriveModelsUrl(baseURL, api) {
  if (typeof api !== 'string' || !SUPPORTED_APIS.includes(api)) {
    throw new TypeError(`model-split: unsupported upstream api ${JSON.stringify(api)}; expected one of ${SUPPORTED_APIS.join(', ')}`);
  }
  if (typeof baseURL !== 'string' || baseURL.trim() === '') {
    throw new TypeError('model-split: baseURL must be a non-empty string');
  }
  let url;
  try {
    url = new URL(baseURL.trim());
  } catch {
    throw new TypeError(`model-split: baseURL ${JSON.stringify(baseURL)} is not an absolute URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError(`model-split: baseURL must use http or https, not ${url.protocol}`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new TypeError('model-split: baseURL must not carry a username or password');
  }
  if (url.search !== '') throw new TypeError('model-split: baseURL must not carry a query string');
  if (url.hash !== '') throw new TypeError('model-split: baseURL must not carry a fragment');
  // Trailing slashes are punctuation, not path: `/v1/` and `/v1` name the same
  // base, and appending to the former would produce `/v1//models`.
  const pathname = url.pathname.replace(/\/+$/, '');
  if (pathname === '') {
    // A bare origin only means "the API root" for the anthropic protocol; an
    // OpenAI-compatible base already carries its own prefix.
    url.pathname = api === 'anthropic-messages' ? '/v1/models' : '/models';
  } else {
    url.pathname = pathname.endsWith('/models') ? pathname : `${pathname}/models`;
  }
  return url.toString();
}

/** First usable string under any of the given keys, trimmed. */
function firstString(record, keys) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
}

/**
 * One upstream entry, or `undefined` when it cannot become a model id.
 *
 * Whitespace is the one hard rejection: the id is used as a document key and as
 * the wire identity, and neither can carry it.
 */
function normalizeEntry(entry) {
  if (typeof entry === 'string') {
    const id = entry.trim();
    return id === '' || /\s/.test(id) ? undefined : { id };
  }
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
  const id = firstString(entry, ID_KEYS);
  if (id === undefined || /\s/.test(id)) return undefined;
  const name = firstString(entry, NAME_KEYS);
  // A label that repeats the id is noise, and the editor already shows the id in
  // monospace; emitting it as a secondary line would just duplicate the row.
  return name === undefined || name === id ? { id } : { id, name };
}

/**
 * Normalize one upstream model list into the editor's entry shape.
 *
 * The envelope is whatever the provider answered — a bare array, `{ data }`,
 * or `{ models }`. Anything else is reported as "no list" rather than as an
 * empty list, because an unrecognized body is a failed request, not a provider
 * with zero models.
 * @param payload - the parsed upstream JSON.
 * @returns `[{ id, name? }]` in upstream order, or `undefined` when no list
 *   shape is present.
 */
export function normalizeUpstreamModels(payload) {
  let list;
  if (Array.isArray(payload)) list = payload;
  else if (payload !== null && typeof payload === 'object' && Array.isArray(payload.data)) list = payload.data;
  else if (payload !== null && typeof payload === 'object' && Array.isArray(payload.models)) list = payload.models;
  else return undefined;
  const models = [];
  const seen = new Set();
  for (const entry of list) {
    const model = normalizeEntry(entry);
    // Duplicates keep the first occurrence: that is the order the provider
    // declared, and a later repeat of an id is not new information.
    if (model === undefined || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
    if (models.length === MAX_MODELS) break;
  }
  return models;
}

let builtinTable;

/**
 * The pi-ai builtin base URL for a provider id, if pi-ai is installed.
 *
 * `@earendil-works/pi-ai` is an optional peer, so a profile without it still
 * serves every route — it just cannot fall back to a builtin base URL. The table
 * is read once and cached: it is installed with the harness, not fetched, and an
 * import that failed now will fail identically later.
 * @param provider - the provider id from the request, if any.
 * @returns the base URL, or `undefined`.
 */
async function builtinBaseUrl(provider) {
  if (provider === undefined) return undefined;
  if (builtinTable === undefined) {
    builtinTable = import('@earendil-works/pi-ai/providers/all')
      .then(({ builtinProviders }) => new Map(builtinProviders({}).map((entry) => [entry.id, entry.baseUrl])))
      .catch(() => new Map());
  }
  const baseUrl = (await builtinTable).get(provider);
  return typeof baseUrl === 'string' && baseUrl.trim() !== '' ? baseUrl : undefined;
}

/** Validate the request body ourselves; the route's guards are transport only. */
function parseRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'the request body must be a JSON object' };
  }
  for (const field of ['provider', 'api', 'baseURL', 'apiKeyEnv']) {
    if (body[field] !== undefined && typeof body[field] !== 'string') {
      return { error: `body.${field} must be a string` };
    }
  }
  let headers;
  if (body.headers !== undefined) {
    const raw = body.headers;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype) {
      return { error: 'body.headers must be a plain object of string values' };
    }
    headers = {};
    for (const [name, value] of Object.entries(raw)) {
      if (typeof value !== 'string') return { error: `body.headers.${name} must be a string` };
      // Reject a header fetch would refuse here, so a typo in the card is a 400
      // that names the field instead of an unreachable-upstream 502.
      try {
        new Headers([[name, value]]);
      } catch {
        return { error: `body.headers.${name} is not a valid header name or value` };
      }
      headers[name] = value;
    }
  }
  const api = body.api === undefined || body.api.trim() === '' ? 'openai-completions' : body.api;
  if (!SUPPORTED_APIS.includes(api)) {
    return { error: `body.api must be one of ${SUPPORTED_APIS.join(', ')}, not ${JSON.stringify(api)}` };
  }
  return {
    value: {
      // An empty field means "not given": the editor sends a section's current
      // values, and a card being written for the first time has empty strings.
      provider: typeof body.provider === 'string' && body.provider.trim() !== '' ? body.provider.trim() : undefined,
      api,
      baseURL: typeof body.baseURL === 'string' && body.baseURL.trim() !== '' ? body.baseURL.trim() : undefined,
      apiKeyEnv: typeof body.apiKeyEnv === 'string' && body.apiKeyEnv.trim() !== '' ? body.apiKeyEnv.trim() : undefined,
      headers,
    },
  };
}

/**
 * The credential value behind a reference name.
 *
 * Same order as `custom.js`'s `resolveApiKey`: the credentials store first, the
 * launch environment second, so a value set in Settings is found exactly where
 * the route itself would find it. A store rejection is treated as "not there";
 * a missing credential has its own error, and a store failure must not turn into
 * an upstream request without auth.
 * @param ctx - the plugin context.
 * @param ref - the credential reference name.
 * @returns the secret, or `undefined`.
 */
async function resolveCredential(ctx, ref) {
  let hit;
  try {
    hit = await ctx.get?.('credentials')?.resolve(ref);
  } catch {
    hit = undefined;
  }
  if (typeof hit?.value === 'string' && hit.value !== '') return hit.value;
  let ambient;
  try {
    ambient = launchEnvironmentOf(ctx).get(ref)?.value;
  } catch {
    ambient = undefined;
  }
  return typeof ambient === 'string' && ambient !== '' ? ambient : undefined;
}

/**
 * Build the upstream request headers.
 *
 * `accept` and the protocol's auth header are defaults; the caller's dictionary
 * is applied last so a gateway that wants a header spelled differently can
 * override it. Names collide case-insensitively, and one header must not be sent
 * twice under two spellings.
 * @param api - the resolved protocol.
 * @param key - the resolved secret, or `undefined` for a keyless gateway.
 * @param callerHeaders - the validated caller dictionary.
 * @returns a plain header object for `fetch`.
 */
function upstreamHeaders(api, key, callerHeaders) {
  const table = new Map();
  const set = (name, value) => table.set(name.toLowerCase(), [name, value]);
  set('accept', 'application/json');
  if (key !== undefined) {
    if (api === 'anthropic-messages') {
      set('x-api-key', key);
      set('anthropic-version', ANTHROPIC_VERSION);
    } else {
      set('authorization', `Bearer ${key}`);
    }
  }
  for (const [name, value] of Object.entries(callerHeaders ?? {})) set(name, value);
  return Object.fromEntries(table.values());
}

/**
 * A response must never carry the key, however a message was assembled.
 * A resolved secret cannot legitimately appear in an error text, so any
 * occurrence is redacted rather than trusted.
 */
function redact(text, secret) {
  return secret === undefined ? text : text.split(secret).join('[redacted]');
}

/**
 * Fetch and normalize one provider's upstream model list.
 *
 * Endpoint, headers, and body validation all live in this module so the route
 * stays a two-line adapter, and the fetch implementation is injectable so the
 * whole contract is testable without a network.
 * @param ctx - the plugin context.
 * @param body - the request body (validated here).
 * @param options - `{ fetchImpl?, timeoutMs? }`.
 * @returns `{ status, payload }`: the success list, or
 *   `{ ok: false, code, message }` with a status.
 */
export async function upstreamOperation(ctx, body, options = {}) {
  let key;
  const fail = (status, code, message) => ({ status, payload: { ok: false, code, message: redact(message, key) } });

  const request = parseRequest(body);
  if (request.error !== undefined) return fail(400, 'invalid-upstream-request', `model-split: ${request.error}`);
  const { provider, api, headers } = request.value;
  let { baseURL } = request.value;

  if (baseURL === undefined) baseURL = await builtinBaseUrl(provider);
  if (baseURL === undefined) {
    return fail(400, 'missing-upstream-base-url', provider === undefined
      ? 'model-split: this provider has no baseURL and no builtin base URL to fall back on'
      : `model-split: provider ${provider} has no baseURL and no builtin base URL to fall back on`);
  }

  let url;
  try {
    url = deriveModelsUrl(baseURL, api);
  } catch (error) {
    return fail(400, 'invalid-upstream-request', error.message);
  }

  const { apiKeyEnv } = request.value;
  if (apiKeyEnv !== undefined) {
    key = await resolveCredential(ctx, apiKeyEnv);
    if (key === undefined) {
      return fail(400, 'missing-credential', `model-split: credential ${apiKeyEnv} is not configured`);
    }
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  let response;
  try {
    response = await fetchImpl(url, {
      headers: upstreamHeaders(api, key, headers),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    // An abort is this call's own deadline, never a network verdict: the upstream
    // may well have been reachable and merely slow.
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.code === 'ABORT_ERR') {
      return fail(504, 'upstream-timeout', `model-split: the upstream at ${url} did not answer within ${Math.round(timeoutMs / 1000)} s`);
    }
    return fail(502, 'upstream-unreachable', `model-split: the upstream at ${url} could not be reached: ${error?.message ?? error}`);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return fail(502, 'upstream-unauthorized', `model-split: the upstream at ${url} rejected the credentials (HTTP ${response.status})`);
    }
    if (response.status === 404) {
      return fail(502, 'upstream-not-found', `model-split: the upstream at ${url} has no model list (HTTP 404)`);
    }
    return fail(502, 'upstream-http-error', `model-split: the upstream at ${url} answered HTTP ${response.status}`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return fail(502, 'upstream-invalid-response', `model-split: the upstream at ${url} did not answer JSON`);
  }
  const models = normalizeUpstreamModels(payload);
  if (models === undefined) {
    return fail(502, 'upstream-invalid-response', `model-split: the upstream at ${url} answered JSON without a model list`);
  }
  // `url` is derived from user configuration, so it is safe to return; no part
  // of the request (headers, key) is echoed back.
  return { status: 200, payload: { ok: true, models, count: models.length, url } };
}
