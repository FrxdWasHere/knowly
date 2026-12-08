/**
 * AppPage must never render the limited (shared) shell for authenticated
 * routes — even when the module/deck id starts with `shared-`.
 *
 * Regression context: opening a share link (`/share/$token`) saves a
 * viewer copy in the library with id `shared-<token>` (see
 * ensureModuleCopy / ensureDeckCopy in shared-resource-view.tsx), so
 * opening that copy from the library is a normal authenticated visit —
 * but AppPage used to decide the shell purely by the `shared-` prefix
 * and showed the limited view. Fred's rule: the only way to reach the
 * limited view is through the share link itself, which passes its own
 * `sharedView` prop to AppShell and never goes through AppPage.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { AppPage } from "@/components/app-page";
import { DEFAULT_STATE } from "@/lib/defaults";

vi.mock("@/store/knowly", () => ({
  useKnowly: () => ({
    state: { ...DEFAULT_STATE, onboardingComplete: true },
    hydrated: true,
    updateModuleProgress: vi.fn(),
    recordSession: vi.fn(),
    updateSettings: vi.fn(),
  }),
}));

vi.mock("@/store/auth-context", () => ({
  useAuth: () => ({
    configured: false,
    user: null,
    isDemoSession: false,
    signOut: vi.fn(),
    demoProfile: null,
  }),
}));

vi.mock("@/store/cloud-sync-context", () => ({
  useCloudSync: () => ({ status: "signed-out" }),
}));

async function renderAppPageAt(path: string, childText: string) {
  const rootRoute = createRootRoute({ component: Outlet });
  const moduleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "modules/$moduleId",
    component: () => <AppPage>{childText}</AppPage>,
  });
  const deckRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "decks/$deckId",
    component: () => <AppPage>{childText}</AppPage>,
  });
  const routeTree = rootRoute.addChildren([moduleRoute, deckRoute]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

describe("AppPage: shared-<token> library copies render the full shell", () => {
  it("a shared- module id renders the full sidebar, not the limited module view", async () => {
    const html = await renderAppPageAt("/modules/shared-abc123", "Module body");
    expect(html).toContain("Module body");
    // Full-shell nav groups…
    expect(html).toContain("Dashboard");
    expect(html).toContain("Deck Library");
    // …and none of the limited module sidebar.
    expect(html).not.toContain("This module");
    expect(html).not.toContain("Module tools");
    expect(html).not.toContain("Export JSON");
    expect(html).not.toContain("Mark complete");
  });

  it("a shared- deck id renders the full sidebar, not the limited deck view", async () => {
    const html = await renderAppPageAt("/decks/shared-xyz789", "Deck body");
    expect(html).toContain("Deck body");
    expect(html).toContain("Dashboard");
    expect(html).toContain("Deck Library");
    expect(html).not.toContain("This deck");
    expect(html).not.toContain("Study this deck");
    expect(html).not.toContain("Deck tools");
  });

  it("a plain module id still renders the full shell", async () => {
    const html = await renderAppPageAt("/modules/module-1", "Module body");
    expect(html).toContain("Module body");
    expect(html).toContain("Dashboard");
    expect(html).not.toContain("This module");
  });
});

describe("AppPage: no shared- prefix detection remains", () => {
  it("the source never branches on a shared- id or passes sharedView", () => {
    const source = readFileSync(new URL("./app-page.tsx", import.meta.url), "utf8");
    expect(source).not.toContain('startsWith("shared-")');
    // AppPage must not pass a sharedView prop to AppShell (the comment
    // may mention the word, so match the prop syntax, not the bare word).
    expect(source).not.toContain("sharedView=");
    expect(source).not.toContain("sharedDeckId");
    expect(source).not.toContain("sharedModuleId");
    // The onboarding redirect still fires whenever a destination resolves.
    expect(source).toContain('if (destination === "/onboarding")');
    expect(source).toContain("resolveOnboardingRoute");
    // The share route owns the limited view — it still passes sharedView.
    const shareSource = readFileSync(
      new URL("./share/shared-resource-view.tsx", import.meta.url),
      "utf8",
    );
    expect(shareSource).toContain("sharedView={");
  });
});
