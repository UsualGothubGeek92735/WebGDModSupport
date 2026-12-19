/**
 * Tests the background bridge end-to-end in Node by stubbing the extension
 * APIs and fetch. Run with `npm test`.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OWNER_REPO = 'UsualGothubGeek92735/WebGDModSupport-Community';

// ---------- chrome / browser stubs ----------

const storage = new Map();
const messageListeners = [];

globalThis.chrome = {
  runtime: {
    lastError: undefined,
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
  },
  storage: {
    local: {
      get(key, callback) {
        callback({ [key]: storage.get(key) });
      },
      set(values, callback) {
        for (const [key, value] of Object.entries(values)) storage.set(key, value);
        callback();
      },
      remove(keys, callback) {
        for (const key of [].concat(keys)) storage.delete(key);
        callback();
      },
    },
  },
};

// ---------- fetch stub ----------

const calls = [];
const RELEASE_FIXTURE = {
  id: 1,
  tag_name: 'mod-test-mod-1700000000000',
  name: 'Test Mod',
  author: { login: 'alice' },
  body: '**Author:** alice\n\nA test mod\n\n<!-- webgdmod:{"name":"Test Mod","author":"alice","version":"1.0.0","description":"A test mod"} -->',
  assets: [
    {
      name: 'test-mod.geode',
      size: 1234,
      download_count: 5,
      browser_download_url: 'https://github.com/downloads/test-mod.geode',
    },
  ],
  published_at: '2026-12-19T10:00:00Z',
  html_url: 'https://github.com/releases/tag/mod-test-mod',
  draft: false,
};

const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });

globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  const method = options.method ?? 'GET';
  calls.push({ url: target, method, headers: options.headers ?? {}, body: options.body });

  if (target === `https://api.github.com/repos/${OWNER_REPO}/releases?per_page=30&page=1`) {
    return json([RELEASE_FIXTURE]);
  }
  if (target === 'https://api.github.com/user') return json({ login: 'alice' });
  if (target === `https://api.github.com/repos/${OWNER_REPO}/releases` && method === 'POST') {
    return json({ id: 42, html_url: 'https://github.com/releases/tag/mod-my-mod-1', assets: [] }, 201);
  }
  if (target.startsWith('https://uploads.github.com/') && method === 'POST') {
    return json({ id: 7, name: 'uploaded.geode' }, 201);
  }
  if (target.endsWith('/releases/42') && method === 'DELETE') {
    return { ok: true, status: 204, json: async () => null };
  }
  throw new Error(`Unexpected fetch: ${method} ${target}`);
};

// ---------- load the background bridge ----------

await import(pathToFileURL(path.join(ROOT, 'extension/background/github-bridge.js')));
assert.equal(messageListeners.length, 1, 'background should register one message listener');

function send(message) {
  return new Promise((resolve) => {
    const keepChannelOpen = messageListeners[0](message, {}, resolve);
    assert.equal(keepChannelOpen, true, 'listener must keep the channel open');
  });
}

// ---------- tests ----------

// Listing maps releases into the shape the UI consumes.
const list = await send({ type: 'community:list', page: 1 });
assert.equal(list.ok, true);
assert.equal(list.releases.length, 1);
assert.deepEqual(
  {
    name: list.releases[0].name,
    author: list.releases[0].author,
    version: list.releases[0].version,
    downloads: list.releases[0].downloads,
  },
  { name: 'Test Mod', author: 'alice', version: '1.0.0', downloads: 5 },
);

// Uploading without a saved token fails with a helpful message.
const noToken = await send({
  type: 'community:upload',
  payload: { name: 'X', fileName: 'x.geode', fileData: 'aGVsbG8=' },
});
assert.equal(noToken.ok, false);
assert.match(noToken.error, /token/i);

// Saving a token validates it against /user and stores it.
const saved = await send({ type: 'community:token:set', token: 'ghp_test' });
assert.equal(saved.ok, true);
assert.equal(saved.login, 'alice');
assert.equal(storage.get('webgdmods.githubToken'), 'ghp_test');

// Uploading creates a release with comment-safe metadata and attaches the file.
calls.length = 0;
const payload = {
  name: 'My Mod',
  author: '',
  version: '1.2.3',
  description: 'Does things --> safely',
  fileName: 'my mod.geode',
  fileData: Buffer.from('hello geode').toString('base64'),
};
const uploaded = await send({ type: 'community:upload', payload });
assert.equal(uploaded.ok, true);
assert.equal(uploaded.releaseUrl, 'https://github.com/releases/tag/mod-my-mod-1');

const releaseCall = calls.find((call) => call.url === `https://api.github.com/repos/${OWNER_REPO}/releases`);
assert.ok(releaseCall, 'release creation call was made');
const releaseBody = JSON.parse(releaseCall.body);
const metaMatch = /<!--\s*webgdmod:\s*(\{[\s\S]*?\})\s*-->/i.exec(releaseBody.body);
assert.ok(metaMatch, 'metadata marker present');
const metadata = JSON.parse(metaMatch[1]);
assert.equal(metadata.name, 'My Mod');
assert.equal(metadata.author, 'alice', 'author defaults to the GitHub login');
assert.equal(metadata.version, '1.2.3');
assert.equal(metadata.description, 'Does things --> safely', 'metadata round-trips comment terminators');

const assetCall = calls.find((call) => call.url.startsWith('https://uploads.github.com/'));
assert.ok(assetCall, 'asset upload call was made');
assert.match(assetCall.url, /releases\/42\/assets\?name=my%20mod\.geode$/);
assert.equal(assetCall.headers.Authorization, 'Bearer ghp_test');
assert.equal(Buffer.from(assetCall.body).toString(), 'hello geode');

// Clearing removes the token again.
const cleared = await send({ type: 'community:token:clear' });
assert.equal(cleared.ok, true);
assert.equal(storage.has('webgdmods.githubToken'), false);

// Unknown messages are rejected, not thrown.
const unknown = await send({ type: 'nope' });
assert.equal(unknown.ok, false);

console.log('background bridge: all tests passed');
