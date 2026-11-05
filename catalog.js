/**
 * The catalog adapter: the [models.dev](https://models.dev) dataset, normalized
 * into the two lookups {@link ./core.js} needs.
 *
 * This module is an anti-corruption layer. models.dev describes what a model
 * *is* — limits, modalities, cost, release dates — with a schema of its own.
 * The compiler wants the small, stable entry shape it has always used, so all
 * knowledge of models.dev's field names lives here and nowhere else.
 *
 * ## Why not `@earendil-works/pi-ai`'s built-in table
 *
 * pi-ai ships 39 providers and 1354 models; models.dev ships 223 and 8133. More
 * to the point, the pi-ai table is missing most of what a real document wants to
 * inherit from — `openai/gpt-6-sol`, `openai/gpt-6-luna`,
 * `opencode-go/mimo-v2.6-flash` and `deepseek/deepseek-flash` are all absent,
 * and `alibaba` is not described at all — and where it does have an entry its
 * values are stale (it reports `openai/gpt-6-luna` without the `pdf` modality,
 * and a narrower context window). Since `inherit` is the whole point of the
 * grammar, a catalog that cannot resolve it is not worth carrying.
 *
 * ## What models.dev does not have
 *
 * It has no wire protocol. Its provider `api` field is a base URL, and its
 * per-model `provider: { npm }` block names the SDK package, not the API
 * dialect. So a protocol is *derived* from that package name where the mapping
 * is unambiguous, and reported as absent otherwise — see
 * {@link protocolFromNpm}. A document's own `api` always wins over this.
 * @module dsh-oh-my-model/catalog
 */

/**
 * The wire protocol implied by an SDK package name, or `undefined` when the
 * package says nothing conclusive.
 *
 * Deliberately narrow. A wrong guess routes a request to the wrong dialect and
 * fails at runtime with a confusing error, whereas `undefined` makes the
 * document state its protocol — which is cheap and always correct. Only
 * packages that *are* a dialect are mapped:
 *
 * - `@ai-sdk/anthropic` — Anthropic's own messages API.
 * - `@ai-sdk/openai` — OpenAI's Responses API.
 * - `@ai-sdk/openai-compatible` — the OpenAI chat-completions dialect; that is
 *   what "compatible" means here, and note that it is the wrong answer for a
 *   gateway that speaks Responses, which is why a declared `api` outranks it.
 * @param npm - the provider's `npm` field.
 * @returns one of the three supported protocols, or `undefined`.
 */
export function protocolFromNpm(npm) {
  if (typeof npm !== 'string') return undefined;
  switch (npm.trim()) {
    case '@ai-sdk/anthropic':
      return 'anthropic-messages';
    case '@ai-sdk/openai':
      return 'openai-responses';
    case '@ai-sdk/openai-compatible':
      return 'openai-completions';
    default:
      return undefined;
  }
}

/**
 * models.dev's cost record in pi-ai's naming.
 *
 * models.dev prices per million tokens with `snake_case` keys; pi-ai reads
 * `{ input, output, cacheRead, cacheWrite, tiers }`. Both are per-million
 * rates, so the numbers carry over unchanged.
 *
 * Only `input` and `output` are required — a record without them prices
 * nothing, so it is reported as absent rather than as a free model. The two
 * cache rates are always emitted, defaulting to zero, because pi-ai's pricing
 * arithmetic reads all four and a missing one yields `NaN`.
 * @param cost - a models.dev `cost` record.
 * @returns a pi-ai cost record, or `undefined`.
 */
function adaptCost(cost) {
  if (cost === null || typeof cost !== 'object') return undefined;
  if (!Number.isFinite(cost.input) || !Number.isFinite(cost.output)) return undefined;
  // All four rates, always: pi-ai multiplies every one of them while pricing a
  // response, so a missing cache rate would turn the reported total into `NaN`.
  return {
    input: cost.input,
    output: cost.output,
    cacheRead: Number.isFinite(cost.cache_read) ? cost.cache_read : 0,
    cacheWrite: Number.isFinite(cost.cache_write) ? cost.cache_write : 0,
  };
}

/** The input modalities pi-ai can describe. Anything else is dropped. */
const SUPPORTED_INPUT = Object.freeze(['text', 'image']);

/**
 * The reasoning level names the route profile accepts.
 *
 * Mirrors the adapter's own `THINKING_LEVELS`. models.dev uses a wider
 * vocabulary, and a level outside this set makes the whole configuration fail
 * validation — which would take every *other* route in the document down with
 * it, so the filter has to happen here.
 *
 * The list is duplicated rather than imported because `catalog.js` is the half
 * that must not depend on the adapter; `test/catalog.test.js` asserts it against
 * the adapter's real schema so drift is caught.
 */
export const THINKING_LEVELS = Object.freeze(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

/**
 * models.dev's reasoning levels as pi-ai's `thinkingLevelMap`.
 *
 * The level names are the wire strings, which is what the profile expects.
 * `off` is always present and always `null`: it means "send nothing", which is
 * what turning reasoning off means on every one of the three protocols, and it
 * is also what keeps a request that names no effort free of a reasoning field.
 *
 * models.dev's `none` is deliberately not translated into a level with a wire
 * spelling. It is models.dev saying "this provider accepts an effort value that
 * turns reasoning off", but the spelling it implies (`"none"`) is not portable
 * to a route: pi-ai emits it for **every** request that names no effort at all
 * — the Responses and chat-completions builders fall back to
 * `thinkingLevelMap.off ?? "none"` — so inheriting it turns "the caller asked
 * for no particular effort" into a value many gateways reject (they accept only
 * `low`…`max`). A route whose upstream id differs from the model this entry
 * inherits then fails every such call. A document that genuinely wants the
 * literal `none` spelling declares `reasoningEfforts: { off: "none", … }` and
 * owns that choice.
 *
 * A model whose only effort value is `off` is reported as having no map at all.
 * The profile rejects a map that offers nothing but `off` ("offers no level
 * beyond off"), and a model with no selectable reasoning level is a
 * non-reasoning model for this purpose — which is a working route rather than a
 * rejected configuration.
 * @param entry - a models.dev model record.
 * @returns a level-to-wire map, or `undefined` when there is nothing to select.
 */
function thinkingLevelMap(entry) {
  if (entry.reasoning !== true) return undefined;
  const efforts = {};
  for (const option of Array.isArray(entry.reasoning_options) ? entry.reasoning_options : []) {
    if (option?.type !== 'effort') continue;
    for (const value of Array.isArray(option.values) ? option.values : []) {
      if (typeof value !== 'string' || value === '') continue;
      if (THINKING_LEVELS.includes(value) && value !== 'off') efforts[value] = value;
    }
  }
  const beyondOff = Object.keys(efforts).some((level) => level !== 'off');
  if (!beyondOff) return undefined;
  return { off: null, ...efforts };
}

/** Normalize one models.dev model record into a catalog entry. */
function adaptModel(record, api) {
  const entry = { id: typeof record.id === 'string' ? record.id : undefined };
  if (typeof record.name === 'string') entry.name = record.name;
  const limit = record.limit ?? {};
  if (Number.isInteger(limit.context) && limit.context > 0) entry.contextWindow = limit.context;
  if (Number.isInteger(limit.output) && limit.output > 0) entry.maxTokens = limit.output;
  const declared = Array.isArray(record.modalities?.input) ? record.modalities.input : [];
  const input = SUPPORTED_INPUT.filter((modality) => declared.includes(modality));
  // A model that accepts nothing pi-ai can name is still a text model in
  // practice; saying so beats emitting an empty list, which the compiler
  // rejects.
  entry.input = input.length > 0 ? input : ['text'];
  if (record.reasoning === true) entry.reasoning = true;
  const levels = thinkingLevelMap(record);
  if (levels !== undefined) entry.thinkingLevelMap = levels;
  if (api !== undefined) entry.api = api;
  const cost = adaptCost(record.cost);
  if (cost !== undefined) entry.cost = cost;
  return entry;
}

/**
 * Adapt a models.dev dataset into the catalog view the compiler consumes.
 * @param dataset - the parsed `api.json`: `{ <providerId>: { npm, api, models } }`.
 * @returns a catalog with `hasProvider`, `getModel`, `providerIds`,
 *   `modelIds`, and `protocolFor`.
 */
export function createCatalogFromDataset(dataset) {
  const providers = dataset !== null && typeof dataset === 'object' ? dataset : {};
  const ids = Object.keys(providers);
  const known = new Set(ids);
  const protocols = new Map();
  for (const id of ids) protocols.set(id, protocolFromNpm(providers[id]?.npm));

  // Adapted lazily: 8133 models is far more than a document usually touches,
  // and the summary path never needs the entries at all.
  const adapted = new Map();
  function modelsOf(providerId) {
    let table = adapted.get(providerId);
    if (table === undefined) {
      table = new Map();
      const raw = providers[providerId]?.models;
      const api = protocols.get(providerId);
      for (const [modelId, record] of Object.entries(raw !== null && typeof raw === 'object' ? raw : {})) {
        const entry = adaptModel(record ?? {}, api);
        if (entry.id === undefined) entry.id = modelId;
        table.set(modelId, entry);
      }
      adapted.set(providerId, table);
    }
    return table;
  }

  return {
    hasProvider(providerId) {
      return known.has(providerId);
    },
    getModel(providerId, modelId) {
      return known.has(providerId) ? modelsOf(providerId).get(modelId) : undefined;
    },
    providerIds() {
      return [...ids];
    },
    /** The protocol derived from the provider's SDK package, if unambiguous. */
    protocolFor(providerId) {
      return protocols.get(providerId);
    },
    /** A provider's model ids, in dataset order. */
    modelIds(providerId) {
      return known.has(providerId) ? [...modelsOf(providerId).keys()] : [];
    },
    modelCount(providerId) {
      return known.has(providerId) ? modelsOf(providerId).size : 0;
    },
    providerCount() {
      return ids.length;
    },
  };
}

/**
 * A catalog that resolves nothing, for the window before the dataset has been
 * read (first run, offline, or a rejected document).
 * @returns a catalog with the same interface, describing no providers.
 */
export function emptyCatalog() {
  return createCatalogFromDataset({});
}

/**
 * Every provider with a compact list of its models, for the editor's "inherit
 * from" picker — which is scoped by provider precisely because 223 providers is
 * too many to flatten. Only the fields the picker shows cross the wire; full
 * entries stay process-local.
 * @param catalog - a catalog from {@link createCatalogFromDataset}.
 * @returns `[{ id, models: [{ id, name, api, contextWindow, maxTokens, input, reasoning }] }]`.
 */
export function catalogSummary(catalog) {
  return catalog.providerIds().map((providerId) => {
    const models = [];
    for (const modelId of catalog.modelIds(providerId)) {
      const entry = catalog.getModel(providerId, modelId);
      if (entry === undefined) continue;
      models.push({
        id: modelId,
        name: entry.name ?? modelId,
        api: entry.api ?? null,
        contextWindow: entry.contextWindow ?? null,
        maxTokens: entry.maxTokens ?? null,
        input: Array.isArray(entry.input) ? [...entry.input] : [],
        reasoning: entry.reasoning === true,
        // The level table travels with the summary because the editor resolves a
        // draft's `inherit` itself, in the browser, against whatever catalog it
        // has — without this it could show the inherited window and modalities
        // for a changed `inherit` but would have to fall back to the last saved
        // value for the effort levels.
        reasoningEfforts: entry.thinkingLevelMap === undefined ? null : { ...entry.thinkingLevelMap },
      });
    }
    return { id: providerId, models };
  });
}
