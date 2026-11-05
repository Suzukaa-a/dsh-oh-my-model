/**
 * The model-split compiler: a plain, dependency-free transform from the
 * user-facing models document to `@deepseek-ai/dsh-llm-pi-ai` provider
 * configuration.
 *
 * The models document is the *source* form:
 *
 * ```json
 * {
 *   "version": 1,
 *   "providers": {
 *     "gateway": {
 *       "apiKeyEnv": "GATEWAY_API_KEY",
 *       "baseURL": "https://gateway.example/v1",
 *       "models": {
 *         "gpt-5": { "inherit": "openai/gpt-5" },
 *         "gpt-5-fast": { "aliasOf": "gpt-5", "name": "GPT-5 Fast", "maxTokens": 4096 }
 *       }
 *     }
 *   }
 * }
 * ```
 *
 * `inherit` clones catalog metadata from an installed pi-ai provider/model, so
 * a custom gateway can serve a known model without restating its window,
 * modalities, and reasoning levels. `aliasOf` composes another entry of the
 * *same* provider, so a family of near-identical routes costs one declaration.
 * The compiled form is exactly what the official pi-ai plugin consumes:
 * `{ providers: { <id>: { ...profile, models: [ { id, ...metadata } ] } } }`.
 *
 * Nothing here imports anything. The installed catalog is injected as a
 * {@link Catalog}; {@link ./catalog.js} adapts the real pi-ai catalog, and the
 * tests inject a fixture. That keeps the compiler runnable in a plain Node
 * process with no harness packages on the resolution path.
 *
 * Failure policy: a structurally broken document throws — it cannot be
 * compiled at all, and a save carrying one must be refused. A broken *entry*
 * (an unknown `inherit` reference, an alias cycle, a bad field type) is a
 * {@link Diagnostic}: the entry is dropped, every other entry still compiles,
 * and the UI can point at the offending path without losing the rest.
 * @module dsh-oh-my-model/core
 */

/** The only supported document version. */
export const MODELS_VERSION = 1;

/** A brand-new, empty source document. */
export const EMPTY_MODELS_FILE = Object.freeze({ version: MODELS_VERSION, providers: {} });

/**
 * Provider profile fields the compiler copies through to pi-ai verbatim.
 * `models` is built separately, and `api`/`baseURL` are listed here because a
 * custom route may declare them directly.
 */
export const PROVIDER_FIELDS = Object.freeze([
  'apiKeyEnv', 'displayName', 'api', 'baseURL', 'compat',
  'defaultContextWindow', 'defaultMaxTokens', 'defaultInput', 'headers',
  'reasoning', 'thinkingBudgets', 'cacheRetention', 'transport', 'timeoutMs',
  'websocketConnectTimeoutMs', 'streamIdleTimeoutMs', 'maxRequestImageBytes',
  'requestImagePixelBudget', 'requestImageMaxBytes', 'retryPolicy',
  'modelOverrides',
]);

/**
 * Model metadata fields a source entry may set. This is exactly what the
 * pi-ai route profile accepts for a model — the plugin's model schema carries
 * no `cost` and no `reasoning` (that one is a provider field), so neither can
 * survive a round trip and neither is copied from a catalog entry.
 */
export const MODEL_FIELDS = Object.freeze([
  'name', 'contextWindow', 'maxTokens', 'input', 'reasoningEfforts', 'compat',
]);

/**
 * Source-entry keywords that are instructions to the compiler, not pi-ai route
 * fields. `samplingParams`, `upstreamId`, and `cost` are applied at request
 * time (see {@link ./outbound.js}) rather than emitted into the compiled
 * profile, because the adapter rebuilds each model from a fixed field list and
 * would drop them — so emitting them would describe an effect they do not have.
 *
 * `cost` is the clearest case: the route profile's model schema has no `cost`
 * key at all (`modelFields` in the adapter is name, contextWindow, maxTokens,
 * input, reasoningEfforts, compat) and the adapter sets `cost` from its own
 * installed catalog, so a value here could never reach pi-ai through the
 * profile. It travels in the same request-time table as the other two.
 */
export const ENTRY_KEYWORDS = Object.freeze(['inherit', 'aliasOf', 'disabled', 'samplingParams', 'upstreamId', 'cost', 'compaction', 'inheritCompat', 'systemPrompt']);

/**
 * Fields one model's `compaction` object may set. This is exactly the
 * per-target policy `@deepseek-ai/dsh-compaction-basic` resolves before scaling
 * it to the routed model's capacity, so a value declared here means the same
 * thing it would mean in that plugin's own `modelPolicies` entry.
 */
export const COMPACTION_POLICY_FIELDS = Object.freeze([
  'thresholdRatio', 'headroomTokens', 'retainRatio', 'retainTokens',
  'maxTokens', 'summarizationProvider', 'summarizationModel',
  'compactionRetries', 'maxOverflowRetries',
]);

/**
 * The window fraction compaction-basic uses when a target declares none. Used
 * only to lint a document that overrides a ratio without restating the cap, so
 * the checks below can explain themselves instead of silently passing.
 */
const ASSUMED_THRESHOLD_RATIO = 0.8;

/** Provider-section keywords that are instructions to the compiler. */
export const PROVIDER_KEYWORDS = Object.freeze(['models', 'disabled']);

/**
 * Provider ids must stay free of `/` and whitespace: `inherit` splits its
 * `provider/model` reference at the first slash, so a provider id containing
 * one would make the reference ambiguous. Model ids may contain `/` — real
 * catalog ids do (`openrouter` ships `deepseek/deepseek-chat-v3.1`), and a
 * reference still parses, because only the first slash separates the two.
 */
const PROVIDER_ID_PATTERN = /^[^\s/]+$/;
const MODEL_ID_PATTERN = /^\S+$/;

/**
 * A structural failure that makes the whole document uncompilable. The host
 * refuses to persist a save that raises one, so a bad editor draft can never
 * replace a working file.
 */
export class ModelSplitError extends Error {
  /**
   * @param detail - human-readable problem statement, without the path.
   * @param path - dotted path of the offending node, for the UI.
   */
  constructor(detail, path = '$') {
    super(`${path}: ${detail}`);
    this.name = 'ModelSplitError';
    this.path = path;
    this.detail = detail;
  }
}

/** Whether a value is a plain JSON object (not null, not an array). */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Set one own property, whatever the key is.
 *
 * A document is JSON, so `__proto__` is a legal key in it — but a plain
 * assignment would invoke the prototype setter instead of storing it. That made
 * a model named `__proto__` vanish from the compiled output, and let a nested
 * `{"__proto__":{"disabled":true}}` hand its siblings an inherited `disabled`
 * flag: silent, and the document is user input.
 *
 * `defineProperty` always creates an own enumerable property, so the key
 * survives `Object.keys`, `JSON.stringify`, and a deep comparison, and the
 * object keeps its ordinary prototype — which a null-prototyped object would
 * not, and consumers do compare these documents by value.
 */
function setKey(target, key, value) {
  Object.defineProperty(target, key, {
    value, enumerable: true, configurable: true, writable: true,
  });
  return target;
}

/**
 * How deep a document may nest before it is refused.
 *
 * The grammar needs three levels (`providers.<id>.models.<id>`); pi-ai route
 * fields are flat. A few hundred is far more than anything legitimate, and the
 * limit exists because this walks user input recursively: a 42 KB file of nested
 * objects was enough to overflow the stack, and an exception thrown out of a
 * file-watch callback is an unhandled rejection rather than a diagnostic.
 */
const MAX_DEPTH = 256;

/** Deep-clone a JSON value without depending on any harness package. */
export function cloneJson(value, depth = 0) {
  if (value === null || typeof value !== 'object') {
    // `Infinity` and `NaN` are not JSON. They arrive from a hand-edited file,
    // where `1e309` is a legal literal that parses to `Infinity` — and they do
    // not survive the round trip: `JSON.stringify` writes `null`, so a number
    // field silently becomes "unset" on the next save, and a rate that reaches
    // pi-ai's pricing multiplication turns every cost into `NaN`. Refused here
    // rather than in each field's validator, because this is the one point every
    // value in a document passes through.
    if (typeof value === 'number' && !Number.isFinite(value)) {
      // Name it as the literal the user wrote would have looked: `String(Infinity)`
      // is "Infinity", but the file said something like `1e309`, and
      // `JSON.stringify` would reduce it to `null` — so say what it became.
      fail('$', `${String(value)} is not a finite JSON number (a literal such as 1e309 overflows when parsed, and would be written back as null)`);
    }
    return value;
  }
  if (depth > MAX_DEPTH) {
    fail('$', `nests more than ${MAX_DEPTH} levels deep, which is far past anything this grammar can describe`);
  }
  if (Array.isArray(value)) return value.map((item) => cloneJson(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value)) setKey(out, key, cloneJson(item, depth + 1));
  return out;
}

/**
 * Whether a value survives a JSON round trip (so it can go on the wire).
 * @param value - the candidate.
 * @param depth - internal recursion counter, bounded by {@link MAX_DEPTH}.
 */
export function isJsonValue(value, depth = 0) {
  if (value === null) return true;
  const kind = typeof value;
  if (kind === 'string' || kind === 'boolean') return true;
  if (kind === 'number') return Number.isFinite(value);
  if (depth > MAX_DEPTH) return false;
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1));
  if (isRecord(value)) return Object.values(value).every((item) => isJsonValue(item, depth + 1));
  return false;
}

/** Stable, order-insensitive deep equality for parsed JSON documents. */
export function deepEqualJson(left, right) {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => deepEqualJson(item, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && deepEqualJson(left[key], right[key]));
}

function fail(path, message) {
  throw new ModelSplitError(message, path);
}

/**
 * Per-million token rates, in pi-ai's spelling.
 *
 * `input` and `output` are required because a rate card without them prices
 * nothing; the cache rates are optional and default to zero at the consumer.
 * @param value - the declared cost.
 * @param path - where it was declared, for the diagnostic.
 * @returns a normalized `{ input, output, cacheRead?, cacheWrite? }`.
 * @throws {ModelSplitError} when a rate is not a finite, non-negative number.
 */
/** The cost keys this grammar accepts, in pi-ai's spelling. */
const COST_FIELDS = Object.freeze(['input', 'output', 'cacheRead', 'cacheWrite']);

/**
 * Complete an *inherited* cost into the four-rate shape.
 *
 * Lenient where {@link normalizeCost} is strict, and deliberately so: a cost the
 * author wrote is theirs to get wrong and worth reporting, while a cost that came
 * from the catalog is not under this plugin's control. What matters either way is
 * the invariant — pi-ai multiplies all four rates while pricing a response, so a
 * missing one yields a `NaN` or `null` total rather than a free one.
 * @param cost - a resolved cost of unknown completeness.
 * @returns a four-rate cost.
 */
function completeCost(cost) {
  const rate = (name) => (typeof cost[name] === 'number' && Number.isFinite(cost[name]) ? cost[name] : 0);
  return {
    input: rate('input'),
    output: rate('output'),
    cacheRead: rate('cacheRead'),
    cacheWrite: rate('cacheWrite'),
  };
}

/**
 * Per-million token rates, in pi-ai's spelling.
 *
 * All four rates are always present in the result. pi-ai does arithmetic on
 * every one of them while pricing a response, so an omitted rate would not mean
 * "free" — it would produce `NaN` for the total, reported to the user as the
 * cost of the request. Zero is the only safe spelling of "no charge", and it is
 * also what pi-ai itself uses for an unknown model.
 *
 * `cacheRead`/`cacheWrite` may be omitted by the author and default to zero;
 * `input`/`output` may not, because a rate card without them prices nothing and
 * saying so is more useful than four zeros.
 * @param value - the declared cost.
 * @param path - where it was declared, for the diagnostic.
 * @returns a normalized four-rate cost.
 * @throws {ModelSplitError} when a rate is not a finite, non-negative number or
 *   the required two are missing.
 */
function normalizeCost(value, path) {
  if (!isRecord(value)) fail(path, 'must be an object of per-million token rates');
  for (const field of unknownKeys(value, COST_FIELDS)) {
    const suggestion = field.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
    fail(
      `${path}.${field}`,
      `is not a rate this grammar accepts (${COST_FIELDS.join(', ')})${COST_FIELDS.includes(suggestion) ? ` — did you mean "${suggestion}"?` : ''}`,
    );
  }
  const rate = (name, required) => {
    const number = value[name];
    if (number === undefined) {
      if (required) fail(path, `must state both "input" and "output" rates; a rate card without them prices nothing`);
      return 0;
    }
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0) {
      fail(`${path}.${name}`, 'must be a finite number of tokens per million, and not negative');
    }
    return number;
  };
  return {
    input: rate('input', true),
    output: rate('output', true),
    cacheRead: rate('cacheRead', false),
    cacheWrite: rate('cacheWrite', false),
  };
}

function requireString(value, path) {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'must be a non-empty string');
  return value.trim();
}

function splitReference(value, path) {
  const reference = requireString(value, path);
  const slash = reference.indexOf('/');
  if (slash <= 0 || slash === reference.length - 1) fail(path, 'must use the "provider/model" form');
  return [reference.slice(0, slash), reference.slice(slash + 1)];
}

/**
 * Normalize a parsed document's structure: the root, the version, and every
 * provider/model container. Field-level problems are left to
 * {@link compileModelsFile} so they degrade to diagnostics instead of losing
 * the whole document.
 *
 * Unknown *root* fields are reported before they are dropped. Normalization
 * output is what a save persists, so silently dropping one would delete the
 * user's text on the next save — the one case where a warning is not enough.
 * @param value - parsed JSON.
 * @param diagnostics - collects the report; omitted by callers that only want
 *   the normalized shape.
 * @returns a cloned `{ version, providers }` skeleton.
 * @throws {ModelSplitError} when the document cannot be read as a models document.
 */
export function normalizeModelsFile(value, diagnostics) {
  if (!isRecord(value)) fail('$', 'must be a JSON object');
  for (const field of unknownKeys(value, ['version', 'providers'])) {
    diagnostics?.push({
      severity: 'warning',
      path: field,
      message: 'unknown root field; saving this document would drop it',
    });
  }
  if (value.version !== undefined && value.version !== MODELS_VERSION) {
    fail('version', `must be ${MODELS_VERSION} when present`);
  }
  if (value.providers === undefined) fail('providers', 'is required');
  if (!isRecord(value.providers)) fail('providers', 'must be an object keyed by provider id');

  const providers = {};
  for (const [providerId, rawProvider] of Object.entries(value.providers)) {
    const path = `providers.${providerId}`;
    if (providerId.trim() === '') fail('providers', 'must not contain an empty provider id');
    if (!PROVIDER_ID_PATTERN.test(providerId)) fail(path, 'provider ids must not contain whitespace or "/"');
    if (!isRecord(rawProvider)) fail(path, 'must be an object');
    if (rawProvider.models === undefined) fail(`${path}.models`, 'is required');
    if (!isRecord(rawProvider.models)) fail(`${path}.models`, 'must be an object keyed by model id');
    const models = {};
    for (const [modelId, entry] of Object.entries(rawProvider.models)) {
      const modelPath = `${path}.models.${modelId}`;
      if (modelId.trim() === '') fail(`${path}.models`, 'must not contain an empty model id');
      if (!MODEL_ID_PATTERN.test(modelId)) fail(modelPath, 'model ids must not contain whitespace');
      if (!isRecord(entry)) fail(modelPath, 'must be an object');
      setKey(models, modelId, cloneJson(entry));
    }
    setKey(providers, providerId, { ...cloneJson(rawProvider), models });
  }
  return { version: MODELS_VERSION, providers };
}

function unknownKeys(source, known) {
  return Object.keys(source).filter((key) => !known.includes(key));
}

function reasoningEffortsFromCatalog(entry) {
  if (entry.reasoning !== true) return undefined;
  const levels = entry.thinkingLevelMap;
  if (!isRecord(levels)) return undefined;
  const efforts = {};
  for (const [level, wire] of Object.entries(levels)) {
    if (typeof wire === 'string') efforts[level] = wire;
    else if (wire === null && level === 'off') efforts[level] = null;
  }
  return Object.keys(efforts).length > 0 ? efforts : undefined;
}

/**
 * Metadata inherited from one installed catalog entry, plus the wire protocol
 * it speaks so a custom provider can infer its own `api`.
 *
 * `compat` is deliberately NOT inherited. pi-ai applies a catalog entry's
 * compat by itself when that provider is the route, and the plugin refuses to
 * let a route restate the vendor-specific switches (`compat
 * "supportsOpenAIGrammarTools", which is not configurable here`), so copying
 * them onto a custom gateway would break that route. A route that genuinely
 * needs a switch declares `compat` explicitly.
 *
 * `cost` *is* inherited, as pass-through metadata: it is the vendor's list
 * price, and a gateway may bill differently, so a route that knows its real
 * rates declares its own `cost` and that wins. Note that the harness does not
 * currently report spend, so this is descriptive — see the note on
 * {@link ENTRY_KEYWORDS}.
 */
function metadataFromCatalog(catalog, provider, model, path) {
  if (!catalog.hasProvider(provider)) fail(path, `the catalog has no provider "${provider}"`);
  const entry = catalog.getModel(provider, model);
  if (entry === undefined) fail(path, `the catalog has no model "${provider}/${model}"`);
  const metadata = {};
  if (entry.name !== undefined) metadata.name = entry.name;
  if (entry.contextWindow !== undefined) metadata.contextWindow = entry.contextWindow;
  if (entry.maxTokens !== undefined) metadata.maxTokens = entry.maxTokens;
  if (Array.isArray(entry.input)) metadata.input = [...entry.input];
  const efforts = reasoningEffortsFromCatalog(entry);
  if (efforts !== undefined) metadata.reasoningEfforts = efforts;
  return {
    metadata,
    api: typeof entry.api === 'string' ? entry.api : undefined,
    // Returned beside the metadata, not inside it: cost is resolved like any
    // other inherited field but must never reach the compiled profile.
    cost: entry.cost !== undefined ? cloneJson(entry.cost) : undefined,
  };
}

/**
 * One compat object, with the entry's own declarations merged over a base.
 *
 * Shallow-merged rather than replaced: `compat` travels as a block of switches,
 * and a document that inherits the block from pi-ai's catalog must be able to
 * flip or clear one flag without restating the rest — restating them is exactly
 * how a document silently drifts from the capability it claims to have. A
 * declared `null` clears one inherited flag explicitly, which `false` also does;
 * both mean "this route does not have it".
 */
function mergeCompat(base, declared) {
  if (!isRecord(base)) return cloneJson(declared);
  if (!isRecord(declared)) return cloneJson(declared);
  const merged = { ...cloneJson(base) };
  for (const [key, value] of Object.entries(declared)) setKey(merged, key, cloneJson(value));
  return merged;
}

function applyOverrides(metadata, entry, path, diagnostics) {
  const next = cloneJson(metadata);
  for (const field of MODEL_FIELDS) {
    if (entry[field] === undefined) continue;
    next[field] = field === 'compat' ? mergeCompat(next.compat, entry.compat) : cloneJson(entry[field]);
  }


  if (next.name !== undefined && (typeof next.name !== 'string' || next.name.trim() === '')) {
    fail(`${path}.name`, 'must be a non-empty string');
  }
  for (const field of ['contextWindow', 'maxTokens']) {
    const value = next[field];
    if (value !== undefined && (!Number.isInteger(value) || value <= 0)) {
      fail(`${path}.${field}`, 'must be a positive integer');
    }
  }
  if (next.input !== undefined) {
    const valid = Array.isArray(next.input) && next.input.length > 0
      && next.input.every((item) => item === 'text' || item === 'image');
    if (!valid) fail(`${path}.input`, 'must be a non-empty array containing only "text" or "image"');
  }
  if (next.reasoningEfforts !== undefined && next.reasoningEfforts !== false && !isRecord(next.reasoningEfforts)) {
    fail(`${path}.reasoningEfforts`, 'must be false or an object mapping level to wire spelling');
  }
  if (entry.samplingParams !== undefined) {
    if (!isRecord(entry.samplingParams)) {
      fail(`${path}.samplingParams`, 'must be an object of extra request-body fields');
    }
    if (!isJsonValue(entry.samplingParams)) {
      fail(`${path}.samplingParams`, 'must contain only JSON values');
    }
    if (Object.keys(entry.samplingParams).length === 0) {
      diagnostics.push({
        severity: 'warning',
        path: `${path}.samplingParams`,
        message: 'is empty, so it adds nothing to the request',
      });
    }
  }
  for (const field of unknownKeys(entry, [...MODEL_FIELDS, ...ENTRY_KEYWORDS])) {
    diagnostics.push({
      severity: 'warning',
      path: `${path}.${field}`,
      message: 'unknown field is ignored',
    });
  }
  return next;
}

/**
 * How many `aliasOf` hops one entry may follow.
 *
 * `visiting` detects a *cycle*, which bounds recursion only when the chain loops
 * back on itself. A straight chain — a→b→c→… 3,000 links deep — never repeats a
 * key, so it recursed once per link and exhausted the stack. The failure was
 * raised while adopting a save, after the file had been replaced, which destroyed
 * the working document; the guard belongs here, where the document can still be
 * refused with its predecessor intact. No legitimate document aliases its way
 * through more than a handful of entries.
 */
const MAX_ALIAS_HOPS = 64;

/** Resolve one model entry, following `inherit` and `aliasOf` to its metadata. */
function resolveModel(providerId, modelId, models, catalog, capabilities, diagnostics, visiting, declaredApi) {
  const path = `providers.${providerId}.models.${modelId}`;
  const entry = models[modelId];
  if (visiting.has(modelId)) fail(`${path}.aliasOf`, `alias cycle through "${modelId}"`);
  if (visiting.size > MAX_ALIAS_HOPS) {
    fail(`${path}.aliasOf`, `follows more than ${MAX_ALIAS_HOPS} aliases, which means this chain is either a mistake or an attempt to exhaust the stack`);
  }

  let base = {};
  let api;
  let inheritedCost;
  let systemPrompt;
  /**
   * The id to request upstream. A document key has to be unique and readable —
   * `gpt-6-luna[fast]` marks an entry whose difference is in the request body,
   * not the model — but the wire only ever knows the real model name, so the
   * key may differ from what is sent.
   *
   * Only `upstreamId` says so. Deliberately *not* inferred: `aliasOf` and
   * `inherit` compose metadata, and a document can hold both a bracketed
   * variant that must send the base model and a hand-written entry that must
   * send its own name while borrowing metadata from elsewhere:
   *
   * ```json
   * "gpt-6-luna[fast]":    { "aliasOf": "gpt-6-luna", ... }   // sends gpt-6-luna
   * "DeepSeek-V4.1-Flash": { "aliasOf": "deepseek-flash", ... } // sends its own name
   * ```
   *
   * Both are legitimate, and nothing in the entry distinguishes them but the
   * intent itself — so the intent is stated rather than guessed.
   */
  let wireId;
  if (entry.inherit !== undefined) {
    const [sourceProvider, sourceModel] = splitReference(entry.inherit, `${path}.inherit`);
    const inherited = metadataFromCatalog(catalog, sourceProvider, sourceModel, `${path}.inherit`);
    base = inherited.metadata;
    api = inherited.api;
    // Cost lives outside the metadata (it never enters the compiled profile), so
    // it is carried explicitly rather than rode in with the rest.
    inheritedCost = inherited.cost;
  } else if (entry.aliasOf !== undefined) {
    const target = requireString(entry.aliasOf, `${path}.aliasOf`);
    if (!Object.hasOwn(models, target)) fail(`${path}.aliasOf`, `refers to "${target}", which this provider does not define`);
    if (target === modelId) fail(`${path}.aliasOf`, 'must not refer to itself');
    const inherited = resolveModel(providerId, target, models, catalog, capabilities, diagnostics, new Set([...visiting, modelId]), declaredApi);
    base = inherited.metadata;
    api = inherited.api;
    // Cost is lifted out of the metadata, so it has to be carried separately or
    // an alias would silently lose the rates its target resolved.
    inheritedCost = inherited.cost;
    systemPrompt = inherited.systemPrompt;
  }

  if (Object.hasOwn(entry, 'systemPrompt')) {
    if (typeof entry.systemPrompt !== 'string') fail(`${path}.systemPrompt`, 'must be a string (an empty string clears the inherited prompt)');
    systemPrompt = entry.systemPrompt;
  }

  if (entry.upstreamId !== undefined) {
    wireId = requireString(entry.upstreamId, `${path}.upstreamId`);
    if (wireId === modelId) {
      diagnostics.push({
        severity: 'warning',
        path: `${path}.upstreamId`,
        message: 'is the same as this entry’s key, so it has no effect',
      });
    }
  }
  // Its own key is the default, which is what the vast majority of entries want.
  if (wireId === undefined) wireId = modelId;

  /**
   * Per-model transcript capabilities, read from the pi-ai catalog installed
   * beside the harness.
   *
   * These are the switches that decide whether pi-ai lets the harness restate the
   * system prompt or change the tool list inside a running conversation
   * (`supportsMidConvoSystemMessages` and the tool-update family). Only pi-ai's
   * own table records them — models.dev has no such field — so `inherit` cannot
   * reach them.
   *
   * **Inheritance is automatic.** An entry whose `inherit` names a model pi-ai
   * also ships gets that model's capabilities without saying anything more: the
   * document already stated the identity, and requiring a second field to restate
   * it would only be a way to forget. What the entry must still state is any
   * deviation — see the three ways to control it below.
   *
   * - `inheritCompat: "provider/model"` reads from another pi-ai model instead of
   *   the inherited one (a gateway that proxies a different model than its name).
   * - `inheritCompat: false` turns the automatic inheritance off for this entry,
   *   for a route whose endpoint does not really implement what the catalog
   *   claims.
   * - `compat: { … }` shallow-merges over whatever came back, so one flag can be
   *   flipped or cleared without restating the rest.
   *
   * The profile-level `inheritCapabilities: false` turns the automatic part off
   * for the whole document, leaving explicit references working.
   */
  const capabilityRequest = entry.inheritCompat;
  if (capabilityRequest !== false) {
    /** Where to read capabilities from, or `undefined` when this entry inherits none. */
    let sourceProvider;
    let sourceModel;
    let origin = 'inheritCompat';
    if (capabilityRequest === undefined) {
      // Automatic: the entry's own `inherit` names a pi-ai model, so use it.
      if (capabilities?.automatic === true && typeof entry.inherit === 'string') {
        [sourceProvider, sourceModel] = splitReference(entry.inherit, `${path}.inherit`);
        origin = 'inherit';
      }
    } else if (capabilityRequest === true) {
      // Kept as an explicit spelling of the automatic behaviour, so a document
      // written against the older form keeps working.
      if (typeof entry.inherit === 'string') {
        [sourceProvider, sourceModel] = splitReference(entry.inherit, `${path}.inherit`);
      } else {
        diagnostics.push({
          severity: 'warning',
          path: `${path}.inheritCompat`,
          message: 'is `true` but this entry names no `inherit`, so there is no pi-ai model to read capabilities from; state a "provider/model" reference instead',
        });
      }
    } else {
      [sourceProvider, sourceModel] = splitReference(requireString(capabilityRequest, `${path}.inheritCompat`), `${path}.inheritCompat`);
    }
    if (sourceProvider !== undefined) {
      const found = capabilities?.capabilitiesFor?.(sourceProvider, sourceModel);
      // The route's dialect: the provider section's own `api` when it states one,
      // otherwise whatever this entry inherited (a provider may leave `api` to its
      // models). `undefined` means neither says, so the check cannot run — the
      // provider-level resolution reports the missing protocol separately.
      const routeApi = declaredApi ?? api;
      if (found !== undefined && found.api !== undefined && routeApi !== undefined && found.api !== routeApi) {
        // The flags describe what one dialect does with a mid-conversation
        // message, so a route on a different dialect cannot use them. Carry
        // nothing and say so, rather than claiming a capability the route's own
        // protocol never reports.
        diagnostics.push({
          severity: 'warning',
          path: `${path}.${origin}`,
          message: `"${sourceProvider}/${sourceModel}" speaks ${found.api} but this route speaks ${routeApi}, so its mid-conversation capabilities do not apply and were not copied`,
        });
      } else if (found !== undefined) {
        base = { ...base, compat: mergeCompat(base.compat, found.compat) };
      } else if (origin === 'inheritCompat') {
        // Only an explicit reference is worth warning about: an automatic lookup
        // that misses simply means this model has no recorded capabilities, which
        // is the ordinary case for most of the catalog.
        diagnostics.push({
          severity: 'warning',
          path: `${path}.inheritCompat`,
          message: `pi-ai's installed catalog declares no mid-conversation capabilities for "${sourceProvider}/${sourceModel}", so this route keeps the profile's own behaviour`,
        });
      }
    }
  }

  const metadata = applyOverrides(base, entry, path, diagnostics);
  // `cost` is resolved like any other metadata field — inherited, then
  // overridden — but it is lifted out of the compiled shape: the route profile's
  // model schema has no `cost` key, and the adapter sets cost from its own
  // catalog, so leaving it in would emit a field nothing reads.
  const declared = entry.cost !== undefined ? normalizeCost(entry.cost, `${path}.cost`) : undefined;
  const cost = declared ?? (inheritedCost === undefined ? undefined : completeCost(inheritedCost));

  return { metadata, api, wireId, cost, systemPrompt };
}

function compactionPolicy(path, declared, metadata, diagnostics) {
  if (!isRecord(declared)) fail(path, 'must be an object of compaction-basic policy fields');
  for (const field of unknownKeys(declared, COMPACTION_POLICY_FIELDS)) {
    diagnostics.push({ severity: 'warning', path: `${path}.${field}`, message: 'unknown field is ignored' });
  }
  const policy = {};
  for (const field of COMPACTION_POLICY_FIELDS) {
    if (declared[field] !== undefined) policy[field] = cloneJson(declared[field]);
  }
  if (policy.thresholdRatio !== undefined) {
    if (!isRatio(policy.thresholdRatio)) fail(`${path}.thresholdRatio`, 'must be a number greater than 0 and at most 1');
  }
  if (policy.headroomTokens !== undefined) {
    if (!Number.isInteger(policy.headroomTokens) || policy.headroomTokens < 0) {
      fail(`${path}.headroomTokens`, 'must be an integer of 0 or more');
    }
  }
  if (policy.retainRatio !== undefined && !isRatio(policy.retainRatio)) {
    fail(`${path}.retainRatio`, 'must be a number greater than 0 and at most 1');
  }
  if (policy.retainTokens !== undefined && (!Number.isInteger(policy.retainTokens) || policy.retainTokens < 0)) {
    fail(`${path}.retainTokens`, 'must be an integer of 0 or more');
  }
  // Refused here rather than at compaction load, where the pair makes the whole
  // plugin's configuration invalid and every model loses its policy: the
  // document is the place that can name the offending model.
  if (policy.retainRatio !== undefined && policy.retainTokens !== undefined) {
    fail(`${path}.retainTokens`, 'cannot be combined with "retainRatio" — compaction-basic refuses the pair, so keep the one you meant');
  }
  if (policy.maxTokens !== undefined && (!Number.isInteger(policy.maxTokens) || policy.maxTokens <= 0)) {
    fail(`${path}.maxTokens`, 'must be an integer greater than 0');
  }
  for (const field of ['compactionRetries', 'maxOverflowRetries']) {
    if (policy[field] !== undefined && (!Number.isInteger(policy[field]) || policy[field] < 0)) {
      fail(`${path}.${field}`, 'must be an integer of 0 or more');
    }
  }
  // The summarization target is a pair in compaction-basic: supplied together it
  // routes the summary call elsewhere, an empty pair clears an inherited target.
  // A half-declared pair is ambiguous, so it is refused rather than guessed.
  const summaryProvider = policy.summarizationProvider;
  const summaryModel = policy.summarizationModel;
  if (summaryProvider !== undefined || summaryModel !== undefined) {
    const blank = (value) => value === undefined || value === '';
    if (blank(summaryProvider) !== blank(summaryModel)) {
      fail(path, 'summarizationProvider and summarizationModel must be set together, or both left empty');
    }
    if (blank(summaryProvider)) {
      policy.summarizationProvider = '';
      policy.summarizationModel = '';
    } else {
      policy.summarizationProvider = requireString(summaryProvider, `${path}.summarizationProvider`);
      policy.summarizationModel = requireString(summaryModel, `${path}.summarizationModel`);
    }
  }
  if (policy.retainRatio !== undefined && policy.thresholdRatio !== undefined && policy.retainRatio >= policy.thresholdRatio) {
    fail(`${path}.retainRatio`, `must be less than thresholdRatio (${policy.thresholdRatio}); compaction-basic refuses the pair otherwise`);
  }
  // Without a declared ratio the engine's own default applies (compaction-basic
  // ships 0.8). That default is not this document's to know, so an override of
  // it is reported as a warning rather than a refusal — the retention is legal
  // for *some* configuration, just not for the stock one.
  if (policy.retainRatio !== undefined && policy.thresholdRatio === undefined && policy.retainRatio >= ASSUMED_THRESHOLD_RATIO) {
    diagnostics.push({
      severity: 'warning',
      path: `${path}.retainRatio`,
      message: `is at or above the engine's default thresholdRatio (${ASSUMED_THRESHOLD_RATIO}), which compaction-basic would refuse; declare a higher "thresholdRatio" here if that is what you meant`,
    });
  }
  // The real ceiling also subtracts the routed output reservation and the
  // headroom, so this only catches the retention that no reservation could
  // excuse; it warns instead of failing because the reservation is owned by the
  // adapter, not by this document.
  const ceilingRatio = policy.thresholdRatio ?? ASSUMED_THRESHOLD_RATIO;
  if (policy.retainTokens !== undefined
    && Number.isInteger(metadata?.contextWindow) && metadata.contextWindow > 0) {
    const ceiling = Math.floor(metadata.contextWindow * ceilingRatio);
    if (policy.retainTokens >= ceiling) {
      diagnostics.push({
        severity: 'warning',
        path: `${path}.retainTokens`,
        message: `is at or above the window-fraction cap (${ceiling} of a ${metadata.contextWindow}-token window), which leaves compaction-basic nothing to compact`,
      });
    }
  }
  if (Object.keys(policy).length === 0) {
    diagnostics.push({ severity: 'warning', path, message: 'is empty, so this model keeps the engine defaults' });
  }
  return policy;
}

/** Whether one value is the ratio shape compaction-basic accepts. */
function isRatio(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1;
}

/**
 * Compile one normalized document into pi-ai provider configuration.
 * @param value - parsed models document (any shape; structure is enforced here).
 * @param catalog - the metadata catalog (models.dev, via ./catalog.js), injected.
 * @param capabilities - the pi-ai capability catalog (./capabilities.js), injected;
 *   absent means no `inheritCompat` can resolve, which is reported per entry.
 * @returns `{ providers, diagnostics, apiSources, outbound, compaction, prompts }`;
 * `providers` is what the pi-ai plugin's `config.providers` expects, every
 * diagnostic names a dropped or degraded node, `apiSources` says where each
 * route's protocol came from, `outbound` lists the request-time adjustments,
 * and `compaction` lists the per-model `compaction-basic` policies the host
 * half installs on the live engines. `prompts` holds literal per-model system
 * prompt additions separately from adapter metadata; aliases inherit them and
 * an explicit empty string clears inherited text.
 * @throws {ModelSplitError} when the document structure itself is unusable.
 */
export function compileModelsFile(value, catalog, capabilities) {
  if (catalog === undefined) throw new TypeError('compileModelsFile requires a catalog');
  const diagnostics = [];
  const file = normalizeModelsFile(value, diagnostics);
  const providers = {};
  /**
   * Whether leaving `api` unset is an option for each provider, which is what
   * the editor needs to know to decide whether to offer "auto":
   *
   * - `derived` — the catalog's SDK package implies a protocol;
   * - `inherited` — exactly one protocol arrives through a model's `inherit`;
   * - `missing` — nothing supplies one, so the document must state it.
   *
   * Each value is `{ source, api }`, where `api` is what the route resolves to
   * when the document leaves the field out.
   */
  const apiSources = {};
  /**
   * Per-model adjustments that only exist at request time, keyed by
   * `provider/modelId` (the *document* key, which is the id the adapter and the
   * Models page use). Each value may carry:
   *
   * - `wireId`: the model name to request upstream, when it differs from the key;
   * - `samplingParams`: extra request-body fields;
   * - `cost`: per-million token rates pi-ai uses to price usage.
   *
   * Only entries that need one are listed, so a document that uses neither
   * leaves pi-ai completely untouched.
   */
  const outbound = {};
  /**
   * Per-model `compaction-basic` policies, keyed like `outbound` by the
   * *document* key `provider/modelId`. The host half turns each entry into one
   * `modelPolicies` row on every live compaction engine, which is what makes
   * this document — rather than profile YAML — the single source of truth: a
   * model that disappears from this table disappears from the engines too.
   *
   * Kept out of the compiled `providers` deliberately. The adapter rebuilds a
   * model from a fixed field list and would drop an unknown key, so emitting it
   * there would describe an effect it does not have.
   */
  const compaction = {};
  // Model-specific prose is a Harness prompt contribution, never adapter metadata.
  const prompts = {};

  for (const [providerId, section] of Object.entries(file.providers)) {
    const path = `providers.${providerId}`;
    for (const field of unknownKeys(section, [...PROVIDER_FIELDS, ...PROVIDER_KEYWORDS])) {
      // The snake_case spelling is what several other model routers call a
      // route-wide default effort, so it is the one unknown field worth naming
      // the pi-ai equivalent of: silently dropping it looks like the default
      // took effect when nothing was installed.
      diagnostics.push({
        severity: 'warning',
        path: `${path}.${field}`,
        message: field === 'reasoning_effort'
          ? 'unknown field is ignored; the route-wide default reasoning level is spelled "reasoning"'
          : 'unknown field is ignored',
      });
    }
    if (section.disabled !== undefined && typeof section.disabled !== 'boolean') {
      diagnostics.push({
        severity: 'error',
        path: `${path}.disabled`,
        message: `must be true or false, not ${JSON.stringify(section.disabled)} — a quoted "true" would leave this provider enabled`,
      });
      continue;
    }
    if (section.disabled === true) continue;

    const profile = {};
    for (const field of PROVIDER_FIELDS) {
      if (section[field] !== undefined) profile[field] = cloneJson(section[field]);
    }

    const models = [];
    const providerPrompts = {};
    const inheritedApis = new Set();
    for (const modelId of Object.keys(section.models)) {
      const entry = section.models[modelId];
      if (entry.disabled !== undefined && typeof entry.disabled !== 'boolean') {
        diagnostics.push({
          severity: 'error',
          path: `${path}.models.${modelId}.disabled`,
          message: `must be true or false, not ${JSON.stringify(entry.disabled)} — a quoted "true" would leave this model enabled`,
        });
        continue;
      }
      if (entry.disabled === true) continue;
      if (entry.inherit !== undefined && entry.aliasOf !== undefined) {
        diagnostics.push({
          severity: 'error',
          path: `${path}.models.${modelId}.aliasOf`,
          message: 'cannot be combined with "inherit" — they are two ways to compose one entry, so one of them would be ignored; keep the one you meant',
        });
        continue;
      }
      let resolved;
      try {
        resolved = resolveModel(providerId, modelId, section.models, catalog, capabilities, diagnostics, new Set(), typeof section.api === 'string' ? section.api : undefined);
      } catch (error) {
        if (!(error instanceof ModelSplitError)) throw error;
        diagnostics.push({ severity: 'error', path: error.path, message: error.detail });
        continue;
      }
      if (resolved.api !== undefined) inheritedApis.add(resolved.api);
      models.push({ id: modelId, ...resolved.metadata });
      if (resolved.systemPrompt !== undefined) setKey(providerPrompts, `${providerId}/${modelId}`, resolved.systemPrompt);

      const adjustment = {};
      if (resolved.wireId !== modelId) adjustment.wireId = resolved.wireId;
      if (entry.samplingParams !== undefined && Object.keys(entry.samplingParams).length > 0) {
        adjustment.samplingParams = cloneJson(entry.samplingParams);
      }
      // Resolved, not declared: an inherited cost is carried through so a route
      // that inherits a model's shape also inherits what it costs.
      if (resolved.cost !== undefined) adjustment.cost = cloneJson(resolved.cost);
      if (Object.keys(adjustment).length > 0) outbound[`${providerId}/${modelId}`] = adjustment;

      // Compiled last, and from the *resolved* metadata: the retention lint
      // below needs the window this model actually routes with, which an
      // inheriting entry may only get from the catalog.
      if (entry.compaction !== undefined) {
        try {
          const policy = compactionPolicy(
            `${path}.models.${modelId}.compaction`, entry.compaction, resolved.metadata, diagnostics,
          );
          if (Object.keys(policy).length > 0) {
            setKey(compaction, `${providerId}/${modelId}`, policy);
          }
        } catch (error) {
          if (!(error instanceof ModelSplitError)) throw error;
          diagnostics.push({ severity: 'error', path: error.path, message: error.detail });
        }
      }
    }

    if (models.length === 0) {
      diagnostics.push({ severity: 'warning', path: `${path}.models`, message: 'no enabled model, so this provider is omitted' });
      continue;
    }

    // Whether this route can do without a declared `api`, and what it would
    // resolve to. Reported independently of what the document says, because the
    // editor already has the document and only needs to know whether unsetting
    // the field is viable.
    //
    // Precedence for the value itself: what the document states, then what the
    // catalog derives from the provider's SDK package, then what a single
    // inherited protocol supplies.
    const derived = typeof catalog.protocolFor === 'function' ? catalog.protocolFor(providerId) : undefined;
    if (derived !== undefined) apiSources[providerId] = { source: 'derived', api: derived };
    else if (inheritedApis.size === 1) apiSources[providerId] = { source: 'inherited', api: [...inheritedApis][0] };
    else apiSources[providerId] = { source: 'missing', api: null };

    if (profile.api === undefined) {
      const fallback = apiSources[providerId];
      if (fallback.source !== 'missing') {
        // Stated in the compiled route even when the document left it out: the
        // profile should not depend on the adapter's own table, which describes
        // a different catalog entirely.
        profile.api = fallback.api;
      } else if (inheritedApis.size > 1) {
        diagnostics.push({
          severity: 'error',
          path: `${path}.api`,
          message: `the models of "${providerId}" reach it over different protocols (${[...inheritedApis].sort().join(', ')}), so name the one this route speaks`,
        });
        continue;
      } else {
        diagnostics.push({
          severity: 'error',
          path: `${path}.api`,
          message: `no wire protocol for "${providerId}": the catalog derives none from its SDK package, no inherit supplies one, and this document does not state one — so set "api" on the provider`,
        });
        continue;
      }
    }

    profile.models = models;
    // `setKey` and not `providers[providerId] = profile`: a provider id is a
    // dict key, so `__proto__` is a legal name, and assigning it would set this
    // object's prototype — the provider would vanish from the compiled output
    // with no diagnostic at all.
    setKey(providers, providerId, profile);
    for (const [key, text] of Object.entries(providerPrompts)) setKey(prompts, key, text);
  }

  return { providers, diagnostics, apiSources, outbound, compaction, prompts };
}

/**
 * Parse models-document text and compile it.
 * @param text - JSON text.
 * @param catalog - the metadata catalog (models.dev).
 * @param capabilities - the pi-ai capability catalog, for `inheritCompat`.
 * @returns `{ file, config, diagnostics, apiSources, outbound, compaction, prompts }`;
 * `file` is the normalized source document, which is what a caller persists
 * back to disk.
 * @throws {ModelSplitError} when the text is not JSON or the structure is unusable.
 */
export function parseModelsText(text, catalog, capabilities) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ModelSplitError(`is not valid JSON (${error.message})`, '$');
  }
  const file = normalizeModelsFile(parsed);
  const { providers, diagnostics, apiSources, outbound, compaction, prompts } = compileModelsFile(file, catalog, capabilities);
  return { file, config: { providers }, diagnostics, apiSources, outbound, compaction, prompts };
}

/**
 * Build a catalog from a plain description, for tests and for embedding a
 * static catalog. The host uses {@link ./catalog.js} against real pi-ai.
 * @param description - provider ids mapped to their model entries.
 * @returns a {@link Catalog}.
 */
export function createCatalog(description) {
  const providers = new Map();
  for (const [providerId, models] of Object.entries(description)) {
    providers.set(providerId, new Map(models.map((entry) => [entry.id, entry])));
  }
  const modelIds = (providerId) => [...(providers.get(providerId)?.keys() ?? [])];
  return {
    hasProvider(providerId) {
      return providers.has(providerId);
    },
    getModel(providerId, modelId) {
      return providers.get(providerId)?.get(modelId);
    },
    providerIds() {
      return [...providers.keys()];
    },
    modelIds,
    /**
     * The protocol a described provider speaks, when all its entries agree on
     * one. The real adapter derives this from the dataset's SDK package; a
     * hand-written description states it per entry, so agreement is the
     * equivalent signal and disagreement means "not derivable".
     */
    protocolFor(providerId) {
      const apis = new Set(modelIds(providerId).map((id) => providers.get(providerId).get(id)?.api).filter((api) => typeof api === 'string'));
      return apis.size === 1 ? [...apis][0] : undefined;
    },
    modelCount(providerId) {
      return providers.get(providerId)?.size ?? 0;
    },
    providerCount() {
      return providers.size;
    },
  };
}
