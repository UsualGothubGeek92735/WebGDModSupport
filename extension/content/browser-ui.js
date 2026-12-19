/**
 * The Geode mod browser modal injected into geometrydash.com.
 *
 * Renders everything inside a shadow root so the host page's styles never leak
 * in (or out). Exposed as globalThis.GeodeBrowserUI for main.js.
 */
(() => {
  'use strict';

  const api = globalThis.GeodeAPI;
  const PAGE_SIZE = 24;

  const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  const escapeHtml = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);

  /** Where browser.css lives: extension URL in production, relative path in the preview harness. */
  function stylesheetUrl() {
    const runtime = globalThis.chrome?.runtime ?? globalThis.browser?.runtime;
    if (runtime?.getURL) return runtime.getURL('content/browser.css');
    return 'extension/content/browser.css';
  }

  /**
   * Tiny Markdown-ish renderer for mod descriptions: escapes everything first,
   * then supports code spans, bold, italics, links and paragraphs.
   */
  function renderAbout(text) {
    let html = escapeHtml(text || 'No description provided.');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    html = html.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );
    html = html.replace(
      /(^|[\s(])(https?:\/\/[^\s<)]+)/g,
      '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>',
    );
    return html
      .split(/\n{2,}/)
      .map((paragraph) => `<p>${paragraph.replace(/\n/g, '<br>')}</p>`)
      .join('');
  }

  function logoMarkup(mod, version, size) {
    const url = api.logoUrl(mod, version);
    const initial = escapeHtml((mod.id || '?')[0].toUpperCase());
    return `
      <div class="gmb-logo gmb-logo-${size}">
        <span class="gmb-logo-fallback" aria-hidden="true">${initial}</span>
        <img src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">
      </div>`;
  }

  function tagChips(tags) {
    if (!tags?.length) return '';
    return `<div class="gmb-tags">${tags
      .map((tag) => `<span class="gmb-tag">${escapeHtml(tag)}</span>`)
      .join('')}</div>`;
  }

  class GeodeBrowser {
    constructor() {
      this.query = '';
      this.page = 1;
      this.mods = [];
      this.total = 0;
      this.loading = false;
      this.listSeq = 0;
      this.detailSeq = 0;
      this.view = 'list';
      this.activeMod = null;
      this.debounceTimer = null;
      this.elements = {};
    }

    mount() {
      if (this.host) return;

      this.host = document.createElement('div');
      this.host.id = 'geode-mod-browser-host';
      this.host.style.all = 'initial';
      document.documentElement.append(this.host);
      this.shadow = this.host.attachShadow({ mode: 'open' });
      this.applyStyles();
      this.shadow.innerHTML = this.template();

      const $ = (selector) => this.shadow.querySelector(selector);
      this.elements = {
        fab: $('.gmb-fab'),
        root: $('.gmb-root'),
        panel: $('.gmb-panel'),
        search: $('.gmb-search-input'),
        total: $('.gmb-total'),
        grid: $('.gmb-grid'),
        listStatus: $('.gmb-list-status'),
        loadMore: $('.gmb-load-more'),
        listView: $('.gmb-list-view'),
        detailView: $('.gmb-detail-view'),
        body: $('.gmb-body'),
      };

      this.bindEvents();
      this.loadMods({ reset: true });
    }

    applyStyles() {
      const url = stylesheetUrl();
      fetch(url)
        .then((response) => {
          if (!response.ok) throw new Error('stylesheet fetch failed');
          return response.text();
        })
        .then((css) => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(css);
          this.shadow.adoptedStyleSheets = [...this.shadow.adoptedStyleSheets, sheet];
        })
        .catch(() => {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = url;
          this.shadow.append(link);
        });
    }

    template() {
      return `
        <button class="gmb-fab" type="button" aria-haspopup="dialog" aria-expanded="false">
          <span class="gmb-fab-diamond" aria-hidden="true"></span>
          <span>Geode Mods</span>
        </button>
        <div class="gmb-root" hidden>
          <div class="gmb-backdrop" data-action="close"></div>
          <section class="gmb-panel" role="dialog" aria-modal="true" aria-label="Geode mod browser">
            <header class="gmb-header">
              <div class="gmb-brand">
                <span class="gmb-brand-diamond" aria-hidden="true"></span>
                <div>
                  <h1>Geode Mods</h1>
                  <p>Browse &amp; download mods for Geometry Dash</p>
                </div>
              </div>
              <button class="gmb-close" type="button" data-action="close" aria-label="Close">×</button>
            </header>
            <div class="gmb-searchbar">
              <span class="gmb-search-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
                  <circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>
                </svg>
              </span>
              <input class="gmb-search-input" type="search" placeholder="Search mods…" autocomplete="off" spellcheck="false">
              <span class="gmb-total"></span>
            </div>
            <div class="gmb-body">
              <div class="gmb-list-view">
                <div class="gmb-grid"></div>
                <div class="gmb-list-status"></div>
                <button class="gmb-load-more gmb-btn gmb-btn-ghost" type="button" hidden>Load more</button>
              </div>
              <div class="gmb-detail-view" hidden></div>
            </div>
            <footer class="gmb-footer">
              Unofficial mod browser · data from api.geode-sdk.org · made for geometrydash.com
            </footer>
          </section>
        </div>`;
    }

    bindEvents() {
      this.elements.fab.addEventListener('click', () => this.toggle());

      this.shadow.addEventListener('click', (event) => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'close') return this.close();
        if (action === 'back') return this.showList();
        if (action === 'retry') return this.loadMods({ reset: true });
        const card = event.target.closest('[data-mod-id]');
        if (card) this.openDetail(card.dataset.modId);
      });

      this.elements.loadMore.addEventListener('click', () => {
        this.page += 1;
        this.loadMods();
      });

      this.shadow.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const card = event.target.closest('[data-mod-id]');
        if (!card) return;
        event.preventDefault();
        this.openDetail(card.dataset.modId);
      });

      this.elements.search.addEventListener('input', () => {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.query = this.elements.search.value;
          if (this.view === 'detail') this.showList();
          this.loadMods({ reset: true });
        }, 300);
      });

      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !this.elements.root.hidden) {
          // Let the browser clear a non-empty search field first.
          if (event.composedPath()[0] === this.elements.search && this.elements.search.value) return;
          event.stopPropagation();
          if (this.view === 'detail') this.showList();
          else this.close();
        }
      });

      // Images that fail to load fall back to the mod's initial letter.
      this.shadow.addEventListener(
        'error',
        (event) => {
          if (event.target.tagName === 'IMG') event.target.closest('.gmb-logo')?.classList.add('is-fallback');
        },
        true,
      );
    }

    toggle() {
      if (this.elements.root.hidden) this.open();
      else this.close();
    }

    open() {
      this.elements.root.hidden = false;
      this.elements.fab.setAttribute('aria-expanded', 'true');
      // Shadow-root CSS cannot reach the host document, so lock scroll inline.
      this.previousOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      this.elements.search.focus();
      if (!this.mods.length && !this.loading) this.loadMods({ reset: true });
    }

    close() {
      this.elements.root.hidden = true;
      this.elements.fab.setAttribute('aria-expanded', 'false');
      document.documentElement.style.overflow = this.previousOverflow ?? '';
      this.elements.fab.focus();
      if (this.view === 'detail') this.showList();
    }

    async loadMods({ reset = false } = {}) {
      // A reset (new search) always wins over an in-flight request; a plain
      // "load more" is ignored while one is already running.
      if (!reset && this.loading) return;
      if (reset) {
        this.page = 1;
        this.mods = [];
        this.elements.grid.innerHTML = '';
      }

      this.loading = true;
      const seq = ++this.listSeq;
      this.elements.loadMore.hidden = true;
      this.elements.listStatus.innerHTML = '<span class="gmb-spinner"></span>';

      try {
        const { mods, total } = await api.searchMods({
          query: this.query,
          page: this.page,
          perPage: PAGE_SIZE,
        });
        if (seq !== this.listSeq) return;

        this.mods.push(...mods);
        this.total = total;
        this.elements.total.textContent = `${api.formatCount(total)} mods`;
        this.elements.grid.insertAdjacentHTML('beforeend', mods.map((mod) => this.cardMarkup(mod)).join(''));

        if (!this.mods.length) {
          this.elements.listStatus.innerHTML = `
            <div class="gmb-empty">
              <span class="gmb-empty-diamond" aria-hidden="true"></span>
              <p>${this.query ? `No mods match “${escapeHtml(this.query)}”.` : 'No mods found.'}</p>
            </div>`;
        } else {
          this.elements.listStatus.innerHTML = '';
        }
        this.elements.loadMore.hidden = this.mods.length >= total;
      } catch (error) {
        if (seq !== this.listSeq) return;
        this.elements.listStatus.innerHTML = `
          <div class="gmb-error">
            <p>Could not load mods: ${escapeHtml(error.message)}</p>
            <button class="gmb-btn gmb-btn-ghost" type="button" data-action="retry">Try again</button>
          </div>`;
      } finally {
        if (seq === this.listSeq) this.loading = false;
      }
    }

    cardMarkup(mod) {
      const latest = mod.versions?.[0];
      const developers = (mod.developers ?? []).map((dev) => dev.display_name).join(', ');
      return `
        <article class="gmb-card" data-mod-id="${escapeHtml(mod.id)}" tabindex="0" role="button">
          ${logoMarkup(mod, latest?.version, 'sm')}
          <div class="gmb-card-main">
            <h3>${escapeHtml(latest?.name || mod.id)}${mod.featured ? '<span class="gmb-featured" title="Featured">★</span>' : ''}</h3>
            <p class="gmb-card-dev">by ${escapeHtml(developers || 'unknown')}</p>
            <p class="gmb-card-desc">${escapeHtml(latest?.description || '')}</p>
            <div class="gmb-card-meta">
              <span>↓ ${api.formatCount(mod.download_count)}</span>
              ${latest ? `<span>v${escapeHtml(latest.version)}</span>` : ''}
              ${tagChips(mod.tags)}
            </div>
          </div>
        </article>`;
    }

    async openDetail(modId) {
      if (this.view !== 'detail') this.listScrollTop = this.elements.body.scrollTop;
      this.view = 'detail';
      this.elements.listView.hidden = true;
      this.elements.detailView.hidden = false;
      this.elements.body.scrollTop = 0;
      this.elements.detailView.innerHTML = '<div class="gmb-detail-loading"><span class="gmb-spinner"></span></div>';

      const seq = ++this.detailSeq;
      try {
        const mod = await api.getMod(modId);
        if (seq !== this.detailSeq) return;
        this.activeMod = mod;
        this.elements.detailView.innerHTML = this.detailMarkup(mod);
        this.elements.detailView.querySelector('.gmb-back')?.focus();
      } catch (error) {
        if (seq !== this.detailSeq) return;
        this.elements.detailView.innerHTML = `
          <div class="gmb-error">
            <p>Could not load “${escapeHtml(modId)}”: ${escapeHtml(error.message)}</p>
            <button class="gmb-btn gmb-btn-ghost" type="button" data-action="back">Back</button>
          </div>`;
      }
    }

    showList() {
      this.view = 'list';
      this.activeMod = null;
      this.elements.detailView.hidden = true;
      this.elements.listView.hidden = false;
      this.elements.body.scrollTop = this.listScrollTop ?? 0;
    }

    detailMarkup(mod) {
      const latest = mod.versions?.[0];
      const developers = (mod.developers ?? []).map((dev) => dev.display_name).join(', ');
      const links = mod.links ?? {};
      const linkButtons = [
        ['Source code', links.source],
        ['Website', links.homepage],
        ['Community', links.community],
      ]
        .filter(([, url]) => url)
        .map(
          ([label, url]) =>
            `<a class="gmb-btn gmb-btn-ghost" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`,
        )
        .join('');

      const platforms = latest
        ? Object.keys(latest.gd ?? {})
            .map(
              (platform) =>
                `<span class="gmb-platform" title="Geometry Dash ${escapeHtml(latest.gd[platform])}">${escapeHtml(
                  api.platformLabel(platform),
                )}</span>`,
            )
            .join('')
        : '';

      const versionRows = (mod.versions ?? [])
        .map(
          (version) => `
            <div class="gmb-version-row">
              <div>
                <strong>v${escapeHtml(version.version)}</strong>
                <span class="gmb-version-meta">${api.formatDate(version.created_at)} · ↓ ${api.formatCount(
                  version.download_count,
                )} · Geode ${escapeHtml(version.geode)}+</span>
              </div>
              <a class="gmb-version-download" href="${escapeHtml(api.downloadUrl(mod, version))}" target="_blank" rel="noopener noreferrer">Download</a>
            </div>`,
        )
        .join('');

      return `
        <button class="gmb-back" type="button" data-action="back">← Back to results</button>
        <div class="gmb-detail-head">
          ${logoMarkup(mod, latest?.version, 'lg')}
          <div class="gmb-detail-title">
            <h2>${escapeHtml(latest?.name || mod.id)}${mod.featured ? '<span class="gmb-featured" title="Featured">★</span>' : ''}</h2>
            <p class="gmb-detail-id">${escapeHtml(mod.id)} · by ${escapeHtml(developers || 'unknown')}</p>
            <p class="gmb-detail-stats">↓ ${api.formatCount(mod.download_count)} downloads · Updated ${api.formatDate(
              mod.updated_at,
            )}</p>
            ${tagChips(mod.tags)}
          </div>
        </div>

        ${
          latest
            ? `<div class="gmb-download-box">
                <div>
                  <h3>Latest version: v${escapeHtml(latest.version)}</h3>
                  <p>Needs Geode ${escapeHtml(latest.geode)}+ · released ${api.formatDate(latest.created_at)}
                  ${latest.requires_patching ? ' · <span class="gmb-warn">requires patching</span>' : ''}</p>
                  <div class="gmb-platforms">${platforms}</div>
                </div>
                <a class="gmb-btn gmb-download" href="${escapeHtml(api.downloadUrl(mod, latest))}" target="_blank" rel="noopener noreferrer">↓ Download .geode</a>
              </div>`
            : ''
        }

        <p class="gmb-install-hint">Install: open the downloaded <code>.geode</code> file with Geode, or use “Install from file” in the in-game Geode menu.</p>

        <section class="gmb-section">
          <h3>About</h3>
          <div class="gmb-about">${renderAbout(mod.about)}</div>
        </section>

        ${linkButtons ? `<section class="gmb-section"><h3>Links</h3><div class="gmb-links">${linkButtons}</div></section>` : ''}

        ${
          versionRows
            ? `<section class="gmb-section">
                <details class="gmb-versions">
                  <summary>All versions (${mod.versions.length})</summary>
                  ${versionRows}
                </details>
              </section>`
            : ''
        }`;
    }
  }

  globalThis.GeodeBrowserUI = GeodeBrowser;
})();
