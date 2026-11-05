/**
 * The models document store: load, compile, watch, and revision-fenced save
 * for the independent `models.json` file.
 *
 * This module owns everything about the file and nothing about the runtime:
 * it produces the compiled pi-ai provider configuration and hands it to
 * {@link ./index.js}, which mounts and updates the adapter. Keeping the two
 * apart means the whole persistence contract is testable without a harness
 * process.
 *
 * Revision discipline. A snapshot carries a content-addressed `revision`
 * derived from the file text. `replace()` refuses a revision that no longer
 * matches what is on disk, so a browser tab holding a stale draft can never
 * overwrite an edit made elsewhere — the classic last-writer-wins loss. The
 * caller recovers by re-reading the snapshot and re-applying its change.
 *
 * Failure policy. A file that cannot be read or parsed is never fatal: the
 * store keeps its last good compiled configuration, records the failure as a
 * diagnostic, and publishes it, so a typo in an external editor degrades the
 * editor surface instead of the running routes. A save is stricter: a
 * structurally broken document is refused before anything touches the disk.
 * @module dsh-oh-my-model/document
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { compileModelsFile, deepEqualJson, normalizeModelsFile, ModelSplitError } from './core.js';

/** Raised when a save's revision no longer matches the file on disk. */
export class RevisionConflictError extends Error {
  /**
   * @param message - human-readable conflict statement.
   * @param snapshot - the current snapshot, so the caller can recover.
   */
  constructor(message, snapshot) {
    super(message);
    this.name = 'RevisionConflictError';
    this.snapshot = snapshot;
  }
}

/** Stable short content hash used as the document revision. */
export function revisionOf(text) {
  return createHash('sha256').update(text ?? '', 'utf8').digest('hex').slice(0, 16);
}

/** The canonical on-disk rendering of a source document. */
export function renderModelsDocument(document) {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** The empty source document, as it is reported when the file does not exist. */
function emptyDocument() {
  return { version: 1, providers: {} };
}

/**
 * One immutable published state of the models document.
 * @typedef {object} ModelsSnapshot
 * @property {string} path - absolute path of the models file.
 * @property {string} revision - content hash of the last text read or written.
 * @property {boolean} present - whether the file exists on disk.
 * @property {object} document - the normalized source document.
 * @property {object} config - the compiled `{ providers }` pi-ai configuration.
 * @property {Array} diagnostics - per-entry problems in the current document.
 * @property {string|null} text - raw file text, or null when absent/unreadable.
 */

/**
 * A file-backed, self-recompiling models document.
 */
export class ModelsDocument {
  #path;
  #catalog;
  #capabilities;
  /** The accepted uncompiled source, for recompiling on a catalog swap. */
  #shell;
  #onChange;
  #snapshot;
  #listeners = new Set();

  /**
   * @param options - store configuration.
   * @param options.path - absolute path of the models file.
   * @param options.catalog - the metadata catalog (models.dev, via ./catalog.js).
   * @param options.capabilities - the pi-ai capability catalog (./capabilities.js),
   *   read by `inheritCompat`. Absent means no entry can inherit mid-conversation
   *   capabilities, which the compiler reports per entry rather than failing.
   * @param options.onChange - called with every new snapshot, including the first.
   */
  constructor({ path, catalog, capabilities, onChange }) {
    this.#path = path;
    this.#catalog = catalog;
    this.#capabilities = capabilities;
    this.#onChange = onChange;
    this.#snapshot = this.#compile(this.#build({ text: null, present: false, document: emptyDocument(), diagnostics: [], error: null }));
  }

  /** The absolute models file path this store owns. */
  get path() {
    return this.#path;
  }

  /** The current snapshot. */
  get snapshot() {
    return this.#snapshot;
  }

  /** Compile one source document into a snapshot shell. */
  #build({ text, present, document, diagnostics, error }, remember = true) {
    // Remembered uncompiled, because `#compile` appends its own diagnostics:
    // recompiling a *snapshot* would stack a second copy on the first. A
    // catalog refresh recompiles the same document, so it needs the shell.
    const shell = {
      path: this.#path,
      revision: revisionOf(text),
      present,
      document,
      config: { providers: {} },
      diagnostics,
      error,
      text,
    };
    if (remember) this.#shell = shell;
    return shell;
  }

  /** Compile a document and attach the compiled providers, or keep the routes empty. */
  #compile(shell) {
    try {
      const { providers, diagnostics, apiSources, outbound, compaction, prompts } = compileModelsFile(shell.document, this.#catalog, this.#capabilities);
      return { ...shell, config: { providers }, apiSources, outbound, compaction, prompts, diagnostics: [...shell.diagnostics, ...diagnostics] };
    } catch (error) {
      if (!(error instanceof ModelSplitError)) throw error;
      return {
        ...shell,
        config: { providers: {} },
        diagnostics: [...shell.diagnostics, { severity: 'error', path: error.path, message: error.detail }],
      };
    }
  }

  /**
   * Swap the catalog and recompile.
   *
   * The catalog is not fixed for the process: it refreshes from the network in
   * the background, and a route that uses `inherit` resolves differently once
   * the dataset changes. Publishing the recompilation is what keeps the live
   * routes and the editor in step with it.
   * @param catalog - the replacement.
   * @returns true when the snapshot changed, so the caller can decide whether to push.
   */
  setCatalog(catalog) {
    this.#catalog = catalog;
    if (this.#shell === undefined) return false;
    return this.#publish(this.#compile(this.#shell));
  }

  /**
   * Swap the pi-ai capability catalog and recompile.
   *
   * Separate from {@link setCatalog} because the two arrive at different times:
   * the models.dev dataset is fetched asynchronously and refreshed from the
   * network, while pi-ai's own provider table is installed with the harness and
   * read once. A document compiled before that read treats every `inheritCompat`
   * as unresolved, so this recompile is what makes the inherited capabilities
   * appear without touching the file.
   * @param capabilities - the replacement capability catalog.
   * @returns whether the published snapshot changed.
   */
  setCapabilities(capabilities) {
    this.#capabilities = capabilities;
    if (this.#shell === undefined) return false;
    return this.#publish(this.#compile(this.#shell));
  }

  #publish(snapshot) {
    const previous = this.#snapshot;
    // The source document is not the only thing that decides the snapshot: a
    // catalog refresh recompiles the *same* document into different routes, and
    // the push has to follow. So the compiled half is compared too — otherwise a
    // refresh that fixes an `inherit` would be discarded as "unchanged", and the
    // adapter would keep the routes compiled against the old dataset until the
    // file was touched.
    const changed = previous.revision !== snapshot.revision
      || previous.error !== snapshot.error
      || !deepEqualJson(previous.document, snapshot.document)
      || !deepEqualJson(previous.config, snapshot.config)
      || !deepEqualJson(previous.diagnostics, snapshot.diagnostics)
      || !deepEqualJson(previous.outbound, snapshot.outbound)
      // Compared like `outbound`: a document edit that only retunes compaction
      // leaves `config`, `document` and `outbound` untouched, so without this
      // the engines would keep the previous policies until some unrelated
      // change happened to move the snapshot.
      || !deepEqualJson(previous.compaction, snapshot.compaction)
      || !deepEqualJson(previous.prompts, snapshot.prompts);
    this.#snapshot = snapshot;
    if (!changed) return false;
    this.#onChange?.(snapshot, previous);
    for (const listener of this.#listeners) listener(snapshot, previous);
    return true;
  }

  /**
   * Subscribe to snapshot changes. Used by the host plugin's watcher and the
   * transport's push path.
   * @param listener - called with `(snapshot, previous)`.
   * @returns an unsubscribe function.
   */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Read and compile the file. A missing file is the empty document; an
   * unreadable or unparsable file keeps the last good document and records
   * the failure instead of throwing.
   * @returns the resulting snapshot.
   */
  async load() {
    let text;
    try {
      text = await readFile(this.#path, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        this.#publish(this.#compile(this.#build({
          text: this.#snapshot.text,
          present: this.#snapshot.present,
          document: this.#snapshot.document,
          diagnostics: [],
          error: `cannot read ${this.#path}: ${error.message}`,
        })));
        return this.#snapshot;
      }
      this.#publish(this.#compile(this.#build({
        text: null, present: false, document: emptyDocument(), diagnostics: [], error: null,
      })));
      return this.#snapshot;
    }
    this.#publish(this.#adopt(text));
    return this.#snapshot;
  }

  /** Parse file text into a snapshot, degrading to an error diagnostic. */
  #adopt(text) {
    if (text.trim() === '') {
      return this.#compile(this.#build({ text, present: true, document: emptyDocument(), diagnostics: [], error: null }));
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return this.#compile(this.#build({
        // The *raw* text, not the last good one: the revision is what a client's
        // save is checked against, so an unparseable external edit has to move
        // it. Retaining the previous revision made a stale save look current and
        // overwrite the very edit the user had just made by hand. The document
        // below stays last-good, so the routes keep running.
        text,
        present: true,
        document: this.#snapshot.document,
        diagnostics: [],
        error: `${this.#path} is not valid JSON: ${error.message}`,
      }));
    }
    let document;
    try {
      document = normalizeModelsFile(parsed);
    } catch (error) {
      if (!(error instanceof ModelSplitError)) throw error;
      return this.#compile(this.#build({
        text,
        present: true,
        document: this.#snapshot.document,
        diagnostics: [],
        error: error.message,
      }));
    }
    return this.#compile(this.#build({ text, present: true, document, diagnostics: [], error: null }));
  }

  /**
   * Adopt text that a watcher observed. Identical text is a no-op, which is
   * also how this store's own writes are suppressed.
   * @param text - the file content, or null when it disappeared.
   * @returns whether a new snapshot was published.
   */
  observe(text) {
    if (text === null) {
      if (this.#snapshot.present === false) return false;
      return this.#publish(this.#compile(this.#build({
        text: null, present: false, document: emptyDocument(), diagnostics: [], error: null,
      })));
    }
    if (text === this.#snapshot.text) return false;
    return this.#publish(this.#adopt(text));
  }

  /**
   * Compile a candidate document without touching the disk, for the editor's
   * live diagnostics. Never throws for a bad draft: the editor keeps it.
   * @param value - a source document of unknown shape.
   * @returns `{ ok: true, diagnostics, routed }` or a structural refusal.
   */
  compile(value) {
    let normalized;
    try {
      normalized = normalizeModelsFile(value);
    } catch (error) {
      if (!(error instanceof ModelSplitError)) throw error;
      return { ok: false, code: 'invalid-document', path: error.path, message: error.detail };
    }
    const { providers, diagnostics, apiSources, outbound, compaction, prompts } = compileModelsFile(normalized, this.#catalog, this.#capabilities);
    return {
      ok: true,
      diagnostics,
      apiSources,
      outbound,
      compaction,
      prompts,
      routed: Object.entries(providers).map(([provider, profile]) => ({
        provider,
        api: profile.api,
        models: profile.models.map((model) => model.id),
      })),
    };
  }

  /**
   * Persist a replacement document, fences included.
   * @param request - the client's save request.
   * @param request.revision - the revision the client edited from.
   * @param request.document - the full replacement source document.
   * @returns the new snapshot.
   * @throws {RevisionConflictError} when the revision is stale.
   * @throws {ModelSplitError} when the document is structurally unusable.
   */
  async replace({ revision, document }) {
    // Prepared and fully compiled *before* anything is written.
    //
    // Compiling first is not an optimisation, it is the safety property. The
    // write below used to happen first and adopt afterwards, so a document that
    // parsed and normalized but then failed to compile — an alias chain deep
    // enough to exhaust the stack was the measured case — destroyed the previous
    // working file and left a document that could not be reloaded, while the
    // revision had not moved, so the client's "reload the newer revision" route
    // could not recover it either. Nothing may touch the disk until the
    // replacement is known to compile.
    const normalized = normalizeModelsFile(document);
    const text = renderModelsDocument(normalized);
    // Compile through the same path a load takes, so the snapshot published
    // after the write is exactly the one the file would produce on reload.
    //
    // `#compile` converts a *document* error into a diagnostic, which is
    // deliberate: a single broken entry is meant to be reported and saved, not
    // refused. What it does not convert is anything else — a RangeError, say —
    // and that is precisely the case that used to destroy the file, because it
    // escaped after the write. Running it here makes every such throw happen
    // while the previous document is still intact on disk.
    // A candidate must not replace the source used by catalog refreshes until
    // its revision is accepted and the write succeeds.
    const shell = this.#build({
      text, present: true, document: normalized, diagnostics: [], error: null,
    }, false);
    const compiled = this.#compile(shell);
    await mkdir(dirname(this.#path), { recursive: true, mode: 0o700 });

    await withFileLock(this.#path, async () => {
      // The compare has to happen *inside* the lock. Doing it before meant two
      // writers could both read the same disk revision, both find it matching
      // their client's, and then write in turn — the second silently discarding
      // the first. Reconciling here makes the whole read-decide-write sequence
      // one critical section, which is what the fence was meant to guarantee.
      await this.#reconcile();
      if (revision !== this.#snapshot.revision) {
        throw new RevisionConflictError(
          `the models document changed on disk since revision ${revision ?? '(none)'}; reload before saving`,
          this.#snapshot,
        );
      }
      await writeFileAtomic(this.#path, text, { mode: 0o600, dirMode: 0o700 });
      this.#shell = shell;
      this.#publish(compiled);
    });
    return this.#snapshot;
  }

  /**
   * Adopt whatever the file holds right now, if it differs from the last
   * observation. Absence resets to the empty document; an unreadable file is
   * left to the caller's error surface rather than masked here.
   */
  async #reconcile() {
    let text;
    try {
      text = await readFile(this.#path, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      if (this.#snapshot.present === false && this.#snapshot.text === null) return;
      this.#publish(this.#compile(this.#build({
        text: null, present: false, document: emptyDocument(), diagnostics: [], error: null,
      })));
      return;
    }
    if (text === this.#snapshot.text) return;
    this.#publish(this.#adopt(text));
  }
}
