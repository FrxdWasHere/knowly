const VERSION = new URL(self.location.href).searchParams.get("v") ?? "dev";
const STATIC_CACHE = `knowly-static-${VERSION}`;
const PAGE_CACHE = `knowly-pages-${VERSION}`;
const PRECACHE_URL = `/knowly-precache.json?v=${encodeURIComponent(VERSION)}`;
const CORE_ASSETS = ["/manifest.webmanifest", "/knowly-icon.png", "/favicon.png"];
// Demo profile/social data (~2.79 MB gzip): NOT install-precached and
// NOT idle-filled — every visitor used to pay that download and quota
// for a demo most never open. Served cache-first here. After a
// successful demo entry the page itself writes both responses into
// STATIC_CACHE via Cache Storage (cacheDemoAssetsForOffline in
// src/lib/demo-session.ts), which also works when entry precedes SW
// control — this fetch handler's runtime caching is the backstop for
// entries made while controlled. Either way later demo entries load
// offline. Tradeoff: a never-entered demo needs network once.
const DEMO_ASSETS = ["/sample-profile.json", "/sample-social.json"];
const CORE_PAGES = ["/", "/dashboard"];
const CACHES_TO_KEEP = new Set([STATIC_CACHE, PAGE_CACHE]);

function isSensitivePath(pathname) {
  return (
    pathname === "/login" ||
    pathname === "/account" ||
    pathname.startsWith("/share/") ||
    pathname.startsWith("/share-preview/") ||
    pathname.startsWith("/auth/") ||
    pathname === "/auth"
  );
}

function pageCacheKey(requestUrl) {
  const url = new URL(requestUrl);
  url.search = "";
  url.hash = "";
  return url.href;
}

function isCacheablePage(pathname, response) {
  if (!response.ok || isSensitivePath(pathname)) return false;
  const cacheControl = response.headers.get("Cache-Control") ?? "";
  return !/(?:^|,)\s*(?:no-store|private)\b/i.test(cacheControl);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const manifestResponse = await fetch(PRECACHE_URL, { cache: "no-store" });
      if (!manifestResponse.ok) {
        throw new Error(`Could not load the offline asset list: ${manifestResponse.status}`);
      }

      const manifest = await manifestResponse.json();
      if (
        !Array.isArray(manifest.assets) ||
        manifest.assets.some((asset) => typeof asset !== "string")
      ) {
        throw new Error("The offline asset list is invalid.");
      }

      const staticCache = await caches.open(STATIC_CACHE);
      const assetUrls = [...new Set([...CORE_ASSETS, ...manifest.assets])];
      // Fault-tolerant precache (#113): one bad asset used to throw here
      // and kill the whole install, so a single 404 meant zero offline
      // support. Each asset is now attempted on its own — failures are
      // logged and skipped, and only a failed CORE asset fails the
      // install (the app cannot work offline without those).
      const skipped = [];
      for (let index = 0; index < assetUrls.length; index += 20) {
        await Promise.all(
          assetUrls.slice(index, index + 20).map(async (url) => {
            try {
              const response = await fetch(url, { cache: "reload" });
              if (!response.ok) throw new Error(`Could not cache ${url}: ${response.status}`);
              await staticCache.put(url, response);
            } catch (error) {
              if (CORE_ASSETS.includes(url)) throw error;
              skipped.push(url);
              console.warn(`[PWA] Skipping offline asset ${url}:`, error);
            }
          }),
        );
      }
      if (skipped.length > 0) {
        console.warn(`[PWA] ${skipped.length} offline asset(s) skipped:`, skipped);
      }

      const pageCache = await caches.open(PAGE_CACHE);
      for (const path of CORE_PAGES) {
        const response = await fetch(path, { cache: "reload" });
        if (isCacheablePage(path, response)) await pageCache.put(path, response);
      }

      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith("knowly-") && !CACHES_TO_KEEP.has(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isSensitivePath(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (isCacheablePage(url.pathname, response)) {
            const cache = await caches.open(PAGE_CACHE);
            await cache.put(pageCacheKey(request.url), response.clone());
          }
          return response;
        } catch (error) {
          const cache = await caches.open(PAGE_CACHE);
          const cachedPage = await cache.match(pageCacheKey(request.url));
          const fallback = cachedPage ?? (await cache.match("/"));
          if (fallback) return fallback;
          throw error;
        }
      })(),
    );
    return;
  }

  if (
    url.pathname.startsWith("/assets/") ||
    CORE_ASSETS.includes(url.pathname) ||
    DEMO_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response.ok) {
          // A quota rejection must not turn a successful fetch into a
          // failure; the response is returned either way.
          try {
            await cache.put(request, response.clone());
          } catch {
            // Runtime caching is best-effort under quota pressure.
          }
        }
        return response;
      })(),
    );
  }
});

// Idle fill (Wave D): install precaches only the shell. Demo JSON is
// excluded from the fill on purpose (see DEMO_ASSETS above) — the
// manifest lists it under `demo`, never `runtime`, and the filter
// below keeps it out even if a stale manifest mixes it in.
// The page asks for this once it is idle (and not on a data-saver /
// 2g connection) so route/print/worker chunks still land in the
// runtime cache for offline use — just not on the install path.
// Fault-tolerant like install: a failed asset is skipped, never fatal.
let runtimeFillStarted = false;
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "knowly-fill-runtime-cache") return;
  if (runtimeFillStarted) return;
  runtimeFillStarted = true;
  event.waitUntil(
    (async () => {
      try {
        const manifestResponse = await fetch(PRECACHE_URL, { cache: "no-store" });
        if (!manifestResponse.ok) return;
        const manifest = await manifestResponse.json();
        if (!Array.isArray(manifest.runtime)) return;
        const staticCache = await caches.open(STATIC_CACHE);
        const missing = [];
        for (const url of manifest.runtime) {
          if (typeof url !== "string" || DEMO_ASSETS.includes(url)) continue;
          if (!(await staticCache.match(url))) missing.push(url);
        }
        for (let index = 0; index < missing.length; index += 4) {
          await Promise.all(
            missing.slice(index, index + 4).map(async (url) => {
              try {
                const response = await fetch(url);
                if (response.ok) await staticCache.put(url, response);
              } catch {
                // Offline mid-fill or a stale asset: runtime caching
                // on first use still covers it later.
              }
            }),
          );
        }
      } catch {
        // Best-effort only; never surface as an app error.
      }
    })(),
  );
});

self.addEventListener("push", (event) => {
  const data = (() => {
    try {
      return event.data ? event.data.json() : null;
    } catch {
      return null;
    }
  })();
  const title = (data && data.title) || "Knowly";
  const body = (data && data.body) || "New message in chat";
  const threadId = data && data.threadId;
  const url = (data && data.url) || "/chat";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: threadId ? `knowly-chat:${threadId}` : "knowly-chat",
      data: { url, threadId: threadId ?? null },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/chat";
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = allClients.find((client) => client.url.includes("/chat"));
      if (existing) {
        await existing.focus();
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
