/**
 * Router-integration regression tests for R-1/R-2 (social P0).
 *
 * R-1: duels/live child routes never mounted because the parents
 * (duels.tsx, duels.$duelId.tsx, live.tsx) rendered no <Outlet /> —
 * navigating to a duel/room changed the URL and kept showing the
 * list/hub. R-2: /study-rooms/$code lost its code because the parent
 * beforeLoad redirected unconditionally before the child could run.
 *
 * These tests assemble the REAL route objects with the same parentage
 * routeTree.gen.ts generates (data layer mocked, effects don't run in
 * static markup, so each page shows its loading state) and assert the
 * child content — not the parent list/hub — renders at child URLs.
 */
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

vi.mock("@/components/app-page", () => ({
  AppPage: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/app-shell", () => ({
  PageHeader: ({ title, description }: { title: string; description?: string }) =>
    `${title} — ${description ?? ""}`,
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/components/ui/input", () => ({ Input: () => null }));
vi.mock("@/components/ui/select", () => ({
  Select: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/store/knowly", () => ({
  useKnowly: () => ({
    state: { decks: [], settings: { displayName: "Player" } },
    recordSession: vi.fn(),
    addDeck: vi.fn(),
  }),
}));
vi.mock("@/lib/social/social-client", () => ({
  isSocialConfigured: () => false,
  getCurrentUserId: () => Promise.resolve(null),
}));
vi.mock("@/lib/social/duels", () => ({
  createRematch: vi.fn(),
  isStuckDuel: () => false,
  listMyDuels: vi.fn(),
  markDuelExpired: vi.fn(),
  repairStuckDuel: vi.fn(),
  cancelDuel: vi.fn(),
  declineDuel: vi.fn(),
  getDuel: vi.fn(),
  getHeadToHead: vi.fn(),
  submitDuelResult: vi.fn(),
}));
vi.mock("@/lib/social/rivalry-seasons", () => ({
  hasLoggedRivalrySeasonEnd: () => true,
  logRivalrySeasonEnd: vi.fn(),
  rivalrySeasonBoard: () => [],
}));
vi.mock("@/lib/social-helpers", () => ({
  previousRivalrySeasonKey: () => "2026-11",
  isMyTurnToPlay: () => false,
  duelOpponentId: () => null,
  hasPlayedDuel: () => false,
  headToHeadStats: () => null,
  selectDuelQuestions: () => [],
}));
vi.mock("@/components/social/duel-views", () => ({
  CreateDuelForm: () => null,
  DuelCard: () => null,
  RivalryList: () => null,
  RivalrySeasonBoard: () => null,
  DuelResultTable: () => null,
  DuelStatusBadge: () => null,
  HeadToHeadCard: () => null,
}));
vi.mock("@/components/social/profile-chip", () => ({
  useProfiles: () => ({ profiles: new Map() }),
  VerifiedBadge: () => null,
  profileName: () => "Player",
}));
vi.mock("@/components/social/social-data", () => ({
  duelUserIds: () => [],
  loadFriendOptions: vi.fn(),
}));
vi.mock("@/lib/social-sync", () => ({ maybeAwardDuelWinBonus: () => false }));
vi.mock("@/lib/social/activity", () => ({ logActivityEvent: vi.fn() }));
vi.mock("@/lib/duel-snapshot", () => ({ ensureDuelDeck: vi.fn() }));
vi.mock("@/components/quiz/quiz-engine", () => ({ QuizEngine: () => null }));
vi.mock("@/lib/social", () => ({
  createRoom: vi.fn(),
  getCurrentUserId: () => Promise.resolve(null),
  getRoom: vi.fn(),
  isSocialConfigured: () => false,
  joinRoomByCode: vi.fn(),
  validateInviteCode: (code: string) =>
    code.length === 6 ? { ok: true, normalized: code } : { ok: false },
}));
vi.mock("@/components/live/live-snapshot", () => ({ createRoomSnapshot: vi.fn() }));
vi.mock("@/components/live/live-room", () => ({ LiveRoom: () => null }));

import { Route as DuelsImport } from "./duels";
import { Route as DuelIdImport } from "./duels.$duelId";
import { Route as DuelPlayImport } from "./duels.$duelId.play";
import { Route as LiveImport } from "./live";
import { Route as LiveCodeImport } from "./live.$code";
import { Route as StudyRoomsImport } from "./study-rooms";
import { Route as StudyRoomsCodeImport } from "./study-rooms.$code";

/* eslint-disable @typescript-eslint/no-explicit-any */
function buildRouter(path: string) {
  const rootRoute = createRootRoute({ component: Outlet });
  const layoutRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_authenticated",
    component: Outlet,
  } as any);
  const chatRoute = createRoute({
    getParentRoute: () => layoutRoute,
    path: "/chat",
    validateSearch: (search: Record<string, unknown>) => ({
      room: typeof search.room === "string" ? search.room : undefined,
      rooms: search.rooms === true ? true : undefined,
    }),
    component: () => "ChatStub",
  } as any);

  const duelsRoute = (DuelsImport as any).update({
    id: "/duels",
    path: "/duels",
    getParentRoute: () => layoutRoute,
  });
  const duelIdRoute = (DuelIdImport as any).update({
    id: "/$duelId",
    path: "/$duelId",
    getParentRoute: () => duelsRoute,
  });
  const duelPlayRoute = (DuelPlayImport as any).update({
    id: "/play",
    path: "/play",
    getParentRoute: () => duelIdRoute,
  });
  const liveRoute = (LiveImport as any).update({
    id: "/live",
    path: "/live",
    getParentRoute: () => layoutRoute,
  });
  const liveCodeRoute = (LiveCodeImport as any).update({
    id: "/$code",
    path: "/$code",
    getParentRoute: () => liveRoute,
  });
  const studyRoomsRoute = (StudyRoomsImport as any).update({
    id: "/study-rooms",
    path: "/study-rooms",
    getParentRoute: () => layoutRoute,
  });
  const studyRoomsCodeRoute = (StudyRoomsCodeImport as any).update({
    id: "/$code",
    path: "/$code",
    getParentRoute: () => studyRoomsRoute,
  });

  const routeTree = rootRoute.addChildren([
    layoutRoute.addChildren([
      chatRoute,
      duelsRoute.addChildren([duelIdRoute.addChildren([duelPlayRoute])]),
      liveRoute.addChildren([liveCodeRoute]),
      studyRoomsRoute.addChildren([studyRoomsCodeRoute]),
    ]),
  ]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  } as any);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

async function renderAt(path: string) {
  const router = buildRouter(path);
  await router.load();
  const html = renderToStaticMarkup(<RouterProvider router={router} />);
  return { router, html };
}

describe("R-1: duels/live child routes mount through the parent Outlet", () => {
  it("/duels renders the list", async () => {
    const { html } = await renderAt("/duels");
    expect(html).toContain("Loading your duels");
  });

  it("/duels/$duelId renders the duel detail, not the list", async () => {
    const { html } = await renderAt("/duels/duel-1");
    expect(html).toContain("Loading the duel");
    expect(html).not.toContain("Loading your duels");
  });

  it("/duels/$duelId/play renders the play screen, not detail or list", async () => {
    const { html } = await renderAt("/duels/duel-1/play");
    expect(html).toContain("Loading your duel deck");
    expect(html).not.toContain("Loading the duel…");
    expect(html).not.toContain("Loading your duels");
  });

  it("/live renders the hub", async () => {
    const { html } = await renderAt("/live");
    expect(html).toContain("Live Rooms");
  });

  it("/live/$code renders the room, not the hub", async () => {
    const { html } = await renderAt("/live/ABC123");
    expect(html).toContain("Joining room ABC123");
  });
});

describe("R-2: study-rooms redirects keep the code", () => {
  // beforeLoad redirects are followed by the mounted client router;
  // in this node/SSR test env navigate() is a no-op, so assert the
  // real routes' beforeLoad behaviour directly (the R-1 tests above
  // cover the mounted-tree rendering).
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const parentBeforeLoad = (StudyRoomsImport as any).options.beforeLoad;
  const childBeforeLoad = (StudyRoomsCodeImport as any).options.beforeLoad;

  function redirectOptions(fn: () => void) {
    try {
      fn();
    } catch (thrown) {
      return (thrown as any).options;
    }
    throw new Error("expected beforeLoad to throw a redirect");
  }

  it("bare /study-rooms redirects to the chat rooms hub", () => {
    const options = redirectOptions(() =>
      parentBeforeLoad({ location: { pathname: "/study-rooms" } }),
    );
    expect(options.to).toBe("/chat");
    expect(options.search).toMatchObject({ rooms: true });
  });

  it("mixed-case bare /Study-Rooms still redirects (router matching is case-insensitive)", () => {
    const options = redirectOptions(() =>
      parentBeforeLoad({ location: { pathname: "/Study-Rooms/" } }),
    );
    expect(options.to).toBe("/chat");
    expect(options.search).toMatchObject({ rooms: true });
    // A mixed-case base WITH a code still falls through to the child.
    expect(() => parentBeforeLoad({ location: { pathname: "/Study-Rooms/ABC123" } })).not.toThrow();
  });

  it("parent does not pre-empt /study-rooms/$code (the R-2 bug)", () => {
    expect(() => parentBeforeLoad({ location: { pathname: "/study-rooms/ABC123" } })).not.toThrow();
  });

  it("child redirects to that room in chat, code intact", () => {
    const options = redirectOptions(() => childBeforeLoad({ params: { code: "ABC123" } }));
    expect(options.to).toBe("/chat");
    expect(options.search).toMatchObject({ room: "ABC123" });
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */
});
