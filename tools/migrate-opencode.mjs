/**
 * Migrate an OpenCode model-split document into this plugin's DSH document.
 *
 * The two formats describe the same idea, but they do not carry the same
 * metadata, so this tool has to make four decisions explicit:
 *
 * 1. **Metadata source.** OpenCode's `inherit` resolved against its own catalog
 *    (models.dev). DSH's `inherit` resolves against pi-ai's *bundled* catalog,
 *    which is much smaller and lacks most of these models. So every entry is
 *    written out explicitly instead, sourced from models.dev — the same catalog
 *    the OpenCode config was authored against.
 * 2. **Explicit overrides win.** An entry's own `limit.context` is a deliberate
 *    local decision and beats any catalog value.
 * 3. **The `off` wire spelling.** models.dev lists `"none"` among a model's
 *    effort values exactly when the endpoint accepts it as a wire spelling; the
 *    generated `reasoningEfforts` maps `off` to `"none"` in that case and to
 *    `null` (send nothing) otherwise. This reproduces the hand-tuned document it
 *    replaced, value for value.
 * 4. **Request-body overrides.** OpenCode's `body` becomes `samplingParams`,
 *    which this plugin applies to the request body. OpenCode's provider-level
 *    `disable` list is a hide-list, whose DSH equivalent is simply not
 *    declaring the provider.
 *
 * Usage:
 *   node tools/migrate-opencode.mjs <opencode-models.json> [--base <url>] [--key <REF>] [--api <protocol>] [--out <file>]
 * With no `--out` it prints the document and a report to stdout.
 * @module dsh-oh-my-model/tools/migrate-opencode
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { compileModelsFile } from '../core.js';
import { createCatalogFromDataset } from '../catalog.js';

/** DSH's selectable reasoning levels. */
const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** pi-ai model modalities, which is a strict subset of models.dev's. */
const MODALITIES = new Set(['text', 'image']);

/** Above this many providers, the report is summarized rather than printed whole. */
const CATALOG_URL = 'https://models.dev/api.json';

/**
 * OpenCode refs that no longer exist upstream, with the id that replaced them.
 * These are reported, never applied silently.
 */
const REF_FIX = {
  'opencode-go/space-bunny-alpha': 'opencode-go/space-bunny-free',
  'alibaba/qwen3.8-flash': 'opencode-go/qwen3.8-flash',
  'deepseek/deepseek-v4.1-flash': 'opencode-go/deepseek-v4.1-flash',
};

/** Parse `--flag value` pairs into an object. */
function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${token} needs a value`);
    flags[token.slice(2)] = value;
    index += 1;
  }
  return { positional, flags };
}

/** Split a `provider/model` reference at its first slash. */
function splitRef(ref) {
  const slash = ref.indexOf('/');
  return slash <= 0 ? undefined : [ref.slice(0, slash), ref.slice(slash + 1)];
}

/** Look one entry up on models.dev, following the correction table. */
function lookup(dev, ref) {
  const resolved = REF_FIX[ref] ?? ref;
  const parts = splitRef(resolved);
  if (parts === undefined) return { resolved, corrected: resolved !== ref };
  const [provider, model] = parts;
  return {
    resolved,
    corrected: resolved !== ref,
    entry: dev[provider]?.models?.[model],
  };
}

/**
 * Effort values for one model. The referenced provider is authoritative; an
 * empty list there is missing data, so every other provider exposing the same
 * model id is consulted before giving up.
 * @returns `{ values, source }`.
 */
function effortValues(dev, providerId, modelId, ownEntry) {
  const own = (ownEntry?.reasoning_options ?? []).filter((option) => option.type === 'effort').flatMap((option) => option.values ?? []);
  if (own.length > 0) return { values: own, source: null };
  const seen = new Set();
  for (const [otherId, provider] of Object.entries(dev)) {
    if (otherId === providerId) continue;
    for (const option of provider.models?.[modelId]?.reasoning_options ?? []) {
      if (option.type !== 'effort') continue;
      for (const value of option.values ?? []) seen.add(value);
    }
  }
  return { values: [...seen], source: seen.size > 0 ? 'another provider offering the same model' : null };
}

/**
 * Build the DSH document from an OpenCode one.
 * @returns `{ document, report }`.
 */
export function migrate(source, dev, wiring) {
  const report = [];
  const providers = {};

  for (const [providerId, provider] of Object.entries(source.providers ?? {})) {
    // OpenCode's `disable` list suppresses catalog models from its picker. In
    // DSH a provider contributes models only if it is declared, so the same
    // intent is already expressed by omitting it.
    if (Array.isArray(provider.disable) && Object.keys(provider.models ?? {}).length === 0) {
      report.push(`${providerId}: skipped — its only role is a ${provider.disable.length}-entry hide-list, and DSH hides a provider by simply not declaring it`);
      continue;
    }

    const models = {};
    for (const [modelId, entry] of Object.entries(provider.models ?? {})) {
      const out = {};
      const notes = [];
      if (entry.name !== undefined) out.name = entry.name;
      if (entry.aliasOf !== undefined) out.aliasOf = entry.aliasOf;
      if (entry.disabled !== undefined) out.disabled = entry.disabled;

      if (entry.inherit !== undefined) {
        const { resolved, corrected, entry: found } = lookup(dev, entry.inherit);
        if (corrected) notes.push(`ref corrected ${entry.inherit} -> ${resolved}`);
        if (found === undefined) {
          notes.push(`NO METADATA SOURCE for ${resolved}`);
        } else {
          if (out.name === undefined) out.name = found.name;
          if (found.limit?.context !== undefined) out.contextWindow = found.limit.context;
          if (found.limit?.output !== undefined) out.maxTokens = found.limit.output;
          const inputs = (found.modalities?.input ?? ['text']).filter((modality) => MODALITIES.has(modality));
          out.input = inputs.length > 0 ? inputs : ['text'];
          if (found.reasoning === true) {
            const { values, source } = effortValues(dev, resolved.split('/')[0], modelId, found);
            if (source !== null) notes.push(`effort levels taken from ${source}`);
            const efforts = { off: null };
            for (const value of values) {
              if (value === 'none') efforts.off = 'none';
              else if (LEVELS.includes(value)) efforts[value] = value;
              else notes.push(`effort "${value}" is not a DSH level, dropped`);
            }
            out.reasoningEfforts = efforts;
          }
        }
      }

      // A declared limit is a local decision: it beats whatever the catalog says.
      if (entry.limit?.context !== undefined) {
        if (out.contextWindow !== undefined && out.contextWindow !== entry.limit.context) {
          notes.push(`context ${out.contextWindow} -> ${entry.limit.context} from the explicit limit`);
        }
        out.contextWindow = entry.limit.context;
      }
      if (entry.limit?.output !== undefined) out.maxTokens = entry.limit.output;
      // OpenCode's `body` is a raw request-body override. pi-ai's equivalent is
      // `samplingParams`, which this plugin writes into the request body; the
      // keys are spelled the same because both name wire fields.
      if (entry.body !== undefined) {
        out.samplingParams = { ...(out.samplingParams ?? {}), ...entry.body };
        notes.push(`body -> samplingParams ${JSON.stringify(entry.body)}`);
      }
      for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
      models[modelId] = out;

      report.push(`${modelId.padEnd(24)} ctx=${String(out.contextWindow ?? '-').padEnd(8)} out=${String(out.maxTokens ?? '-').padEnd(7)} in=${(out.input ?? []).join('+') || '-'} efforts=${out.reasoningEfforts ? Object.keys(out.reasoningEfforts).join(',') : '-'}${notes.length > 0 ? `  | ${notes.join('; ')}` : ''}`);
    }

    const profile = { ...wiring };
    if (provider.defaultEffort !== undefined) profile.reasoning = provider.defaultEffort;
    profile.models = models;
    providers[providerId] = profile;
  }

  return { document: { version: 1, providers }, report };
}

// Reusable as a module; only run when invoked directly.
if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const sourcePath = positional[0];
  if (sourcePath === undefined) throw new Error('usage: node tools/migrate-opencode.mjs <opencode-models.json> [--base url] [--key REF] [--api protocol] [--out file]');

  const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
  const wiring = {
    apiKeyEnv: flags.key ?? 'SUB2API_API_KEY',
    api: flags.api ?? 'openai-responses',
    baseURL: flags.base ?? 'https://llm.horse.13a.com',
  };

  const response = await fetch(CATALOG_URL);
  if (!response.ok) throw new Error(`cannot read ${CATALOG_URL}: HTTP ${response.status}`);
  const dev = await response.json();

  const { document, report } = migrate(source, dev, wiring);
  // The catalog is built from the same dataset the migration read, so the report
  // describes what this document compiles to rather than what some other
  // catalog's version of those models would compile to.
  const { providers, diagnostics } = compileModelsFile(document, createCatalogFromDataset(dev));

  process.stdout.write('=== per-model resolution ===\n');
  for (const line of report) process.stdout.write(`  ${line}\n`);
  process.stdout.write(`\n=== compiled by this plugin ===\n  providers: ${Object.keys(providers).join(', ')}\n`);
  for (const [providerId, profile] of Object.entries(providers)) {
    process.stdout.write(`  ${providerId}: ${profile.models.length} models (api=${profile.api ?? 'inferred'} reasoning=${profile.reasoning ?? '-'})\n`);
  }
  process.stdout.write(`  diagnostics: ${diagnostics.length === 0 ? 'none' : JSON.stringify(diagnostics)}\n`);

  const rendered = `${JSON.stringify(document, null, 2)}\n`;
  if (flags.out === undefined) {
    process.stdout.write(`\n=== document (not written; pass --out to save) ===\n${rendered}`);
  } else {
    writeFileSync(flags.out, rendered);
    process.stdout.write(`\nwrote ${flags.out}\n`);
  }
}
