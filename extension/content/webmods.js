/**
 * Web mods: small CSS/HTML bundles that change geometrydash.com itself.
 *
 * Mods are stored by the background bridge (webmods:* messages) and applied
 * here on every page load. They deliberately cannot run JavaScript - only CSS
 * and sanitized HTML injections - so a mod can restyle or extend the page but
 * never execute code.
 */
(() => {
  'use strict';

  const runtime = globalThis.chrome?.runtime ?? globalThis.browser?.runtime;
  const canMessage = Boolean(runtime?.id && runtime?.sendMessage);

  function friendlyError(error) {
    const message = String(error?.message ?? error ?? 'Unknown error');
    if (/context invalidated|receiving end does not exist|message port closed/i.test(message)) {
      return new Error('The extension was updated or reloaded. Reload this page and try again.');
    }
    return new Error(message);
  }

  function send(message) {
    return new Promise((resolve, reject) => {
      try {
        runtime.sendMessage(message, (response) => {
          const error = runtime.lastError;
          if (error) reject(friendlyError(error));
          else resolve(response);
        });
      } catch (error) {
        reject(friendlyError(error));
      }
    });
  }

  /**
   * Parses mod-provided HTML into a fragment, dropping anything that could
   * execute code (scripts, event handlers, javascript: URLs, embedded frames).
   */
  function sanitize(html) {
    const template = document.createElement('template');
    template.innerHTML = String(html ?? '');
    template.content
      .querySelectorAll('script, iframe, object, embed, link, meta, base')
      .forEach((node) => node.remove());
    for (const element of template.content.querySelectorAll('*')) {
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim();
        if (
          name.startsWith('on') ||
          name === 'srcdoc' ||
          ((name === 'href' || name === 'src' || name === 'formaction') && /^javascript:/i.test(value))
        ) {
          element.removeAttribute(attribute.name);
        }
      }
    }
    return template.content;
  }

  function applyMod(mod) {
    try {
      if (mod.css) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(mod.css);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }
      for (const injection of mod.html ?? []) {
        const target = document.querySelector(injection.selector);
        if (!target) continue;
        const fragment = sanitize(injection.content);
        switch (injection.position) {
          case 'afterbegin':
            target.prepend(fragment);
            break;
          case 'before':
            target.before(fragment);
            break;
          case 'after':
            target.after(fragment);
            break;
          default:
            target.append(fragment);
        }
      }
    } catch (error) {
      console.warn(`[WebGDModSupport] web mod "${mod.name}" failed to apply:`, error);
    }
  }

  globalThis.WebMods = {
    apply: applyMod,

    /** Applies every enabled mod; called once on page load. */
    async applyAll() {
      if (!canMessage) return;
      try {
        const response = await send({ type: 'webmods:list' });
        for (const mod of (response?.mods ?? []).filter((candidate) => candidate.enabled)) {
          applyMod(mod);
        }
      } catch {
        // The extension was reloaded under us; nothing to do on this page.
      }
    },
  };

  globalThis.WebModsClient = {
    async list() {
      if (!canMessage) return [];
      const response = await send({ type: 'webmods:list' });
      if (!response?.ok) throw new Error(response?.error || 'Could not load web mods.');
      return response.mods ?? [];
    },

    async install(mod) {
      if (!canMessage) throw new Error('Installing web mods requires the installed extension.');
      const response = await send({ type: 'webmods:install', payload: { mod } });
      if (!response?.ok) throw new Error(response?.error || 'Could not install the web mod.');
      return response.mod;
    },

    async toggle(id, enabled) {
      if (!canMessage) throw new Error('Managing web mods requires the installed extension.');
      const response = await send({ type: 'webmods:toggle', payload: { id, enabled } });
      if (!response?.ok) throw new Error(response?.error || 'Could not update the web mod.');
      return response;
    },

    async remove(id) {
      if (!canMessage) throw new Error('Managing web mods requires the installed extension.');
      const response = await send({ type: 'webmods:remove', payload: { id } });
      if (!response?.ok) throw new Error(response?.error || 'Could not remove the web mod.');
      return response;
    },
  };
})();
