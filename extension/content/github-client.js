/**
 * Content-script client for the background bridge (background/bridge.js).
 *
 * In the installed extension everything goes through runtime messaging. In the
 * preview harness there is no extension runtime, so public reads fall back to
 * direct fetches (api.github.com allows CORS) and writes are unavailable.
 */
(() => {
  'use strict';

  const runtime = globalThis.chrome?.runtime ?? globalThis.browser?.runtime;
  const canMessage = Boolean(runtime?.id && runtime?.sendMessage);

  // Kept in sync with the constants in background/bridge.js.
  const PREVIEW_OWNER = 'UsualGothubGeek92735';
  const PREVIEW_REPO = 'WebGDModSupport-Community';
  const META_PATTERN = /<!--\s*webgdmod:\s*(\{[\s\S]*?\})\s*-->/i;

  function send(message) {
    return new Promise((resolve, reject) => {
      try {
        runtime.sendMessage(message, (response) => {
          const error = runtime.lastError;
          if (error) reject(friendlyError(error.message));
          else resolve(response);
        });
      } catch (error) {
        reject(friendlyError(error?.message ?? error));
      }
    });
  }

  /** Extension reloads leave this page with a dead runtime - only a page reload fixes that. */
  function friendlyError(error) {
    const message = String(error?.message ?? error ?? 'Unknown error');
    if (/context invalidated|receiving end does not exist|message port closed/i.test(message)) {
      return new Error('The extension was updated or reloaded. Reload this page and try again.');
    }
    return new Error(message);
  }

  async function previewList(page) {
    const response = await fetch(
      `https://api.github.com/repos/${PREVIEW_OWNER}/${PREVIEW_REPO}/releases?per_page=30&page=${page}`,
    );
    if (!response.ok) throw new Error(`GitHub API error ${response.status}`);
    const releases = await response.json();
    return releases
      .filter((release) => !release.draft)
      .map((release) => {
        const asset =
          (release.assets ?? []).find((candidate) => candidate.name.toLowerCase().endsWith('.geode')) ??
          release.assets?.[0];
        let metadata = {};
        try {
          metadata = JSON.parse(META_PATTERN.exec(release.body ?? '')?.[1] ?? '{}');
        } catch {
          metadata = {};
        }
        return {
          id: release.id,
          name: release.name || release.tag_name,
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
      });
  }

  globalThis.GitHubClient = {
    async listCommunityMods(page = 1) {
      if (!canMessage) return previewList(page);
      const response = await send({ type: 'community:list', page });
      if (!response?.ok) throw new Error(response?.error || 'Could not load community uploads.');
      return response.releases;
    },

    async getTokenStatus() {
      if (!canMessage) return { hasToken: false, login: null };
      const response = await send({ type: 'community:token:status' });
      if (!response?.ok) throw new Error(response?.error || 'Could not read token status.');
      return response;
    },

    async saveToken(token) {
      if (!canMessage) throw new Error('Saving a token requires the installed extension.');
      const response = await send({ type: 'community:token:set', token });
      if (!response?.ok) throw new Error(response?.error || 'Could not save token.');
      return response;
    },

    async clearToken() {
      if (!canMessage) return;
      const response = await send({ type: 'community:token:clear' });
      if (!response?.ok) throw new Error(response?.error || 'Could not clear token.');
    },

    async uploadMod(payload) {
      if (!canMessage) throw new Error('Uploads only work when the extension is installed.');
      const response = await send({ type: 'community:upload', payload });
      if (!response?.ok) throw new Error(response?.error || 'Upload failed.');
      return response;
    },
  };
})();
