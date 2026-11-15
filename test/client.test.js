import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileModelsFile, createCatalog } from '../core.js';

/** The compiler, for the tests that assert the panel follows its answer. */
function loadCore() {
  return { compileModelsFile, createCatalog };
}

/**
 * The client bundle is a lazy-CJS file the DSH shell evaluates with a
 * module-table `require`, so the test does the same: a fake
 * `window.__ModuleLoader__` captures the registration, and a stub `react`
 * supplies just enough of the module to build and walk an element tree.
 */

/** Minimal element-tree React: enough shape for a single non-updating render. */
const STUB_REACT = {
  createElement(type, props, ...children) {
    const kids = children.flat().filter((child) => child !== null && child !== undefined && child !== false);
    // Real React also publishes children on props, which every component here reads.
    return {
      type,
      props: { ...(props ?? {}), children: kids.length <= 1 ? kids[0] : kids },
      children: kids,
    };
  },
  useState(initial) {
    // A setter that records nothing: these tests assert the render a given hook
    // state produces, never a transition between states.
    return [typeof initial === 'function' ? initial() : initial, () => {}];
  },
  useEffect() {},
  useMemo(factory) {
    return factory();
  },
  useRef(initial) {
    return { current: initial };
  },
};

/** Evaluate the bundle with a given React, returning its factory's exports. */
function evaluate(react, fetchImpl, windowOverrides = {}) {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let registration;
  const window = { __ModuleLoader__: { load: (value) => { registration = value; } }, ...windowOverrides };
  const documentStub = {
    querySelector: () => null,
    createElement: () => ({ setAttribute() {}, textContent: '' }),
    head: { appendChild() {} },
  };
  const fetch = fetchImpl ?? (() => Promise.reject(new Error('no network in tests')));
  // eslint-disable-next-line no-new-func -- the bundle is a script for the browser shell.
  new Function('window', 'document', 'fetch', source)(window, documentStub, fetch);
  assert.ok(registration !== undefined, 'the bundle must call window.__ModuleLoader__.load');
  return { registration, exports: registration.factory(() => react) };
}

/** Evaluate the bundle with the default stub React. */
function loadBundle() {
  return evaluate(STUB_REACT);
}

/**
 * Walk an element tree the way the renderer would: a function element is
 * invoked with its props, so assertions see real markup rather than the
 * component wrappers.
 */
function findAll(node, predicate, found = []) {
  if (node === null || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, predicate, found);
    return found;
  }
  if (typeof node.type === 'function') return findAll(node.type(node.props), predicate, found);
  if (predicate(node)) found.push(node);
  for (const child of node.children ?? []) findAll(child, predicate, found);
  return found;
}

/**
 * Elements of one component type, before they are rendered. `findAll` invokes
 * components on its way down, so the props one was *given* — including the
 * callbacks the panel closed its state over — are only reachable this way.
 */
function findElements(node, component, found = []) {
  if (node === null || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) findElements(item, component, found);
    return found;
  }
  if (node.type === component) found.push(node);
  for (const child of node.children ?? []) findElements(child, component, found);
  return found;
}

/** The checkbox one `Check` control renders, found by its label. */
function checkBox(node, label) {
  const control = findAll(node, (item) => item.type === 'label' && item.props.className === 'ms-check' && textOf(item) === label)[0];
  assert.ok(control !== undefined, `the "${label}" checkbox must render`);
  return Array.isArray(control.children) ? control.children[0] : control.children;
}

/** A fetch stub answering this plugin's routes from a per-path table. */
function routeFetch(routes) {
  return (url) => {
    const answer = routes[new URL(url).pathname];
    if (answer === undefined) return Promise.reject(new Error(`no route for ${url}`));
    const status = answer.status ?? 200;
    return Promise.resolve({
      status,
      ok: status >= 200 && status < 300,
      json: () => Promise.resolve(answer.payload),
    });
  };
}

/** Let the panel's request chain — and any settle delay — run to its end. */
function settle() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

/**
 * A save is a chain — credential writes, then the document, then the applied
 * re-read — so one macrotask is not always enough for the last link.
 */
function settleAll(times = 6) {
  let remaining = times;
  return new Promise((resolve) => {
    function step() { if (remaining-- === 0) resolve(); else setTimeout(step, 0); }
    step();
  });
}

/** Every class name rendered, split into tokens. */
function classesRendered(node, found = []) {
  if (node === null || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) classesRendered(item, found);
    return found;
  }
  if (typeof node.type === 'function') {
    classesRendered(node.type(node.props), found);
    return found;
  }
  if (typeof node.props.className === 'string') found.push(node.props.className);
  for (const child of node.children ?? []) classesRendered(child, found);
  return found;
}

/** The text under one node, joined. */
function textOf(node) {
  return textRendered(node).join(' ');
}

/** Every text node rendered, in document order. */
function textRendered(node, found = []) {
  if (typeof node === 'string') {
    found.push(node);
    return found;
  }
  if (node === null || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) textRendered(item, found);
    return found;
  }
  if (typeof node.type === 'function') {
    textRendered(node.type(node.props), found);
    return found;
  }
  for (const child of node.children ?? []) textRendered(child, found);
  return found;
}

const DOCUMENT = {
  version: 1,
  providers: {
    gateway: {
      baseURL: 'https://x/v1',
      models: {
        base: { inherit: 'openai/gpt-5' },
        'base[fast]': { aliasOf: 'base', name: 'Fast', samplingParams: { service_tier: 'priority' } },
      },
    },
  },
};

const EFFECTIVE = {
  'gateway/base': {
    api: 'openai-responses', name: 'GPT-5', contextWindow: 400000, maxTokens: 128000,
    input: ['text', 'image'], reasoningEfforts: { off: null, high: 'high' },
  },
};

/**
 * Render the panel in a given state by replaying the hook values it would hold.
 * A stub React cannot re-render, so the hook sequence is supplied positionally,
 * in the order the panel declares its hooks.
 */
function panelState(overrides = {}) {
  return {
    open: true,
    level: 'error',
    phase: 'ready',
    fatal: null,
    snapshot: {
      path: '/tmp/models.json',
      revision: 'abc',
      present: true,
      error: null,
      document: DOCUMENT,
      diagnostics: [],
      effective: EFFECTIVE,
      applied: { state: 'applied', message: null },
    },
    draft: DOCUMENT,
    catalog: { protocols: ['openai-responses'], providers: [{ id: 'openai', models: [{ id: 'gpt-5', name: 'GPT-5' }] }] },
    check: { ok: true, diagnostics: [], routed: [{ provider: 'gateway', models: ['base'] }] },
    message: null,
    conflict: null,
    busy: false,
    openProviders: { gateway: true },
    openModels: { 'gateway/base': true },
    newProvider: '',
    newModel: {},
    search: '',
    pendingKeys: {},
    credentialRefresh: 0,
    ...overrides,
  };
}

/**
 * Mount the panel with recording setters. The hook values are replayed
 * positionally as above, but each setter writes back into the same table, so a
 * test can run one interaction and render the state that interaction produced.
 *
 * `runMountEffects` executes the panel's own mount effect — the one that loads
 * the document and the catalog — with the supplied fetch stub, which is how a
 * test drives the wire boundary rather than handing the panel finished state.
 * It is off by default: a stub React cannot re-run an effect on a dependency
 * change, so an effect that fired in every test would only ever see one render
 * and would issue requests the test never asked for.
 */
function mountPanel(overrides = {}, fetchImpl, runMountEffects = false, browser = {}) {
  const values = panelState(overrides);
  const order = Object.keys(values);
  let at = 0;
  let mounted = false;
  let lastDirty;
  let cleanupUnload;
  const react = {
    ...STUB_REACT,
    useState(initial) {
      const key = order[at];
      at += 1;
      // The panel's own hooks replay positionally; a nested component rendered
      // during the walk falls back to its real initial state.
      if (key === undefined) return [typeof initial === 'function' ? initial() : initial, () => {}];
      return [values[key], (next) => { values[key] = typeof next === 'function' ? next(values[key]) : next; }];
    },
    useEffect(effect, deps) {
      if (browser.addEventListener && deps?.length === 1 && typeof deps[0] === 'boolean' && deps[0] !== lastDirty) {
        cleanupUnload?.();
        cleanupUnload = effect();
        lastDirty = deps[0];
      }
      if (runMountEffects !== true || mounted || !Array.isArray(deps) || deps.length !== 0) return;
      mounted = true;
      effect();
    },
  };
  const { exports } = evaluate(react, fetchImpl, browser);
  return {
    exports,
    values,
    dispose() { cleanupUnload?.(); },
    render() {
      at = 0;
      return exports.__internals.ModelSplitPanel({});
    },
  };
}

/** The panel rendered once, which is all most tests need. */
function renderReady(overrides = {}) {
  const panel = mountPanel(overrides);
  return { exports: panel.exports, tree: panel.render() };
}

/** The props a model editor needs, for a given source entry. */
function modelFieldsProps(entry, overrides = {}) {
  return {
    modelId: 'base',
    entry,
    effective: EFFECTIVE['gateway/base'],
    siblings: [],
    catalogProviders: [{ id: 'openai', models: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }] }],
    update: () => {},
    rename: () => {},
    onRemove: () => {},
    ...overrides,
  };
}

test('the bundle registers under the package name with the plugin contract', () => {
  const { registration, exports } = loadBundle();
  assert.equal(registration.id, 'dsh-oh-my-model');
  assert.equal(typeof exports.apply, 'function');
  assert.deepEqual(exports.inject, ['slots', 'locale']);
});

test('apply registers into the Models page footer, not a page of its own', () => {
  const { exports } = loadBundle();
  const registrations = [];
  const ctx = {
    get() { return { register: () => () => {}, bind: () => (key) => key }; },
    effect(fn) { fn(); },
    slots: {
      inject(key, body) {
        assert.equal(key, 'settings.models.footer', 'the editor belongs inside the Models page');
        const generator = body();
        const first = generator.next();
        registrations.push(first.value);
        assert.equal(first.done, false, 'the injection must yield its registration');
        assert.ok(generator.next().done, 'the injection must finish after registering');
      },
      register(options, component) {
        assert.equal(options.name, 'settings.models.footer');
        return { options, component };
      },
    },
  };
  exports.apply(ctx);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].options.id, 'dsh-oh-my-model');
  assert.equal(registrations[0].component, exports.__internals.LocalizedPanel);
});

test('a collapsed panel is just the header', () => {
  const { tree } = renderReady({
    open: false,
    phase: 'loading',
    snapshot: null,
    draft: null,
  });
  assert.equal(tree.props.className, 'ms-panel');
  const text = textRendered(tree).join(' | ');
  assert.match(text, /Oh My Model/);
  assert.equal(text.includes('Save'), false, 'no actions before the document has loaded');
});

test('the expanded ready state renders the whole panel', () => {
  const { tree } = renderReady();
  assert.equal(tree.props.className, 'ms-panel');
  const tokens = new Set(classesRendered(tree).flatMap((value) => value.split(/\s+/)));
  for (const expected of ['ms-panel', 'ms-head', 'ms-body', 'ms-meta', 'ms-actions', 'ms-card', 'ms-card-head', 'ms-fields', 'ms-field']) {
    assert.ok(tokens.has(expected), `${expected} must render; got ${[...tokens].join(', ')}`);
  }
  const text = textRendered(tree).join(' | ');
  const actions = findAll(tree, node => node.props.className === 'ms-actions')[0];
  assert.deepEqual(findAll(actions, node => node.type === 'button').map(textOf), ['Discard', 'Save']);
  // The source path, the clean verdict, and the route list are all verbose-only.
  assert.equal(text.includes('Source document'), false);
  assert.equal(text.includes('compiler output'), false);
});

test('a clean document is silent at the default level', () => {
  const { tree } = renderReady();
  const text = textRendered(tree).join(' | ');
  assert.equal(text.includes('No problems'), false, 'a healthy document says nothing');
  assert.equal(text.includes('Routes:'), false);
  assert.equal(text.includes('live'), false, 'the health chip is verbose-only');
  assert.equal(text.includes('unsaved'), false);
});

test('errors are reported at the default level', () => {
  const { tree } = renderReady({
    check: { ok: true, diagnostics: [{ severity: 'error', path: 'providers.gateway.api', message: 'must be declared' }], routed: [] },
  });
  const text = textRendered(tree).join(' | ');
  assert.match(text, /compiler output/);
  assert.match(text, /providers\.gateway\.api/);
  assert.match(text, /must be declared/);
  assert.match(text, /1 error/, 'the header chip counts it too');
});

test('warnings wait for verbose', () => {
  const single = {
    check: { ok: true, diagnostics: [{ severity: 'warning', path: 'p.x', message: 'ignored' }], routed: [] },
  };
  assert.equal(
    textRendered(renderReady(single).tree).join(' | ').includes('p.x'),
    false,
    'a warning alone renders nothing at the default level',
  );
  assert.match(
    textRendered(renderReady({ ...single, level: 'verbose' }).tree).join(' | '),
    /p\.x/,
    'and appears once verbose is on',
  );
});

test('header no longer offers details or reload in either diagnostic level', () => {
  for (const level of ['error', 'verbose']) {
    const { tree } = renderReady({ level });
    const actions = findAll(tree, node => node.props.className === 'ms-actions')[0];
    assert.deepEqual(findAll(actions, node => node.type === 'button').map(textOf), ['Discard', 'Save']);
  }
});

test('an empty document offers the first provider and surfaces the absent file', () => {
  const { tree } = renderReady({
    draft: { version: 1, providers: {} },
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: false, error: null,
      document: { version: 1, providers: {} }, diagnostics: [], effective: {},
      applied: { state: 'absent', message: 'no /tmp/models.json yet, so the existing configuration is untouched' },
    },
    openProviders: {},
    openModels: {},
  });
  const text = textRendered(tree).join(' | ');
  assert.match(text, /No providers yet/);
  assert.match(text, /no \/tmp\/models\.json yet/, 'the absent-file state is surfaced');
  // The add affordance is a placeholder in a field, so it reads as a label.
  const addField = findAll(tree, (node) => node.type === 'input' && node.props.placeholder === 'new provider id')[0];
  assert.ok(addField !== undefined, 'the panel offers a way to add the first provider');
});

test('a disk error, a conflict, and a refused adapter are all surfaced', () => {
  const withApplied = (applied, extra = {}) => renderReady({
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true, error: null, diagnostics: [],
      document: DOCUMENT, effective: EFFECTIVE, applied, ...extra,
    },
  });

  assert.match(
    textRendered(withApplied({ state: 'applied', message: null }, { error: 'not valid JSON' }).tree).join(' | '),
    /could not be read/,
  );

  const conflicted = renderReady({ conflict: { path: '/tmp/x', revision: 'newer', document: DOCUMENT } });
  const conflictText = textRendered(conflicted.tree).join(' | ');
  assert.match(conflictText, /changed on disk/);
  assert.match(conflictText, /Overwrite with my draft/);

  const rejectedText = textRendered(withApplied({ state: 'rejected', message: 'adapter said no' }).tree).join(' | ');
  assert.match(rejectedText, /adapter refused the compiled routes/);
  assert.match(rejectedText, /adapter said no/);

  assert.match(
    textRendered(withApplied({ state: 'diverged', message: 'changed outside model-split' }).tree).join(' | '),
    /changed outside model-split/,
  );
});

test('diagnostics are listed with their paths', () => {
  const { tree } = renderReady({
    check: {
      ok: true,
      diagnostics: [
        { severity: 'error', path: 'providers.gateway.api', message: 'must be declared' },
        { severity: 'warning', path: 'providers.gateway.displayname', message: 'unknown field is ignored' },
      ],
      routed: [],
    },
  });
  const text = textRendered(tree).join(' | ');
  assert.match(text, /providers\.gateway\.api/);
  assert.match(text, /must be declared/);
  assert.equal(text.includes('displayname'), false, 'the warning is held back at the default level');
});

test('a save blocker is reflected in the header chips', () => {
  const { tree } = renderReady({
    check: { ok: true, diagnostics: [{ severity: 'error', path: 'p', message: 'm' }], routed: [] },
  });
  const text = textRendered(tree).join(' | ');
  assert.match(text, /1 error/);
  const save = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'Save')[0];
  assert.ok(save !== undefined, 'the Save button must render');
  assert.equal(save.props.disabled, true, 'an erroring document cannot be saved');
});

//#region protocol select
test('the protocol select reads the compiler’s answer, protocol and all', () => {
  const { exports } = renderReady();
  // The real compiler answers, so the fixture cannot drift from the shape the
  // panel is actually handed: `apiSources` is `{ source, api }` per provider.
  const catalog = createCatalog({ openai: [{ id: 'gpt-5', name: 'GPT-5', api: 'openai-responses' }] });
  const protocols = ['openai-completions', 'openai-responses', 'anthropic-messages'];
  const optionsFor = (document, providerId) => {
    const compiled = compileModelsFile(document, catalog);
    const tree = exports.__internals.ProviderFields({
      providerId,
      section: document.providers[providerId],
      protocols,
      apiSource: compiled.apiSources[providerId],
      update: () => {}, rename: () => {},
    });
    return findAll(tree, (node) => node.type === 'option')
      .map((node) => ({ value: node.props.value, label: textOf(node), disabled: node.props.disabled === true }));
  };

  // The catalog's own SDK package supplies the protocol: auto is a real choice,
  // and the label says what it resolves to.
  const derived = optionsFor({ providers: { openai: { models: { 'gpt-5': {} } } } }, 'openai');
  assert.deepEqual(derived[0], { value: '', label: 'auto — openai-responses from the installed provider', disabled: false });

  // Exactly one protocol arrives through a model's `inherit`.
  const inherited = optionsFor({ providers: { gateway: { models: { base: { inherit: 'openai/gpt-5' } } } } }, 'gateway');
  assert.deepEqual(inherited[0], { value: '', label: 'auto — openai-responses from the inherited models', disabled: false });

  // Nothing supplies one: the empty value stays a disabled placeholder, and the
  // protocols are the only things that can be chosen.
  const missing = optionsFor({ providers: { gateway: { models: { base: {} } } } }, 'gateway');
  assert.equal(missing[0].value, '');
  assert.equal(missing[0].disabled, true);
  assert.match(missing[0].label, /required/);
  assert.equal(missing.filter((option) => option.value === '').length, 1, 'auto is not offered alongside the placeholder');
  assert.deepEqual(missing.slice(1).map((option) => option.value), protocols);
});

test('the protocol note names the protocol the compiler resolved', () => {
  const { exports } = renderReady();
  const catalog = createCatalog({ openai: [{ id: 'gpt-5', name: 'GPT-5', api: 'openai-responses' }] });
  const noteFor = (document, providerId) => textRendered(exports.__internals.ProviderFields({
    providerId,
    section: document.providers[providerId],
    protocols: ['openai-responses'],
    apiSource: compileModelsFile(document, catalog).apiSources[providerId],
    update: () => {}, rename: () => {},
  })).join(' | ');

  assert.match(noteFor({ providers: { openai: { models: { 'gpt-5': {} } } } }, 'openai'), /it speaks openai-responses/);
  assert.match(noteFor({ providers: { gateway: { models: { base: { inherit: 'openai/gpt-5' } } } } }, 'gateway'), /a model inherits one, openai-responses/);
  assert.match(noteFor({ providers: { gateway: { models: { base: {} } } } }, 'gateway'), /api protocol is required here/);
});
//#endregion

//#region fault tolerance
test('an entry with fields of the wrong shape degrades instead of taking the panel down', () => {
  // Every one of these is a real document the compiler answers with a
  // diagnostic and keeps: an entry stays in the file for the user to repair, so
  // the panel has to render it rather than throw.
  const broken = {
    version: 1,
    providers: {
      gateway: {
        api: { protocol: 'openai-responses' },
        models: {
          base: { samplingParams: null, reasoningEfforts: 'high', inherit: 42 },
        },
      },
    },
  };
  const { tree } = renderReady({
    draft: broken,
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true, error: null,
      document: broken, effective: {}, diagnostics: [],
      applied: { state: 'applied', message: null },
    },
    check: {
      ok: true,
      diagnostics: [{ severity: 'error', path: 'providers.gateway.models.base.samplingParams', message: 'must be an object of extra request-body fields' }],
      routed: [],
    },
  });
  const text = textRendered(tree).join(' | ');
  assert.match(text, /providers\.gateway\.models\.base\.samplingParams/, 'the compiler’s diagnostic is what the user sees');
  assert.match(text, /Request body fields \(samplingParams\)/, 'and the entry still has an editor');
  assert.match(text, /reasoning efforts/);
  // The row summaries read the malformed values without inventing an object.
  assert.equal(text.includes('[object Object]'), false);
});

test('a check reply of the wrong shape degrades instead of taking the panel down', () => {
  const { tree } = renderReady({
    // The validate reply is only read, never normalized, so the panel has to be
    // total over whatever it finds there.
    check: { ok: true, diagnostics: 'none', apiSources: null, routed: 'not a list' },
    catalog: { protocols: [], providers: [] },
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true,
      document: DOCUMENT, effective: 'stale', diagnostics: [], applied: null, error: undefined,
    },
  });
  const text = textRendered(tree).join(' | ');
  assert.match(text, /Oh My Model/);
  assert.match(text, /api protocol is required here/, 'no apiSource reads as the required case');
  assert.match(text, /no inheritance/, 'the picker is empty rather than broken');
  assert.equal(text.includes('applying'), false, 'an absent applied state is not a push in flight');
});

test('a catalog reply of the wrong shape is normalized where it becomes state', async () => {
  const panel = mountPanel({
    phase: 'loading',
    snapshot: null,
    draft: null,
  }, routeFetch({
    '/dsh-oh-my-model/describe': {
      payload: {
        ok: true,
        snapshot: {
          path: '/tmp/models.json', revision: 'abc', present: true, error: null,
          document: DOCUMENT, effective: EFFECTIVE, diagnostics: [],
          applied: { state: 'applied', message: null },
        },
      },
    },
    // Only the second entry is a provider at all, and neither spells its models
    // as a list. Nothing here may reach a select.
    '/dsh-oh-my-model/catalog': {
      payload: { ok: true, protocols: 'openai-responses', providers: ['nope', { id: 'openai', models: 'nope' }] },
    },
  }), true);

  panel.render();
  await settle();
  assert.equal(panel.values.phase, 'ready', 'the document still loaded');

  const tree = panel.render();
  const text = textRendered(tree).join(' | ');
  assert.match(text, /no inheritance/, 'the picker is offered, if empty');
  assert.equal(text.includes('undefined'), false, 'an entry that is not a provider is not offered as one');
  assert.match(text, /openai \(0\)/, 'and the one that survived is offered with its model count');
  assert.equal(text.includes('openai-responses'), false, 'a protocol list that is not a list offers nothing');
});
//#endregion

//#region save
test('a save reports the refusal the adapter ended on, not its own 200', async () => {
  const draft = { version: 1, providers: { gateway: { models: { base: { inherit: 'openai/gpt-5' } } } } };
  const snapshot = (applied) => ({
    path: '/tmp/models.json', revision: 'abc', present: true, error: null,
    document: DOCUMENT, effective: EFFECTIVE, diagnostics: [], applied,
  });
  const panel = mountPanel({ draft, snapshot: snapshot({ state: 'applied', message: null }) }, routeFetch({
    // The save itself answers `pending`: the settings push is still in flight.
    '/dsh-oh-my-model/save': { payload: { ok: true, snapshot: snapshot({ state: 'pending', message: null }) } },
    '/dsh-oh-my-model/describe': { payload: { ok: true, snapshot: snapshot({ state: 'rejected', message: 'adapter said no' }) } },
  }));

  const save = findAll(panel.render(), (node) => node.type === 'button' && textOf(node) === 'Save')[0];
  assert.equal(save.props.disabled, false, 'a changed draft can be saved');
  save.props.onClick({ stopPropagation() {} });
  await settle();

  assert.equal(panel.values.message.kind, 'error');
  assert.match(panel.values.message.text, /rejected the compiled routes/);
  const text = textRendered(panel.render()).join(' | ');
  assert.match(text, /adapter refused the compiled routes/);
  assert.match(text, /adapter said no/, 'the host’s own words for the refusal');
});

test('a save that has not settled says so instead of claiming the routes are live', async () => {
  const draft = { version: 1, providers: { gateway: { models: { base: { inherit: 'openai/gpt-5' } } } } };
  const snapshot = (applied) => ({
    path: '/tmp/models.json', revision: 'abc', present: true, error: null,
    document: DOCUMENT, effective: EFFECTIVE, diagnostics: [], applied,
  });
  const panel = mountPanel({ draft, snapshot: snapshot({ state: 'applied', message: null }) }, routeFetch({
    '/dsh-oh-my-model/save': { payload: { ok: true, snapshot: snapshot({ state: 'pending', message: null }) } },
    // The push never settles, so the panel must end up saying exactly that.
    '/dsh-oh-my-model/describe': { payload: { ok: true, snapshot: snapshot({ state: 'pending', message: null }) } },
  }));

  const save = findAll(panel.render(), (node) => node.type === 'button' && textOf(node) === 'Save')[0];
  save.props.onClick({ stopPropagation() {} });
  // Long enough for the panel to give up re-reading: the push never settles, so
  // the bounded retries run out and the message has to be the honest one.
  await new Promise((resolve) => { setTimeout(resolve, 900); });

  assert.equal(panel.values.message.kind, 'ok');
  assert.match(panel.values.message.text, /still being applied/);
  assert.doesNotMatch(panel.values.message.text, /live routes match/);
  const text = textRendered(panel.render()).join(' | ');
  assert.match(text, /applying…/, 'the header carries the pending state too');
});

//#region global save with credentials
// The panel owns the typed api keys, so a save has two halves: the credential
// writes first, then the revision-fenced document replacement.
const KEYED_DOCUMENT = {
  version: 1,
  providers: { gateway: { baseURL: 'https://x/v1', apiKeyEnv: 'GATEWAY_API_KEY', models: { base: {} } } },
};

const keySnapshot = (document = KEYED_DOCUMENT) => ({
  path: '/tmp/models.json', revision: 'abc', present: true, error: null,
  document, effective: {}, diagnostics: [], applied: { state: 'applied', message: null },
});

test('a save with a pending key writes the credential first, then the document, and never leaks the secret', async () => {
  const calls = [];
  const draft = structuredClone(KEYED_DOCUMENT);
  draft.providers.gateway.displayName = 'Drafted';
  const panel = mountPanel({ draft, snapshot: keySnapshot(), pendingKeys: { gateway: 'sekrit-value' } }, async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    if (path === '/dsh-oh-my-model/credential') return { ok: true, status: 200, json: async () => ({ ok: true, info: { configured: true, writable: true } }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, snapshot: keySnapshot() }) };
  });
  const save = findAll(panel.render(), (node) => node.type === 'button' && textOf(node) === 'Save')[0];
  assert.equal(save.props.disabled, false, 'the pending key makes the panel dirty');
  save.props.onClick({ stopPropagation() {} });
  await settleAll();

  // Credential first, then the save route (and its applied re-read).
  assert.deepEqual(calls.map((call) => call.path).slice(0, 2), ['/dsh-oh-my-model/credential', '/dsh-oh-my-model/save']);
  assert.deepEqual(calls[0].body, { action: 'set', ref: 'GATEWAY_API_KEY', value: 'sekrit-value' });
  // The secret appears only in that one request.
  const wire = JSON.stringify(calls);
  assert.equal((wire.match(/sekrit-value/g) ?? []).length, 1, 'the secret rides exactly one request');
  assert.equal(JSON.stringify(calls[1].body).includes('sekrit-value'), false, 'never in the document payload');
  assert.deepEqual(panel.values.pendingKeys, {}, 'a successful save clears the pending keys');
  assert.equal(panel.values.credentialRefresh, 1, 'and bumps the editors’ refresh token');
});

test('a save with only a pending key skips the save route and reports success', async () => {
  const calls = [];
  const panel = mountPanel({ draft: KEYED_DOCUMENT, snapshot: keySnapshot(), pendingKeys: { gateway: 'sekrit-value' } }, async (url, init) => {
    calls.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, info: { configured: true, writable: true } }) };
  });
  buttonByText(panel.render(), 'Save').props.onClick({ stopPropagation() {} });
  await settleAll();
  assert.deepEqual(calls.map((call) => call.path), ['/dsh-oh-my-model/credential']);
  assert.deepEqual(panel.values.pendingKeys, {});
  assert.equal(panel.values.message.kind, 'ok');
  assert.match(panel.values.message.text, /Credential saved/);
  assert.match(textRendered(panel.render()).join(' | '), /Credential saved/);
});

test('a failed credential write blocks the document save and says so without the secret', async () => {
  const calls = [];
  const draft = structuredClone(KEYED_DOCUMENT);
  draft.providers.gateway.displayName = 'Drafted';
  const panel = mountPanel({ draft, snapshot: keySnapshot(), pendingKeys: { gateway: 'sekrit-value' } }, async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: JSON.parse(init.body) });
    if (path === '/dsh-oh-my-model/credential') return { ok: false, status: 500, json: async () => ({ code: 'credentials-unavailable', message: 'the credentials service is down' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, snapshot: keySnapshot() }) };
  });
  buttonByText(panel.render(), 'Save').props.onClick({ stopPropagation() {} });
  await settleAll();
  assert.deepEqual(calls.map((call) => call.path), ['/dsh-oh-my-model/credential'], 'the save route was never reached');
  assert.equal(panel.values.busy, false);
  assert.equal(panel.values.message.kind, 'error');
  assert.equal(panel.values.message.detail, 'the credentials service is down', 'the host’s message is carried for the detail line');
  const text = textRendered(panel.render()).join(' | ');
  assert.match(text, /could not write one of the credentials/);
  assert.match(text, /the credentials service is down/, 'and rendered as a mono detail');
  assert.equal(text.includes('sekrit-value'), false, 'the refusal names no secret');
  assert.deepEqual(panel.values.pendingKeys, { gateway: 'sekrit-value' }, 'the key stays pending for a retry');
});

test('a stored key stops being pending when the document half conflicts', async () => {
  const calls = [];
  const draft = structuredClone(KEYED_DOCUMENT);
  draft.providers.gateway.displayName = 'Drafted';
  const panel = mountPanel({ draft, snapshot: keySnapshot(), pendingKeys: { gateway: 'sekrit-value' } }, async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: JSON.parse(init.body) });
    if (path === '/dsh-oh-my-model/credential') return { ok: true, status: 200, json: async () => ({ ok: true, info: { configured: true, writable: true } }) };
    return { ok: false, status: 409, json: async () => ({ code: 'revision-conflict', message: 'changed', snapshot: keySnapshot() }) };
  });
  buttonByText(panel.render(), 'Save').props.onClick({ stopPropagation() {} });
  await settleAll();
  assert.deepEqual(calls.map((call) => call.path), ['/dsh-oh-my-model/credential', '/dsh-oh-my-model/save']);
  // The key is in the store, so it is not unsaved state any more — Discard could
  // not truthfully claim to drop it. The *document* is still unsaved, and the
  // conflict flow stays the document half's.
  assert.deepEqual(panel.values.pendingKeys, {});
  assert.equal(panel.values.credentialRefresh, 1);
  assert.ok(panel.values.conflict !== null);
  assert.equal(textRendered(panel.render()).join(' | ').includes('sekrit-value'), false);
});

test('renaming a provider carries its staged key to the new id', () => {
  // Pending keys are filed by provider id: a rename that did not move the value
  // would strand it under an id the document no longer has.
  const draft = { version: 1, providers: {
    gateway: { apiKeyEnv: 'GATEWAY_API_KEY', models: {} },
    spare: { models: {} },
  } };
  const panel = mountPanel({
    draft,
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true, error: null,
      document: draft, effective: {}, diagnostics: [],
      applied: { state: 'applied', message: null },
    },
    openProviders: { gateway: true },
    pendingKeys: { gateway: 'sekrit-value' },
  });
  const [gateway] = findElements(panel.render(), panel.exports.__internals.ProviderFields);
  gateway.props.rename('renamed');
  assert.deepEqual(Object.keys(panel.values.draft.providers), ['renamed', 'spare']);
  assert.deepEqual(panel.values.pendingKeys, { renamed: 'sekrit-value' });
});

test('deleting a provider drops the key staged for it', () => {
  const draft = { version: 1, providers: {
    gateway: { apiKeyEnv: 'GATEWAY_API_KEY', models: {} },
  } };
  const panel = mountPanel({
    draft,
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true, error: null,
      document: draft, effective: {}, diagnostics: [],
      applied: { state: 'applied', message: null },
    },
    openProviders: { gateway: true },
    pendingKeys: { gateway: 'sekrit-value' },
  });
  const remove = findAll(panel.render(), (node) => node.type === 'button' && node.props['aria-label'] === 'Delete this provider and its models')[0];
  assert.ok(remove !== undefined);
  remove.props.onClick({ stopPropagation() {} });
  assert.deepEqual(panel.values.draft.providers, {});
  assert.deepEqual(panel.values.pendingKeys, {}, 'nothing is left to stage the key against');
});

test('a staged key whose provider disappeared cannot wedge the panel dirty', async () => {
  // The unstaged-provider case can only come from an external reload replacing
  // the draft; Save must not present a key it has nowhere to write forever.
  const calls = [];
  const panel = mountPanel({ draft: KEYED_DOCUMENT, snapshot: keySnapshot(), pendingKeys: { deleted: 'sekrit-value' } }, async (url) => {
    calls.push(new URL(url).pathname);
    return { ok: true, status: 200, json: async () => ({ ok: true, snapshot: keySnapshot() }) };
  });
  assert.equal(buttonByText(panel.render(), 'Save').props.disabled, false, 'the staged key keeps it dirty');
  buttonByText(panel.render(), 'Save').props.onClick({ stopPropagation() {} });
  await settleAll();
  assert.deepEqual(calls, [], 'there is no reference to write it to');
  assert.deepEqual(panel.values.pendingKeys, {}, 'and it is dropped rather than kept forever');
  assert.equal(textRendered(panel.render()).join(' | ').includes('unsaved'), false);
});

test('Discard clears the pending keys along with the draft', () => {
  const draft = structuredClone(KEYED_DOCUMENT);
  draft.providers.gateway.displayName = 'Drafted';
  const panel = mountPanel({ draft, snapshot: keySnapshot(), pendingKeys: { gateway: 'sekrit-value' } }, undefined, false, {
    confirm: () => true,
  });
  assert.equal(panel.values.pendingKeys.gateway, 'sekrit-value');
  buttonByText(panel.render(), 'Discard').props.onClick({ stopPropagation() {} });
  assert.deepEqual(panel.values.draft, KEYED_DOCUMENT);
  assert.deepEqual(panel.values.pendingKeys, {});
  assert.equal(textRendered(panel.render()).join(' | ').includes('unsaved'), false, 'the dirty chip is gone');
});
//#endregion

//#region upstream model picker
/**
 * Stateful hooks for one picker. The picker owns its own state so the panel's
 * positional hook list stays untouched, and this mount replays it the way
 * mountPanel replays the panel's.
 */
function mountPicker(overrides = {}, fetchImpl) {
  const keys = ['open', 'busy', 'failure', 'result', 'query', 'selected'];
  const values = { open: false, busy: false, failure: null, result: null, query: '', selected: null, ...overrides };
  let at = 0;
  const react = {
    ...STUB_REACT,
    useState(initial) {
      const key = keys[at];
      at += 1;
      if (key === undefined) return [typeof initial === 'function' ? initial() : initial, () => {}];
      return [values[key], (next) => { values[key] = typeof next === 'function' ? next(values[key]) : next; }];
    },
  };
  const { exports } = evaluate(react, fetchImpl);
  return {
    exports, values,
    props: {
      providerId: 'gateway',
      section: { api: 'openai-completions', baseURL: 'https://gw.example/v1', apiKeyEnv: 'GATEWAY_API_KEY' },
      apiFallback: undefined,
      existing: ['base'],
      onAdd: () => {},
    },
    render(props = {}) {
      at = 0;
      return exports.__internals.UpstreamModelPicker({ ...this.props, ...props });
    },
  };
}

test('the provider card offers a fetch button below the add-model row', () => {
  const { tree } = renderReady();
  const fetch = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'Fetch upstream models')[0];
  assert.ok(fetch !== undefined, 'the fetch affordance renders in the provider card');
  // It sits inside the same card body as the add-model row, after it.
  const body = findAll(tree, (node) => node.props.className === 'ms-card-body');
  assert.ok(body.some((card) => {
    const children = card.children ?? [];
    const addAt = children.findIndex((child) => String(child.props?.className).includes('ms-add'));
    const pickAt = children.findIndex((child) => child.type?.name === 'UpstreamModelPicker' || typeof child.type === 'function');
    return addAt !== -1 && pickAt > addAt;
  }), 'the picker follows the add-model row inside the card body');
});

test('fetching posts the section’s endpoint fields and renders the returned models', async () => {
  const calls = [];
  const picker = mountPicker({}, async (url, init) => {
    calls.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, url: 'https://gw.example/v1/models', count: 2, models: [
      { id: 'gpt-5' }, { id: 'gpt-5-mini', name: 'GPT-5 mini' }, { id: 'base' },
    ] }) };
  });
  buttonByText(picker.render(), 'Fetch upstream models').props.onClick({ stopPropagation() {} });
  await settle();
  assert.deepEqual(calls, [{
    path: '/dsh-oh-my-model/models',
    body: { provider: 'gateway', api: 'openai-completions', baseURL: 'https://gw.example/v1', apiKeyEnv: 'GATEWAY_API_KEY' },
  }]);
  const tree = picker.render();
  const text = textRendered(tree).join(' | ');
  assert.match(text, /gpt-5/);
  assert.match(text, /GPT-5 mini/);
  assert.match(text, /already added/, 'a draft id is marked as such');
  const boxes = findAll(tree, (node) => node.type === 'input' && node.props.type === 'checkbox');
  const byId = boxes.filter((box) => box.props.title === 'already added');
  assert.equal(byId.length, 1, 'exactly the draft id is marked already added');
  assert.equal(byId[0].props.disabled, true);
  assert.equal(byId[0].props.checked, true);
  // Fetched ids start selected, minus the ones the draft already has.
  assert.deepEqual(picker.values.selected, { 'gpt-5': true, 'gpt-5-mini': true });
  assert.match(textOf(tree), /Add selected \(2\)/);
});

test('the api falls back to the check reply’s resolved protocol when the section leaves it on auto', async () => {
  const calls = [];
  const picker = mountPicker({}, async (url, init) => {
    calls.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ ok: true, url: 'https://gw/v1/models', count: 0, models: [] }) };
  });
  buttonByText(picker.render({ section: { baseURL: 'https://gw' }, apiFallback: 'openai-responses' }), 'Fetch upstream models')
    .props.onClick({ stopPropagation() {} });
  await settle();
  assert.equal(calls[0].api, 'openai-responses');
  assert.equal(calls[0].apiKeyEnv, undefined, 'an absent reference is not sent');
  assert.equal(calls[0].headers, undefined, 'a non-object headers field is not sent');
});

test('the search filters by id and name, and selection drives the add button', async () => {
  const added = [];
  const picker = mountPicker({}, async () => ({ ok: true, status: 200, json: async () => ({ ok: true, url: 'https://gw/v1/models', count: 3, models: [
    { id: 'gpt-5' }, { id: 'gpt-5-mini', name: 'GPT-5 mini' }, { id: 'claude-x' },
  ] }) }));
  picker.props.onAdd = (ids) => added.push(ids);
  buttonByText(picker.render(), 'Fetch upstream models').props.onClick({ stopPropagation() {} });
  await settle();
  let tree = picker.render();
  const search = (rendered) => findAll(rendered, (node) => node.type === 'input' && node.props.type === 'search')[0];
  search(tree).props.onChange({ target: { value: 'mini' } });
  tree = picker.render();
  // The filter hides non-matching rows; the marked-already row is always kept.
  const ids = () => findAll(tree, (node) => node.props.className?.split(' ').includes('ms-upstream-row'))
    .map((row) => textOf(row));
  assert.deepEqual(ids(), ['gpt-5-mini GPT-5 mini']);
  assert.equal(textOf(tree).includes('claude-x'), false, 'a non-matching id is hidden');
  search(tree).props.onChange({ target: { value: 'nothing-matches' } });
  tree = picker.render();
  assert.match(textOf(tree), /No models match this search/);

  picker.values.query = '';
  tree = picker.render();
  buttonByText(tree, 'Clear selection').props.onClick({ stopPropagation() {} });
  assert.equal(buttonByText(picker.render(), 'Add selected (0)').props.disabled, true);
  buttonByText(picker.render(), 'Select all new').props.onClick({ stopPropagation() {} });
  tree = picker.render();
  buttonByText(tree, 'Add selected (3)').props.onClick({ stopPropagation() {} });
  assert.deepEqual(added, [['gpt-5', 'gpt-5-mini', 'claude-x']], 'Add selected hands back the selection in list order');
});

test('Add selected hands back only the chosen, not-yet-present ids', async () => {
  const added = [];
  const picker = mountPicker({}, async () => ({ ok: true, status: 200, json: async () => ({ ok: true, url: 'https://gw/v1/models', count: 3, models: [
    { id: 'gpt-5' }, { id: 'gpt-5-mini' }, { id: 'base' },
  ] }) }));
  picker.props.onAdd = (ids) => added.push(ids);
  buttonByText(picker.render(), 'Fetch upstream models').props.onClick({ stopPropagation() {} });
  await settle();
  const tree = picker.render();
  // 'base' exists in the draft, so unselecting one of the two new ids must not
  // resurrect it.
  const boxes = findAll(tree, (node) => node.type === 'input' && node.props.type === 'checkbox');
  boxes.filter((box) => box.props.title !== 'already added')[0].props.onChange({ target: { checked: false } });
  buttonByText(picker.render(), 'Add selected (1)').props.onClick({ stopPropagation() {} });
  assert.deepEqual(added, [['gpt-5-mini']]);
});

test('fetch errors render a localized sentence with the host message as detail', async () => {
  const cases = [
    ['upstream-unauthorized', /rejected the credential/],
    ['upstream-timeout', /took too long/],
  ];
  for (const [code, pattern] of cases) {
    const picker = mountPicker({}, async () => ({ ok: false, status: 502, json: async () => ({ ok: false, code, message: code + ' at https://gw/v1/models' }) }));
    buttonByText(picker.render(), 'Fetch upstream models').props.onClick({ stopPropagation() {} });
    await settle();
    const text = textOf(picker.render());
    assert.match(text, pattern);
    assert.match(text, new RegExp(code + ' at'), 'the host message is shown as detail');
  }
});

test('an empty model list says so rather than rendering an empty box', async () => {
  const picker = mountPicker({}, async () => ({ ok: true, status: 200, json: async () => ({ ok: true, url: 'https://gw/v1/models', count: 0, models: [] }) }));
  buttonByText(picker.render(), 'Fetch upstream models').props.onClick({ stopPropagation() {} });
  await settle();
  assert.match(textOf(picker.render()), /No models came back from the upstream endpoint/);
});
//#endregion

test('a save that the adapter accepted says the routes are live', async () => {
  const draft = { version: 1, providers: { gateway: { models: { base: { inherit: 'openai/gpt-5' } } } } };
  const snapshot = {
    path: '/tmp/models.json', revision: 'abc', present: true, error: null,
    document: DOCUMENT, effective: EFFECTIVE, diagnostics: [],
    applied: { state: 'applied', message: null },
  };
  const panel = mountPanel({ draft, snapshot: { ...snapshot, applied: { state: 'pending', message: null } } }, routeFetch({
    '/dsh-oh-my-model/save': { payload: { ok: true, snapshot: { ...snapshot, applied: { state: 'pending', message: null } } } },
    '/dsh-oh-my-model/describe': { payload: { ok: true, snapshot } },
  }));

  const save = findAll(panel.render(), (node) => node.type === 'button' && textOf(node) === 'Save')[0];
  save.props.onClick({ stopPropagation() {} });
  await settle();

  assert.equal(panel.values.message.kind, 'ok');
  assert.match(panel.values.message.text, /live routes match this document/);
  assert.match(textRendered(panel.render()).join(' | '), /live routes match this document/);
});
//#endregion

//#region inheritance
test('a placeholder follows the edited draft, not the saved snapshot', () => {
  const saved = {
    path: '/tmp/models.json', revision: 'abc', present: true, error: null, diagnostics: [],
    // What the file on disk resolves to. Every value here is one the draft below
    // has moved away from.
    document: DOCUMENT,
    effective: {
      'gateway/base': { name: 'GPT-5', contextWindow: 400000, maxTokens: 128000, input: ['text', 'image'], reasoningEfforts: { off: null, high: 'high' } },
      'gateway/fast': { name: 'stale', contextWindow: 111 },
    },
    applied: { state: 'applied', message: null },
  };
  const catalog = {
    protocols: ['openai-responses'],
    providers: [{
      id: 'openai',
      models: [
        { id: 'gpt-5', name: 'GPT-5', api: 'openai-responses', contextWindow: 400000, maxTokens: 128000, input: ['text', 'image'] },
        { id: 'gpt-5-mini', name: 'GPT-5 mini', api: 'openai-responses', contextWindow: 128000, maxTokens: 16384, input: ['text'] },
      ],
    }],
  };

  // The draft points `base` at a different catalog model.
  const { tree } = renderReady({
    snapshot: saved,
    draft: { version: 1, providers: { gateway: { models: { base: { inherit: 'openai/gpt-5-mini' } } } } },
    catalog,
  });
  const placeholders = findAll(tree, (node) => node.type === 'input').map((node) => node.props.placeholder);
  assert.ok(placeholders.includes('GPT-5 mini'), `the new inherit supplies the name; got ${placeholders.join(' | ')}`);
  assert.ok(placeholders.includes('128000'), 'and its context window');
  assert.ok(placeholders.includes('16384'), 'and its max tokens');
  assert.equal(placeholders.includes('GPT-5'), false, 'the saved resolution is gone');
  assert.equal(placeholders.includes('400000'), false);
  // The one thing the browser cannot resolve — the efforts the compiler derives
  // from a catalog entry's thinking table — keeps the snapshot's answer rather
  // than being reported as unset.
  const values = findAll(tree, (node) => node.type === 'input').map((node) => node.props.value);
  assert.ok(values.includes('off'), 'an unresolvable field still shows the last saved value');

  // An alias resolves through the draft's own entries, which is the part of the
  // compiler's rule the browser can follow without the installed dataset.
  const aliased = renderReady({
    snapshot: saved,
    draft: {
      version: 1,
      providers: {
        gateway: {
          models: {
            base: { inherit: 'openai/gpt-5', contextWindow: 999 },
            'base[fast]': { aliasOf: 'base' },
          },
        },
      },
    },
    catalog,
    openModels: { 'gateway/base[fast]': true },
  });
  const aliasPlaceholders = findAll(aliased.tree, (node) => node.type === 'input').map((node) => node.props.placeholder);
  assert.ok(aliasPlaceholders.includes('999'), `the alias inherits its sibling's declared window; got ${aliasPlaceholders.join(' | ')}`);
  assert.equal(aliasPlaceholders.includes('111'), false, 'the saved value for that key is replaced');
});

test('a per-model answer from the validate reply is the compiler’s word on the draft', () => {
  const { tree } = renderReady({
    draft: { version: 1, providers: { gateway: { models: { base: { inherit: 'openai/gpt-5-mini' } } } } },
    check: {
      ok: true, diagnostics: [], routed: [], apiSources: {},
      // A host that answers the draft with its own `effective` map, which is
      // authoritative: it is the compiler talking about this exact draft.
      effective: { 'gateway/base': { name: 'From the compiler', contextWindow: 4242 } },
    },
  });
  const placeholders = findAll(tree, (node) => node.type === 'input').map((node) => node.props.placeholder);
  assert.ok(placeholders.includes('From the compiler'), `got ${placeholders.join(' | ')}`);
  assert.ok(placeholders.includes('4242'));
});

test('a field the entry does not set shows the inherited value as its placeholder', () => {
  const { exports } = renderReady();
  const tree = exports.__internals.ModelFields(modelFieldsProps({ inherit: 'openai/gpt-5' }));
  const placeholders = findAll(tree, (node) => node.type === 'input').map((node) => node.props.placeholder);
  assert.ok(placeholders.includes('GPT-5'), `name inherits GPT-5; got ${placeholders.join(' | ')}`);
  assert.ok(placeholders.includes('400000'), 'context window inherits 400000');
  assert.ok(placeholders.includes('128000'), 'max tokens inherit 128000');
});

test('modalities show the inherited set and write an override only when touched', () => {
  const calls = [];
  const { exports } = renderReady();
  const tree = exports.__internals.ModelFields(modelFieldsProps({ inherit: 'openai/gpt-5' }, {
    update: (mutate) => calls.push(mutate),
  }));

  const checkboxes = [checkBox(tree, 'text'), checkBox(tree, 'image')];
  assert.deepEqual(checkboxes.map((node) => node.props.checked), [true, true], 'text+image come from the inherited entry');
  const text = textRendered(tree).join(' | ');
  assert.match(text, /inherited/, 'the inherited state is labelled');
  assert.equal(text.includes('↺ inherited'), false, 'there is nothing to reset until it is overridden');

  // React hands a checkbox's onChange a synthetic event, not a boolean.
  checkboxes[1].props.onChange({ stopPropagation() {}, target: { checked: false } });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]({}).input, ['text'], 'unchecking image writes an explicit text-only set');
});

test('an entry that overrides a field can be returned to inheriting it', () => {
  const calls = [];
  const { exports } = renderReady();
  const tree = exports.__internals.ModelFields(modelFieldsProps(
    { inherit: 'openai/gpt-5', input: ['text'] },
    { update: (mutate) => calls.push(mutate) },
  ));
  assert.match(textRendered(tree).join(' | '), /↺ inherited/);

  const reset = findAll(tree, (node) => node.props.className === 'ms-reset' && textOf(node).includes('↺')).find((node) => textOf(node).includes('inherited'));
  reset.props.onClick({ stopPropagation() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]({ input: ['text'] }).input, undefined, 'resetting drops the override so it inherits again');
});

test('reasoningEfforts inherit read-only until overridden', () => {
  const { exports } = renderReady();
  const readOnlyCount = (entry) => findAll(
    exports.__internals.ModelFields(modelFieldsProps(entry)),
    (node) => node.type === 'input' && node.props.readOnly === true,
  ).length;

  const inherited = exports.__internals.ModelFields(modelFieldsProps({ inherit: 'openai/gpt-5' }));
  assert.match(textRendered(inherited).join(' | '), /inherited/);
  assert.ok(readOnlyCount({ inherit: 'openai/gpt-5' }) >= 2, 'inherited effort rows are read-only');

  const explicit = exports.__internals.ModelFields(modelFieldsProps({ inherit: 'openai/gpt-5', reasoningEfforts: { high: 'high' } }));
  assert.match(textRendered(explicit).join(' | '), /↺ inherited/);
  assert.equal(readOnlyCount({ inherit: 'openai/gpt-5', reasoningEfforts: { high: 'high' } }), 0, 'overridden rows are editable');
});

test('reasoningEfforts: false is a value the panel can write, read back, and undo', () => {
  const { exports } = renderReady();
  const calls = [];
  const render = (entry, effective) => exports.__internals.ModelFields(modelFieldsProps(entry, {
    update: (mutate) => calls.push(mutate),
    ...(effective === undefined ? {} : { effective }),
  }));
  const check = (tree) => checkBox(tree, 'not a reasoning model');

  // Nothing declared: the control is there — an entry has to be able to say
  // "not a reasoning model", which no effort row can express — and unchecked.
  const inheriting = render({ inherit: 'openai/gpt-5' });
  assert.equal(check(inheriting).props.checked, false);
  check(inheriting).props.onChange({ stopPropagation() {}, target: { checked: true } });
  assert.equal(calls.at(-1)({ inherit: 'openai/gpt-5' }).reasoningEfforts, false);

  // Declared false: the header says so, the way back to inheriting is offered,
  // and the body does not claim the model takes its levels from a source.
  const declared = render({ inherit: 'openai/gpt-5', reasoningEfforts: false }, { reasoningEfforts: false });
  const declaredText = textRendered(declared).join(' | ');
  assert.match(declaredText, /Not a reasoning model/);
  assert.match(declaredText, /↺ inherited/);
  assert.equal(check(declared).props.checked, true);
  assert.doesNotMatch(declaredText, /takes them from its source/);

  const reset = findAll(declared, (node) => node.props.className === 'ms-reset' && textOf(node).includes('inherited'))[0];
  reset.props.onClick({ stopPropagation() {} });
  assert.equal(calls.at(-1)({ reasoningEfforts: false }).reasoningEfforts, undefined, 'the reset drops the override');

  // Unchecking is the same undo, so the control never traps the entry in either
  // state.
  check(declared).props.onChange({ stopPropagation() {}, target: { checked: false } });
  assert.equal(calls.at(-1)({ reasoningEfforts: false }).reasoningEfforts, undefined);

  // And an inherited `false` is reported as inherited, not as an explicit choice.
  const fromSource = textRendered(render({ inherit: 'openai/gpt-5' }, { reasoningEfforts: false })).join(' | ');
  assert.match(fromSource, /inherited/);
  assert.match(fromSource, /Not a reasoning model — inherited from its source/);
});

test('the effort rows and the false control are two ways off the same field', () => {
  const { exports } = renderReady();
  const calls = [];
  const entry = { inherit: 'openai/gpt-5', reasoningEfforts: { high: 'high' } };
  const tree = exports.__internals.ModelFields(modelFieldsProps(entry, { update: (mutate) => calls.push(mutate) }));

  // Dropping the last level returns the entry to inheriting...
  const remove = findAll(tree, (node) => node.type === 'button' && node.props['aria-label'] === 'Remove this level')[0];
  assert.ok(remove !== undefined, 'the row offers a remove control');
  remove.props.onClick({ stopPropagation() {} });
  assert.equal(calls.at(-1)({ reasoningEfforts: { high: 'high' } }).reasoningEfforts, undefined);

  // ...while the control below writes the one value the rows cannot spell. An
  // entry with levels has to be able to stop being a reasoning model at all.
  checkBox(tree, 'not a reasoning model').props.onChange({ stopPropagation() {}, target: { checked: true } });
  assert.equal(calls.at(-1)({ reasoningEfforts: { high: 'high' } }).reasoningEfforts, false);
});

test('samplingParams are surfaced on the model row', () => {
  const { tree } = renderReady();
  assert.match(textRendered(tree).join(' | '), /service_tier/, 'a model carrying request-body fields says so');
});

test('the inheritance picker offers one provider at a time, not the whole catalog', () => {
  const { exports } = renderReady();
  const providers = [
    { id: 'openai', models: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }] },
    { id: 'anthropic', models: [{ id: 'claude-sonnet-4-5' }] },
  ];
  const selects = (entry) => findAll(
    exports.__internals.ModelFields(modelFieldsProps(entry, { catalogProviders: providers })),
    (node) => node.type === 'select',
  );
  const optionsOf = (select) => [...select.children].map((child) => ({ value: child.props.value, label: textOf(child) }));

  // Provider select: only providers, each with its own model count.
  const bare = selects({});
  assert.deepEqual(optionsOf(bare[0]).map((o) => o.value), ['', 'openai', 'anthropic']);
  assert.match(optionsOf(bare[0])[0].label, /no inheritance/);
  assert.match(optionsOf(bare[0])[1].label, /openai \(2\)/);
  // Model select is inert until a provider is chosen, so it cannot offer the
  // whole catalog at once.
  assert.equal(bare[1].props.disabled, true);
  assert.match(textOf(bare[1].children[0]), /choose a provider first/);

  // With an entry that inherits, the provider is preselected and only that
  // provider's models are offered.
  const inheriting = selects({ inherit: 'openai/gpt-5' });
  assert.equal(inheriting[0].props.value, 'openai');
  assert.deepEqual(optionsOf(inheriting[1]).map((o) => o.value), ['', 'gpt-5', 'gpt-5-mini']);
  assert.equal(inheriting[1].props.value, 'gpt-5');
  assert.equal(
    optionsOf(inheriting[1]).some((o) => o.value === 'claude-sonnet-4-5'),
    false,
    'another provider\'s models are not in this list',
  );

  // The model select carries the way back out of inheriting.
  assert.match(optionsOf(inheriting[1])[0].label, /none/);
});

test('choosing a model writes provider/model, choosing none clears it', () => {
  const calls = [];
  const { exports } = renderReady();
  const tree = exports.__internals.ModelFields(modelFieldsProps(
    { inherit: 'openai/gpt-5' },
    { update: (mutate) => calls.push(mutate) },
  ));
  const selects = findAll(tree, (node) => node.type === 'select');

  const pick = (select, value) => select.props.onChange({ stopPropagation() {}, target: { value } });

  pick(selects[1], 'gpt-5-mini');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]({ inherit: 'openai/gpt-5' }).inherit, 'openai/gpt-5-mini');

  pick(selects[1], '');
  assert.equal(calls.length, 2);
  assert.equal(calls[1]({ inherit: 'openai/gpt-5' }).inherit, undefined, 'none clears the field');
});

test('browsing another provider does not rewrite the document by itself', () => {
  const calls = [];
  const { exports } = renderReady();
  const tree = exports.__internals.ModelFields(modelFieldsProps(
    { inherit: 'openai/gpt-5' },
    {
      catalogProviders: [{ id: 'openai', models: [{ id: 'gpt-5' }] }, { id: 'anthropic', models: [{ id: 'claude-sonnet-4-5' }] }],
      update: (mutate) => calls.push(mutate),
    },
  ));
  const selects = findAll(tree, (node) => node.type === 'select');

  // Changing the provider select is navigation — the entry keeps inheriting
  // what it did until a model is actually chosen.
  selects[0].props.onChange({ stopPropagation() {}, target: { value: 'anthropic' } });
  assert.deepEqual(calls, [], 'no document write just for looking');

  // The model select is then scoped to that provider, and picking one commits
  // the combined reference. (The stub React cannot re-render, so this render
  // already carries the browsed provider's entry.)
  const browsed = findAll(
    exports.__internals.ModelFields(modelFieldsProps(
      { inherit: 'anthropic/claude-sonnet-4-5' },
      {
        catalogProviders: [{ id: 'openai', models: [{ id: 'gpt-5' }] }, { id: 'anthropic', models: [{ id: 'claude-sonnet-4-5' }] }],
        update: (mutate) => calls.push(mutate),
      },
    )),
    (node) => node.type === 'select',
  );
  assert.equal(browsed[0].props.value, 'anthropic');
  assert.deepEqual(
    [...browsed[1].children].map((child) => child.props.value),
    ['', 'claude-sonnet-4-5'],
    'only the browsed provider’s models',
  );
  browsed[1].props.onChange({ stopPropagation() {}, target: { value: 'claude-sonnet-4-5' } });
  assert.equal(calls.at(-1)({ inherit: 'openai/gpt-5' }).inherit, 'anthropic/claude-sonnet-4-5');
});

test('a model with no metadata at all is not described as inheriting', () => {
  const { exports } = renderReady();
  const tree = exports.__internals.ModelFields(modelFieldsProps({}, { effective: {} }));
  const text = textRendered(tree).join(' | ');
  assert.equal(text.includes('↺ inherited'), false, 'nothing is overridden');
  assert.match(text, /no inheritance/, 'the provider select says so');
});
//#endregion

test('the api protocol offers auto only where the compiler says it resolves', () => {
  const { exports } = renderReady();
  const options = (props) => findAll(
    exports.__internals.ProviderFields(props),
    (node) => node.type === 'option',
  ).map((node) => ({ value: node.props.value, label: textOf(node), disabled: node.props.disabled === true }));
  const base = {
    providerId: 'sub2api',
    protocols: ['openai-completions', 'openai-responses'],
    update: () => {}, rename: () => {},
  };

  // Nothing supplies the protocol: auto would always error, so it is not offered.
  // `apiSources` is the compiler's per-provider answer, `{ source, api }`.
  const missing = options({ ...base, section: { api: 'openai-responses', models: { m: {} } }, apiSource: { source: 'missing', api: null } });
  assert.equal(missing.some((o) => o.value === ''), false, 'no auto option where it cannot infer');
  assert.deepEqual(missing.map((o) => o.value), ['openai-completions', 'openai-responses']);

  // pi-ai ships the provider: the protocol has a default, so auto is real.
  const derived = options({
    ...base,
    providerId: 'openai',
    section: { models: {} },
    apiSource: { source: 'derived', api: 'openai-responses' },
  });
  assert.equal(derived[0].value, '');
  assert.match(derived[0].label, /auto/);

  // A model inherits one: auto resolves from it.
  const inherited = options({
    ...base,
    section: { models: { m: { inherit: 'openai/gpt-5' } } },
    apiSource: { source: 'inherited', api: 'openai-responses' },
  });
  assert.equal(inherited[0].value, '');
  assert.match(inherited[0].label, /auto/);

  // The answer is the compiler's, not a guess from the shape of the document:
  // an alias chain that reaches no inherit still reports `missing`.
  const aliased = options({ ...base, section: { api: 'openai-responses', models: { a: {}, b: { aliasOf: 'a' } } }, apiSource: { source: 'missing', api: null } });
  assert.equal(aliased.some((o) => o.value === ''), false, 'aliasing a standalone entry supplies nothing');
});

test('the compiler is the authority on where a protocol comes from', () => {
  const { exports } = renderReady();
  // Mirrors core.js `apiSources`, so the panel never re-derives the rule.
  const { compileModelsFile, createCatalog } = loadCore();
  const catalog = createCatalog({ openai: [{ id: 'gpt-5', name: 'GPT-5', api: 'openai-responses' }] });
  const sources = (document) => compileModelsFile(document, catalog).apiSources;

  const source = (document, providerId) => sources(document)[providerId].source;

  // The catalog derives it: every entry of `openai` agrees on one protocol.
  assert.equal(source({ providers: { openai: { models: { 'gpt-5': {} } } } }, 'openai'), 'derived');
  // A single inherited protocol.
  assert.equal(source({ providers: { x: { models: { m: { inherit: 'openai/gpt-5' } } } } }, 'x'), 'inherited');
  // Nothing supplies one.
  assert.equal(source({ providers: { x: { models: { m: {} } } } }, 'x'), 'missing');
  // An alias of a standalone entry supplies no protocol, which is the case the
  // panel's own shape-based guess got wrong.
  assert.equal(source({ providers: { x: { models: { a: {}, b: { aliasOf: 'a' } } } } }, 'x'), 'missing');
  assert.equal(source({ providers: { x: { models: { a: { inherit: 'openai/gpt-5' }, b: { aliasOf: 'a' } } } } }, 'x'), 'inherited');

  // What the document states is reported too, so the panel can show it as
  // already answered rather than offering a fallback that would be ignored.
  assert.deepEqual(sources({ providers: { x: { api: 'openai-completions', models: { m: {} } } } }).x, {
    source: 'missing',
    api: null,
  });
});

test('an already-empty required protocol is shown as required, not as a valid choice', () => {
  const { exports } = renderReady();
  const tree = exports.__internals.ProviderFields({
    providerId: 'sub2api',
    section: { models: { m: {} } },
    protocols: ['openai-completions', 'openai-responses'],
    apiSource: { source: 'missing', api: null },
    update: () => {}, rename: () => {},
  });
  const options = findAll(tree, (node) => node.type === 'option');
  assert.equal(options[0].props.value, '');
  assert.equal(options[0].props.disabled, true, 'the empty value is a placeholder, not something to pick');
  assert.match(textOf(options[0]), /required/);
  assert.match(textRendered(tree).join(' | '), /api protocol is required here/);
});

test('the protocol note tracks whether auto is available', () => {
  const { exports } = renderReady();
  const note = (props) => textRendered(exports.__internals.ProviderFields(props)).join(' | ');
  const shared = { providerId: 'sub2api', protocols: ['openai-responses'], update: () => {}, rename: () => {} };

  assert.match(
    note({ ...shared, section: { api: 'openai-responses', models: { m: {} } }, apiSource: { source: 'missing', api: null } }),
    /api protocol is required here/,
  );
  assert.match(
    note({
      ...shared,
      section: { api: 'openai-responses', models: { m: { inherit: 'openai/gpt-5' } } },
      apiSource: { source: 'inherited', api: 'openai-responses' },
    }),
    /api protocol may be left on auto/,
  );
  assert.match(
    note({ ...shared, providerId: 'openai', section: { models: {} }, apiSource: { source: 'derived', api: 'openai-responses' } }),
    /pi-ai ships this provider/,
  );
});

//#region draft helpers
test('draft helpers add, rename, and remove providers while preserving order', () => {
  const { exports } = loadBundle();
  const helpers = exports.__internals;
  let draft = { version: 1, providers: {} };
  assert.deepEqual(helpers.emptyDocument(), draft);

  draft = helpers.addProvider(draft, 'gateway');
  draft = helpers.addProvider(draft, 'anthropic');
  assert.deepEqual(Object.keys(draft.providers), ['gateway', 'anthropic']);
  assert.deepEqual(draft.providers.gateway, { models: {}, apiKeyEnv: helpers.credentialRef('gateway', helpers.emptyDocument()) });

  draft = helpers.renameProvider(draft, 'gateway', 'openai');
  assert.deepEqual(Object.keys(draft.providers), ['openai', 'anthropic']);

  draft = helpers.removeProvider(draft, 'openai');
  assert.deepEqual(Object.keys(draft.providers), ['anthropic']);

  assert.equal(helpers.addProvider(draft, 'anthropic'), draft, 'adding an existing provider is a no-op');
});

test('draft helpers edit models without disturbing their siblings', () => {
  const { exports } = loadBundle();
  const helpers = exports.__internals;
  let draft = helpers.addProvider(helpers.emptyDocument(), 'gateway');
  draft = helpers.addModel(draft, 'gateway', 'base');
  draft = helpers.addModel(draft, 'gateway', 'fast');
  assert.deepEqual(Object.keys(draft.providers.gateway.models), ['base', 'fast']);

  draft = helpers.mutateModel(draft, 'gateway', 'base', (entry) => {
    entry.inherit = 'openai/gpt-5';
    return entry;
  });
  draft = helpers.mutateModel(draft, 'gateway', 'fast', (entry) => {
    entry.aliasOf = 'base';
    entry.maxTokens = 4096;
    return entry;
  });
  draft = helpers.renameModel(draft, 'gateway', 'fast', 'quick');
  assert.deepEqual(Object.keys(draft.providers.gateway.models), ['base', 'quick']);
  assert.deepEqual(draft.providers.gateway.models.base, { inherit: 'openai/gpt-5' });
  assert.deepEqual(draft.providers.gateway.models.quick, { aliasOf: 'base', maxTokens: 4096 });

  draft = helpers.removeModel(draft, 'gateway', 'base');
  assert.deepEqual(Object.keys(draft.providers.gateway.models), ['quick']);
});

test('addModels appends in order, skips whitespace and duplicates, and no-ops by identity', () => {
  const { exports } = loadBundle();
  const helpers = exports.__internals;
  let draft = helpers.addProvider(helpers.emptyDocument(), 'gateway');
  draft = helpers.addModel(draft, 'gateway', 'base');

  const next = helpers.addModels(draft, 'gateway', ['base', 'spa ced', 'two words', 'new-one', 'new-one', 'new-two']);
  assert.deepEqual(Object.keys(next.providers.gateway.models), ['base', 'new-one', 'new-two'], 'order is preserved, duplicates and whitespace skipped');
  assert.deepEqual(next.providers.gateway.models['new-one'], {}, 'added entries are empty declarations');
  assert.equal(helpers.addModels(next, 'gateway', ['base', 'new-one', 'no good']), next, 'nothing to add returns the identical draft');
  assert.equal(helpers.addModels(next, 'gateway', []), next, 'an empty list is a no-op');
  assert.equal(helpers.addModels(next, 'missing', ['x']), next, 'an unknown provider is a no-op');
  // Other provider fields survive the rewrite untouched.
  assert.equal(next.providers.gateway.apiKeyEnv, draft.providers.gateway.apiKeyEnv);
});

test('draft helpers refuse a rename onto a key that is already taken', () => {
  const { exports } = loadBundle();
  const helpers = exports.__internals;
  let draft = helpers.addProvider(helpers.addProvider(helpers.emptyDocument(), 'gateway'), 'anthropic');

  // A rename rewrites one key, so the entry sitting there would be replaced and
  // the renamed one lost. Both entries survive, untouched.
  assert.equal(helpers.renameProvider(draft, 'gateway', 'anthropic'), draft, 'a taken provider key is refused');
  assert.deepEqual(Object.keys(draft.providers), ['gateway', 'anthropic']);

  draft = helpers.addModel(helpers.addModel(draft, 'gateway', 'base'), 'gateway', 'fast');
  assert.equal(helpers.renameModel(draft, 'gateway', 'base', 'fast'), draft, 'a taken model key is refused');
  assert.deepEqual(Object.keys(draft.providers.gateway.models), ['base', 'fast']);
  assert.deepEqual(draft.providers.gateway.models.base, {}, 'the entry keeps its own fields');

  // The ordinary rename still works, in place in the key order.
  const renamed = helpers.renameModel(draft, 'gateway', 'base', 'quick');
  assert.deepEqual(Object.keys(renamed.providers.gateway.models), ['quick', 'fast']);
});

test('the panel refuses a provider rename onto an existing id, and says why', () => {
  const draft = {
    version: 1,
    providers: { gateway: { models: {} }, anthropic: { models: {} } },
  };
  const panel = mountPanel({
    draft,
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true, error: null,
      document: draft, effective: {}, diagnostics: [],
      applied: { state: 'applied', message: null },
    },
    openProviders: { gateway: true, anthropic: true },
    openModels: {},
  });
  // The rename callback the panel handed this card — with the state it closed
  // over, so this is the real interaction, not a copy of its rule.
  const [gateway] = findElements(panel.render(), panel.exports.__internals.ProviderFields);
  gateway.props.rename('anthropic');

  assert.deepEqual(Object.keys(panel.values.draft.providers), ['gateway', 'anthropic'], 'nothing was renamed');
  assert.match(panel.values.message.text, /already a provider named "anthropic"/);
  assert.equal(panel.values.message.kind, 'error');
  assert.match(textRendered(panel.render()).join(' | '), /already a provider named "anthropic"/, 'the user sees it');
});

test('the panel refuses a model rename onto an existing id, and says why', () => {
  const draft = {
    version: 1,
    providers: { gateway: { models: { base: { name: 'Base' }, fast: { maxTokens: 10 } } } },
  };
  const panel = mountPanel({
    draft,
    snapshot: {
      path: '/tmp/models.json', revision: 'abc', present: true, error: null,
      document: draft, effective: {}, diagnostics: [],
      applied: { state: 'applied', message: null },
    },
    openModels: { 'gateway/base': true },
  });
  const [base] = findElements(panel.render(), panel.exports.__internals.ModelFields);
  base.props.rename('fast');

  assert.deepEqual(Object.keys(panel.values.draft.providers.gateway.models), ['base', 'fast'], 'nothing was renamed');
  assert.deepEqual(panel.values.draft.providers.gateway.models.base, { name: 'Base' }, 'and nothing was merged into it');
  assert.match(panel.values.message.text, /already a model named "fast"/);
  assert.match(textRendered(panel.render()).join(' | '), /already a model named "fast"/);
});

test('setField clears instead of storing an empty value, so entries inherit again', () => {
  const { exports } = loadBundle();
  const { setField } = exports.__internals;
  const target = { name: 'X', maxTokens: 10 };
  setField(target, 'name', '');
  setField(target, 'maxTokens', undefined);
  setField(target, 'contextWindow', null);
  setField(target, 'baseURL', 'https://x/v1');
  assert.deepEqual(target, { baseURL: 'https://x/v1' });
});

test('isSet distinguishes an override from an inherited value', () => {
  const { exports } = loadBundle();
  const { isSet } = exports.__internals;
  assert.equal(isSet({}, 'name'), false);
  assert.equal(isSet({ name: undefined }, 'name'), false);
  assert.equal(isSet({ name: '' }, 'name'), false);
  assert.equal(isSet({ name: 0 }, 'name'), true, '0 is a real value');
  assert.equal(isSet({ name: 'GPT-5' }, 'name'), true);
});

test('showValue formats an inherited value for a placeholder', () => {
  const { exports } = loadBundle();
  const { showValue } = exports.__internals;
  assert.equal(showValue(undefined), undefined);
  assert.equal(showValue(null), undefined);
  assert.equal(showValue(400000), '400000');
  assert.equal(showValue(['text', 'image']), 'text, image');
  assert.equal(showValue({ off: null }), '{"off":null}');
});

test('dirtyOf compares the staged draft against the loaded document', () => {
  const { exports } = loadBundle();
  const { dirtyOf, addProvider } = exports.__internals;
  const snapshot = { document: { version: 1, providers: {} } };
  const draft = { version: 1, providers: {} };
  assert.equal(dirtyOf(snapshot, draft), false);
  assert.equal(dirtyOf(snapshot, addProvider(draft, 'gateway')), true);
  assert.equal(dirtyOf(null, draft), false);
});
//#endregion


/**
 * Stateful hooks for a single credential editor, with real effect cleanup. The
 * editor is controlled now, so the mount also plays the parent that owns the
 * typed value: `onChange` records into `typed`, and the next render hands the
 * last recorded value back as props, the way the panel would.
 */
function mountCredential(fetchImpl, reference = 'MODEL_SPLIT_TEST_API_KEY', onChange) {
  let typed = '';
  const handleChange = onChange ?? ((value) => { typed = value; });
  const states = [], refs = [], effects = [];
  let stateAt = 0, refAt = 0, effectAt = 0;
  const pending = [];
  const react = {
    ...STUB_REACT,
    useState(initial) {
      const index = stateAt++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], (next) => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    },
    useRef(initial) {
      const index = refAt++;
      if (!refs[index]) refs[index] = { current: initial };
      return refs[index];
    },
    useEffect(fn, deps) {
      const index = effectAt++;
      if (!effects[index] || deps.some((dep, i) => dep !== effects[index].deps[i])) {
        pending.push(() => {
          effects[index]?.cleanup?.();
          effects[index] = { deps, cleanup: fn() };
        });
      }
    },
  };
  const { exports } = evaluate(react, fetchImpl);
  return {
    exports, states,
    render(nextRef = reference, props = {}) {
      reference = nextRef;
      stateAt = refAt = effectAt = 0;
      const tree = exports.__internals.CredentialEditor({ reference, onChange: handleChange, value: typed, refreshToken: 0, ...props });
      pending.splice(0).forEach((run) => run());
      return tree;
    },
    get typed() { return typed; },
  };
}

function buttonByText(tree, text) {
  const button = findAll(tree, (node) => node.type === 'button' && textOf(node) === text)[0];
  assert.ok(button, `Expected button ${text}`);
  return button;
}

test('credential entry describes, hands the typed key to the panel, and removes only the stored value', async () => {
  const calls = [];
  const typed = [];
  const editor = mountCredential(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ path: new URL(url).pathname, body });
    return { ok: true, status: 200, json: async () => ({ ok: true, info: {
      configured: body.action === 'unset', writable: true, source: body.action === 'unset' ? 'env' : 'store',
    } }) };
  }, 'MODEL_SPLIT_TEST_API_KEY', (value) => typed.push(value));
  editor.render();
  await settle();
  // The editor has no save action of its own: describe is all it ever asks for.
  assert.deepEqual(calls.map((call) => call.body.action), ['describe']);
  const editorButtons = () => findAll(editor.render(), (node) => node.type === 'button').map(textOf);
  assert.equal(editorButtons().includes('Save credential'), false, 'no separate save button');
  assert.equal(editorButtons().includes('Update credential'), false, 'no separate update button');
  let tree = editor.render();
  findAll(tree, (node) => node.type === 'input' && node.props.type === 'password')[0].props.onChange({ target: { value: 'private-key-value' } });
  assert.deepEqual(typed, ['private-key-value'], 'typing hands the value to the panel');
  assert.equal(calls.length, 1, 'typing a secret must never post it');
  // The value lives in the panel, so a re-render with it keeps it rather than
  // clearing it — the old editor wiped the field on every submit.
  tree = editor.render(undefined, { value: 'private-key-value' });
  assert.equal(findAll(tree, (node) => node.type === 'input' && node.props.type === 'password')[0].props.value, 'private-key-value', 'the value comes from the panel, which owns it');
  assert.match(textOf(tree), /No credential configured/, 'the store has nothing yet — only Save writes it');
  assert.match(textOf(tree), /store/, 'the describe answer names its source');
  assert.equal(textOf(tree).includes('private-key-value'), false, 'the secret is never rendered as text');
  buttonByText(tree, 'Remove stored credential').props.onClick({ stopPropagation() {} });
  await settle();
  tree = editor.render();
  assert.deepEqual(calls[1].body, { action: 'unset', ref: 'MODEL_SPLIT_TEST_API_KEY' });
  assert.match(textOf(tree), /Credential configured/, 'environment fallback can still be configured');
  assert.match(textOf(tree), /env/);
  assert.equal(JSON.stringify(editor.states).includes('private-key-value'), false);
  assert.equal(JSON.stringify(calls).includes('private-key-value'), false, 'the panel-owned secret was never sent');
});

test('credential reference edits ignore stale responses and invalid references never reach the endpoint', async () => {
  let resolveOld;
  const requests = [];
  const editor = mountCredential((url, init) => {
    const body = JSON.parse(init.body); requests.push(body);
    if (body.ref === 'OLD_KEY') return new Promise((resolve) => { resolveOld = resolve; });
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, info: { configured: false, writable: true } }) });
  }, 'OLD_KEY');
  let tree = editor.render();
  editor.render('NEW_KEY');
  await settle();
  resolveOld({ ok: true, status: 200, json: async () => ({ ok: true, info: { configured: true, writable: false, source: 'old' } }) });
  await settle();
  tree = editor.render();
  assert.equal(findAll(tree, (node) => node.type === 'input')[0].props.value, '', 'the panel owns the value; an unset one stays empty');
  assert.match(textOf(tree), /No credential configured/);
  assert.equal(textOf(tree).includes('old'), false);
  editor.render('invalid-reference');
  assert.equal(requests.length, 2, 'invalid env references never reach the endpoint');
});

test('credential failures redact server messages and read-only credentials disable writes', async () => {
  const editor = mountCredential(async () => ({ ok: false, status: 500, json: async () => ({ code: 'unknown', message: 'secret-must-not-be-shown' }) }));
  editor.render(); await settle();
  let tree = editor.render();
  assert.match(textOf(tree), /Credential operation failed/);
  assert.equal(textOf(tree).includes('secret-must-not-be-shown'), false);
  const readonly = mountCredential(async () => ({ ok: true, status: 200, json: async () => ({ info: { configured: true, writable: false } }) }));
  readonly.render(); await settle(); tree = readonly.render();
  const input = findAll(tree, (node) => node.type === 'input' && node.props.type === 'password')[0];
  assert.equal(input.props.disabled, true, 'a read-only credential cannot be written');
  assert.equal(buttonByText(tree, 'Remove stored credential').props.disabled, true);
});

test('provider references are readable, valid, and distinct after sanitization and case folding', () => {
  const { exports } = loadBundle(); const helpers = exports.__internals;
  let draft = helpers.emptyDocument();
  for (const id of ['a-b', 'a_b', 'A-B', '__proto__', '中文']) draft = helpers.addProvider(draft, id);
  const refs = Object.values(draft.providers).map((provider) => provider.apiKeyEnv);
  assert.equal(new Set(refs).size, refs.length);
  refs.forEach((ref) => assert.match(ref, /^MODEL_SPLIT_[A-Z0-9_]+_API_KEY$/));
  const first = refs[0];
  draft.providers.shared = { apiKeyEnv: first, models: {} };
  assert.notEqual(helpers.credentialRef('a-b', draft), first);
});

test('system prompts stage string overrides including empty and reset to alias inheritance', () => {
  const { exports } = loadBundle(); const helpers = exports.__internals;
  let entry = { aliasOf: 'base' };
  const props = () => modelFieldsProps(entry, { effective: { systemPrompt: 'Inherited instruction' }, update: (mutate) => { entry = mutate({ ...entry }); } });
  let tree = helpers.ModelFields(props());
  let input = findAll(tree, (node) => node.type === 'textarea' && node.props['aria-label'] === 'Appended system prompt')[0];
  assert.equal(input.props.placeholder, 'Inherited instruction');
  input.props.onChange({ target: { value: 'Extra instruction' } });
  assert.equal(entry.systemPrompt, 'Extra instruction');
  tree = helpers.ModelFields(props());
  input = findAll(tree, (node) => node.type === 'textarea' && node.props['aria-label'] === 'Appended system prompt')[0];
  input.props.onChange({ target: { value: '' } });
  assert.equal(entry.systemPrompt, '', 'empty is an override, not deletion');
  tree = helpers.ModelFields(props());
  buttonByText(tree, '↺ inherited').props.onClick({ stopPropagation() {} });
  assert.equal(Object.hasOwn(entry, 'systemPrompt'), false);
  const advanced = findElements(tree, helpers.AdvancedJson).filter((node) => node.props.label === 'Advanced model fields')[0];
  assert.equal(Object.hasOwn(advanced.props.value, 'systemPrompt'), false);
});

test('the locale service registers both dictionaries, refreshes on language changes and disposes', () => {
  let language = 'zh'; let subscriber; let updates = 0; const disposed = []; const dictionaries = {};
  const react = { ...STUB_REACT, useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => { updates += 1; }], useEffect: (effect) => effect() };
  const { exports } = evaluate(react);
  const effects = [];
  exports.apply({
    get(name) { assert.equal(name, 'locale'); return {
      register(ns, locale, dict) { assert.equal(ns, 'dsh-oh-my-model'); dictionaries[locale] = dict; return () => disposed.push(locale); },
      bind: () => (key) => dictionaries[language]?.[key] ?? key,
      subscribe(fn) { subscriber = fn; return () => {}; },
    }; },
    effect(fn) { effects.push(fn()); },
    slots: { inject: () => {}, register: () => {} },
  });
  const helpers = exports.__internals;
  helpers.LocalizedPanel();
  assert.equal(helpers.translate('Save'), '保存');
  assert.equal(helpers.translate('Appended system prompt'), '追加系统提示词');
  const zh = textOf(helpers.ModelFields(modelFieldsProps({})));
  assert.match(zh, /追加系统提示词/);
  assert.equal(zh.includes('Delete model'), false);
  const beforeChange = updates;
  language = 'en'; subscriber();
  assert.equal(updates, beforeChange + 1);
  assert.equal(helpers.translate('Save'), 'Save');
  language = 'unsupported'; subscriber();
  assert.equal(helpers.translate('Save'), 'Save', 'unknown locales have an English fallback');
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort());
  effects.forEach((dispose) => dispose?.());
  assert.deepEqual(disposed, ['en', 'zh']);
});


test('the validation prompt table clears stale snapshot prompts and draft edits invalidate prior validation', () => {
  const panel = mountPanel({ check: { ok: true, diagnostics: [], prompts: {} },
    snapshot: { ...panelState().snapshot, effective: { 'gateway/base': { systemPrompt: 'Old saved prompt' } } },
  });
  const tree = panel.render();
  const editor = findElements(tree, panel.exports.__internals.ModelFields)[0];
  assert.equal(editor.props.effective.systemPrompt, '');
  editor.props.update((entry) => ({ ...entry, systemPrompt: 'New draft prompt' }));
  assert.equal(panel.values.check, null);
  assert.equal(panel.values.draft.providers.gateway.models.base.systemPrompt, 'New draft prompt');
});

test('credential errors offer a retry without writing a secret', async () => {
  let requests = 0;
  const editor = mountCredential(async () => {
    requests += 1;
    return requests === 1
      ? { ok: false, status: 503, json: async () => ({ code: 'credentials-unavailable' }) }
      : { ok: true, status: 200, json: async () => ({ info: { configured: false, writable: true } }) };
  });
  editor.render(); await settle();
  buttonByText(editor.render(), 'Retry status').props.onClick({ stopPropagation() {} });
  editor.render(); await settle();
  assert.match(textOf(editor.render()), /No credential configured/);
  assert.equal(requests, 2);
});


test('Enter adds multiple providers and models in staged drafts with inline invalid and duplicate guidance', () => {
  const panel = mountPanel({ newProvider: 'second-provider' });
  const keyEvent = () => ({ key: 'Enter', preventDefault() {} });
  let tree = panel.render();
  let input = findAll(tree, (node) => node.type === 'input' && node.props['aria-label'] === 'new provider id')[0];
  input.props.onKeyDown(keyEvent());
  assert.deepEqual(Object.keys(panel.values.draft.providers), ['gateway', 'second-provider']);
  assert.equal(panel.values.openProviders['second-provider'], true);
  tree = panel.render();
  input = findAll(tree, (node) => node.type === 'input' && node.props['aria-label'] === 'new provider id')[0];
  input.props.onChange({ target: { value: 'third-provider' } });
  tree = panel.render();
  findAll(tree, (node) => node.type === 'input' && node.props['aria-label'] === 'new provider id')[0].props.onKeyDown(keyEvent());
  assert.deepEqual(Object.keys(panel.values.draft.providers), ['gateway', 'second-provider', 'third-provider']);
  assert.equal(panel.values.snapshot.document.providers['second-provider'], undefined, 'nothing persists before Save');
  panel.values.newProvider = 'gateway';
  tree = panel.render();
  assert.match(textOf(tree), /This id already exists/);
  assert.equal(buttonByText(tree, 'Add').props.disabled, true);
  panel.values.newProvider = 'invalid/provider';
  tree = panel.render();
  assert.match(textOf(tree), /Provider ids cannot contain whitespace or/);
  panel.values.newModel = { gateway: 'new-model' };
  tree = panel.render();
  const modelInput = findAll(tree, (node) => node.type === 'input' && node.props['aria-label'] === 'new model id')[0];
  modelInput.props.onKeyDown(keyEvent());
  assert.ok(Object.hasOwn(panel.values.draft.providers.gateway.models, 'new-model'));
  panel.values.newModel = { gateway: 'base' };
  tree = panel.render();
  assert.match(textOf(tree), /This id already exists/);
  panel.values.newModel = { gateway: 'two words' };
  tree = panel.render();
  assert.match(textOf(tree), /Model ids cannot contain whitespace/);
});


function mountCompaction(initial = {}) {
  const hooks = []; let at = 0; let value = initial;
  const react = { ...STUB_REACT, useState(initial) {
    const index = at++;
    if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
    return [hooks[index], (next) => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next; }];
  } };
  const { exports } = evaluate(react);
  return { get value() { return value; }, render() { at = 0; return exports.__internals.CompactionFields({ value, onChange(next) { value = next; } }); } };
}

test('compaction form converts percentages, clears fields, and retains zero values', () => {
  const form = mountCompaction({ thresholdRatio: 0.85, headroomTokens: 0, futureField: 'preserve' });
  let tree = form.render();
  findAll(tree, n => n.props.className === 'ms-disclosure')[0].props.onClick();
  tree = form.render();
  const input = label => findAll(tree, n => n.type === 'input' && n.props['aria-label'] === label)[0];
  assert.equal(input('Trigger threshold (%)').props.value, 85);
  input('Trigger threshold (%)').props.onChange({ target: { value: '82.5' } });
  assert.equal(form.value.thresholdRatio, 0.825);
  assert.equal(form.value.futureField, 'preserve');
  input('Reserved space (tokens)').props.onChange({ target: { value: '0' } });
  assert.equal(form.value.headroomTokens, 0);
  tree = form.render();
  input('Trigger threshold (%)').props.onChange({ target: { value: '' } });
  assert.equal(Object.hasOwn(form.value, 'thresholdRatio'), false);
});

test('compaction retention modes are mutually exclusive and summary target supports default/current/custom', () => {
  const form = mountCompaction({ retainTokens: 12000 });
  let tree = form.render(); findAll(tree, n => n.props.className === 'ms-disclosure')[0].props.onClick(); tree = form.render();
  const select = name => findAll(tree, n => n.type === 'select' && n.props['aria-label'] === name)[0];
  select('Keep recent context').props.onChange({stopPropagation(){},target:{value:'ratio'}});
  tree = form.render();
  assert.equal(Object.hasOwn(form.value, 'retainTokens'), false);
  findAll(tree, n => n.type === 'input' && n.props['aria-label'] === 'Retained window (%)')[0].props.onChange({target:{value:'20'}});
  assert.equal(form.value.retainRatio, 0.2);
  tree = form.render(); select('Summary model').props.onChange({stopPropagation(){},target:{value:'current'}});
  assert.equal(form.value.summarizationProvider, ''); assert.equal(form.value.summarizationModel, '');
  tree = form.render(); select('Summary model').props.onChange({stopPropagation(){},target:{value:'custom'}});
  tree = form.render();
  findAll(tree,n=>n.type==='input'&&n.props['aria-label']==='Summary provider ID')[0].props.onChange({target:{value:'gateway'}});
  tree = form.render();
  findAll(tree,n=>n.type==='input'&&n.props['aria-label']==='Summary model ID')[0].props.onChange({target:{value:'summary'}});
  assert.equal(form.value.summarizationProvider,'gateway');assert.equal(form.value.summarizationModel,'summary');
  tree = form.render(); buttonByText(tree,'Reset policy').props.onClick({stopPropagation(){}});
  assert.deepEqual(form.value,{});
});

test('search finds model names and IDs inside collapsed providers and clearing restores the list', () => {
  const panel = mountPanel({ openProviders: {}, openModels: {} });
  const searchInput = tree => findAll(tree, n => n.type === 'input' && n.props.type === 'search')[0];
  const modelRows = tree => findAll(tree, n => n.props.className?.split(' ').includes('ms-row'));
  searchInput(panel.render()).props.onChange({ target: { value: '  fAsT  ' } });
  let tree = panel.render();
  assert.equal(modelRows(tree).length, 1);
  assert.ok(textOf(modelRows(tree)[0]).includes('base[fast]'));
  assert.equal(panel.values.draft, DOCUMENT);
  assert.deepEqual(panel.values.openProviders, {});
  searchInput(tree).props.onChange({ target: { value: 'GATEWAY' } });
  tree = panel.render();
  assert.equal(modelRows(tree).length, 2);
  searchInput(tree).props.onChange({ target: { value: 'GPT-5' } });
  assert.ok(modelRows(panel.render()).length > 0, 'inherited display names can be searched');
  searchInput(panel.render()).props.onChange({ target: { value: 'missing-model' } });
  tree = panel.render();
  assert.match(textOf(tree), /No matching providers or models/);
  buttonByText(tree, 'Clear search').props.onClick({ stopPropagation() {} });
  tree = panel.render();
  assert.equal(searchInput(tree).props.value, '');
  assert.equal(findAll(tree, n => n.props.className === 'ms-card').length, 1);
  assert.equal(modelRows(tree).length, 0, 'clearing restores the previous collapsed state');
  searchInput(tree).props.onChange({ target: { value: 'base' } });
  searchInput(panel.render()).props.onKeyDown({ key: 'Escape', preventDefault() {} });
  assert.equal(panel.values.search, '');
});

test('adding entries while filtering clears the search and shows the new entry', () => {
  const panel = mountPanel({ search: 'Fast', openProviders: {}, openModels: {}, newModel: { gateway: 'new-model' } });
  buttonByText(panel.render(), 'Add model').props.onClick({ stopPropagation() {} });
  assert.equal(panel.values.search, '');
  assert.equal(panel.values.openProviders.gateway, true);
  assert.equal(panel.values.openModels['gateway/new-model'], true);
  assert.ok(findElements(panel.render(), panel.exports.__internals.ModelFields).some(n => n.props.modelId === 'new-model'));
  panel.values.search = 'no-match';
  panel.values.newProvider = 'new-provider';
  buttonByText(panel.render(), 'Add').props.onClick({ stopPropagation() {} });
  assert.equal(panel.values.search, '');
  assert.equal(panel.values.openProviders['new-provider'], true);
  assert.ok(Object.hasOwn(panel.values.draft.providers, 'new-provider'));
});

test('discard and loading a conflicting revision keep edits when confirmation is canceled', () => {
  const draft = structuredClone(DOCUMENT);
  draft.providers.gateway.displayName = 'My draft';
  const conflict = { ...panelState().snapshot, revision: 'new-revision' };
  let confirmed = false;
  const prompts = [];
  const panel = mountPanel({ draft, conflict }, undefined, false, {
    confirm(message) { prompts.push(message); return confirmed; },
  });
  buttonByText(panel.render(), 'Discard').props.onClick({ stopPropagation() {} });
  assert.equal(panel.values.draft, draft);
  buttonByText(panel.render(), 'Reload the newer revision').props.onClick({ stopPropagation() {} });
  assert.equal(panel.values.draft, draft);
  assert.equal(panel.values.conflict, conflict);
  confirmed = true;
  buttonByText(panel.render(), 'Reload the newer revision').props.onClick({ stopPropagation() {} });
  assert.equal(panel.values.snapshot.revision, 'new-revision');
  assert.deepEqual(panel.values.draft, DOCUMENT);
  assert.equal(panel.values.conflict, null);
  panel.values.draft = draft;
  panel.values.conflict = conflict;
  buttonByText(panel.render(), 'Discard').props.onClick({ stopPropagation() {} });
  assert.deepEqual(panel.values.draft, DOCUMENT);
  assert.equal(panel.values.conflict, null);
  assert.match(prompts[0], /Discard unsaved changes/);
});

test('leaving the page prompts only while the draft has unsaved changes', () => {
  const listeners = new Map();
  const panel = mountPanel({}, undefined, false, {
    addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name, listener) { if (listeners.get(name) === listener) listeners.delete(name); },
  });
  panel.render();
  assert.equal(listeners.has('beforeunload'), false);
  panel.values.draft = { ...DOCUMENT, providers: {} };
  panel.render();
  const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  listeners.get('beforeunload')(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.returnValue, '');
  panel.values.draft = DOCUMENT;
  panel.render();
  assert.equal(listeners.has('beforeunload'), false);
  panel.values.draft = { ...DOCUMENT, providers: {} };
  panel.render();
  panel.dispose();
  assert.equal(listeners.has('beforeunload'), false);
});

test('a typed api key alone keeps the page warning and the dirty chip on', () => {
  const panel = mountPanel({ pendingKeys: { gateway: 'sekrit-value' } }, undefined, false, {
    addEventListener() {}, removeEventListener() {},
  });
  const text = textRendered(panel.render()).join(' | ');
  assert.match(text, /unsaved/, 'a pending key is unsaved state even with a clean draft');
  assert.equal(buttonByText(panel.render(), 'Save').props.disabled, false);
  panel.values.pendingKeys = { gateway: '' };
  assert.equal(textRendered(panel.render()).join(' | ').includes('unsaved'), false, 'an emptied key stops being pending');
});

test('manual capability mode removes the source input and edits compat directly without touching request fields', () => {
  const {exports}=loadBundle(); const helpers=exports.__internals;let entry={inheritCompat:false,compat:{supportsMidConvoSystemMessages:true},samplingParams:{temperature:0.5}};
  const props=()=>modelFieldsProps(entry,{update:mutate=>{entry=mutate({...entry});}});
  let tree=helpers.ModelFields(props());
  assert.equal(findAll(tree,n=>n.type==='input'&&n.props['aria-label']==='Source model (optional)').length,0);
  const editor=findElements(tree,helpers.AdvancedJson).find(n=>n.props.inline===true);
  assert.ok(editor);assert.deepEqual(editor.props.value,entry.compat);
  editor.props.onChange({supportsMidConvoToolChanges:true});
  assert.deepEqual(entry.compat,{supportsMidConvoToolChanges:true});assert.deepEqual(entry.samplingParams,{temperature:0.5});
  assert.equal(findAll(tree,n=>n.type==='textarea'&&n.props['aria-label']==='Custom capabilities (compat)').length,1);
  tree=helpers.ModelFields(modelFieldsProps({...entry,inheritCompat:undefined}));
  assert.equal(findElements(tree,helpers.AdvancedJson).filter(n=>n.props.inline===true).length,0);
});
