/**
 * Which providers this plugin installed, and what it installed for each.
 *
 * The settings namespace this plugin drives is shared: the harness's own Models
 * page writes provider profiles into the same profile entry, and so does anyone
 * editing `cordis.patch.yml` by hand. That means the entry's configuration is
 * *not* a copy of `models.json` — it is the union of everything anyone ever put
 * there. So the plugin cannot treat it as its own: it has to know which keys it
 * is allowed to remove.
 *
 * That is all this file is. It records, per provider id, the exact serialized
 * profile the plugin last installed. A provider that disappears from the
 * document is removed from the live configuration only when it is in here *and*
 * the live value is still byte-identical to what was installed — so a provider
 * the user wrote by hand, or edited after the plugin installed it, is never
 * deleted by us.
 *
 * Two properties matter more than anything else here:
 *
 * - **Scope.** The record names the profile, settings entry, and document it
 *   describes. Two profiles under one harness home can share a document path —
 *   the default `models.json` is exactly that — so an unscoped record let one
 *   profile's ownership authorise deleting another profile's hand-written
 *   provider. A record whose scope does not match is treated as describing
 *   nothing.
 * - **Failing safe.** A missing, unreadable, corrupt, or differently-scoped file
 *   yields `{}`, which means "we own nothing", which means "remove nothing". The
 *   cost of that is a stale route; the cost of the alternative is the user's
 *   configuration.
 * @module dsh-oh-my-model/managed
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Version tag on the state file, so a future format can be recognised. */
const STATE_VERSION = 1;

/**
 * Read the installed-provider record for one scope.
 *
 * Every failure mode — absent, unreadable, malformed, wrong shape, wrong scope —
 * answers `{}` rather than throwing. This runs on the write path during boot,
 * where a throw would take down a plugin whose job is to keep routes working.
 * @param path - the state file written by {@link writeManagedState}.
 * @param scope - the identity the record must match. A record written for a
 * different profile, entry, or document is not ours and must not authorise a
 * removal, so a non-string scope owns nothing at all.
 * @returns `{ [providerId]: serializedProfile }`, never undefined.
 */
export function readManagedState(path, scope) {
  if (typeof scope !== 'string' || scope === '') return {};
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return {};
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  if (parsed.scope !== scope) return {};
  const providers = parsed.providers;
  if (providers === null || typeof providers !== 'object' || Array.isArray(providers)) return {};
  const record = {};
  for (const [providerId, installed] of Object.entries(providers)) {
    // Only strings: anything else is a file we do not understand, and a
    // misunderstood record must not authorise a removal.
    if (typeof installed !== 'string') continue;
    // `defineProperty` and not `record[providerId] = …`: a provider id is a dict
    // key, so `__proto__` is a legal name, and assigning it would silently
    // rewrite this object's prototype instead of storing the entry — losing
    // ownership of that provider and, worse, corrupting every lookup after it.
    Object.defineProperty(record, providerId, {
      value: installed, enumerable: true, writable: true, configurable: true,
    });
  }
  return record;
}

/**
 * Replace the installed-provider record atomically.
 *
 * Written through a temporary file and renamed, so a crash or a concurrent read
 * sees either the previous record or the next one — never a truncated file,
 * which {@link readManagedState} would read as "we own nothing" and thereby
 * strand every provider this plugin had installed.
 *
 * Throws on a write failure. Callers rely on that: revoking ownership *before*
 * removing a provider is what stops a crash in between from leaving a record
 * that authorises deleting a provider the user has since restored.
 * @param path - destination.
 * @param record - `{ [providerId]: serializedProfile }`.
 * @param scope - the identity this record describes.
 */
export function writeManagedState(path, record, scope) {
  if (typeof scope !== 'string' || scope === '') {
    throw new TypeError('model-split: refusing to write an ownership record with no scope');
  }
  const payload = JSON.stringify({ version: STATE_VERSION, scope, providers: { ...record } });
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, payload, 'utf8');
  renameSync(temporary, path);
}
