/**
 * Knowly Electron shell (macOS).
 *
 * Why Electron exists alongside Tauri: Tauri on macOS renders in
 * WKWebView, whose engine version follows the OS. On macOS 12
 * Monterey that is Safari 15/16-era WebKit — oklch()/color-mix(),
 * :has(), @layer and other modern CSS degrade and the app "looks
 * off" even after the boot polyfills (PR #125). Electron bundles
 * Chromium, so rendering matches the web/Windows builds on every
 * Mac. The cost is size (~100MB+ universal DMG vs ~22MB Tauri).
 *
 * Pin: Electron 43.x is the last line that runs on macOS 12
 * (Chromium 150 was Monterey's last Chrome; Electron 44 /
 * Chromium 152 requires macOS 13+). Do not bump past 43 while
 * Monterey support matters.
 *
 * The renderer is the same static SPA the Tauri build serves
 * (dist/client, built with KNOWLY_TAURI_SPA=1), served over a
 * privileged custom protocol so IndexedDB/localStorage get a
 * stable secure origin. contextIsolation on, nodeIntegration off,
 * sandbox on; the preload shim (preload.cjs) is the only bridge.
 */
const { app, BrowserWindow, ipcMain, protocol, shell, net } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const APP_SCHEME = "knowly-app";
const APP_HOST = "knowly";
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

// dist/client sits next to electron/ in the packaged app (see the
// electron-builder `files` config in package.json).
const DIST_DIR = path.join(__dirname, "..", "dist", "client");

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let pendingAuthPath = null;

/**
 * Translates a `knowly://auth/callback` / `knowly://auth/reset-password`
 * deep link (emailed confirmation / reset links) into the in-app
 * path, preserving query (PKCE `?code=`) and fragment. Mirrors
 * translate_auth_deep_link in src-tauri/src/lib.rs. Anything else
 * is ignored.
 */
function translateAuthDeepLink(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "knowly:" || url.hostname !== "auth") return null;
  if (url.pathname !== "/callback" && url.pathname !== "/reset-password") return null;
  return `/auth${url.pathname}${url.search}${url.hash}`;
}

function deliverAuthPath(authPath) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingAuthPath = authPath;
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  void mainWindow.loadURL(`${APP_ORIGIN}${authPath}`);
}

function handleDeepLink(rawUrl) {
  const authPath = translateAuthDeepLink(rawUrl);
  if (authPath) deliverAuthPath(authPath);
}

// Single instance: a clicked knowly:// link must reach the running
// app, not spawn a second copy (same reason Tauri registers the
// single-instance plugin first).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const link = argv.find((arg) => arg.startsWith("knowly://"));
    if (link) handleDeepLink(link);
    else if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // macOS delivers protocol URLs via open-url, including cold start
  // before any window exists — queue until the window is ready.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  if (app.isPackaged) {
    app.setAsDefaultProtocolClient("knowly");
  }

  // Tauri invoke shim: the frontend's only native call is desktop
  // zoom (src/lib/desktop-zoom.ts -> @tauri-apps/api/webview
  // setZoom -> invoke('plugin:webview|set_webview_zoom')). Anything
  // else resolves null instead of crashing the renderer.
  ipcMain.handle("knowly:tauri-invoke", (event, cmd, args) => {
    if (cmd === "plugin:webview|set_webview_zoom") {
      const value = Number(args && args.value);
      if (Number.isFinite(value) && value > 0) {
        event.sender.setZoomFactor(value);
      }
      return null;
    }
    return null;
  });

  app.whenReady().then(() => {
    protocol.handle(APP_SCHEME, async (request) => {
      const url = new URL(request.url);
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === "/" || pathname === "") pathname = "/index.html";
      // Prevent path traversal outside dist/client.
      const filePath = path.normalize(path.join(DIST_DIR, pathname));
      if (!filePath.startsWith(DIST_DIR)) {
        return new Response("Not found", { status: 404 });
      }
      try {
        return await net.fetch(pathToFileURL(filePath).toString());
      } catch {
        // SPA fallback: client routes (/dashboard, /auth/callback, …)
        // have no file on disk; serve the shell and let the router
        // take over. Asset misses also land here, matching how the
        // Tauri asset protocol + SPA shell behave.
        return net.fetch(pathToFileURL(path.join(DIST_DIR, "index.html")).toString());
      }
    });

    mainWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      title: "Knowly",
      backgroundColor: "#FCF9F3",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    // External links (http/https) open in the system browser; the
    // app window itself only ever shows the local SPA.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    mainWindow.webContents.on("will-navigate", (event, url) => {
      if (url.startsWith(`${APP_ORIGIN}/`) || url === APP_ORIGIN) return;
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      else if (url.startsWith("knowly://")) handleDeepLink(url);
    });

    const startPath = pendingAuthPath || "/";
    pendingAuthPath = null;
    void mainWindow.loadURL(`${APP_ORIGIN}${startPath}`);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        // Re-create on dock click after all windows closed (macOS).
        mainWindow = new BrowserWindow({
          width: 1200,
          height: 800,
          title: "Knowly",
          backgroundColor: "#FCF9F3",
          webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        });
        void mainWindow.loadURL(`${APP_ORIGIN}/`);
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
