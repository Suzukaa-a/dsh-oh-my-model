import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readManagedState, writeManagedState } from '../managed.js';

/** Any non-empty scope; the value only has to match between write and read. */
const SCOPE = 'scope-under-test';

/**
 * The ownership record decides what this plugin is allowed to remove from the
 * shared `llm-pi-ai` entry. Every one of these tests is really the same claim:
 * an unreadable or unrecognised record must answer "we own nothing", because
 * that fails toward leaving a stale route rather than deleting a user's
 * configuration.
 */

async function withTemp(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'model-split-managed-'));
  try {
    await fn(join(dir, 'managed.json'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('a written record round-trips', async () => {
  await withTemp(async (path) => {
    const record = { gateway: '{"api":"openai-responses"}', other: '{"api":"anthropic-messages"}' };
    writeManagedState(path, record, SCOPE);
    assert.deepEqual(readManagedState(path, SCOPE), record);
  });
});

test('a missing file means nothing is owned', async () => {
  await withTemp(async (path) => {
    assert.deepEqual(readManagedState(path, SCOPE), {});
  });
});

test('a corrupt file means nothing is owned', async () => {
  await withTemp(async (path) => {
    // A half-written file is exactly what an unguarded write would leave, and
    // reading it as "we own everything" is how a crash becomes data loss.
    await writeFile(path, '{"version":1,"providers":{"gateway":"{"', 'utf8');
    assert.deepEqual(readManagedState(path, SCOPE), {});
  });
});

test('a record of the wrong shape owns nothing', async () => {
  const shapes = ['null', '[]', '"text"', '42', '{}', '{"providers":null}', '{"providers":[]}'];
  for (const shape of shapes) {
    await withTemp(async (path) => {
      await writeFile(path, shape, 'utf8');
      assert.deepEqual(readManagedState(path, SCOPE), {}, `shape ${shape} must own nothing`);
    });
  }
});

test('a non-string entry is dropped rather than trusted', async () => {
  await withTemp(async (path) => {
    // Only a string can be compared against a live value. An entry in any other
    // shape is a record this version does not understand, and a misunderstood
    // record must not authorise a removal.
    await writeFile(path, JSON.stringify({
      version: 1,
      scope: SCOPE,
      providers: { good: '{"a":1}', bad: { nested: true }, alsobad: null, num: 7 },
    }), 'utf8');
    assert.deepEqual(readManagedState(path, SCOPE), { good: '{"a":1}' });
  });
});

test('writing is atomic, leaving no partial file behind', async () => {
  await withTemp(async (path) => {
    writeManagedState(path, { a: '{"a":1}' }, SCOPE);
    writeManagedState(path, { b: '{"b":2}' }, SCOPE);
    // The temporary file the atomic write goes through must not survive.
    const { readdir } = await import('node:fs/promises');
    const entries = await readdir(join(path, '..'));
    assert.equal(entries.some((name) => name.endsWith('.tmp')), false, `no temp file left: ${entries}`);
    assert.deepEqual(Object.keys(readManagedState(path, SCOPE)), ['b'], 'and the last write wins whole');
  });
});

test('a provider named __proto__ survives the round trip', async () => {
  await withTemp(async (path) => {
    // A provider id is a dict key, so this is a legal name. Losing it would
    // silently strand a route, and worse, a naive assignment would mutate the
    // record's prototype instead of storing the entry.
    writeManagedState(path, { ['__proto__']: '{"api":"openai-responses"}' }, SCOPE);
    const read = readManagedState(path, SCOPE);
    assert.equal(Object.hasOwn(read, '__proto__'), true, '__proto__ must be an own key');
    assert.equal(read['__proto__'], '{"api":"openai-responses"}');
  });
});

test('a record written for another scope owns nothing', async () => {
  // The load-bearing guard. Two profiles under one harness home share the
  // default document path, so profile A's record described providers that
  // profile B also had — and removed them. A scope mismatch must therefore
  // discard the record *even when every provider in it matches*.
  await withTemp(async (path) => {
    writeManagedState(path, { gateway: '{"api":"openai-responses"}' }, 'profile-a\u0000models.json');
    assert.deepEqual(readManagedState(path, 'profile-b\u0000models.json'), {},
      'a record from another profile must own nothing');
    assert.deepEqual(readManagedState(path, 'profile-a\u0000models.json'),
      { gateway: '{"api":"openai-responses"}' }, 'and its own scope still reads');
  });
});

test('a record with no scope, or read with no scope, owns nothing', async () => {
  await withTemp(async (path) => {
    // Pre-scope records must not be trusted: they cannot be attributed to a
    // profile, so the only safe reading is "not ours".
    await writeFile(path, JSON.stringify({ version: 1, providers: { gateway: '{"a":1}' } }), 'utf8');
    assert.deepEqual(readManagedState(path, SCOPE), {}, 'an unscoped record owns nothing');

    writeManagedState(path, { gateway: '{"a":1}' }, SCOPE);
    assert.deepEqual(readManagedState(path, ''), {}, 'and neither does an unscoped read');
    assert.deepEqual(readManagedState(path, undefined), {});
  });
});

test('writing without a scope is refused', async () => {
  await withTemp(async (path) => {
    // Refused rather than defaulted: a defaulted scope would be a record that
    // some other profile might later claim.
    assert.throws(() => writeManagedState(path, { a: '{"a":1}' }), /no scope/);
  });
});
