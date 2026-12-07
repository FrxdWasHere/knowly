/**
 * Dashboard launcher grid: every tile is a working link (or button for
 * action tiles), labels render, and the Daily Review badge only appears
 * when cards are actually due.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { Brain, Library } from "lucide-react";
import { LauncherGrid } from "./launcher";
import type { LauncherIconDef } from "@/lib/dashboard-launcher";

const ICONS: LauncherIconDef[] = [
  { id: "review", label: "Daily Review", to: "/review", icon: Brain, tone: "bg-block-sky" },
  { id: "decks", label: "Deck Library", to: "/decks", icon: Library, tone: "bg-block-coral" },
  {
    id: "import",
    label: "Import",
    to: "/import",
    icon: Library,
    tone: "bg-block-lemon",
    onClick: () => {},
  },
];

async function renderGrid(icons: LauncherIconDef[], dueCount?: number): Promise<string> {
  const rootRoute = createRootRoute({ component: Outlet });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <LauncherGrid icons={icons} dueCount={dueCount} />,
  });
  const reviewRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "review",
    component: () => null,
  });
  const decksRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "decks",
    component: () => null,
  });
  const importRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "import",
    component: () => null,
  });
  const routeTree = rootRoute.addChildren([indexRoute, reviewRoute, decksRoute, importRoute]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

describe("LauncherGrid", () => {
  it("renders a link per icon with its label and destination", async () => {
    const html = await renderGrid(ICONS);
    expect(html).toContain('href="/review"');
    expect(html).toContain('href="/decks"');
    expect(html).toContain("Daily Review");
    expect(html).toContain("Deck Library");
    expect(html).toContain("Import");
  });

  it("renders action tiles as buttons, not links", async () => {
    const html = await renderGrid(ICONS);
    expect(html).not.toContain('href="/import"');
    expect(html).toContain("<button");
  });

  it("shows the due-count badge on Daily Review only when cards are due", async () => {
    const withDue = await renderGrid(ICONS, 5);
    expect(withDue).toContain(">5<");
    const withoutDue = await renderGrid(ICONS, 0);
    expect(withoutDue).not.toContain(">5<");
    expect(withoutDue).not.toContain("cards due");
  });

  it("caps the badge at 99+", async () => {
    const html = await renderGrid(ICONS, 120);
    expect(html).toContain("99+");
  });

  it("renders the due-count badge with the primary-foreground token, not white", async () => {
    // White 10px text on the dark-mode primary (lightened coral) measures
    // 3.04:1; text-primary-foreground measures 6.09:1. In light mode both
    // pass, so the token is the only correct choice in both themes.
    const html = await renderGrid(ICONS, 5);
    expect(html).toContain("text-primary-foreground");
    expect(html).not.toContain("text-white");
  });
});
