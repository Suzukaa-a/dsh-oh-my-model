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
const distTag = semver.prerelease(manifest.version) ? 'next' : 'latest';
// npm publishConfig can override the command-line tag. Refuse conflicting metadata.
if (manifest.publishConfig?.tag && manifest.publishConfig.tag !== distTag) {
  throw new Error('Remove publishConfig.tag before releasing: expected ' + distTag + ', found ' + manifest.publishConfig.tag + '.');
}
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, 'version=' + manifest.version + '\ndist-tag=' + distTag + '\n');
}
console.log('Validated ' + tag + ' → npm ' + distTag);
