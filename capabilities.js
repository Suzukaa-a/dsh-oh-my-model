/**
 * The capability catalog: per-model *wire transcript* capabilities read from the
 * pi-ai catalog installed beside the harness.
 *
 * This is a second catalog, deliberately separate from {@link ./catalog.js}.
 * The models.dev catalog answers "what is this model" — window, modalities,
 * price, reasoning levels — and carries no protocol switches at all. pi-ai's
 * own table is the opposite: it is thinner on metadata (39 providers) but it is
 * the only place that records which models accept a system-prompt change or a
 * tool-list change *in the middle of a conversation*:
 *
 * - `supportsMidConvoSystemMessages` — pi-ai's adapter reports
 *   `systemPromptUpdate: 'in-history'`, so the harness may restate the system
 *   prompt inside the transcript instead of pinning it for the whole session.
 * - `supportsMidConvoToolChanges` / `supportsMidConvoToolAdditions` /
 *   `supportsAdditionalTools` / `supportsToolSearch` — the adapter reports a
 *   `toolUpdate` mode, so tools may be added or removed between steps.
 *
 * Those flags are dialect-specific: they describe what one wire protocol does
 * with a mid-conversation message. Copying an `anthropic-messages` flag onto an
 * `openai-completions` route would claim a capability the route does not have,
 * which is why the compiler checks the source model's protocol against the
 * route's before it inherits anything.
 *
 * @module dsh-oh-my-model/capabilities
 */

/**
 * The compat fields that decide a transcript-update mode.
 *
 * Only these are inherited. pi-ai's compat objects also carry request-shaping
 * switches (`forceAdaptiveThinking`, `allowedFallbackModels`, grammar-tool
 * support, cache-control format), and those belong to the vendor's own endpoint
 * — a gateway that merely speaks the same dialect is not the vendor, so copying
 * them would change request bodies for a route they were never measured on.
 */
export const TRANSCRIPT_CAPABILITY_FIELDS = Object.freeze([
  'supportsMidConvoSystemMessages',
  'supportsMidConvoToolChanges',
  'supportsMidConvoToolAdditions',
  'supportsAdditionalTools',
  'supportsToolSearch',
]);

/** A capability catalog that knows nothing, for the window before pi-ai loads. */
export function emptyCapabilityCatalog({ automatic = true } = {}) {
  return {
    automatic,
    hasModel() {
      return false;
    },
    capabilitiesFor() {
      return undefined;
    },
    providerIds() {
      return [];
    },
  };
}

/**
 * Read the transcript capabilities of one installed pi-ai model.
 *
 * Only the fields in {@link TRANSCRIPT_CAPABILITY_FIELDS} that are `true` are
 * reported: an absent flag and an explicit `false` mean the same thing to
 * pi-ai's adapter, and emitting `false` for every flag would make a compiled
 * document unreadable for no gain.
 * @param model - a pi-ai `Model<Api>`, or undefined.
 * @returns `{ api, compat }`, or `undefined` when the model declares nothing.
 */
function capabilitiesOf(model) {
  if (model === undefined || model === null || typeof model !== 'object') return undefined;
  const source = model.compat;
  if (source === null || typeof source !== 'object') return undefined;
  const compat = {};
  for (const field of TRANSCRIPT_CAPABILITY_FIELDS) {
    if (source[field] === true) compat[field] = true;
  }
  if (Object.keys(compat).length === 0) return undefined;
  return { api: typeof model.api === 'string' ? model.api : undefined, compat };
}

/**
 * Build the capability catalog from pi-ai's installed provider table.
 *
 * `builtinProviders({})` is synchronous and cheap to call once, so the table is
 * indexed eagerly here: every provider's models are folded into one map keyed by
 * `provider/model`, because a document inherits across identities (a gateway
 * route named `sub2api` borrows from `anthropic`) and looking up the *route*
 * provider would find nothing.
 * @param builtinProviders - pi-ai's `builtinProviders` factory, injected so this
 *   module does not import pi-ai itself.
 * @returns a capability catalog with `hasModel`, `capabilitiesFor`, `providerIds`.
 */
export function createCapabilityCatalog(builtinProviders, { automatic = true } = {}) {
  const table = new Map();
  const providerIds = [];
  let providers = [];
  try {
    providers = builtinProviders({}) ?? [];
  } catch {
    // A pi-ai whose provider table cannot be built is a pi-ai this plugin
    // cannot read capabilities from; every `inheritCompat` then reports itself
    // unresolved rather than taking the whole document down.
    providers = [];
  }
  for (const provider of providers) {
    const providerId = typeof provider?.id === 'string' ? provider.id : undefined;
    if (providerId === undefined) continue;
    providerIds.push(providerId);
    let models = [];
    try {
      models = provider.getModels?.() ?? [];
    } catch {
      continue;
    }
    for (const model of models) {
      if (typeof model?.id !== 'string') continue;
      const found = capabilitiesOf(model);
      if (found !== undefined) table.set(`${providerId}/${model.id}`, found);
    }
  }
  return {
    /**
     * Whether a compiled entry picks these capabilities up on its own.
     *
     * The compiler reads this flag: `true` (the default) means an entry whose
     * `inherit` names a pi-ai model inherits its capabilities without saying
     * anything more, and `false` disables that document-wide while leaving an
     * explicit `inheritCompat: "provider/model"` working. It lives on the catalog
     * rather than on the compiler options because the catalog is what the
     * document already receives, so the switch travels with the data it governs.
     */
    automatic,
    hasModel(providerId, modelId) {
      return table.has(`${providerId}/${modelId}`);
    },
    capabilitiesFor(providerId, modelId) {
      return table.get(`${providerId}/${modelId}`);
    },
    providerIds() {
      return [...providerIds];
    },
  };
}
