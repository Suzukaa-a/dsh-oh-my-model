import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import { resolveImageAttachmentAccess, resolveRetryPolicy, LlmError, INVALID_CREDENTIAL_CODE } from '@deepseek-ai/dsh-llm';
import { credentialRef, normalizeApiKey } from '@deepseek-ai/dsh-credentials';
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment';
import { createProvider } from '@earendil-works/pi-ai';
import { builtinProviders } from '@earendil-works/pi-ai/providers/all';
import * as openAIResponsesApi from '@earendil-works/pi-ai/api/openai-responses';
import * as openAICompletionsApi from '@earendil-works/pi-ai/api/openai-completions';
import * as anthropicMessagesApi from '@earendil-works/pi-ai/api/anthropic-messages';
import { createPiAuthInjection } from './custom-auth.js';
import { createOutboundStreams } from './outbound.js';

const APIS = {
  'openai-responses': openAIResponsesApi,
  'openai-completions': openAICompletionsApi,
  'anthropic-messages': anthropicMessagesApi,
};

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Translate one model's declared efforts into pi-ai's `thinkingLevelMap`.
 *
 * `null` is pi-ai's "there is no wire value for this level", and for `off` it is
 * also the only thing that suppresses the reasoning field when a request names
 * no effort at all. That case is the *default* — nothing selected, no route
 * default — and it must stay distinguishable from an explicit `off`; it cannot,
 * because pi-ai's `streamSimple` rewrites a level of `off` into "no reasoning
 * option" before building the body, and the harness adapter above it does the
 * same. A wire spelling for `off` would therefore be emitted on default requests
 * too, which is what made every such call carry `"none"`. So only a document
 * that spells `off` out gets that spelling, and the key has to carry an explicit
 * `null` otherwise: leaving it out reads as `undefined`, which pi-ai treats as
 * "no mapping" and answers with the literal `"none"`. Every undeclared level is
 * `null` for the same reason — a level the document did not name is not a level
 * this route can send.
 */
function resolveReasoning(efforts, provider, model) {
  if (efforts === undefined || efforts === false) return { reasoning: false };
  if (efforts === null || typeof efforts !== 'object' || Array.isArray(efforts)
      || !THINKING_LEVELS.some((level) => level !== 'off' && Object.hasOwn(efforts, level))) {
    throw new TypeError(`model-split: ${provider}/${model} must declare a thinking level or reasoningEfforts: false`);
  }
  const thinkingLevelMap = {};
  for (const level of THINKING_LEVELS) {
    const wire = efforts[level];
    if (wire === undefined) {
      thinkingLevelMap[level] = null;
      continue;
    }
    if (wire === null) {
      if (level !== 'off') throw new TypeError(`model-split: only reasoningEfforts.off may be null`);
      thinkingLevelMap[level] = null;
      continue;
    }
    if (typeof wire !== 'string' || wire.length === 0) throw new TypeError(`model-split: reasoningEfforts.${level} requires a non-empty wire value`);
    thinkingLevelMap[level] = wire;
  }
  for (const level of Object.keys(efforts)) {
    if (!THINKING_LEVELS.includes(level)) throw new TypeError(`model-split: unknown reasoning effort ${level}`);
  }
  return { reasoning: true, thinkingLevelMap };
}

function positive(value, field, provider, integer = true) {
  if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isSafeInteger(value))) {
    throw new TypeError(`model-split: ${provider}.${field} must be a positive ${integer ? 'safe integer' : 'finite number'}`);
  }
  return value;
}

/** Build a private adapter, without registering a DSH configurable-provider card. */
export function createCustomAdapter(ctx) {
  let profiles = new Map();
  const adapter = new PiAiAdapter({
    profiles: () => profiles,
    auth: createPiAuthInjection(ctx),
    resolveApiKey: async (_provider, profile) => {
      if (profile.apiKeyEnv === undefined) return undefined;
      const ref = profile.apiKeyEnv;
      const hit = (await ctx.get('credentials')?.resolve(ref))?.value;
      const key = hit ?? launchEnvironmentOf(ctx).get(ref)?.value;
      if (typeof key !== 'string' || key.length === 0) {
        throw new LlmError(`model-split: credential ${ref} is not configured`, 'MISSING_CREDENTIAL');
      }
      const checked = normalizeApiKey(key);
      if (checked.ok) return checked.value;
      const problem = checked.reason === 'empty' ? 'is blank' : 'contains characters no HTTP header can carry';
      throw new LlmError(`model-split: the API key resolved from ${ref} ${problem}; set ${ref} to the raw key`, INVALID_CREDENTIAL_CODE);
    },
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
      attachments, (hostPath) => ctx.get('fs')?.processPathFromHostPath(hostPath), ref,
    ),
  });

  function update(compiled, outbound = {}) {
    const next = new Map();
    // A prepared call must not observe a later edit, including caller-owned objects.
    const capturedOutbound = structuredClone(outbound);
    const builtins = new Map(builtinProviders({}).map((provider) => [provider.id, provider]));
    for (const [provider, section] of Object.entries(structuredClone(compiled))) {
      const api = APIS[section.api];
      if (api === undefined) throw new Error(`model-split: unsupported custom protocol ${section.api} for ${provider}`);
      const baseURL = section.baseURL ?? builtins.get(provider)?.baseUrl;
      if (typeof baseURL !== 'string' || baseURL.length === 0) {
        throw new Error(`model-split: ${provider} requires a baseURL for an independent route`);
      }
      if (Object.keys(section.modelOverrides ?? {}).length > 0) {
        throw new Error(`model-split: ${provider}.modelOverrides cannot accompany an explicit models list; put overrides on the model entries`);
      }
      if (section.headers !== undefined) {
        if (section.headers === null || typeof section.headers !== 'object' || Array.isArray(section.headers)
            || Object.getPrototypeOf(section.headers) !== Object.prototype) {
          throw new TypeError(`model-split: ${provider}.headers must be a plain string dictionary`);
        }
        for (const [name, value] of Object.entries(section.headers)) {
          if (typeof value !== 'string') throw new TypeError(`model-split: ${provider}.headers.${name} must be a string`);
          new Headers([[name, value]]);
        }
      }
      const streamIdleTimeoutMs = positive(section.streamIdleTimeoutMs ?? 300000, 'streamIdleTimeoutMs', provider, false);
      if (streamIdleTimeoutMs > 2147483647) throw new TypeError(`model-split: ${provider}.streamIdleTimeoutMs exceeds the timer limit`);
      const maxRequestImageBytes = positive(section.maxRequestImageBytes ?? 20971520, 'maxRequestImageBytes', provider);
      const requestImagePixelBudget = positive(section.requestImagePixelBudget ?? 4194304, 'requestImagePixelBudget', provider);
      const requestImageMaxBytes = positive(section.requestImageMaxBytes ?? 1048576, 'requestImageMaxBytes', provider);
      const models = section.models.map((model) => ({
        id: model.id,
        name: model.name ?? model.id,
        provider,
        api: section.api,
        baseUrl: baseURL,
        contextWindow: positive(model.contextWindow ?? section.defaultContextWindow ?? 262144, 'contextWindow', provider),
        maxTokens: positive(model.maxTokens ?? section.defaultMaxTokens ?? 32768, 'maxTokens', provider),
        input: model.input ?? section.defaultInput ?? ['text'],
        ...resolveReasoning(model.reasoningEfforts, provider, model.id),
        compat: { ...section.compat, ...model.compat },
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      }));
      const piProvider = createProvider({
        id: provider,
        name: section.displayName ?? provider,
        baseUrl: baseURL,
        models,
        auth: section.apiKeyEnv === undefined && builtins.has(provider)
          ? builtins.get(provider).auth
          : { apiKey: {
            name: provider,
            resolve: ({ credential }) => Promise.resolve({
              auth: credential?.key === undefined ? {} : { apiKey: credential.key },
              source: provider,
            }),
          } },
        api: { [section.api]: createOutboundStreams(api, provider, capturedOutbound) },
      });
      next.set(provider, {
        ...section,
        ...(section.apiKeyEnv === undefined ? {} : { apiKeyEnv: credentialRef(section.apiKeyEnv) }),
        provider,
        displayName: section.displayName ?? provider,
        piProvider,
        modelErrors: new Map(),
        configuredMaxTokens: new Map(section.models.filter((model) => model.maxTokens !== undefined).map((model) => [model.id, model.maxTokens])),
        retryPolicy: resolveRetryPolicy(section.retryPolicy, `model-split: provider "${provider}" retryPolicy`),
        streamIdleTimeoutMs,
        maxRequestImageBytes,
        requestImagePixelBudget,
        requestImageMaxBytes,
      });
    }
    profiles = next;
  }

  return { adapter, update };
}
