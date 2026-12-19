/**
 * Background bridge.
 *
 * GitHub API calls happen here instead of in the content script so the
 * extension's host permissions apply, and the user's GitHub token lives in
 * extension storage instead of the page context.
 *
 * It also talks to the optional C++ native messaging helper
 * (native/geode-bridge.cpp), which saves downloaded mods to disk and hands
 * them to Geode through the OS file association.
 *
 * Every message resolves to { ok: true, ... } or { ok: false, error }.
 */
(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const OWNER = 'UsualGothubGeek92735';
  const REPO = 'WebGDModSupport-Community';
  const TOKEN_KEY = 'webgdmods.githubToken';
  const LOGIN_KEY = 'webgdmods.githubLogin';
  const MODS_DIR_KEY = 'webgdmods.gameModsDir';
  const WEBMODS_KEY = 'webgdmods.webMods';
  const MAX_WEBMOD_BYTES = 200 * 1024;
  const MAX_WEBMODS = 50;
  const NATIVE_HOST = 'com.webgdmodsupport.helper';
  const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
  const PAGE_SIZE = 30;

  // ---------- storage (promise- or callback-based depending on the browser) ----------

  function storageCall(method, arg) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      try {
        const result = api.storage.local[method](arg, (value) => {
          const error = api.runtime.lastError;
          if (error) fail(new Error(error.message));
          else done(value);
        });
        // browser.storage returns a promise and ignores the callback.
        if (result && typeof result.then === 'function') result.then(done, fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  const storageGet = (key) => storageCall('get', key).then((items) => items?.[key]);
  const storageSet = (values) => storageCall('set', values);
  const storageRemove = (keys) => storageCall('remove', keys);

  // ---------- native messaging (optional C++ helper) ----------

  function sendNative(message) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      try {
        const result = api.runtime.sendNativeMessage(NATIVE_HOST, message, (response) => {
          const error = api.runtime.lastError;
          if (error) fail(new Error(error.message));
          else done(response);
        });
        // Firefox returns a promise instead of using the callback.
        if (result && typeof result.then === 'function') result.then(done, fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  // ---------- GitHub API ----------

  async function github(pathOrUrl, { method = 'GET', token, body, headers = {} } = {}) {
    const url = pathOrUrl.startsWith('https://') ? pathOrUrl : `https://api.github.com${pathOrUrl}`;
    const response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body,
    });
    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.json())?.message ?? '';
      } catch {
        // Not every error response is JSON.
      }
      throw new Error(`GitHub API error ${response.status}${detail ? `: ${detail}` : ''}`);
    }
    return response.status === 204 ? null : response.json();
  }

  // ---------- release metadata ----------
  // Metadata is stored in a hidden HTML comment inside the release body, so the
  // release page still reads nicely for humans.

  const META_PATTERN = /<!--\s*webgdmod:\s*(\{[\s\S]*?\})\s*-->/i;

  function serializeMetadata(metadata) {
    // `-->` would terminate the HTML comment early; \u003e parses back to `>`.
    const json = JSON.stringify(metadata).replace(/-->/g, '--\\u003e');
    return `<!-- webgdmod:${json} -->`;
  }

  function parseMetadata(body) {
    const match = META_PATTERN.exec(body ?? '');
    if (!match) return {};
    try {
      return JSON.parse(match[1]);
    } catch {
      return {};
    }
  }

  function buildModBody(metadata) {
    return [
      `**Author:** ${metadata.author}`,
      ...(metadata.version ? [`**Version:** ${metadata.version}`] : []),
      '',
      metadata.description || '_No description provided._',
      '',
      serializeMetadata(metadata),
    ].join('\n');
  }

  function mapRelease(release) {
    const metadata = parseMetadata(release.body);
    const asset =
      (release.assets ?? []).find((candidate) => candidate.name.toLowerCase().endsWith('.geode')) ??
      release.assets?.[0];
    return {
      id: release.id,
      name: release.name || metadata.name || release.tag_name,
      author: metadata.author || release.author?.login || 'unknown',
      version: metadata.version || '',
      description: metadata.description || '',
      publishedAt: release.published_at || release.created_at,
      htmlUrl: release.html_url,
      fileName: asset?.name ?? '',
      size: asset?.size ?? 0,
      downloads: asset?.download_count ?? 0,
      downloadUrl: asset?.browser_download_url ?? '',
    };
  }

  // ---------- handlers ----------

  async function handleList({ page = 1 }) {
    const releases = await github(`/repos/${OWNER}/${REPO}/releases?per_page=${PAGE_SIZE}&page=${page}`);
    return { ok: true, releases: releases.filter((release) => !release.draft).map(mapRelease) };
  }

  async function handleUpload(payload) {
    const token = await storageGet(TOKEN_KEY);
    if (!token) throw new Error('No GitHub token saved yet.');

    const { name, author, version, description, fileName, fileData } = payload ?? {};
    const modName = String(name ?? '').trim();
    if (!modName) throw new Error('A mod name is required.');
    if (!String(fileName ?? '').toLowerCase().endsWith('.geode')) {
      throw new Error('Only .geode files can be uploaded.');
    }
    if (!fileData) throw new Error('No file data received.');

    const binary = atob(fileData);
    if (binary.length > MAX_UPLOAD_BYTES) {
      throw new Error(`File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).`);
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

    const login = (await github('/user', { token })).login;
    const metadata = {
      name: modName,
      author: String(author ?? '').trim() || login,
      version: String(version ?? '').trim(),
      description: String(description ?? '').trim(),
    };
    const slug =
      metadata.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'mod';
    const tag = `mod-${slug}-${Date.now()}`;

    const release = await github(`/repos/${OWNER}/${REPO}/releases`, {
      method: 'POST',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, name: metadata.name, body: buildModBody(metadata) }),
    });

    const assetName = String(fileName).replace(/[^\w.\- ]+/g, '_');
    try {
      await github(
        `https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`,
        {
          method: 'POST',
          token,
          headers: { 'Content-Type': 'application/octet-stream' },
          body: bytes,
        },
      );
    } catch (error) {
      // Don't leave an empty release behind if the asset upload failed.
      await github(`/repos/${OWNER}/${REPO}/releases/${release.id}`, { method: 'DELETE', token }).catch(() => {});
      throw error;
    }

    return { ok: true, releaseUrl: release.html_url };
  }

  async function handleTokenStatus() {
    const [token, login] = await Promise.all([storageGet(TOKEN_KEY), storageGet(LOGIN_KEY)]);
    return { ok: true, hasToken: Boolean(token), login: login ?? null };
  }

  async function handleTokenSet({ token }) {
    const trimmed = String(token ?? '').trim();
    if (!trimmed) throw new Error('Token is empty.');
    const user = await github('/user', { token: trimmed });
    await storageSet({ [TOKEN_KEY]: trimmed, [LOGIN_KEY]: user.login });
    return { ok: true, login: user.login };
  }

  async function handleTokenClear() {
    await storageRemove([TOKEN_KEY, LOGIN_KEY]);
    return { ok: true };
  }

  async function handleNativeStatus() {
    try {
      const response = await sendNative({ command: 'ping' });
      if (!response?.ok) throw new Error(response?.error || 'The helper did not respond.');
      return {
        ok: true,
        available: true,
        helper: response.helper ?? 'geode-bridge',
        version: response.version ?? '',
        targetDir: response.targetDir ?? '',
      };
    } catch (error) {
      return { ok: true, available: false, error: error.message };
    }
  }

  async function handleNativeInstall({ fileName, downloadUrl, fileData } = {}) {
    let data = fileData;
    if (!data) {
      if (!downloadUrl) throw new Error('No mod file to install.');
      const response = await fetch(downloadUrl);
      if (!response.ok) throw new Error(`Could not download the mod (HTTP ${response.status}).`);
      data = arrayBufferToBase64(await response.arrayBuffer());
    }
    const modsDir = (await storageGet(MODS_DIR_KEY)) ?? '';
    const result = await sendNative({
      command: 'install',
      fileName: fileName || 'mod.geode',
      data,
      modsDir,
    });
    if (!result?.ok) throw new Error(result?.error || 'The native helper could not install the mod.');
    return { ok: true, path: result.path ?? '', opened: Boolean(result.opened) };
  }

  async function handleNativeListMods() {
    const modsDir = (await storageGet(MODS_DIR_KEY)) ?? '';
    const response = await sendNative({ command: 'list-mods', modsDir });
    if (!response?.ok) throw new Error(response?.error || 'The native helper could not list mods.');
    return { ok: true, dir: response.dir ?? '', mods: response.mods ?? [] };
  }

  async function handleNativeToggleMod({ fileName, disable } = {}) {
    if (!fileName) throw new Error('No mod file specified.');
    const modsDir = (await storageGet(MODS_DIR_KEY)) ?? '';
    const response = await sendNative({
      command: 'toggle-mod',
      modsDir,
      fileName,
      disable: disable ? 'true' : 'false',
    });
    if (!response?.ok) throw new Error(response?.error || 'The native helper could not update the mod.');
    return { ok: true };
  }

  async function handleNativeRemoveMod({ fileName } = {}) {
    if (!fileName) throw new Error('No mod file specified.');
    const modsDir = (await storageGet(MODS_DIR_KEY)) ?? '';
    const response = await sendNative({ command: 'remove-mod', modsDir, fileName });
    if (!response?.ok) throw new Error(response?.error || 'The native helper could not remove the mod.');
    return { ok: true };
  }

  async function handleModsDirGet() {
    return { ok: true, modsDir: (await storageGet(MODS_DIR_KEY)) ?? '' };
  }

  async function handleModsDirSet({ modsDir } = {}) {
    await storageSet({ [MODS_DIR_KEY]: String(modsDir ?? '').trim() });
    return { ok: true };
  }

  // ---------- web mods ----------

  const INJECTION_POSITIONS = ['beforeend', 'afterbegin', 'before', 'after'];

  /** Validates and normalizes a user-supplied web mod before storing it. */
  function normalizeWebMod(input) {
    const mod = input ?? {};
    const name = String(mod.name ?? '').trim().slice(0, 80);
    if (!name) throw new Error('A web mod needs a name.');

    const css = typeof mod.css === 'string' ? mod.css : '';
    const html = (Array.isArray(mod.html) ? mod.html : [])
      .filter((injection) => injection && typeof injection.selector === 'string' && typeof injection.content === 'string')
      .slice(0, 20)
      .map((injection) => ({
        selector: injection.selector.slice(0, 200),
        position: INJECTION_POSITIONS.includes(injection.position) ? injection.position : 'beforeend',
        content: injection.content,
      }));

    if (!css.trim() && html.length === 0) {
      throw new Error('A web mod needs CSS or at least one HTML injection.');
    }
    const htmlSize = html.reduce((total, injection) => total + injection.content.length, 0);
    if (css.length > MAX_WEBMOD_BYTES || htmlSize > MAX_WEBMOD_BYTES) {
      throw new Error(`The web mod is too large (max ${MAX_WEBMOD_BYTES / 1024} KB of CSS and HTML).`);
    }

    return {
      id: String(mod.id ?? '').trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80) || `webmod-${Date.now()}`,
      name,
      version: String(mod.version ?? '1.0.0').slice(0, 20),
      author: String(mod.author ?? 'unknown').slice(0, 80),
      description: String(mod.description ?? '').slice(0, 500),
      css,
      html,
      enabled: mod.enabled !== false,
      createdAt: mod.createdAt ?? new Date().toISOString(),
    };
  }

  async function handleWebModsList() {
    return { ok: true, mods: (await storageGet(WEBMODS_KEY)) ?? [] };
  }

  async function handleWebModsInstall({ mod } = {}) {
    const normalized = normalizeWebMod(mod);
    const mods = (await storageGet(WEBMODS_KEY)) ?? [];
    const next = [normalized, ...mods.filter((candidate) => candidate.id !== normalized.id)].slice(0, MAX_WEBMODS);
    await storageSet({ [WEBMODS_KEY]: next });
    return { ok: true, mod: normalized };
  }

  async function handleWebModsToggle({ id, enabled } = {}) {
    const mods = (await storageGet(WEBMODS_KEY)) ?? [];
    const next = mods.map((mod) => (mod.id === id ? { ...mod, enabled: Boolean(enabled) } : mod));
    await storageSet({ [WEBMODS_KEY]: next });
    return { ok: true };
  }

  async function handleWebModsRemove({ id } = {}) {
    const mods = (await storageGet(WEBMODS_KEY)) ?? [];
    await storageSet({ [WEBMODS_KEY]: mods.filter((mod) => mod.id !== id) });
    return { ok: true };
  }

  async function handleMessage(message) {
    switch (message?.type) {
      case 'community:list':
        return handleList(message);
      case 'community:upload':
        return handleUpload(message.payload);
      case 'community:token:status':
        return handleTokenStatus();
      case 'community:token:set':
        return handleTokenSet(message);
      case 'community:token:clear':
        return handleTokenClear();
      case 'native:status':
        return handleNativeStatus();
      case 'native:install':
        return handleNativeInstall(message.payload);
      case 'native:mods:list':
        return handleNativeListMods();
      case 'native:mods:toggle':
        return handleNativeToggleMod(message.payload);
      case 'native:mods:remove':
        return handleNativeRemoveMod(message.payload);
      case 'settings:mods-dir:get':
        return handleModsDirGet();
      case 'settings:mods-dir:set':
        return handleModsDirSet(message.payload);
      case 'webmods:list':
        return handleWebModsList();
      case 'webmods:install':
        return handleWebModsInstall(message.payload);
      case 'webmods:toggle':
        return handleWebModsToggle(message.payload);
      case 'webmods:remove':
        return handleWebModsRemove(message.payload);
      default:
        return { ok: false, error: `Unknown message: ${message?.type}` };
    }
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message).then(sendResponse, (error) =>
      sendResponse({ ok: false, error: error.message }),
    );
    return true; // keep the channel open for the async response
  });
})();
