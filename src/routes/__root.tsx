import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import appCss from "../styles.css?url";
import { KnowlyProvider } from "@/store/knowly";
import { AuthProvider } from "@/store/auth";
import { CloudSyncProvider } from "@/store/cloud-sync";
import { Toaster } from "../components/ui/sonner";
import { AppStatusBanners } from "@/components/app-status-banners";
import { IosInstallSheet } from "@/components/ios-install-sheet";
import { AppInstallProvider } from "@/components/app-install";
import { Button } from "@/components/ui/button";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/theme-dom";
import { LEGACY_POLYFILL_SCRIPT } from "@/lib/legacy-polyfills";
import { shouldFillRuntimeCache, watchServiceWorkerUpdates } from "@/lib/service-worker-update";
import { installDesktopZoom } from "@/lib/desktop-zoom";
import { SITE_NAME, canonicalUrl, socialImageMeta } from "@/lib/site-metadata";
import { Theme as AstryxTheme } from "@astryxdesign/core/theme";
import { themes as astryxThemes, defaultThemeSlug as astryxDefaultTheme } from "@/astryx-themes";
import { isChunkLoadError, readErrorHomeSignals, resolveErrorHomeHref } from "@/lib/error-home";
import { RouteTenBar } from "@/features/route-ten/RouteTenBar";
import { SkipLink } from "@/components/skip-link";

function NotFoundComponent() {
  return (
    <div className="grid min-h-screen place-items-center px-4 py-16">
      <div className="panel w-full max-w-md p-8 text-center sm:p-10">
        <p className="eyebrow">404</p>
        <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground">
          This page wandered off
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          The page you're looking for doesn't exist or has been moved. Your study space is still
          right where you left it.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link to="/dashboard">Open Knowly</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
        <p className="mt-5 text-sm">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
          >
            Back to the homepage
          </Link>
        </p>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  // Signed-in / demo / local users go back to their dashboard, never
  // the landing page (Fred, 15 Dec 2026, from the Friends crash).
  const [homeHref, setHomeHref] = useState(() => resolveErrorHomeHref(readErrorHomeSignals()));
  useEffect(() => {
    // Local-account state lives in IndexedDB, which the sync check
    // cannot read; upgrade the link when it turns out to exist.
    let cancelled = false;
    void import("@/lib/storage")
      .then((storage) => storage.getItem("studyforge.state.v1"))
      .then((raw) => {
        if (!cancelled && raw !== null) setHomeHref("/dashboard");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const chunkError = isChunkLoadError(error);
  useEffect(() => {
    // Report error to console only — no Lovable telemetry
    if (!chunkError) return;
    // Stale bundle after a deploy: a lazy route chunk no longer
    // exists. Reload once per path to fetch the current bundle
    // instead of stranding the user on this page.
    try {
      const key = `knowly.chunk-reload.${window.location.pathname}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    window.location.reload();
  }, [error, chunkError]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {chunkError
            ? "Knowly was updated while this tab was open. Reloading to get the latest version…"
            : "Something went wrong on our end. You can try refreshing or head back home."}
        </p>
        {/* Desktop has no visible console, so a boot crash there is
            undiagnosable from the UI alone (Monterey WKWebView, Dec
            2026). Show the raw message in the Tauri shell only; the
            web keeps the generic copy. */}
        {typeof window !== "undefined" &&
        Boolean((window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) &&
        error instanceof Error &&
        error.message ? (
          <p className="mt-3 break-words font-mono text-xs text-muted-foreground">
            {error.name}: {error.message}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              if (chunkError) {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
          >
            Try again
          </Button>
          <Button asChild variant="outline">
            <a href={homeHref}>Go home</a>
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
      },
      { title: "Knowly — A study app that gets you" },
      // Warm daylight paper, matching the --background token. One
      // meta, rewritten by the theme bootstrap / applyThemeToRoot to
      // the APPLIED theme — a prefers-color-scheme split would follow
      // the OS and leak a light chrome strip over an in-app dark UI.
      { name: "theme-color", content: "#FCF9F3" },
      {
        name: "description",
        content:
          "A free study workspace for your notes, flashcards, and reviews. Keep your library on your device, or sign in to sync it across devices. Free, with no subscription.",
      },
      { name: "author", content: "Frederic Liam De Guzman" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:title", content: "Knowly — A study app that gets you" },
      {
        property: "og:description",
        content:
          "Notes, flashcards, and reviews in one free study space. Local-first, with optional account sync.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: canonicalUrl("/") },
      { name: "twitter:card", content: "summary_large_image" },
      // No twitter:site: the @knowlyapp handle's ownership is unconfirmed
      // (production-readiness audit); re-add only once Fred verifies it.
      { name: "twitter:title", content: "Knowly — A study app that gets you" },
      {
        name: "twitter:description",
        content:
          "Notes, flashcards, and reviews in one free study space. Local-first, with optional account sync.",
      },
      ...socialImageMeta(),
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // No Google Fonts link: the brand fonts are self-hosted via
      // @fontsource (see the @imports at the top of src/styles.css), so
      // the app renders offline with no third-party font request (#115).
      { rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { rel: "icon", href: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { rel: "icon", href: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: LEGACY_POLYFILL_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // Desktop zoom: Ctrl+scroll / Ctrl+plus/minus / Ctrl+0 in the Tauri
  // app, persisted on this device. No-op on the web.
  useEffect(() => installDesktopZoom(), []);

  // SkipLink (mounted below for every route) targets #main-content,
  // but some pages' <main> carries no id (legal pages, auth callback /
  // reset-password, share pages). Guarantee the target exists: when no
  // element has the id, promote the page's first <main> to it. Pages
  // that already provide the target are untouched, and the observer
  // re-checks as routes swap their main element.
  useEffect(() => {
    const ensureTarget = () => {
      if (document.getElementById("main-content")) return;
      const main = document.querySelector("main");
      if (!main) return;
      main.id = "main-content";
      if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
    };
    ensureTarget();
    const observer = new MutationObserver(ensureTarget);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // No service worker in the Tauri shell: assets are local, and
    // WKWebView on the tauri:// origin can throw synchronously from
    // register() instead of rejecting (Monterey boot crash suspect).
    const inTauri = Boolean(
      (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
    );
    if (import.meta.env.DEV || inTauri || !("serviceWorker" in navigator)) return;
    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    // A tab that stays open keeps running its old bundle after a deploy
    // (#114): the new worker installs underneath via skipWaiting +
    // clients.claim(), so prompt for a reload instead of silently
    // staying stale. The fixed toast id keeps the prompt from stacking.
    const promptReload = () => {
      toast("A new version of Knowly is ready", {
        id: "sw-update-ready",
        description: "Reload to get the latest fixes and features.",
        duration: Infinity,
        action: {
          label: "Reload",
          onClick: () => window.location.reload(),
        },
      });
    };
    // register() can also throw synchronously on some WebKit builds
    // instead of rejecting; normalise both shapes to a rejection the
    // .catch below already handles.
    let registrationPromise: Promise<ServiceWorkerRegistration>;
    try {
      registrationPromise = navigator.serviceWorker.register(
        `/sw.js?v=${encodeURIComponent(__KNOWLY_VERSION__)}`,
        { scope: "/" },
      );
    } catch (error) {
      registrationPromise = Promise.reject(error);
    }
    void registrationPromise
      .then((registration) => {
        if (cancelled) return;
        stopWatching = watchServiceWorkerUpdates(registration, {
          onUpdateReady: promptReload,
        });
        // Wave D: install precaches the shell only; fill the runtime
        // cache with the remaining chunks once the page is idle, so
        // offline stays complete without install paying for it all.
        // Skipped on data-saver / 2g (see shouldFillRuntimeCache).
        const connection = (
          navigator as Navigator & {
            connection?: { saveData?: boolean; effectiveType?: string };
          }
        ).connection;
        if (shouldFillRuntimeCache(connection)) {
          const fill = () => {
            const worker = registration.active ?? navigator.serviceWorker.controller;
            worker?.postMessage({ type: "knowly-fill-runtime-cache" });
          };
          if ("requestIdleCallback" in window) {
            window.requestIdleCallback(fill, { timeout: 10_000 });
          } else {
            setTimeout(fill, 3_000);
          }
        }
      })
      .catch((error: unknown) => {
        console.error("[PWA] Could not register offline support:", error);
      });
    // Item 149: ask the browser to keep Knowly's stored library from
    // being evicted under disk pressure. Best-effort — the call can be
    // denied, and the app works either way.
    try {
      if (navigator.storage?.persist) {
        void navigator.storage.persist().catch(() => undefined);
      }
    } catch {
      // Best-effort only; a synchronous throw must not reach the
      // error boundary.
    }
    // Check for an update whenever the tab comes back into use — a tab
    // left open for hours should not wait for the browser's own
    // (up to 24h) update check.
    const checkForUpdate = () => {
      if (document.hidden) return;
      void navigator.serviceWorker
        .getRegistration()
        .then((registration) => {
          if (registration) return registration.update();
          return undefined;
        })
        .catch(() => undefined);
    };
    window.addEventListener("focus", checkForUpdate);
    document.addEventListener("visibilitychange", checkForUpdate);
    return () => {
      cancelled = true;
      stopWatching?.();
      window.removeEventListener("focus", checkForUpdate);
      document.removeEventListener("visibilitychange", checkForUpdate);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AstryxTheme theme={astryxThemes[astryxDefaultTheme]}>
        <AppInstallProvider>
          <AuthProvider>
            <KnowlyProvider>
              <CloudSyncProvider>
                {/* Route 10x10 bar for public routes; app routes mount
                    their own inside the authenticated layout. */}
                <SkipLink />
                <RouteTenBar scope="public" />
                {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
                <Outlet />
                <Toaster position="top-right" />
                {/* Item 146: update prompt + offline banner. Item 149: iOS install sheet. */}
                <AppStatusBanners />
                <IosInstallSheet />
              </CloudSyncProvider>
            </KnowlyProvider>
          </AuthProvider>
        </AppInstallProvider>
      </AstryxTheme>
    </QueryClientProvider>
  );
}
