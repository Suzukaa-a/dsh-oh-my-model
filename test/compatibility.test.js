import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot';

const require = createRequire(import.meta.url);
const semver = require('semver');
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

/**
 * The `package.json` path of one installed peer.
 *
 * Not `require.resolve(`${name}/package.json`)`: an increasing number of packages
 * — `@earendil-works/pi-ai` among them — stop listing `./package.json` in their
 * exports map, so that resolution throws `ERR_PACKAGE_PATH_NOT_EXPORTED`. Resolve
 * the package entry instead and walk up to the nearest directory that holds a
 * manifest, which works for a flat install, a hoisted profile, and a linked one.
 */
function packageManifestOf(name) {
  let dir = dirname(fileURLToPath(import.meta.resolve(name)));
  for (;;) {
    const candidate = join(dir, 'package.json');
    if (existsSync(candidate)) {
      // Packages may put a type-only package.json in esm/. The version belongs
      // to the package root, not that module-format marker.
      const metadata = JSON.parse(require('node:fs').readFileSync(candidate, 'utf8'));
      if (metadata.name === name && typeof metadata.version === 'string') return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`no package.json above the entry of ${name}`);
    dir = parent;
  }
}

test('native Harness compatibility gate accepts both supported runtime lines without exemptions', () => {
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.1.7-rc.2'), undefined);
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.1.7'), undefined);
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.2.0-rc.2'), undefined);
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.2.0'), undefined);
  // 0.2.1 is the release line that added per-model transcript capabilities, which is
  // what `inheritCompat` reads; the runtime must be accepted without an exemption.
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.2.1-rc.1'), undefined);
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.2.1-rc.2'), undefined);
  assert.equal(evaluatePluginCompatibility(manifest, {}, '0.2.1'), undefined);
});

test('declared peers accept the actual SDK and pi-ai versions in this resolution environment', async () => {
  for (const [name, range] of Object.entries(manifest.peerDependencies)) {
    const installed = JSON.parse(await readFile(packageManifestOf(name), 'utf8'));
    assert.ok(semver.satisfies(installed.version, range, { includePrerelease: true }), `${name}@${installed.version} must satisfy ${range}`);
  }
  const piRange = manifest.peerDependencies['@earendil-works/pi-ai'];
  for (const version of ['0.85.1', '0.87.1']) assert.ok(semver.satisfies(version, piRange));
  // pi-ai 1.x is what dsh 0.2.1 ships; `conversationUpdates()` and its
  // mid-conversation compat flags only exist there.
  assert.ok(semver.satisfies('1.0.2', piRange));
  assert.ok(semver.satisfies('1.3.0', piRange));
  assert.equal(semver.satisfies('0.88.0', piRange), false);
});

test('the packed plugin includes every private adapter dependency source', () => {
  assert.ok(manifest.files.includes('custom.js'));
  assert.ok(manifest.files.includes('custom-auth.js'));
  assert.ok(manifest.files.includes('outbound.js'));
  // Imported by index.js for the editor's upstream-model route, so a missing
  // files[] entry would ship a host half that cannot load.
  assert.ok(manifest.files.includes('upstream-models.js'));
});
