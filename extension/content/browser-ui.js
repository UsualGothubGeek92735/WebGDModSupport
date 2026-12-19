/**
 * The Geode mod browser modal injected into geometrydash.com.
 *
 * Three sources of mods:
 *   - the official Geode index (all community-made mods, via geode-api.js)
 *   - community uploads (GitHub releases, via github-client.js)
 *   - your own uploads to the community repo (requires a saved GitHub token)
 *
 * Renders everything inside a shadow root so the host page's styles never leak
 * in (or out). Exposed as globalThis.GeodeBrowserUI for main.js.
 */
(() => {
  'use strict';

  const api = globalThis.GeodeAPI;
  const github = globalThis.GitHubClient;
  const native = globalThis.NativeClient;
  const webMods = globalThis.WebModsClient;
  const menus = globalThis.ModMenus ?? [];
  const levels = globalThis.GDLevels ?? [];
  const PAGE_SIZE = 24;
  const COMMUNITY_PAGE_SIZE = 30;
  const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;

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

  /** Read a File as base64 (without the data: URL prefix). */
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
      reader.readAsDataURL(file);
    });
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
      // Index tab
      this.query = '';
      this.page = 1;
      this.mods = [];
      this.total = 0;
      this.loading = false;
      this.listSeq = 0;
      this.listScrollTop = 0;

      // Community tab
      this.communityMods = [];
      this.communityPage = 1;
      this.communityHasMore = true;
      this.communityLoading = false;
      this.communitySeq = 0;
      this.communityLoaded = false;
      this.communityScrollTop = 0;

      // Mod menus tab (static curated data)
      this.menusScrollTop = 0;

      // Levels tab (static main level directory)
      this.levelsScrollTop = 0;

      // My Mods tab (local mods manager)
      this.myModsScrollTop = 0;

      // Shared view state: 'index' | 'community' | 'menus' | 'levels' | 'mymods' | 'detail' | 'upload'
      this.view = 'index';
      this.detailOrigin = 'index';
      this.detailSeq = 0;
      this.activeMod = null;
      this.tokenStatus = null;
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
        body: $('.gmb-body'),
        searchbar: $('.gmb-searchbar'),
        search: $('.gmb-search-input'),
        total: $('.gmb-total'),
        tabIndex: $('[data-action="tab-index"]'),
        tabCommunity: $('[data-action="tab-community"]'),
        tabMenus: $('[data-action="tab-menus"]'),
        tabLevels: $('[data-action="tab-levels"]'),
        tabMyMods: $('[data-action="tab-mymods"]'),
        indexView: $('.gmb-index-view'),
        grid: $('.gmb-index-grid'),
        listStatus: $('.gmb-index-status'),
        loadMore: $('.gmb-load-more'),
        communityView: $('.gmb-community-view'),
        communityGrid: $('.gmb-community-grid'),
        communityStatus: $('.gmb-community-status'),
        communityMore: $('.gmb-community-more'),
        menusView: $('.gmb-menus-view'),
        menusGrid: $('.gmb-menus-grid'),
        levelsView: $('.gmb-levels-view'),
        levelsGrid: $('.gmb-levels-grid'),
        myModsView: $('.gmb-mymods-view'),
        myModsStatus: $('.gmb-mymods-status'),
        myModsList: $('.gmb-mymods-list'),
        modsDirInput: $('.gmb-modsdir-input'),
        webModsStatus: $('.gmb-webmods-status'),
        webModsList: $('.gmb-webmods-list'),
        webModsFile: $('.gmb-webmod-file'),
        detailView: $('.gmb-detail-view'),
        uploadView: $('.gmb-upload-view'),
        tokenStatus: $('.gmb-token-status'),
        tokenInput: $('.gmb-token-input'),
        tokenSave: $('[data-action="save-token"]'),
        tokenClear: $('[data-action="clear-token"]'),
        uploadForm: $('.gmb-upload-form'),
        uploadStatus: $('.gmb-upload-status'),
        uploadSubmit: $('.gmb-upload-submit'),
      };

      this.bindEvents();
      this.elements.menusGrid.innerHTML = menus.map((menu) => this.menuCardMarkup(menu)).join('');
      this.elements.levelsGrid.innerHTML = levels.map((level) => this.levelCardMarkup(level)).join('');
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
                  <p>Community-made mods for Geometry Dash</p>
                </div>
              </div>
              <button class="gmb-close" type="button" data-action="close" aria-label="Close">×</button>
            </header>

            <div class="gmb-toolbar">
              <div class="gmb-searchbar">
                <span class="gmb-search-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
                    <circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>
                  </svg>
                </span>
                <input class="gmb-search-input" type="search" placeholder="Search the Geode index…" autocomplete="off" spellcheck="false">
                <span class="gmb-total"></span>
              </div>
              <div class="gmb-tabs" role="tablist" aria-label="Mod source">
                <button class="gmb-tab is-active" type="button" role="tab" aria-selected="true" data-action="tab-index">Geode Index</button>
                <button class="gmb-tab" type="button" role="tab" aria-selected="false" data-action="tab-community">Community Uploads</button>
                <button class="gmb-tab" type="button" role="tab" aria-selected="false" data-action="tab-menus">Mod Menus</button>
                <button class="gmb-tab" type="button" role="tab" aria-selected="false" data-action="tab-levels">Levels</button>
                <button class="gmb-tab" type="button" role="tab" aria-selected="false" data-action="tab-mymods">My Mods</button>
              </div>
            </div>

            <div class="gmb-body">
              <div class="gmb-index-view">
                <div class="gmb-grid gmb-index-grid"></div>
                <div class="gmb-index-status gmb-list-status"></div>
                <button class="gmb-load-more gmb-btn gmb-btn-ghost" type="button" hidden>Load more</button>
              </div>

              <div class="gmb-community-view" hidden>
                <div class="gmb-community-toolbar">
                  <div>
                    <h2>Community Uploads</h2>
                    <p>Mods published by players through this extension.</p>
                  </div>
                  <button class="gmb-btn" type="button" data-action="open-upload">⬆ Upload a mod</button>
                </div>
                <div class="gmb-community-grid gmb-grid"></div>
                <div class="gmb-community-status gmb-list-status"></div>
                <button class="gmb-community-more gmb-btn gmb-btn-ghost gmb-load-more" type="button" hidden>Load more</button>
              </div>

              <div class="gmb-detail-view" hidden></div>

              <div class="gmb-menus-view" hidden>
                <div class="gmb-community-toolbar">
                  <div>
                    <h2>Mod Menus</h2>
                    <p>Popular mod menus and tools for Geometry Dash.</p>
                  </div>
                </div>
                <div class="gmb-menus-grid gmb-grid"></div>
              </div>

              <div class="gmb-levels-view" hidden>
                <div class="gmb-community-toolbar">
                  <div>
                    <h2>Levels</h2>
                    <p>The classic main levels of Geometry Dash, all made by RobTop Games.</p>
                  </div>
                </div>
                <div class="gmb-levels-grid gmb-grid"></div>
                <p class="gmb-levels-note">Levels run in the game, not on this website - open Geometry Dash (or the browser demo on geometrydash.com) to play them.</p>
              </div>

              <div class="gmb-mymods-view" hidden>
                <div class="gmb-community-toolbar">
                  <div>
                    <h2>Web Mods</h2>
                    <p>Mods that change geometrydash.com itself (CSS + HTML).</p>
                  </div>
                  <label class="gmb-btn gmb-add-webmod">
                    ⬆ Add web mod
                    <input class="gmb-webmod-file" type="file" accept=".json,.css" multiple hidden>
                  </label>
                </div>
                <div class="gmb-webmods-status gmb-list-status"></div>
                <div class="gmb-webmods-list"></div>

                <div class="gmb-divider"></div>

                <div class="gmb-community-toolbar">
                  <div>
                    <h2>Installed .geode files</h2>
                    <p>Managed through the native helper.</p>
                  </div>
                  <button class="gmb-btn gmb-btn-ghost" type="button" data-action="refresh-mods">Refresh</button>
                </div>
                <div class="gmb-modsdir-row">
                  <input class="gmb-modsdir-input" placeholder="Geometry Dash mods folder (optional)" spellcheck="false" autocomplete="off">
                  <button class="gmb-btn gmb-btn-ghost" type="button" data-action="save-modsdir">Save folder</button>
                </div>
                <p class="gmb-token-hint">Empty means the helper's default folder (<code>~/Downloads/WebGDMods</code>). Point it at your Geometry Dash <code>geode/mods</code> folder to manage real installs.</p>
                <div class="gmb-mymods-status gmb-list-status"></div>
                <div class="gmb-mymods-list"></div>
              </div>

              <div class="gmb-upload-view" hidden>
                <button class="gmb-back" type="button" data-action="back">← Back</button>
                <h2 class="gmb-page-title">Upload a mod</h2>
                <p class="gmb-page-sub">Publish a <code>.geode</code> file to the community repo. Anyone using the extension can then find and download it.</p>

                <section class="gmb-token-box">
                  <div class="gmb-token-head">
                    <h3>GitHub token</h3>
                    <span class="gmb-token-status">Checking…</span>
                  </div>
                  <div class="gmb-token-row">
                    <input class="gmb-token-input" type="password" placeholder="github_pat_…" autocomplete="off">
                    <button class="gmb-btn" type="button" data-action="save-token">Save token</button>
                    <button class="gmb-btn gmb-btn-ghost" type="button" data-action="clear-token" hidden>Remove token</button>
                  </div>
                  <p class="gmb-token-hint">A fine-grained token with <strong>Contents: read and write</strong> access to the community repo is enough. <a href="https://github.com/settings/tokens" target="_blank" rel="noopener noreferrer">Create one on GitHub</a>.</p>
                </section>

                <form class="gmb-upload-form">
                  <label class="gmb-field"><span>Mod name</span><input name="name" maxlength="80" required></label>
                  <div class="gmb-field-row">
                    <label class="gmb-field"><span>Author</span><input name="author" maxlength="80" placeholder="Defaults to your GitHub username"></label>
                    <label class="gmb-field"><span>Version</span><input name="version" maxlength="20" placeholder="1.0.0"></label>
                  </div>
                  <label class="gmb-field"><span>Description</span><textarea name="description" rows="3" maxlength="1000" placeholder="What does your mod do?"></textarea></label>
                  <label class="gmb-field"><span>.geode file</span><input name="file" type="file" accept=".geode" required></label>
                  <div class="gmb-upload-actions">
                    <button class="gmb-btn gmb-upload-submit" type="submit">⬆ Publish mod</button>
                    <span class="gmb-upload-status"></span>
                  </div>
                </form>
              </div>
            </div>

            <footer class="gmb-footer">
              Unofficial mod browser · index data from api.geode-sdk.org · community uploads via GitHub
            </footer>
          </section>
        </div>`;
    }

    bindEvents() {
      this.elements.fab.addEventListener('click', () => this.toggle());

      this.shadow.addEventListener('click', (event) => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        switch (action) {
          case 'close':
            return this.close();
          case 'back':
            return this.goBack();
          case 'retry':
            return this.loadMods({ reset: true });
          case 'retry-community':
            return this.loadCommunity({ reset: true });
          case 'tab-index':
            return this.showView('index');
          case 'tab-community':
            return this.showCommunity();
          case 'tab-menus':
            return this.showView('menus');
          case 'tab-levels':
            return this.showView('levels');
          case 'tab-mymods':
            return this.showMyMods();
          case 'refresh-mods':
            return this.loadMyMods();
          case 'save-modsdir':
            return this.saveModsDir();
          case 'toggle-mod':
            return this.toggleMod(event.target.closest('[data-action="toggle-mod"]'));
          case 'remove-mod':
            return this.removeMod(event.target.closest('[data-action="remove-mod"]'));
          case 'toggle-webmod':
            return this.toggleWebMod(event.target.closest('[data-action="toggle-webmod"]'));
          case 'remove-webmod':
            return this.removeWebMod(event.target.closest('[data-action="remove-webmod"]'));
          case 'open-upload':
            return this.openUpload();
          case 'save-token':
            return this.saveToken();
          case 'clear-token':
            return this.clearToken();
          case 'install-native':
            return this.installToGame(event.target.closest('[data-action="install-native"]'));
          default:
            break;
        }
        const indexCard = event.target.closest('[data-mod-id]');
        if (indexCard) return this.openDetail(indexCard.dataset.modId);
        const communityCard = event.target.closest('[data-community-id]');
        if (communityCard) return this.openCommunityDetail(communityCard.dataset.communityId);
        const menuCard = event.target.closest('[data-menu-id]');
        if (menuCard) return this.openMenuDetail(menuCard.dataset.menuId);
        return undefined;
      });

      this.elements.loadMore.addEventListener('click', () => {
        this.page += 1;
        this.loadMods();
      });

      this.elements.communityMore.addEventListener('click', () => {
        this.communityPage += 1;
        this.loadCommunity();
      });

      this.shadow.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const card = event.target.closest('[data-mod-id], [data-community-id], [data-menu-id]');
        if (!card) return;
        event.preventDefault();
        if (card.dataset.modId) this.openDetail(card.dataset.modId);
        else if (card.dataset.communityId) this.openCommunityDetail(card.dataset.communityId);
        else this.openMenuDetail(card.dataset.menuId);
      });

      this.elements.search.addEventListener('input', () => {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.query = this.elements.search.value;
          if (this.view !== 'index') this.showView('index');
          this.loadMods({ reset: true });
        }, 300);
      });

      this.elements.uploadForm.addEventListener('submit', (event) => this.submitUpload(event));

      this.elements.webModsFile.addEventListener('change', () => {
        this.installWebMods(this.elements.webModsFile.files);
        this.elements.webModsFile.value = '';
      });

      document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || this.elements.root.hidden) return;
        // Let the browser clear a non-empty search field first.
        if (event.composedPath()[0] === this.elements.search && this.elements.search.value) return;
        event.stopPropagation();
        if (this.view === 'detail' || this.view === 'upload') this.goBack();
        else this.close();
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

    // ---------- view switching ----------

    showView(view) {
      const previous = this.view;
      if (previous === 'index' && view !== 'index') this.listScrollTop = this.elements.body.scrollTop;
      if (previous === 'community' && view !== 'community') this.communityScrollTop = this.elements.body.scrollTop;
      if (previous === 'menus' && view !== 'menus') this.menusScrollTop = this.elements.body.scrollTop;
      if (previous === 'levels' && view !== 'levels') this.levelsScrollTop = this.elements.body.scrollTop;
      if (previous === 'mymods' && view !== 'mymods') this.myModsScrollTop = this.elements.body.scrollTop;
      this.view = view;

      const { elements } = this;
      elements.indexView.hidden = view !== 'index';
      elements.communityView.hidden = view !== 'community';
      elements.menusView.hidden = view !== 'menus';
      elements.levelsView.hidden = view !== 'levels';
      elements.myModsView.hidden = view !== 'mymods';
      elements.detailView.hidden = view !== 'detail';
      elements.uploadView.hidden = view !== 'upload';
      elements.searchbar.hidden = view !== 'index';

      const onIndex = view === 'index' || (view === 'detail' && this.detailOrigin === 'index');
      const onCommunity =
        view === 'community' || view === 'upload' || (view === 'detail' && this.detailOrigin === 'community');
      const onMenus = view === 'menus' || (view === 'detail' && this.detailOrigin === 'menus');
      const onLevels = view === 'levels';
      const onMyMods = view === 'mymods';
      elements.tabIndex.classList.toggle('is-active', onIndex);
      elements.tabCommunity.classList.toggle('is-active', onCommunity);
      elements.tabMenus.classList.toggle('is-active', onMenus);
      elements.tabLevels.classList.toggle('is-active', onLevels);
      elements.tabMyMods.classList.toggle('is-active', onMyMods);
      elements.tabIndex.setAttribute('aria-selected', String(onIndex));
      elements.tabCommunity.setAttribute('aria-selected', String(onCommunity));
      elements.tabMenus.setAttribute('aria-selected', String(onMenus));
      elements.tabLevels.setAttribute('aria-selected', String(onLevels));
      elements.tabMyMods.setAttribute('aria-selected', String(onMyMods));

      elements.body.scrollTop =
        view === 'index'
          ? this.listScrollTop
          : view === 'community'
            ? this.communityScrollTop
            : view === 'menus'
              ? this.menusScrollTop
              : view === 'levels'
                ? this.levelsScrollTop
                : view === 'mymods'
                  ? this.myModsScrollTop
                  : 0;
    }

    showCommunity() {
      this.showView('community');
      if (!this.communityLoaded && !this.communityLoading) this.loadCommunity({ reset: true });
    }

    async openUpload() {
      this.showView('upload');
      await this.refreshTokenStatus();
    }

    goBack() {
      if (this.view === 'upload') return this.showCommunity();
      if (this.view === 'detail') return this.showView(this.detailOrigin);
      return this.close();
    }

    // ---------- open / close ----------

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
      if (this.view === 'index') this.elements.search.focus();
      if (!this.mods.length && !this.loading) this.loadMods({ reset: true });
    }

    close() {
      this.elements.root.hidden = true;
      this.elements.fab.setAttribute('aria-expanded', 'false');
      document.documentElement.style.overflow = this.previousOverflow ?? '';
      this.elements.fab.focus();
      if (this.view === 'detail') this.showView(this.detailOrigin);
      else if (this.view === 'upload') this.showView('community');
    }

    // ---------- Geode index tab ----------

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
      this.detailOrigin = 'index';
      this.showView('detail');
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
              </div>
              <div class="gmb-native-row">
                <button class="gmb-btn gmb-btn-ghost" type="button" data-action="install-native"
                  data-file-name="${escapeHtml(mod.id)}-${escapeHtml(latest.version)}.geode"
                  data-download-url="${escapeHtml(api.downloadUrl(mod, latest))}">⤓ Apply mod</button>
                <span class="gmb-native-status">Optional: needs the native helper installed.</span>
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

    // ---------- Community uploads tab ----------

    async loadCommunity({ reset = false } = {}) {
      if (reset) {
        this.communityPage = 1;
        this.communityMods = [];
        this.communityHasMore = true;
        this.elements.communityGrid.innerHTML = '';
      } else if (this.communityLoading || !this.communityHasMore) {
        return;
      }

      this.communityLoading = true;
      const seq = ++this.communitySeq;
      this.elements.communityMore.hidden = true;
      this.elements.communityStatus.innerHTML = '<span class="gmb-spinner"></span>';

      try {
        const mods = await github.listCommunityMods(this.communityPage);
        if (seq !== this.communitySeq) return;

        this.communityMods.push(...mods);
        this.communityHasMore = mods.length >= COMMUNITY_PAGE_SIZE;
        this.elements.communityGrid.insertAdjacentHTML(
          'beforeend',
          mods.map((mod) => this.communityCardMarkup(mod)).join(''),
        );
        this.elements.communityStatus.innerHTML = this.communityMods.length
          ? ''
          : `<div class="gmb-empty">
              <span class="gmb-empty-diamond" aria-hidden="true"></span>
              <p>No community uploads yet. Be the first!</p>
              <button class="gmb-btn" type="button" data-action="open-upload">Upload a mod</button>
            </div>`;
        this.elements.communityMore.hidden = !this.communityHasMore;
        this.communityLoaded = true;
      } catch (error) {
        if (seq !== this.communitySeq) return;
        this.elements.communityStatus.innerHTML = `
          <div class="gmb-error">
            <p>Could not load community uploads: ${escapeHtml(error.message)}</p>
            <button class="gmb-btn gmb-btn-ghost" type="button" data-action="retry-community">Try again</button>
          </div>`;
      } finally {
        if (seq === this.communitySeq) this.communityLoading = false;
      }
    }

    communityCardMarkup(mod) {
      const initial = escapeHtml((mod.name || '?')[0].toUpperCase());
      return `
        <article class="gmb-card" data-community-id="${escapeHtml(String(mod.id))}" tabindex="0" role="button">
          <div class="gmb-logo gmb-logo-sm is-fallback"><span class="gmb-logo-fallback" aria-hidden="true">${initial}</span></div>
          <div class="gmb-card-main">
            <h3>${escapeHtml(mod.name)}</h3>
            <p class="gmb-card-dev">by ${escapeHtml(mod.author)}${mod.version ? ` · v${escapeHtml(mod.version)}` : ''}</p>
            <p class="gmb-card-desc">${escapeHtml(mod.description || 'No description provided.')}</p>
            <div class="gmb-card-meta">
              <span>↓ ${api.formatCount(mod.downloads)}</span>
              <span>${api.formatDate(mod.publishedAt)}</span>
              ${mod.fileName ? `<span>${escapeHtml(mod.fileName)}</span>` : ''}
            </div>
          </div>
        </article>`;
    }

    openCommunityDetail(id) {
      const mod = this.communityMods.find((candidate) => String(candidate.id) === String(id));
      if (!mod) return;
      this.detailOrigin = 'community';
      this.showView('detail');
      this.elements.detailView.innerHTML = this.communityDetailMarkup(mod);
      this.elements.detailView.querySelector('.gmb-back')?.focus();
    }

    communityDetailMarkup(mod) {
      const initial = escapeHtml((mod.name || '?')[0].toUpperCase());
      const size = mod.size ? `${(mod.size / 1024 / 1024).toFixed(2)} MB` : '';
      return `
        <button class="gmb-back" type="button" data-action="back">← Back to community uploads</button>
        <div class="gmb-detail-head">
          <div class="gmb-logo gmb-logo-lg is-fallback"><span class="gmb-logo-fallback" aria-hidden="true">${initial}</span></div>
          <div class="gmb-detail-title">
            <h2>${escapeHtml(mod.name)}</h2>
            <p class="gmb-detail-id">by ${escapeHtml(mod.author)}${mod.version ? ` · v${escapeHtml(mod.version)}` : ''}</p>
            <p class="gmb-detail-stats">↓ ${api.formatCount(mod.downloads)} downloads · Uploaded ${api.formatDate(mod.publishedAt)}</p>
            <div class="gmb-tags"><span class="gmb-tag">community upload</span></div>
          </div>
        </div>

        ${
          mod.downloadUrl
            ? `<div class="gmb-download-box">
                <div>
                  <h3>${escapeHtml(mod.fileName || 'Mod file')}</h3>
                  <p>${size ? `${size} · ` : ''}Hosted as a GitHub release asset</p>
                </div>
                <a class="gmb-btn gmb-download" href="${escapeHtml(mod.downloadUrl)}" target="_blank" rel="noopener noreferrer">↓ Download .geode</a>
              </div>
              <div class="gmb-native-row">
                <button class="gmb-btn gmb-btn-ghost" type="button" data-action="install-native"
                  data-file-name="${escapeHtml(mod.fileName || 'mod.geode')}"
                  data-download-url="${escapeHtml(mod.downloadUrl)}">⤓ Apply mod</button>
                <span class="gmb-native-status">Optional: needs the native helper installed.</span>
              </div>`
            : ''
        }

        <p class="gmb-install-hint">Install: open the downloaded <code>.geode</code> file with Geode, or use “Install from file” in the in-game Geode menu.</p>

        <section class="gmb-section">
          <h3>About</h3>
          <div class="gmb-about">${renderAbout(mod.description || 'No description provided.')}</div>
        </section>

        ${
          mod.htmlUrl
            ? `<section class="gmb-section"><h3>Links</h3><div class="gmb-links">
                <a class="gmb-btn gmb-btn-ghost" href="${escapeHtml(mod.htmlUrl)}" target="_blank" rel="noopener noreferrer">View on GitHub</a>
              </div></section>`
            : ''
        }`;
    }

    // ---------- Mod menus tab ----------

    menuCardMarkup(menu) {
      const initial = escapeHtml((menu.name || '?')[0].toUpperCase());
      return `
        <article class="gmb-card" data-menu-id="${escapeHtml(menu.id)}" tabindex="0" role="button">
          <div class="gmb-logo gmb-logo-sm is-fallback"><span class="gmb-logo-fallback" aria-hidden="true">${initial}</span></div>
          <div class="gmb-card-main">
            <h3>${escapeHtml(menu.name)}</h3>
            <p class="gmb-card-dev">by ${escapeHtml(menu.team)}</p>
            <p class="gmb-card-desc">${escapeHtml(menu.tagline)}</p>
            <div class="gmb-card-meta">${tagChips(menu.tags)}</div>
          </div>
        </article>`;
    }

    openMenuDetail(id) {
      const menu = menus.find((candidate) => candidate.id === id);
      if (!menu) return;
      this.detailOrigin = 'menus';
      this.showView('detail');
      this.elements.detailView.innerHTML = this.menuDetailMarkup(menu);
      this.elements.detailView.querySelector('.gmb-back')?.focus();
    }

    menuDetailMarkup(menu) {
      const initial = escapeHtml((menu.name || '?')[0].toUpperCase());
      const links = (menu.links ?? [])
        .map(
          (link) =>
            `<a class="gmb-btn gmb-btn-ghost" href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`,
        )
        .join('');
      return `
        <button class="gmb-back" type="button" data-action="back">← Back to mod menus</button>
        <div class="gmb-detail-head">
          <div class="gmb-logo gmb-logo-lg is-fallback"><span class="gmb-logo-fallback" aria-hidden="true">${initial}</span></div>
          <div class="gmb-detail-title">
            <h2>${escapeHtml(menu.name)}</h2>
            <p class="gmb-detail-id">by ${escapeHtml(menu.team)}</p>
            <div class="gmb-tags">${(menu.tags ?? [])
              .map((tag) => `<span class="gmb-tag">${escapeHtml(tag)}</span>`)
              .join('')}</div>
          </div>
        </div>

        <section class="gmb-section">
          <h3>About</h3>
          <div class="gmb-about">${renderAbout(menu.description)}</div>
        </section>

        ${links ? `<section class="gmb-section"><h3>Links</h3><div class="gmb-links">${links}</div></section>` : ''}`;
    }

    levelCardMarkup(level) {
      const difficulty = String(level.difficulty || '').toLowerCase();
      return `
        <article class="gmb-card gmb-level-card">
          <div class="gmb-level-face gmb-diff-${escapeHtml(difficulty)}" aria-hidden="true">${escapeHtml(String(level.id))}</div>
          <div class="gmb-card-main">
            <h3>${escapeHtml(level.name)}</h3>
            <p class="gmb-card-dev">Main level · RobTop Games</p>
            <div class="gmb-card-meta">
              <span class="gmb-tag">${escapeHtml(level.difficulty)}</span>
              <span>ID ${escapeHtml(String(level.id))}</span>
            </div>
          </div>
        </article>`;
    }

    // ---------- My Mods tab ----------

    async showMyMods() {
      this.showView('mymods');
      try {
        const { modsDir } = await native.getModsDir();
        this.elements.modsDirInput.value = modsDir ?? '';
      } catch {
        // The list below reports helper problems.
      }
      await Promise.all([this.loadWebMods(), this.loadMyMods()]);
    }

    async loadWebMods() {
      this.elements.webModsStatus.innerHTML = '<span class="gmb-spinner"></span>';
      try {
        const mods = await webMods.list();
        this.elements.webModsStatus.innerHTML = mods.length
          ? ''
          : `<div class="gmb-empty">
              <span class="gmb-empty-diamond" aria-hidden="true"></span>
              <p>No web mods yet. Add a .json or .css file, or try the example in the repo's webmods/ folder.</p>
            </div>`;
        this.elements.webModsList.innerHTML = mods.map((mod) => this.webModRowMarkup(mod)).join('');
      } catch (error) {
        this.elements.webModsStatus.innerHTML = `<div class="gmb-error"><p>${escapeHtml(error.message)}</p></div>`;
      }
    }

    webModRowMarkup(mod) {
      return `
        <div class="gmb-mod-row">
          <div class="gmb-mod-info">
            <strong>${escapeHtml(mod.name)}</strong>
            <span>v${escapeHtml(mod.version || '1.0.0')} by ${escapeHtml(mod.author || 'unknown')} · ${mod.enabled ? 'Enabled' : 'Disabled'}</span>
          </div>
          <button class="gmb-btn gmb-btn-ghost" type="button" data-action="toggle-webmod"
            data-mod-id="${escapeHtml(mod.id)}" data-enable="${mod.enabled ? 'false' : 'true'}">
            ${mod.enabled ? 'Disable' : 'Enable'}
          </button>
          <button class="gmb-btn gmb-btn-danger" type="button" data-action="remove-webmod" data-mod-id="${escapeHtml(mod.id)}">Remove</button>
        </div>`;
    }

    async installWebMods(fileList) {
      const files = [...(fileList ?? [])];
      if (!files.length) return;
      this.elements.webModsStatus.textContent = 'Installing…';
      const installed = [];
      const failed = [];
      for (const file of files) {
        try {
          const text = await file.text();
          const mod = file.name.toLowerCase().endsWith('.css')
            ? { name: file.name.replace(/\.css$/i, ''), css: text, author: 'you' }
            : JSON.parse(text);
          const stored = await webMods.install(mod);
          installed.push(stored.name);
        } catch (error) {
          failed.push(`${file.name} (${error.message})`);
        }
      }
      const parts = [];
      if (installed.length) parts.push(`installed ${installed.join(', ')}`);
      if (failed.length) parts.push(`failed: ${failed.join('; ')}`);
      this.elements.webModsStatus.textContent = `${parts.join(' · ')}. Reloading…`;
      setTimeout(() => location.reload(), 1400);
    }

    async toggleWebMod(button) {
      if (!button) return;
      button.disabled = true;
      try {
        await webMods.toggle(button.dataset.modId, button.dataset.enable === 'true');
        this.elements.webModsStatus.textContent = 'Reloading to apply…';
        setTimeout(() => location.reload(), 800);
      } catch (error) {
        this.elements.webModsStatus.textContent = error.message;
        button.disabled = false;
      }
    }

    async removeWebMod(button) {
      if (!button) return;
      if (!confirm('Remove this web mod?')) return;
      button.disabled = true;
      try {
        await webMods.remove(button.dataset.modId);
        this.elements.webModsStatus.textContent = 'Reloading…';
        setTimeout(() => location.reload(), 800);
      } catch (error) {
        this.elements.webModsStatus.textContent = error.message;
        button.disabled = false;
      }
    }

    async loadMyMods() {
      this.elements.myModsStatus.innerHTML = '<span class="gmb-spinner"></span>';
      this.elements.myModsList.innerHTML = '';
      try {
        const { dir, mods } = await native.listMods();
        this.elements.myModsStatus.innerHTML = mods.length
          ? `<p class="gmb-dir-label">Managing <code>${escapeHtml(dir)}</code></p>`
          : `<div class="gmb-empty">
              <span class="gmb-empty-diamond" aria-hidden="true"></span>
              <p>No mods installed yet. Use “Apply mod” on a mod to install it.</p>
            </div>`;
        this.elements.myModsList.innerHTML = mods.map((mod) => this.modRowMarkup(mod)).join('');
      } catch (error) {
        this.elements.myModsStatus.innerHTML = `
          <div class="gmb-error">
            <p>${escapeHtml(error.message)}</p>
            <p class="gmb-hint">This tab needs the native helper - see native/README.md.</p>
          </div>`;
      }
    }

    modRowMarkup(mod) {
      const size = `${((mod.size ?? 0) / 1024 / 1024).toFixed(2)} MB`;
      return `
        <div class="gmb-mod-row">
          <div class="gmb-mod-info">
            <strong>${escapeHtml(mod.name)}</strong>
            <span>${size} · ${mod.disabled ? 'Disabled' : 'Enabled'}</span>
          </div>
          <button class="gmb-btn gmb-btn-ghost" type="button" data-action="toggle-mod"
            data-file-name="${escapeHtml(mod.name)}" data-disable="${mod.disabled ? 'false' : 'true'}">
            ${mod.disabled ? 'Enable' : 'Disable'}
          </button>
          <button class="gmb-btn gmb-btn-danger" type="button" data-action="remove-mod" data-file-name="${escapeHtml(mod.name)}">Remove</button>
        </div>`;
    }

    async saveModsDir() {
      try {
        await native.setModsDir(this.elements.modsDirInput.value.trim());
        await this.loadMyMods();
      } catch (error) {
        this.elements.myModsStatus.textContent = error.message;
      }
    }

    async toggleMod(button) {
      if (!button) return;
      button.disabled = true;
      try {
        await native.toggleMod(button.dataset.fileName, button.dataset.disable === 'true');
        await this.loadMyMods();
      } catch (error) {
        this.elements.myModsStatus.textContent = error.message;
        button.disabled = false;
      }
    }

    async removeMod(button) {
      if (!button) return;
      const fileName = button.dataset.fileName;
      if (!confirm(`Remove ${fileName}?\n\nThis deletes the file from the mods folder.`)) return;
      button.disabled = true;
      try {
        await native.removeMod(fileName);
        await this.loadMyMods();
      } catch (error) {
        this.elements.myModsStatus.textContent = error.message;
        button.disabled = false;
      }
    }

    // ---------- Uploading ----------

    async installToGame(button) {
      if (!button) return;
      const status = button.parentElement.querySelector('.gmb-native-status');
      const setStatus = (text, isError = false) => {
        status.textContent = text;
        status.classList.toggle('is-error', isError);
      };

      button.disabled = true;
      setStatus('Installing…');
      try {
        const result = await native.installToGame({
          fileName: button.dataset.fileName,
          downloadUrl: button.dataset.downloadUrl,
        });
        setStatus(
          result.opened
            ? `Applied! Saved to ${result.path}. Reloading…`
            : `Installed to ${result.path}. Restart Geometry Dash to load it. Reloading…`,
        );
        setTimeout(() => location.reload(), 1400);
      } catch (error) {
        setStatus(`${error.message} Use Download instead.`, true);
      } finally {
        button.disabled = false;
      }
    }

    async refreshTokenStatus() {
      try {
        this.tokenStatus = await github.getTokenStatus();
      } catch (error) {
        this.tokenStatus = { hasToken: false, login: null };
        this.elements.tokenStatus.textContent = error.message;
        return;
      }
      const status = this.tokenStatus;
      this.elements.tokenStatus.innerHTML = status.hasToken
        ? `Connected as <strong>@${escapeHtml(status.login || 'unknown')}</strong>`
        : 'No token saved yet.';
      this.elements.tokenInput.hidden = Boolean(status.hasToken);
      this.elements.tokenSave.hidden = Boolean(status.hasToken);
      this.elements.tokenClear.hidden = !status.hasToken;
    }

    async saveToken() {
      const token = this.elements.tokenInput.value.trim();
      if (!token) return;
      this.elements.tokenStatus.textContent = 'Checking token…';
      try {
        await github.saveToken(token);
        this.elements.tokenInput.value = '';
        await this.refreshTokenStatus();
      } catch (error) {
        this.elements.tokenStatus.textContent = `Could not save token: ${error.message}`;
      }
    }

    async clearToken() {
      try {
        await github.clearToken();
        await this.refreshTokenStatus();
      } catch (error) {
        this.elements.tokenStatus.textContent = error.message;
      }
    }

    async submitUpload(event) {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const file = data.get('file');
      const name = String(data.get('name') ?? '').trim();
      const setStatus = (html) => {
        this.elements.uploadStatus.innerHTML = html;
      };

      if (!this.tokenStatus?.hasToken) return setStatus('Save a GitHub token first.');
      if (!name) return setStatus('Give your mod a name.');
      if (!file || !file.size) return setStatus('Choose a .geode file.');
      if (!file.name.toLowerCase().endsWith('.geode')) return setStatus('Only .geode files can be uploaded.');
      if (file.size > MAX_UPLOAD_BYTES) {
        return setStatus(`File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).`);
      }

      this.elements.uploadSubmit.disabled = true;
      setStatus('Reading file…');
      try {
        const fileData = await readFileAsBase64(file);
        setStatus('Uploading… this can take a minute.');
        const result = await github.uploadMod({
          name,
          author: String(data.get('author') ?? ''),
          version: String(data.get('version') ?? ''),
          description: String(data.get('description') ?? ''),
          fileName: file.name,
          fileData,
        });
        form.reset();
        setStatus(
          `Published! <a href="${escapeHtml(result.releaseUrl)}" target="_blank" rel="noopener noreferrer">View the release</a>.`,
        );
        await this.loadCommunity({ reset: true });
      } catch (error) {
        setStatus(`Upload failed: ${escapeHtml(error.message)}`);
      } finally {
        this.elements.uploadSubmit.disabled = false;
      }
      return undefined;
    }
  }

  globalThis.GeodeBrowserUI = GeodeBrowser;
})();
