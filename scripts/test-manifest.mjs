/**
 * Validates the source manifest the way a Chromium-based browser would before
 * loading it: MV3 shape, resolvable file paths, well-formed match patterns and
 * correct content-script load order. Run with `npm run test:manifest`.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION = path.join(ROOT, 'extension');
const manifest = JSON.parse(readFileSync(path.join(EXTENSION, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

assert.equal(manifest.manifest_version, 3, 'manifest v3');
assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'semver version');
assert.equal(manifest.version, pkg.version, 'manifest version matches package.json');
assert.ok(manifest.name && manifest.description, 'name and description present');

// The source manifest stays Chromium-shaped; Firefox gets its variant at package time.
assert.equal(typeof manifest.background?.service_worker, 'string', 'MV3 service worker');
assert.equal(manifest.background?.scripts, undefined, 'no Firefox-only background scripts');

const MATCH_PATTERN = /^(https?|\*):\/\/([^/]+|\*)\/.*$/;
function checkPatterns(patterns, label) {
  assert.ok(Array.isArray(patterns) && patterns.length > 0, `${label} present`);
  for (const pattern of patterns) assert.match(pattern, MATCH_PATTERN, `${label}: ${pattern}`);
}

const referencedFiles = [
  manifest.background.service_worker,
  ...Object.values(manifest.icons ?? {}),
  ...(manifest.content_scripts ?? []).flatMap((entry) => [...(entry.js ?? []), ...(entry.css ?? [])]),
];
for (const file of referencedFiles) {
  assert.ok(existsSync(path.join(EXTENSION, file)), `referenced file exists: ${file}`);
}

for (const entry of manifest.content_scripts ?? []) checkPatterns(entry.matches, 'content_scripts matches');
for (const entry of manifest.web_accessible_resources ?? []) {
  checkPatterns(entry.matches, 'web_accessible_resources matches');
  for (const resource of entry.resources) {
    assert.ok(existsSync(path.join(EXTENSION, path.dirname(resource))), `resource exists: ${resource}`);
  }
}

assert.ok(manifest.permissions?.includes('storage'), 'storage permission');
assert.ok(manifest.permissions?.includes('nativeMessaging'), 'nativeMessaging permission');
checkPatterns(manifest.host_permissions ?? [], 'host_permissions');

// Content scripts share one isolated world, so clients must load before the UI reads them.
const scripts = manifest.content_scripts[0].js;
for (const [before, after] of [
  ['content/geode-api.js', 'content/browser-ui.js'],
  ['content/github-client.js', 'content/browser-ui.js'],
  ['content/native-client.js', 'content/browser-ui.js'],
  ['content/mod-menus-data.js', 'content/browser-ui.js'],
  ['content/levels-data.js', 'content/browser-ui.js'],
  ['content/webmods.js', 'content/browser-ui.js'],
  ['content/browser-ui.js', 'content/main.js'],
]) {
  assert.ok(scripts.indexOf(before) !== -1 && scripts.indexOf(before) < scripts.indexOf(after), `${before} loads before ${after}`);
}

console.log('manifest: all checks passed');
