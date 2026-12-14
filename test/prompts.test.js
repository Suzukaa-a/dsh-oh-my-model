import test from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { SystemPrompt, renderPrompt } from '@deepseek-ai/dsh-system-prompt';
import { createScope } from '@deepseek-ai/dsh-scope';
import { installModelSelection, agentEvents, assembleContextFor } from '@deepseek-ai/dsh-agent';
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted';
import SessionStore from '@deepseek-ai/dsh-session-store';
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection';
import { compileModelsFile, createCatalog, parseModelsText } from '../core.js';
import { ModelsDocument } from '../document.js';
import { createPromptInstaller, MODEL_PROMPT_SECTION, registeredPrompts } from '../prompts.js';

const catalog = createCatalog({});
const source = () => ({ providers: { gateway: { api: 'openai-responses', models: {
  base: { systemPrompt: 'Literal {{unknown}}\nmodel instructions' },
  alias: { aliasOf: 'base' },
  cleared: { aliasOf: 'alias', systemPrompt: '' },
  replaced: { aliasOf: 'base', systemPrompt: 'Other instructions' },
  disabled: { systemPrompt: 'Hidden', disabled: true },
  invalid: { systemPrompt: null },
} } } });

test('prompt compiler inherits aliases, clears explicitly, excludes disabled/invalid routes and adapter metadata', () => {
  const result = compileModelsFile(source(), catalog);
  assert.deepEqual(result.prompts, {
    'gateway/base': 'Literal {{unknown}}\nmodel instructions',
    'gateway/alias': 'Literal {{unknown}}\nmodel instructions',
    'gateway/cleared': '', 'gateway/replaced': 'Other instructions',
  });
  assert.ok(result.diagnostics.some((d) => d.path.endsWith('invalid.systemPrompt') && d.severity === 'error'));
  assert.ok(result.providers.gateway.models.every((m) => !Object.hasOwn(m, 'systemPrompt')));
  assert.deepEqual(parseModelsText(JSON.stringify(source()), catalog).prompts, result.prompts);
  assert.deepEqual(compileModelsFile({ providers: { missing: { models: { a: { systemPrompt: 'No protocol' } } } } }, catalog).prompts, {});
});

test('document exposes prompts and keeps last-good prompts after malformed external input', () => {
  const document = new ModelsDocument({ path: '/unused/models.json', catalog });
  document.observe(JSON.stringify(source()));
  const prompts = document.snapshot.prompts;
  assert.deepEqual(document.compile(source()).prompts, prompts);
  document.observe('{ invalid json');
  assert.deepEqual(document.snapshot.prompts, prompts);
  assert.ok(document.snapshot.error);
  const changed = source();
  changed.providers.gateway.models.base.systemPrompt = 'Changed';
  document.observe(JSON.stringify(changed));
  assert.equal(document.snapshot.prompts['gateway/alias'], 'Changed');
});

async function fixture(t, { latePrompt = false } = {}) {
  const ctx = new Context();
  const agents = [];
  ctx.provide('agents', { list: () => agents });
  await ctx.plugin(PersistedSessionDataService).await();
  await ctx.plugin(SessionProjectionRegistry).await();
  let promptFork;
  const mountPrompt = async () => {
    promptFork = ctx.plugin(SystemPrompt, { includeHarnessIdentity: false, includeRuntimeContext: false });
    await promptFork.await();
  };
  if (!latePrompt) await mountPrompt();
  const storeFork = ctx.plugin(SessionStore);
  await storeFork.await();
  const data = await ctx.sessionData.create('test-agent');
  const session = ctx.sessions.prepare(data, { mode: 'create' });
  const agent = { id: 'test-agent', options: { provider: 'gateway', model: 'base' }, session };
  const scope = createScope(ctx, agent);
  agent.ctx = scope.ctx;
  agents.push(agent);
  const selection = { current: { provider: 'gateway', model: 'base' } };
  installModelSelection(agent.ctx);
  const owner = ctx.plugin((owned) => { owned.provide('testInstaller', createPromptInstaller(owned)); });
  // Inject forks activate on Cordis's normal ready microtask.
  await new Promise((resolve) => setImmediate(resolve));
  const installer = ctx.get('testInstaller');
  assert.ok(installer);
  const compiled = compileModelsFile(source(), catalog);
  installer.setTable(compiled.prompts, compiled.providers);
  const assembly = async () => ctx.systemPrompt.assemble({
    ...assembleContextFor(agent),
    modelSelection: selection.current,
  });
  // `agent/request` returns the LlmCallConfig the loop will send. Since 0.2.2 the
  // step's route is pinned before assembly and the request cannot change it, so the
  // fixture hands back the captured selection rather than the Agent's base options.
  const request = () => agentEvents(ctx, agent).waterfall('agent/request', {}, async () => ({
    provider: selection.current.provider,
    model: selection.current.model,
  }));
  t.after(async () => {
    installer.dispose();
    await owner.dispose();
    await scope.dispose();
    await promptFork?.dispose();
    await data.close();
    await ctx.fiber.dispose();
  });
  return { ctx, agent, selection, installer, assembly, request, mountPrompt,
    unmountPrompt: async () => { await promptFork.dispose(); },
  };
}

test('real Cordis assembly follows same-step selected route, preserves other sections and literal text, and unloads', async (t) => {
  const f = await fixture(t);
  f.agent.ctx.get('systemPrompt').section({ name: 'other-plugin', order: 100, text: 'Existing prompt', interpolate: false });
  let assembled = await f.assembly();
  assert.equal(renderPrompt(assembled), 'Existing prompt\n\nLiteral {{unknown}}\nmodel instructions');
  assert.equal((await f.request()).model, 'base');
  f.selection.current = { provider: 'gateway', model: 'replaced' };
  assembled = await f.assembly();
  assert.equal(renderPrompt(assembled), 'Existing prompt\n\nOther instructions');
  assert.equal((await f.request()).model, 'replaced');
  for (const model of ['alias', 'cleared', 'disabled', 'unknown']) {
    f.selection.current = { provider: 'gateway', model };
    const text = renderPrompt(await f.assembly());
    assert.equal(text, model === 'alias' ? 'Existing prompt\n\nLiteral {{unknown}}\nmodel instructions' : 'Existing prompt');
    assert.equal((await f.request()).model, model);
  }
  f.installer.dispose();
  assert.ok(!(await f.assembly()).sections.some((s) => s.name === MODEL_PROMPT_SECTION));
});

test('optional prompt service can mount late and remount without duplicate or stale sections', async (t) => {
  const f = await fixture(t, { latePrompt: true });
  await f.mountPrompt();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(renderPrompt(await f.assembly()), /model instructions/);
  await f.unmountPrompt();
  await f.mountPrompt();
  await new Promise((resolve) => setImmediate(resolve));
  const result = await f.assembly();
  assert.equal(result.sections.filter((s) => s.name === MODEL_PROMPT_SECTION).length, 1);
});

test('applied tables remain stable for admitted steps and withdrawing a route removes its prompt', async (t) => {
  const f = await fixture(t);
  const admitted = await f.assembly();
  f.installer.setTable({ 'gateway/base': 'Updated' }, { gateway: { models: [{ id: 'base' }] } });
  assert.match(renderPrompt(admitted), /model instructions/);
  assert.equal((await f.request()).model, 'base');
  assert.equal(renderPrompt(await f.assembly()), 'Updated');
  f.installer.setTable({ 'gateway/base': 'Ghost' }, {});
  assert.equal(renderPrompt(await f.assembly()), '');
});

test('complete prompt override retains its public framework precedence', async (t) => {
  const f = await fixture(t);
  f.agent.ctx.get('systemPrompt').section({ name: 'complete-owner', order: 0, text: 'Complete prompt', complete: true });
  assert.equal(renderPrompt(await f.assembly()), 'Complete prompt');
  assert.equal((await f.request()).model, 'base');
});

test('request reroutes with different prompt text are refused before admission', async (t) => {
  const f = await fixture(t);
  await f.assembly();
  f.selection.assembled = undefined;
  f.agent.ctx.on('agent/request', async (_payload, next) => ({ ...await next(), model: 'replaced' }));
  await assert.rejects(f.request(), /request route changed after prompt assembly/);
});

test('prompt table is detached and limited to successfully registered exact model identities', () => {
  const prompts = { 'gateway/base': 'Accepted', 'gateway/ghost': 'Ignored' };
  const table = registeredPrompts(prompts, { gateway: { models: [{ id: 'base' }] } });
  prompts['gateway/base'] = 'Changed outside';
  assert.deepEqual([...table], [['gateway/base', 'Accepted']]);
});
