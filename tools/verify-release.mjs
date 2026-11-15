import { appendFile, readFile } from 'node:fs/promises';
import semver from 'semver';

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
if (semver.valid(manifest.version) !== manifest.version) {
  throw new Error('package.version must be a valid, canonical semantic version.');
}
if (tag !== 'v' + manifest.version) {
  throw new Error('Release tag must equal v' + manifest.version + '; received ' + tag + '.');
}
// A tag is a release, so it goes to `latest` by default — including versions that
// carry a trailing prerelease counter, which is how this project numbers its
// releases before 1.0. A different channel is an explicit request through
// NPM_DIST_TAG, never something inferred from the version string.
const distTag = process.env.NPM_DIST_TAG ?? 'latest';
if (!/^[a-z][a-z0-9._-]*$/.test(distTag)) {
  throw new Error('NPM_DIST_TAG must be a lower-case npm dist-tag, received ' + JSON.stringify(distTag) + '.');
}
// npm publishConfig can override the command-line tag. Refuse conflicting metadata.
if (manifest.publishConfig?.tag !== undefined && manifest.publishConfig.tag !== distTag) {
  throw new Error('publishConfig.tag (' + manifest.publishConfig.tag + ') disagrees with the release channel (' + distTag + '); remove it or set NPM_DIST_TAG to match.');
}
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, 'version=' + manifest.version + '\ndist-tag=' + distTag + '\n');
}
console.log('Validated ' + tag + ' → npm ' + distTag);
