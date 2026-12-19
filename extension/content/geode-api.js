/**
 * Thin client for the public Geode mod index API (https://api.geode-sdk.org).
 *
 * Content scripts cannot use ES modules, so this exposes a frozen namespace on
 * globalThis that the other content scripts read.
 */
(() => {
  'use strict';

  const API_BASE = 'https://api.geode-sdk.org/v1';

  /** Fetch a payload from the API and unwrap its `{ error, payload }` envelope. */
  async function request(path) {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Geode API request failed (HTTP ${response.status})`);
    }
    const body = await response.json();
    if (body.error) throw new Error(body.error);
    return body.payload;
  }

  function formatCount(value) {
    const n = Number(value) || 0;
    if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return String(n);
  }

  function formatDate(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  const PLATFORM_LABELS = {
    win: 'Windows',
    'mac-arm': 'macOS (ARM)',
    'mac-intel': 'macOS (Intel)',
    android64: 'Android 64-bit',
    android32: 'Android 32-bit',
    ios: 'iOS',
  };

  globalThis.GeodeAPI = Object.freeze({
    /**
     * Search the mod index. Resolves to { mods, total } where each mod is the
     * list representation (latest version only).
     */
    async searchMods({ query = '', page = 1, perPage = 24 } = {}) {
      const params = new URLSearchParams({
        page: String(page),
        per_page: String(perPage),
      });
      if (query.trim()) params.set('query', query.trim());
      const payload = await request(`/mods?${params}`);
      return { mods: payload.data ?? [], total: payload.count ?? 0 };
    },

    /** Fetch a single mod by id, including every published version. */
    async getMod(id) {
      return request(`/mods/${encodeURIComponent(id)}`);
    },

    logoUrl(mod, version) {
      const suffix = version ? `?version=${encodeURIComponent(version)}` : '';
      return `${API_BASE}/mods/${encodeURIComponent(mod.id)}/logo${suffix}`;
    },

    downloadUrl(mod, version) {
      if (version?.download_link) return version.download_link;
      return `${API_BASE}/mods/${encodeURIComponent(mod.id)}/versions/${encodeURIComponent(
        version?.version ?? '',
      )}/download`;
    },

    platformLabel: (platform) => PLATFORM_LABELS[platform] ?? platform,
    formatCount,
    formatDate,
  });
})();
