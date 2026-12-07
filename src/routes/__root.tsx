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
import { useEffect, type ReactNode } from "react";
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
import { watchServiceWorkerUpdates } from "@/lib/service-worker-update";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    // Report error to console only — no Lovable telemetry
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Try again
          </Button>
          <Button asChild variant="outline">
            <a href="/">Go home</a>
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
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Knowly — Local study dashboard" },
      { name: "theme-color", content: "#FF6B6B" },
      {
        name: "description",
        content:
          "Track XP, streaks, weak topics and decks in Knowly — a study workspace for AI-generated JSON question banks, stored in your browser.",
      },
      { name: "author", content: "Frederic Liam De Guzman" },
      { property: "og:title", content: "Knowly — Local study dashboard" },
      {
        property: "og:description",
        content:
          "Track XP, streaks, weak topics and decks in Knowly — a study workspace for AI-generated JSON question banks, stored in your browser.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@knowlyapp" },
      { name: "twitter:title", content: "Knowly — Local study dashboard" },
      {
        name: "twitter:description",
        content:
          "Track XP, streaks, weak topics and decks in Knowly — a study workspace for AI-generated JSON question banks, stored in your browser.",
      },
      {
        property: "og:image",
        content:
          "/favicon.png",
      },
      {
        name: "twitter:image",
        content:
          "/favicon.png",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // No Google Fonts link: the brand fonts are self-hosted via
      // @fontsource (see the @imports at the top of src/styles.css), so
      // the app renders offline with no third-party font request (#115).
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/knowly-icon.png" },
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

  useEffect(() => {
    if (import.meta.env.DEV || !("serviceWorker" in navigator)) return;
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
    void navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(__KNOWLY_VERSION__)}`, { scope: "/" })
      .then((registration) => {
        if (cancelled) return;
        stopWatching = watchServiceWorkerUpdates(registration, {
          onUpdateReady: promptReload,
        });
      })
      .catch((error: unknown) => {
        console.error("[PWA] Could not register offline support:", error);
      });
    // Item 149: ask the browser to keep Knowly's stored library from
    // being evicted under disk pressure. Best-effort — the call can be
    // denied, and the app works either way.
    if (navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => undefined);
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
      <AppInstallProvider>
        <AuthProvider>
          <KnowlyProvider>
            <CloudSyncProvider>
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
    </QueryClientProvider>
  );
}
