/** Per-agent model prompt sections. No pi-ai metadata or request messages are mutated. */
export const MODEL_PROMPT_SECTION = 'model-split:system-prompt';

/** Only accept text attached to a route the adapter successfully registered. */
export function registeredPrompts(prompts, providers) {
  const table = new Map();
  for (const [provider, profile] of Object.entries(providers ?? {})) {
    for (const model of profile.models ?? []) {
      const key = `${provider}/${model.id}`;
      if (Object.hasOwn(prompts ?? {}, key) && typeof prompts[key] === 'string') table.set(key, prompts[key]);
    }
  }
  return table;
}

/** Keep custom prose after the deployment suffix on older supported runtimes too. */
function promptOrder(service) {
  try {
    const order = service.getSectionOrder?.('DEPLOYMENT_PERSONA_SUFFIX');
    if (Number.isFinite(order)) return order + 1;
  } catch { /* Older registries may reject the newer central placement name. */ }
  return 10300;
}

/**
 * Install through optional per-agent injection, with both plugin and Agent owners.
 *
 * Current Harness evaluates section providers before model-selection's assembly
 * waterfall publishes its captured provider/model variables. The narrow wrapper
 * below therefore updates only our registered section after `next()`. Prepending
 * makes it wrap installModelSelection; all unrelated assembly values retain their
 * identity. This is deliberately the only use of the expert assembly seam.
 */
export function createPromptInstaller(ctx) {
  let table = new Map();
  let disposed = false;
  const owned = new Map();
  const registrations = new Set();
  const textFor = (route, source = table) => source.get(`${route?.provider}/${route?.model}`) ?? '';

  function attach(agent) {
    if (disposed || owned.has(agent)) return;
    const stop = agent.ctx.effect(() => {
      const injection = agent.ctx.inject(['systemPrompt'], (scoped) => {
        let accepted;
        const releases = [];
        releases.push(scoped.systemPrompt.section({
          name: MODEL_PROMPT_SECTION,
          order: promptOrder(scoped.systemPrompt),
          text: '',
          interpolate: false,
        }));
        releases.push(scoped.on('system-prompt/assemble', async (_assembly, context, next) => {
          // Hold the applied table through this assembly even if a document updates
          // while another asynchronous contributor is being evaluated.
          const captured = table;
          const assembly = await next();
          /**
           * Which route this assembly is for. Read in this order so one build works
           * on every supported runtime:
           *
           * 1. `context.modelSelection` — dsh 0.2.2 captures the step's route on the
           *    assemble context (retained across retries) and stopped publishing
           *    `provider`/`model` into `assembly.variables`.
           * 2. `assembly.variables` — the 0.2.1 seam, where a selection waterfall
           *    wrote them into the presentation instead.
           * 3. the Agent's own live options — what both runtimes fall back to
           *    before any selection is recorded.
           *
           * Reading only (1) would be wrong on 0.2.1; reading only (2) is what broke
           * here on 0.2.2, where `variables` is absent and every step silently
           * rendered the base model's prompt.
           */
          const variables = assembly.variables ?? {};
          const recorded = context?.modelSelection;
          const route = recorded !== undefined && (typeof recorded.provider === 'string' || typeof recorded.model === 'string')
            ? recorded
            : (Object.hasOwn(variables, 'provider') || Object.hasOwn(variables, 'model'))
              ? variables
              : context?.agent?.options ?? agent.options;
          const text = textFor(route, captured);
          accepted = { text, table: captured };
          return {
            ...assembly,
            sections: assembly.sections.map((section) => section.name === MODEL_PROMPT_SECTION
              ? { ...section, text, interpolate: false } : section),
          };
        }, { prepend: true }));
        releases.push(scoped.on('agent/request', async (_payload, next) => {
          const request = await next();
          // A later request waterfall may choose a different route after rendering.
          // Refuse before admission rather than send another model's instructions.
          if (accepted !== undefined && textFor(request, accepted.table) !== accepted.text) {
            throw new Error('model-split: request route changed after prompt assembly; select the model before assembling its prompt');
          }
          return request;
        }, { prepend: true }));
        const release = () => {
          for (const stop of releases.splice(0)) stop();
          registrations.delete(release);
        };
        registrations.add(release);
        scoped.effect(() => release, 'model-split: scoped prompt registrations');
      });
      return () => {
        injection.dispose();
        owned.delete(agent);
      };
    }, 'model-split: agent prompt');
    owned.set(agent, stop);
  }

  const stopAgents = ctx.inject(['agents'], (optional) => {
    optional.on('agent/created', ({ agent }) => { attach(agent); });
    for (const agent of optional.agents.list()) attach(agent);
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const release of [...registrations]) release();
    stopAgents.dispose();
    for (const stop of [...owned.values()]) stop();
    owned.clear();
    table = new Map();
  };
  ctx.effect(() => dispose, 'model-split: prompt installer');
  return {
    /** Call only after successful adapter registration; failures keep the old table. */
    setTable(prompts, providers) {
      if (!disposed) table = registeredPrompts(prompts, providers);
    },
    dispose,
  };
}
