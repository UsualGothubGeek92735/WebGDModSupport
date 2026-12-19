/**
 * Content-script client for the optional C++ native messaging helper
 * (native/geode-bridge.cpp, reached through background/bridge.js).
 *
 * The helper is not installed in most environments; callers get a clear error
 * and can fall back to a plain download.
 */
(() => {
  'use strict';

  const runtime = globalThis.chrome?.runtime ?? globalThis.browser?.runtime;
  const canMessage = Boolean(runtime?.id && runtime?.sendMessage);

  /**
   * Chrome reports "Extension context invalidated" when the extension was
   * reloaded/updated while this page still runs the old content script.
   * There is no way to reconnect - the page has to be reloaded.
   */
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

  globalThis.NativeClient = {
    async status() {
      if (!canMessage) return { available: false };
      try {
        return (await send({ type: 'native:status' })) ?? { available: false };
      } catch {
        return { available: false };
      }
    },

    async installToGame({ fileName, downloadUrl }) {
      if (!canMessage) throw new Error('Installing mods requires the installed extension.');
      const response = await send({ type: 'native:install', payload: { fileName, downloadUrl } });
      if (!response?.ok) throw new Error(response?.error || 'Install failed.');
      return response;
    },

    async listMods() {
      if (!canMessage) throw new Error('The mods manager requires the installed extension.');
      const response = await send({ type: 'native:mods:list' });
      if (!response?.ok) throw new Error(response?.error || 'Could not list mods.');
      return response;
    },

    async toggleMod(fileName, disable) {
      if (!canMessage) throw new Error('The mods manager requires the installed extension.');
      const response = await send({ type: 'native:mods:toggle', payload: { fileName, disable } });
      if (!response?.ok) throw new Error(response?.error || 'Could not update the mod.');
      return response;
    },

    async removeMod(fileName) {
      if (!canMessage) throw new Error('The mods manager requires the installed extension.');
      const response = await send({ type: 'native:mods:remove', payload: { fileName } });
      if (!response?.ok) throw new Error(response?.error || 'Could not remove the mod.');
      return response;
    },

    async getModsDir() {
      if (!canMessage) return { modsDir: '' };
      return (await send({ type: 'settings:mods-dir:get' })) ?? { modsDir: '' };
    },

    async setModsDir(modsDir) {
      if (!canMessage) throw new Error('The mods manager requires the installed extension.');
      const response = await send({ type: 'settings:mods-dir:set', payload: { modsDir } });
      if (!response?.ok) throw new Error(response?.error || 'Could not save the mods folder.');
      return response;
    },
  };
})();
