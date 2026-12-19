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

  function send(message) {
    return new Promise((resolve, reject) => {
      runtime.sendMessage(message, (response) => {
        const error = runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(response);
      });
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
      if (!canMessage) throw new Error('Installing to the game requires the installed extension.');
      const response = await send({ type: 'native:install', payload: { fileName, downloadUrl } });
      if (!response?.ok) throw new Error(response?.error || 'Install failed.');
      return response;
    },
  };
})();
