/**
 * Electron preload: the entire bridge between renderer and OS.
 *
 * The frontend detects the desktop shell via
 * `window.__TAURI_INTERNALS__` (src/store/auth.tsx isDesktopApp,
 * share-url, app-install, root error boundary / service-worker
 * gate). Exposing a minimal compatible object makes Electron count
 * as "desktop" everywhere it should:
 *  - email auth redirects use knowly://auth/callback (claimed by
 *    the Electron main process, see main.cjs),
 *  - share links use the public base URL, not the local origin,
 *  - no service worker registration against the app protocol,
 *  - boot errors show their raw message (no visible console),
 *  - pop-out stays gated off, desktop zoom stays enabled.
 *
 * invoke() forwards to main, which implements the one command the
 * frontend actually calls (webview zoom) and no-ops the rest.
 * Nothing here exposes Node, fs, or shell to the renderer.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__TAURI_INTERNALS__", {
  metadata: {
    currentWindow: { label: "main" },
    currentWebview: { label: "main" },
  },
  invoke: (cmd, args) => ipcRenderer.invoke("knowly:tauri-invoke", cmd, args),
  transformCallback: () => 0,
  convertFileSrc: (filePath) => filePath,
});
