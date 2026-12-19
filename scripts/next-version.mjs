/**
 * Works out the version to release.
 *
 * If the current version has never been tagged, it is released as-is (so the
 * very first release is v0.1.0). Otherwise the patch number is bumped. The
 * result is written back to package.json and extension/manifest.json, and
 * exposed as `version` / `changed` step outputs when running on GitHub Actions.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG_PATH = path.join(ROOT, 'package.json');
const MANIFEST_PATH = path.join(ROOT, 'extension', 'manifest.json');

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Invalid semver in package.json: ${version}`);
  return match.slice(1).map(Number);
}

function tagExists(version) {
  try {
    const tags = execFileSync('git', ['tag', '--list', `v${version}`], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    return tags.trim().length > 0;
  } catch {
    return false;
  }
}

const pkg = JSON.parse(readFileSync(PKG_PATH, 'utf8'));
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));

let [major, minor, patch] = parseSemver(pkg.version);
const changed = tagExists(`${major}.${minor}.${patch}`);
if (changed) patch += 1;
const version = `${major}.${minor}.${patch}`;

pkg.version = version;
manifest.version = version;
writeFileSync(PKG_PATH, `${JSON.stringify(pkg, null, 2)}\n`);
writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nchanged=${changed}\n`);
}
console.log(`version=${version} changed=${changed}`);
