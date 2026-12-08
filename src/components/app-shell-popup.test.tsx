/**
 * AppShell popup carve-out tests.
 *
 * A `?popup=1` window renders ONLY `<main>{children}</main>` — no
 * sidebar, no sticky header, no mobile nav, no footer, no ImportPanel /
 * CommandPalette / DeveloperDashboard — while each page's own header
 * survives inside `children`. The normal (non-popup) shell keeps all of
 * that chrome. Follows the renderToStaticMarkup + memory-router pattern
 * of course-outline.test.tsx (no jsdom in this repo).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { AppShell } from "./app-shell";

vi.mock("@/store/knowly", () => ({
  useKnowly: () => ({
    state: {
      settings: {
        avatarImage: null,
        avatarEmoji: "🦊",
        displayName: "Alex",
        sidebarCollapsed: false,
        sidebarGroups: undefined,
        density: "comfortable",
        wallpaper: null,
        wallpaperOpacity: 0.5,
        wallpaperBlur: 0,
        potatoMode: false,
        developerMode: false,
      },
      progress: { lifetimeXp: 0, streak: 3 },
      decks: [],
      courses: [],
      courseProgress: {},
    },
    updateSettings: () => {},
  }),
}));

vi.mock("@/store/auth-context", () => ({
  useAuth: () => ({
    user: null,
    signOut: async () => {},
    isDemoSession: false,
    demoProfile: null,
  }),
}));

function stubWindow(search: string) {
  vi.stubGlobal("window", {
    location: {
      origin: "https://sols-knowly.vercel.app",
      href: `https://sols-knowly.vercel.app/dashboard${search}`,
      search,
      hostname: "sols-knowly.vercel.app",
    },
    open: vi.fn(),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderShell() {
  const rootRoute = createRootRoute({
    component: () => (
      <AppShell>
        <p>Popup child content</p>
      </AppShell>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/dashboard"] }),
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

describe("AppShell popup carve-out", () => {
  it("renders only <main> with the children for ?popup=1", async () => {
    stubWindow("?popup=1");
    const markup = await renderShell();
    expect(markup).toContain("Popup child content");
    expect(markup).toContain("<main");
    expect(markup).not.toContain("<aside");
    expect(markup).not.toContain("<header");
    expect(markup).not.toContain("<footer");
    expect(markup).not.toContain("<nav");
  });

  it("keeps the full shell chrome without ?popup=1", async () => {
    stubWindow("");
    const markup = await renderShell();
    expect(markup).toContain("Popup child content");
    expect(markup).toContain("<aside");
    expect(markup).toContain("<header");
    expect(markup).toContain("<footer");
  });
});
