import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Context } from '@deepseek-ai/cordis';
import LlmRuntime from '@deepseek-ai/dsh-llm';
import { createCustomAdapter } from '../custom.js';
import { createCatalogFromDataset } from '../catalog.js';
import { readCatalogCache } from '../catalog-source.js';
import { parseModelsText } from '../core.js';

const [documentPath, catalogPath] = process.argv.slice(2);
if (!documentPath || !catalogPath) throw new Error('Usage: node tools/verify-document.mjs <models.json> <cached-catalog.json>');
// Metadata verification must not reach an endpoint or resolve a credential.
globalThis.fetch = async () => { throw new Error('Network access is forbidden during document verification'); };
const cached = readCatalogCache(catalogPath);
assert.ok(cached, 'a valid cached models.dev dataset is required');
const parsed = parseModelsText(await readFile(documentPath, 'utf8'), createCatalogFromDataset(cached.dataset));
assert.deepEqual(parsed.diagnostics.filter((entry) => entry.severity === 'error'), [], 'source entries must all compile');
const expected = Object.entries(parsed.file.providers).flatMap(([provider, section]) =>
  section.disabled === true ? [] : Object.entries(section.models).filter(([, model]) => model.disabled !== true)
    .map(([model]) => `${provider}/${model}`));
const compiled = Object.entries(parsed.config.providers).flatMap(([provider, section]) =>
  section.models.map((model) => `${provider}/${model.id}`));
assert.deepEqual([...compiled].sort(), [...expected].sort(), 'no source route may disappear during compilation');
const ctx = new Context();
try {
  await ctx.plugin(LlmRuntime).await();
  const { adapter, update } = createCustomAdapter({ get() { return undefined; } });
  update(parsed.config.providers, parsed.outbound);
  ctx.llm.registerAdapter(Object.keys(parsed.config.providers), adapter);
  const advertised = [];
  const resolved = [];
  for (const provider of Object.keys(parsed.config.providers)) {
    advertised.push(...(await ctx.llm.listModels(provider)).map((model) => `${provider}/${model.id}`));
    for (const model of parsed.config.providers[provider].models) {
      const info = await ctx.llm.resolveModelInfo(provider, model.id);
      const call = await ctx.llm.resolveCallConfig({ provider, model: model.id });
      resolved.push({
        provider, model: model.id,
        wireModel: parsed.outbound[`${provider}/${model.id}`]?.wireId ?? model.id,
        samplingParams: parsed.outbound[`${provider}/${model.id}`]?.samplingParams,
        contextWindow: info.context?.contextWindow,
        reasoningEffort: call.reasoningEffort,
        advertisedEfforts: info.reasoning?.efforts.map((effort) => effort.id),
      });
    }
  }
  assert.deepEqual([...advertised].sort(), [...expected].sort(), 'every source route must remain advertised');
  assert.deepEqual(resolved.map((model) => `${model.provider}/${model.model}`).sort(), [...expected].sort(), 'every source route must resolve and preflight');
  console.log(JSON.stringify({
    sourceRoutes: expected.length, compiledRoutes: compiled.length,
    advertisedRoutes: advertised.length, resolvedRoutes: resolved.length,
    diagnostics: parsed.diagnostics, models: resolved,
    compactionPolicies: parsed.compaction,
    credentialResolutions: 0, providerRequests: 0,
  }, null, 2));
} finally {
  await ctx.fiber.dispose();
}
