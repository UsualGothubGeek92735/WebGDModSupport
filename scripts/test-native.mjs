/**
 * Compiles the C++ native messaging helper and tests it over the real
 * length-prefixed stdio protocol. Run with `npm run test:native`.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BINARY = path.join(DIST, 'geode-bridge');

try {
  execFileSync('g++', ['--version'], { stdio: 'ignore' });
} catch {
  console.log('g++ not found - skipping native helper tests');
  process.exit(0);
}

mkdirSync(DIST, { recursive: true });
execFileSync('g++', [
  '-std=c++17',
  '-O2',
  '-Wall',
  '-Wextra',
  '-Werror',
  path.join(ROOT, 'native', 'geode-bridge.cpp'),
  '-o',
  BINARY,
]);

const modsDir = mkdtempSync(path.join(tmpdir(), 'webgdmods-'));
const child = spawn(BINARY, [], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, WEBGD_MODS_DIR: modsDir },
});

class FrameReader {
  constructor(stream) {
    this.buffer = Buffer.alloc(0);
    this.queue = [];
    this.waiting = [];
    stream.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      while (this.buffer.length >= 4) {
        const length = this.buffer.readUInt32LE(0);
        if (this.buffer.length < 4 + length) break;
        const message = JSON.parse(this.buffer.subarray(4, 4 + length).toString('utf8'));
        this.buffer = this.buffer.subarray(4 + length);
        if (this.waiting.length) this.waiting.shift()(message);
        else this.queue.push(message);
      }
    });
  }

  next() {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for helper response')), 5000);
      this.waiting.push((message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });
  }
}

const reader = new FrameReader(child.stdout);

function request(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  child.stdin.write(Buffer.concat([header, body]));
  return reader.next();
}

try {
  // ping reports its identity and target directory
  const ping = await request({ command: 'ping' });
  assert.equal(ping.ok, true);
  assert.equal(ping.helper, 'geode-bridge');
  assert.equal(ping.targetDir, modsDir);

  // install writes the exact bytes and reports where
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const first = await request({ command: 'install', fileName: 'demo.geode', data: bytes.toString('base64') });
  assert.equal(first.ok, true);
  assert.equal(typeof first.opened, 'boolean');
  assert.equal(path.dirname(first.path), modsDir);
  assert.deepEqual(readFileSync(first.path), bytes);

  // a second install of the same name never overwrites the first
  const second = await request({ command: 'install', fileName: 'demo.geode', data: bytes.toString('base64') });
  assert.equal(second.ok, true);
  assert.notEqual(second.path, first.path);
  assert.deepEqual(readFileSync(second.path), bytes);

  // path traversal is stripped
  const traversal = await request({
    command: 'install',
    fileName: '../../evil.geode',
    data: Buffer.from('evil').toString('base64'),
  });
  assert.equal(traversal.ok, true);
  assert.equal(path.dirname(traversal.path), modsDir);
  assert.equal(path.basename(traversal.path), 'evil.geode');

  // non-.geode names get the extension appended
  const renamed = await request({ command: 'install', fileName: 'no-extension', data: 'aGk=' });
  assert.equal(renamed.ok, true);
  assert.match(path.basename(renamed.path), /^no-extension\.geode$/);

  // mods manager: install into a game folder, list, disable, enable, remove
  const gameDir = path.join(modsDir, 'game');
  const inPlace = await request({
    command: 'install',
    fileName: 'installed.geode',
    data: bytes.toString('base64'),
    modsDir: gameDir,
  });
  assert.equal(inPlace.ok, true);
  assert.equal(inPlace.opened, false, 'mods installed in place are not handed to the OS');
  assert.equal(path.dirname(inPlace.path), gameDir);

  const listed = await request({ command: 'list-mods', modsDir: gameDir });
  assert.equal(listed.ok, true);
  assert.equal(listed.dir, gameDir);
  assert.equal(listed.mods.length, 1);
  assert.equal(listed.mods[0].name, 'installed.geode');
  assert.equal(listed.mods[0].disabled, false);

  const disabled = await request({
    command: 'toggle-mod',
    modsDir: gameDir,
    fileName: 'installed.geode',
    disable: 'true',
  });
  assert.equal(disabled.ok, true);
  const listedDisabled = await request({ command: 'list-mods', modsDir: gameDir });
  assert.equal(listedDisabled.mods[0].name, 'installed.geode.disabled');
  assert.equal(listedDisabled.mods[0].disabled, true);

  const enabled = await request({
    command: 'toggle-mod',
    modsDir: gameDir,
    fileName: 'installed.geode.disabled',
    disable: 'false',
  });
  assert.equal(enabled.ok, true);
  const listedEnabled = await request({ command: 'list-mods', modsDir: gameDir });
  assert.equal(listedEnabled.mods[0].name, 'installed.geode');

  const removed = await request({ command: 'remove-mod', modsDir: gameDir, fileName: 'installed.geode' });
  assert.equal(removed.ok, true);
  const listedAfter = await request({ command: 'list-mods', modsDir: gameDir });
  assert.equal(listedAfter.mods.length, 0);

  // the manager never touches files outside the mods folder
  const traversalRemove = await request({
    command: 'remove-mod',
    modsDir: gameDir,
    fileName: '../../../etc/passwd',
  });
  assert.equal(traversalRemove.ok, false);

  // bad input is rejected, not crashed on
  const empty = await request({ command: 'install', fileName: 'x.geode', data: '' });
  assert.equal(empty.ok, false);
  const missing = await request({ command: 'install', fileName: 'x.geode' });
  assert.equal(missing.ok, false);
  const unknown = await request({ command: 'nope' });
  assert.equal(unknown.ok, false);

  console.log('native helper: all tests passed');
} finally {
  child.kill();
  rmSync(modsDir, { recursive: true, force: true });
}
