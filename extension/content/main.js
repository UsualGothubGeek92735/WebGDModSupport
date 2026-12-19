/**
 * Entry point: mounts the Geode mod browser on geometrydash.com.
 * Alt+G toggles the browser from anywhere on the page.
 */
(() => {
  'use strict';

  if (globalThis.__geodeModBrowserMounted) return;
  globalThis.__geodeModBrowserMounted = true;

  function mount() {
    const browser = new globalThis.GeodeBrowserUI();
    browser.mount();
    globalThis.WebMods?.applyAll();

    document.addEventListener('keydown', (event) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        browser.toggle();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
