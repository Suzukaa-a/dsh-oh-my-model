/**
 * Per-model `compaction-basic` policy derived from `models.json`.
 *
 * compaction-basic already resolves one policy per routed `provider/model`
 * (`config.modelPolicies` matched against the request's routed target), but
 * that table was hand-written into static profile YAML. Keeping it in step with
 * `models.json` by hand is what produced the previous table: the same seven
 * models repeated across three preset copies, naming an alias that had been
 * renamed and omitting every model added since, so those models silently kept
 * the engine defaults with no way to tell from either file.
 *
 * The models document is made the single source of truth instead. A model
 * declares an optional `compaction` object; every live compaction engine's
 * `modelPolicies` is recomputed from exactly those declarations, so renaming or
 * deleting a model deletes its policy with it and a stale entry cannot survive.
 *
 * Only the engine's resolved `config` value is replaced. The compaction
 * transaction, retention algorithm, summarizer call, request envelope, and
 * session log are untouched: this is a configuration seam, not a backend.
 *
 * Engines are found in the service store rather than by injection, because a
 * preset mounts `compaction` inside an isolation realm and a host-plane
 * `inject` cannot see it. The store is one shared object keyed by realm symbol
 * — the loader itself reads and repoints it that way — so both a loaded and an
 * isolated engine are visible here.
 * @module dsh-oh-my-model/compaction
 */

/** The engine property this module replaces; also the discovery guard. */
const POLICIES_KEY = 'modelPolicies';

/**
 * Whether one service value is a compaction engine exposing a per-model policy
 * table. This guard is what keeps the installer away from any other compaction
 * backend: a backend without model policies is left completely alone.
 * @param value - candidate service implementation.
 * @returns true when the engine accepts per-model policy replacement.
 */
export function isPolicyEngine(value) {
  return typeof value?.compactIfNeeded === 'function' && Array.isArray(value?.config?.[POLICIES_KEY]);
}

/** Split one `provider/modelId` table key at its first slash, the compiler's own convention. */
function splitTableKey(key) {
  const slash = key.indexOf('/');
  if (slash <= 0 || slash === key.length - 1) return undefined;
  return { provider: key.slice(0, slash), model: key.slice(slash + 1) };
}

/** Identity of one routed target, matching how compaction-basic keys its table. */
function targetKey(provider, model) {
  return `${provider}\u0000${model}`;
}

/**
 * Turn the compiled `{ "provider/model": policy }` table into the
 * `modelPolicies` array compaction-basic matches against a routed target.
 *
 * Keys are sorted so both the result and the signature derived from it are
 * stable: a document rewrite that changed nothing must not look like a change.
 * @param table - the document's compiled compaction table.
 * @returns a frozen array of policy entries, empty when the table is empty.
 */
export function deriveCompactionPolicies(table) {
  const policies = [];
  for (const key of Object.keys(table ?? {}).sort()) {
    const target = splitTableKey(key);
    if (target === undefined) continue;
    policies.push(Object.freeze({ ...target, ...table[key] }));
  }
  return Object.freeze(policies);
}

/**
 * Overlay derived policies on an engine's own, replacing them per routed
 * target.
 *
 * A declared entry for a target the document does not describe is kept, so a
 * profile that still carries a model policy by hand is not silently stripped;
 * an entry the document does describe is replaced entirely, which is what makes
 * a tunable here mean the same thing it would mean in that YAML.
 * @param declared - the engine's own configured policies.
 * @param derived - policies compiled from the models document.
 * @returns the merged policy array.
 */
export function mergePolicies(declared, derived) {
  const overridden = new Set(derived.map((policy) => targetKey(policy.provider, policy.model)));
  return [
    ...declared.filter((policy) => !overridden.has(targetKey(policy.provider, policy.model))),
    ...derived,
  ];
}

/**
 * Every compaction engine the host currently holds, in any isolation realm.
 * @param ctx - the plugin's host context.
 * @returns the matching engine instances.
 */
function discoverEngines(ctx) {
  const found = [];
  const store = ctx?.reflect?.store;
  if (store === null || typeof store !== 'object') return found;
  for (const key of Reflect.ownKeys(store)) {
    const impl = store[key];
    if (impl?.name === 'compaction' && isPolicyEngine(impl.value)) found.push(impl.value);
  }
  return found;
}

/**
 * Create the installer that keeps every live compaction engine's per-model
 * policy equal to the models document.
 *
 * The configuration each engine was created with is remembered, so a later
 * document composes against the engine's own defaults rather than against a
 * previous document's output — otherwise removing a tunable could never restore
 * the default, and reload cycles would stack.
 * @param ctx - the plugin's host context, used for service discovery.
 * @returns the installer's public operations.
 */
export function createCompactionInstaller(ctx) {
  /** Per-engine pristine configuration and last applied signature. */
  const states = new WeakMap();
  let table = Object.freeze({});
  let disposed = false;

  /**
   * Reconfigure one engine to the current table.
   * @param engine - engine already known to expose model policies.
   * @returns whether the applied configuration changed.
   */
  function configure(engine) {
    const known = states.get(engine);
    const base = known === undefined ? engine.config : known.base;
    const declared = Array.isArray(base[POLICIES_KEY]) ? base[POLICIES_KEY] : [];
    const merged = mergePolicies(declared, deriveCompactionPolicies(table));
    const signature = JSON.stringify(merged);
    if (known !== undefined && known.signature === signature) return false;
    states.set(engine, { base, signature });
    // Compare against what the engine carries *now*, not against `declared`:
    // when the document withdraws every tunable, `merged` collapses back to
    // `declared`, and treating that as "nothing to do" would leave the previous
    // document's overlay installed forever.
    if (JSON.stringify(engine.config?.[POLICIES_KEY] ?? []) === signature) return false;
    engine.config = Object.freeze({ ...base, [POLICIES_KEY]: Object.freeze(merged) });
    return true;
  }

  return {
    /**
     * Publish a compiled table and reconfigure every live engine.
     * @param next - the compiled `{ "provider/model": policy }` table.
     * @returns the number of engines whose configuration changed.
     */
    setTable(next) {
      table = next ?? {};
      return this.sweep();
    },

    /**
     * Discover engines and reconfigure each one. Safe to call often: an
     * unchanged table is a no-op per engine, and re-running it is how an engine
     * that mounted after the last document load gets its policies.
     * @returns the number of engines whose configuration changed.
     */
    sweep() {
      if (disposed) return 0;
      let changed = 0;
      for (const engine of discoverEngines(ctx)) if (configure(engine)) changed += 1;
      return changed;
    },

    /** How many model policies the current table declares. */
    get policyCount() {
      return Object.keys(table).length;
    },

    /** Put every live engine back on the configuration it was created with. */
    restore() {
      disposed = true;
      for (const engine of discoverEngines(ctx)) {
        const known = states.get(engine);
        if (known !== undefined) engine.config = known.base;
      }
      table = Object.freeze({});
    },
  };
}
