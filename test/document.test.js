import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCatalog, ModelSplitError } from '../core.js';
import { ModelsDocument, RevisionConflictError, renderModelsDocument } from '../document.js';

const CATALOG = createCatalog({
  openai: [{ id: 'gpt-5', name: 'GPT-5', api: 'openai-responses', contextWindow: 400000, maxTokens: 128000, input: ['text'], reasoning: false }],
});

/** Run a body against a fresh temp directory holding one models file. */
async function withStore(body) {
  const dir = await mkdtemp(join(tmpdir(), 'model-split-'));
  try {
    return await body({
      dir,
      path: join(dir, 'models.json'),
      make(onChange = () => {}) {
        return new ModelsDocument({ path: join(dir, 'models.json'), catalog: CATALOG, onChange });
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const DOC = { version: 1, providers: { gateway: { baseURL: 'https://x/v1', models: { 'gpt-5': { inherit: 'openai/gpt-5' } } } } };

test('an absent file compiles to the empty document without creating it', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    const snapshot = await store.load();
    assert.equal(snapshot.present, false);
    assert.deepEqual(snapshot.document, { version: 1, providers: {} });
    assert.deepEqual(snapshot.config, { providers: {} });
    assert.equal(snapshot.error, null);
    await assert.rejects(readFile(path, 'utf8'), { code: 'ENOENT' });
  });
});

test('saving writes the canonical document and advances the revision', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    const before = store.snapshot.revision;
    const saved = await store.replace({ revision: before, document: DOC });
    assert.notEqual(saved.revision, before);
    assert.equal(saved.present, true);
    assert.deepEqual(saved.config.providers.gateway.models[0].contextWindow, 400000);
    assert.equal(await readFile(path, 'utf8'), renderModelsDocument(DOC));
  });
});

test('a stale revision is refused and the file is left alone', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: DOC });
    const conflict = await store.replace({ revision: 'deadbeef', document: { version: 1, providers: {} } })
      .then(() => undefined, (error) => error);
    assert.ok(conflict instanceof RevisionConflictError);
    assert.equal(conflict.snapshot.revision, store.snapshot.revision);
    assert.equal(JSON.parse(await readFile(path, 'utf8')).providers.gateway !== undefined, true);
  });
});

test('a rejected draft stays inactive after catalog and capability refreshes', async () => {
  await withStore(async ({ path, make }) => {
    const published = [];
    const store = make((snapshot) => published.push(snapshot));
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: DOC });
    const rejected = structuredClone(DOC);
    rejected.providers.gateway.models['gpt-5'].name = 'Rejected draft';
    await assert.rejects(
      store.replace({ revision: 'stale', document: rejected }),
      RevisionConflictError,
    );

    const refreshed = createCatalog({
      openai: [{ id: 'gpt-5', name: 'Refreshed GPT-5', api: 'openai-responses', contextWindow: 500000, maxTokens: 128000, input: ['text'], reasoning: false }],
    });
    store.setCatalog(refreshed);
    store.setCapabilities(undefined);
    assert.deepEqual(store.snapshot.document, DOC);
    assert.equal(store.snapshot.config.providers.gateway.models[0].name, 'Refreshed GPT-5');
    assert.equal(store.snapshot.config.providers.gateway.models[0].contextWindow, 500000);
    assert.ok(published.every((snapshot) => snapshot.document.providers.gateway?.models['gpt-5']?.name !== 'Rejected draft'));
    assert.equal(await readFile(path, 'utf8'), renderModelsDocument(DOC));
  });
});

test('a structurally broken save is refused before it reaches the disk', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: DOC });
    const onDisk = await readFile(path, 'utf8');
    await assert.rejects(
      store.replace({ revision: store.snapshot.revision, document: { providers: [] } }),
      ModelSplitError,
    );
    assert.equal(await readFile(path, 'utf8'), onDisk);
  });
});

test('an external edit republishes routes and an invalid edit keeps the last good ones', async () => {
  await withStore(async ({ path, make }) => {
    const seen = [];
    const store = make((snapshot, previous) => seen.push([previous.config.providers, snapshot.config.providers]));
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: DOC });

    const edited = { version: 1, providers: { gateway: { baseURL: 'https://x/v1', models: { 'gpt-5': { inherit: 'openai/gpt-5', name: 'Edited' } } } } };
    assert.equal(store.observe(renderModelsDocument(edited)), true);
    assert.equal(store.snapshot.config.providers.gateway.models[0].name, 'Edited');

    const good = store.snapshot;
    const goodText = good.text;
    const brokenText = '{ this is not json';
    // A real external edit lands on disk; observing text that was never written
    // would let the next reconcile restore from disk and mask the case.
    await writeFile(path, brokenText, 'utf8');
    assert.equal(store.observe(brokenText), true);
    assert.match(store.snapshot.error, /not valid JSON/);
    assert.deepEqual(store.snapshot.document, good.document, 'the last good document survives, so the routes keep running');

    // The revision must describe the file as it actually is. Retaining the last
    // good revision here would make a stale editor save look current and let it
    // overwrite the hand edit the user had just made.
    assert.equal(store.snapshot.text, brokenText, 'the revision describes what is on disk, not the last good parse');
    assert.notEqual(store.snapshot.revision, good.revision, 'so an unparseable external edit moves the revision');

    await assert.rejects(
      store.replace({ revision: good.revision, document: DOC }),
      (error) => error.name === 'RevisionConflictError',
      'and a save against the pre-edit revision is refused',
    );
    assert.equal(await readFile(path, 'utf8'), brokenText, 'the external edit is still there');

    assert.equal(store.observe(goodText), true, 'restoring the good text is a real change again');
    assert.equal(store.snapshot.error, null);
  });
});

test('an absurdly deep document degrades to a diagnostic instead of overflowing', async () => {
  // A 42 KB file of nested objects was enough to overflow the stack, and the
  // observer is driven by a file watcher — where a thrown exception is an
  // unhandled rejection rather than something a caller can catch.
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    // Construct the wire input directly: JSON.stringify itself overflows on
    // this depth on some platforms, before the document store can see it.
    const nested = '{"n":'.repeat(5000) + '{}' + '}'.repeat(5000);
    const text = '{"version":1,"providers":{"p":{"api":"openai-completions","models":{"m":' + nested + '}}}}';
    await writeFile(path, text, 'utf8');

    assert.doesNotThrow(() => store.observe(text), 'the observer must not throw');
    assert.match(String(store.snapshot.error ?? store.snapshot.diagnostics[0]?.message ?? ''), /deep/);
  });
});

test('a deleted file falls back to the empty document', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: DOC });
    await rm(path);
    assert.equal(store.observe(null), true);
    assert.equal(store.snapshot.present, false);
    assert.deepEqual(store.snapshot.config, { providers: {} });
  });
});

test('entry-level diagnostics survive a round trip without failing the save', async () => {
  await withStore(async ({ make }) => {
    const store = make();
    await store.load();
    const broken = { version: 1, providers: { gateway: { api: 'openai-responses', models: { good: { name: 'Good' }, bad: { inherit: 'nope/x' } } } } };
    const saved = await store.replace({ revision: store.snapshot.revision, document: broken });
    assert.deepEqual(saved.config.providers.gateway.models.map((model) => model.id), ['good']);
    assert.deepEqual(saved.diagnostics.map((entry) => entry.path), ['providers.gateway.models.bad.inherit']);
  });
});

test('a catalog swap recompiles the same document and republishes it', async (t) => {
  // The catalog is not fixed for the process: it refreshes from the network
  // after boot. A document compiled before that refresh — or against a catalog
  // that did not describe the provider it inherits from — must be recompiled and
  // pushed, even though the source file never changed.
  const dir = await mkdtemp(join(tmpdir(), 'model-split-doc-'));
  const path = join(dir, 'models.json');
  await writeFile(path, JSON.stringify({
    version: 1,
    providers: { gateway: { baseURL: 'https://x/v1', models: { m: { inherit: 'vendor/model' } } } },
  }), 'utf8');

  const empty = createCatalog({});
  let store;
  const published = [];
  store = new ModelsDocument({
    path,
    catalog: empty,
    onChange: (snapshot) => published.push(snapshot),
  });
  await store.load();

  // Nothing describes `vendor`, so the route cannot compile.
  assert.ok(store.snapshot.diagnostics.some((entry) => entry.path === 'providers.gateway.models.m.inherit'));
  assert.deepEqual(Object.keys(store.snapshot.config.providers), []);
  const before = published.length;

  // The dataset arrives, describing the provider.
  const discovered = store.setCatalog(createCatalog({
    vendor: [{ id: 'model', name: 'Model', api: 'openai-completions', contextWindow: 1000, maxTokens: 100 }],
  }));

  assert.equal(discovered, true, 'the swap must report a change even though the document did not');
  assert.equal(published.length, before + 1, 'and the recompilation must be published, or nothing re-pushes it');
  assert.deepEqual(Object.keys(store.snapshot.config.providers), ['gateway']);
  assert.equal(store.snapshot.config.providers.gateway.api, 'openai-completions', 'the protocol is derived for the route');
  assert.deepEqual(store.snapshot.config.providers.gateway.models, [{
    id: 'm', name: 'Model', contextWindow: 1000, maxTokens: 100,
  }]);
  assert.deepEqual(store.snapshot.diagnostics, [], 'and the error is gone');

  // A swap to a catalog that changes nothing must not republish.
  const same = store.setCatalog(createCatalog({
    vendor: [{ id: 'model', name: 'Model', api: 'openai-completions', contextWindow: 1000, maxTokens: 100 }],
  }));
  assert.equal(same, false, 'an identical recompilation is not a change');
  assert.equal(published.length, before + 1);
});

test('revision is content-addressed, so identical content yields the identical revision', async () => {
  await withStore(async ({ path, make }) => {
    const first = make();
    await first.load();
    const a = await first.replace({ revision: first.snapshot.revision, document: DOC });

    const second = make();
    await second.load();
    const b = await second.replace({ revision: second.snapshot.revision, document: DOC });
    assert.equal(a.revision, b.revision);
    assert.equal(await readFile(path, 'utf8'), renderModelsDocument(DOC));
  });
});

test('subscribe observes every published snapshot', async () => {
  await withStore(async ({ make }) => {
    const store = make();
    const seen = [];
    const unsubscribe = store.subscribe((snapshot) => seen.push(snapshot.revision));
    await store.load();
    assert.deepEqual(seen, [], 'reloading the same empty document publishes nothing');
    await store.replace({ revision: store.snapshot.revision, document: DOC });
    assert.equal(seen.length, 1);
    unsubscribe();
    store.observe('{"version":1,"providers":{"a":{"api":"openai-responses","models":{"m":{}}}}}');
    assert.equal(seen.length, 1, 'an unsubscribed listener stops hearing about snapshots');
  });
});

test('a save is refused when an external edit landed before the watcher noticed', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    const saved = await store.replace({ revision: store.snapshot.revision, document: DOC });
    // The client still holds the revision it just saved.
    const clientRevision = saved.revision;

    // Bypass the store entirely: something else rewrites the file, and the
    // watcher has not fired yet.
    const external = { version: 1, providers: { gateway: { baseURL: 'https://x/v1', models: { 'gpt-5': { inherit: 'openai/gpt-5', name: 'External' } } } } };
    await writeFile(path, renderModelsDocument(external), 'utf8');

    const conflict = await store.replace({ revision: clientRevision, document: DOC })
      .then(() => undefined, (error) => error);
    assert.ok(conflict instanceof RevisionConflictError, 'the stale revision must be refused');
    assert.equal(conflict.snapshot.document.providers.gateway.models['gpt-5'].name, 'External',
      'the conflict carries the version actually on disk');
    assert.equal(JSON.parse(await readFile(path, 'utf8')).providers.gateway.models['gpt-5'].name, 'External',
      'the external edit survives');

    // The recovery the UI offers: save again against the revision the conflict reported.
    const forced = await store.replace({ revision: conflict.snapshot.revision, document: DOC });
    assert.notEqual(forced.revision, conflict.snapshot.revision);
    assert.equal(JSON.parse(await readFile(path, 'utf8')).providers.gateway.models['gpt-5'].name, undefined);
  });
});

test('a save still succeeds when the file was rewritten with identical content', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    const saved = await store.replace({ revision: store.snapshot.revision, document: DOC });
    // Same bytes, different inode: a no-op rewrite must not look like a conflict.
    await writeFile(path, saved.text, 'utf8');
    const again = await store.replace({ revision: saved.revision, document: DOC });
    assert.equal(again.revision, saved.revision);
  });
});

test('a document that fails to compile is never allowed to replace the file', async () => {
  // The write used to happen before the adopt, so anything that threw during
  // compilation — a deep alias chain exhausting the stack was the measured case —
  // destroyed the working file and left a document that could not be reloaded,
  // with the revision unmoved so the client's "reload the newer revision" could
  // not recover it either. Compilation now happens first, so the disk is only
  // touched once the replacement is known to be usable.
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: { version: 1, providers: {} } });
    const working = await readFile(path, 'utf8');

    // A structurally unusable document is refused before anything is written.
    await assert.rejects(
      () => store.replace({ revision: store.snapshot.revision, document: { version: 1, providers: { p: { api: 'openai-completions' } } } }),
      ModelSplitError,
    );
    assert.equal(await readFile(path, 'utf8'), working, 'the file must be untouched by a refused save');

    // And a deep chain, which used to throw a RangeError *after* the write, is
    // now bounded in the compiler and leaves the previous file whole.
    const models = {};
    for (let index = 0; index < 3000; index += 1) {
      models[`m${index}`] = index === 2999 ? {} : { aliasOf: `m${index + 1}` };
    }
    await store.replace({ revision: store.snapshot.revision, document: { version: 1, providers: { p: { api: 'openai-completions', models } } } });
    const after = JSON.parse(await readFile(path, 'utf8'));
    assert.equal(Object.keys(after.providers.p.models).length, 3000, 'the save lands');
    // The document must still be loadable, which was the part that broke.
    const reloaded = make();
    await reloaded.load();
    assert.equal(reloaded.snapshot.error, null);
  });
});

test('a non-finite number in the file is reported, and the routes survive', async () => {
  await withStore(async ({ path, make }) => {
    const store = make();
    await store.load();
    await store.replace({ revision: store.snapshot.revision, document: { version: 1, providers: { p: { api: 'openai-completions', baseURL: 'https://e.invalid', models: { m: {} } } } } });
    const good = Object.keys(store.snapshot.config.providers);

    // Written straight to disk, because JSON.stringify would turn Infinity into
    // null and this is exactly the hand-edited case.
    await writeFile(path, '{"version":1,"providers":{"p":{"api":"openai-completions","baseURL":"https://e.invalid","thinkingBudgets":{"high":1e309},"models":{"m":{}}}}}', 'utf8');
    await store.load();
    assert.match(store.snapshot.error, /not a finite JSON number/);
    assert.deepEqual(Object.keys(store.snapshot.config.providers), good, 'the last good routes stay live');
  });
});
