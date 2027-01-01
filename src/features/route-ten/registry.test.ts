import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { matchRoute, relatedHref, ROUTE_TEN_BY_ID, ROUTE_TEN_REGISTRY } from "./registry";
import {
  addSavedLink,
  buildRouteContextExport,
  checklistItems,
  emptyRouteTenState,
  formatElapsed,
  isPinned,
  parseRouteTenState,
  recordVisit,
  routeContextToMarkdown,
  setNote,
  timerElapsedMs,
  toggleChecklistItem,
  togglePin,
} from "./store";

const ALL_QOL = [
  "breadcrumb",
  "copy-link",
  "pin-route",
  "recents",
  "shortcut-help",
  "command-actions",
  "empty-guidance",
  "error-retry-report",
  "focus-width",
  "back-to-top",
  "search-within",
  "outline-jump",
  "text-size",
  "skip-links",
];
const ALL_EXPANSIONS = [
  "activity-log",
  "route-notes",
  "export-context",
  "related-routes",
  "next-action",
  "templates",
  "sync-status",
  "session-timer",
  "goal-link",
  "print-view",
  "share-summary",
  "checklist",
  "saved-links",
  "insights",
];

describe("route-ten registry completeness", () => {
  it("covers exactly 87 route nodes with unique ids", () => {
    expect(ROUTE_TEN_REGISTRY).toHaveLength(87);
    expect(new Set(ROUTE_TEN_REGISTRY.map((e) => e.id)).size).toBe(87);
    expect(ROUTE_TEN_BY_ID.has("__root")).toBe(true);
    expect(ROUTE_TEN_BY_ID.has("/_authenticated")).toBe(true);
  });

  it("matches every fullPath in the generated route tree", () => {
    const treePath = fileURLToPath(new URL("../../routeTree.gen.ts", import.meta.url));
    const tree = readFileSync(treePath, "utf8");
    const fullPaths = [...new Set([...tree.matchAll(/fullPath: '([^']+)'/g)].map((m) => m[1]))];
    expect(fullPaths).toHaveLength(85);
    for (const fullPath of fullPaths) {
      expect(ROUTE_TEN_BY_ID.has(fullPath), `missing registry entry for ${fullPath}`).toBe(true);
    }
    const pageIds = ROUTE_TEN_REGISTRY.map((e) => e.id).filter(
      (id) => id !== "__root" && id !== "/_authenticated",
    );
    expect(pageIds.sort()).toEqual([...fullPaths].sort());
  });

  it("gives every route exactly 10 QoL + 10 expansions, kinds unique per route", () => {
    for (const entry of ROUTE_TEN_REGISTRY) {
      expect(entry.qol, entry.id).toHaveLength(10);
      expect(entry.expansions, entry.id).toHaveLength(10);
      expect(new Set(entry.qol.map((f) => f.kind)).size, entry.id).toBe(10);
      expect(new Set(entry.expansions.map((f) => f.kind)).size, entry.id).toBe(10);
      for (const feature of [...entry.qol, ...entry.expansions]) {
        expect(feature.label.length, `${entry.id} ${feature.kind}`).toBeGreaterThan(0);
        expect(feature.detail.length, `${entry.id} ${feature.kind}`).toBeGreaterThan(0);
      }
    }
    const totalQol = ROUTE_TEN_REGISTRY.reduce((n, e) => n + e.qol.length, 0);
    const totalExpansions = ROUTE_TEN_REGISTRY.reduce((n, e) => n + e.expansions.length, 0);
    expect(totalQol).toBe(870);
    expect(totalExpansions).toBe(870);
  });

  it("uses every primitive kind somewhere and no unknown kinds", () => {
    const usedQol = new Set(ROUTE_TEN_REGISTRY.flatMap((e) => e.qol.map((f) => f.kind)));
    const usedExpansions = new Set(
      ROUTE_TEN_REGISTRY.flatMap((e) => e.expansions.map((f) => f.kind)),
    );
    expect([...usedQol].sort()).toEqual([...ALL_QOL].sort());
    expect([...usedExpansions].sort()).toEqual([...ALL_EXPANSIONS].sort());
  });

  it("omits no-data kinds where they have no meaning", () => {
    const kindsOf = (id: string) => ROUTE_TEN_BY_ID.get(id)!.expansions.map((f) => f.kind);
    // Live/ephemeral and auth routes get no print view or templates.
    expect(kindsOf("/live/$code")).not.toContain("print-view");
    expect(kindsOf("/live/$code")).not.toContain("templates");
    expect(kindsOf("/auth/callback")).not.toContain("print-view");
    expect(kindsOf("/auth/callback")).not.toContain("templates");
    expect(kindsOf("/chat")).not.toContain("print-view");
    // Print routes lead with the print view.
    expect(kindsOf("/print")[0]).toBe("print-view");
    // Study routes lead with the session timer.
    expect(kindsOf("/review")[0]).toBe("session-timer");
  });

  it("has route-specific title, section, guidance, actions, and related routes", () => {
    for (const entry of ROUTE_TEN_REGISTRY) {
      expect(entry.title.length, entry.id).toBeGreaterThan(0);
      expect(entry.section.length, entry.id).toBeGreaterThan(0);
      expect(entry.emptyGuidance.length, entry.id).toBeGreaterThan(20);
      expect(entry.actions.length, entry.id).toBeGreaterThanOrEqual(2);
      expect(entry.related.length, entry.id).toBeGreaterThanOrEqual(2);
      expect(entry.shortcuts.length, entry.id).toBeGreaterThanOrEqual(4);
      expect(entry.templates.length, entry.id).toBe(2);
      for (const relatedId of entry.related) {
        expect(ROUTE_TEN_BY_ID.has(relatedId), `${entry.id} -> ${relatedId}`).toBe(true);
        expect(relatedId).not.toBe(entry.id);
      }
      // Action/next hrefs are static and resolve to a real route.
      for (const action of [...entry.actions, entry.nextAction]) {
        expect(action.href.includes("$"), `${entry.id} ${action.href}`).toBe(false);
        expect(matchRoute(action.href), `${entry.id} -> ${action.href}`).toBeDefined();
      }
    }
  });

  it("labels features with the route's own title (not generic filler)", () => {
    const decks = ROUTE_TEN_BY_ID.get("/decks/")!;
    const labels = [...decks.qol, ...decks.expansions].map((f) => f.label).join(" | ");
    expect(labels).toContain("Decks");
    const review = ROUTE_TEN_BY_ID.get("/review")!;
    expect(review.shortcuts.some((s) => s.keys === "Space")).toBe(true);
    const cram = ROUTE_TEN_BY_ID.get("/cram")!;
    expect(cram.shortcuts.some((s) => s.keys.includes("J"))).toBe(true);
  });
});

describe("matchRoute", () => {
  it("matches static, param, and index routes", () => {
    expect(matchRoute("/")?.id).toBe("/");
    expect(matchRoute("/dashboard")?.id).toBe("/dashboard");
    expect(matchRoute("/decks/abc123")?.id).toBe("/decks/$deckId");
    expect(matchRoute("/decks/abc123/flashcards")?.id).toBe("/decks/$deckId/flashcards");
    expect(matchRoute("/decks")?.id).toBe("/decks/");
    expect(matchRoute("/decks/")?.id).toBe("/decks/");
    expect(matchRoute("/share/tok")?.id).toBe("/share/$token");
    expect(matchRoute("/live/XYZ")?.id).toBe("/live/$code");
  });

  it("prefers index entries over layout parents", () => {
    expect(matchRoute("/courses/c1")?.id).toBe("/courses/$courseId/");
    expect(matchRoute("/modules/m1")?.id).toBe("/modules/$moduleId/");
    expect(matchRoute("/question-bank")?.id).toBe("/question-bank/");
    expect(matchRoute("/courses/c1/quiz")?.id).toBe("/courses/$courseId/quiz");
  });

  it("returns undefined for unknown paths and never matches layouts", () => {
    expect(matchRoute("/nope")).toBeUndefined();
    expect(matchRoute("/decks/a/b/c")).toBeUndefined();
  });

  it("marks auth scope correctly", () => {
    expect(matchRoute("/dashboard")?.auth).toBe(true);
    expect(matchRoute("/login")?.auth).toBe(false);
    expect(matchRoute("/share/tok")?.auth).toBe(false);
    expect(matchRoute("/account")?.auth).toBe(false);
    expect(ROUTE_TEN_BY_ID.get("/_authenticated")?.auth).toBe(true);
    expect(ROUTE_TEN_BY_ID.get("__root")?.auth).toBe(false);
  });

  it("resolves related hrefs to concrete paths", () => {
    expect(relatedHref("/decks/")).toBe("/decks");
    expect(relatedHref("/")).toBe("/");
    expect(relatedHref("__root")).toBe("/");
    expect(relatedHref("/courses/$courseId/quiz")).toBe("/courses");
    expect(relatedHref("/arena/$deckId")).toBe("/dashboard");
    for (const entry of ROUTE_TEN_REGISTRY) {
      for (const relatedId of entry.related) {
        expect(matchRoute(relatedHref(relatedId)), `${entry.id} -> ${relatedId}`).toBeDefined();
      }
    }
  });
});

describe("route-ten local store", () => {
  const decks = ROUTE_TEN_BY_ID.get("/decks/")!;

  it("parses defensively", () => {
    expect(parseRouteTenState(null).pins).toEqual([]);
    expect(parseRouteTenState("not json").recents).toEqual([]);
    expect(parseRouteTenState('{"pins":"nope","visits":{"/decks/":3,"x":"y"}}').visits).toEqual({
      "/decks/": 3,
    });
    const roundTrip = parseRouteTenState(JSON.stringify(emptyRouteTenState()));
    expect(roundTrip.prefs.width).toBe("comfortable");
  });

  it("records visits once per arrival and caps recents", () => {
    let state = emptyRouteTenState();
    state = recordVisit(state, decks, "/decks", 1000);
    state = recordVisit(state, decks, "/decks", 1500); // remount, deduped
    expect(state.visits["/decks/"]).toBe(1);
    state = recordVisit(state, decks, "/decks", 5000);
    expect(state.visits["/decks/"]).toBe(2);
    expect(state.recents).toHaveLength(1);
    expect(state.activity.filter((a) => a.type === "visit")).toHaveLength(2);
  });

  it("toggles pins with concrete paths", () => {
    let state = emptyRouteTenState();
    state = togglePin(
      state,
      { routeId: "/decks/$deckId", path: "/decks/abc", title: "Deck" },
      1000,
    );
    expect(isPinned(state, "/decks/$deckId")).toBe(true);
    expect(state.pins[0].path).toBe("/decks/abc");
    state = togglePin(
      state,
      { routeId: "/decks/$deckId", path: "/decks/abc", title: "Deck" },
      2000,
    );
    expect(isPinned(state, "/decks/$deckId")).toBe(false);
  });

  it("saves and clears notes, caps length", () => {
    let state = setNote(emptyRouteTenState(), "/decks/", "x".repeat(5000), "Decks", 1000);
    expect(state.notes["/decks/"]).toHaveLength(4000);
    state = setNote(state, "/decks/", "  ", "Decks", 2000);
    expect(state.notes["/decks/"]).toBeUndefined();
  });

  it("dedupes saved links and toggles checklist items", () => {
    let state = addSavedLink(emptyRouteTenState(), {
      routeId: "/decks/",
      path: "/decks",
      label: "Decks",
      at: 1,
    });
    state = addSavedLink(state, {
      routeId: "/decks/",
      path: "/decks",
      label: "Decks again",
      at: 2,
    });
    expect(state.savedLinks).toHaveLength(1);
    const items = checklistItems(decks);
    expect(items[0]).toBe("Open Decks");
    state = toggleChecklistItem(state, "/decks/", items[0]);
    expect(state.checklists["/decks/"]).toContain(items[0]);
    state = toggleChecklistItem(state, "/decks/", items[0]);
    expect(state.checklists["/decks/"]).not.toContain(items[0]);
  });

  it("computes timer elapsed and formats it", () => {
    expect(timerElapsedMs(undefined, 1000)).toBe(0);
    expect(timerElapsedMs({ accumulatedMs: 5000, runningSince: null }, 99999)).toBe(5000);
    expect(timerElapsedMs({ accumulatedMs: 5000, runningSince: 10000 }, 25000)).toBe(20000);
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(65000)).toBe("1:05");
    expect(formatElapsed(3661000)).toBe("1:01:01");
  });

  it("exports route context as JSON-ready data and Markdown", () => {
    let state = recordVisit(emptyRouteTenState(), decks, "/decks", 1700000000000);
    state = setNote(state, "/decks/", "Bio deck first", "Decks", 1700000001000);
    const ctx = buildRouteContextExport(decks, state, "/decks", 1700000002000);
    expect(ctx.route.title).toBe("Decks");
    expect(ctx.visits).toBe(1);
    expect(ctx.note).toBe("Bio deck first");
    expect(ctx.checklist.length).toBeGreaterThan(0);
    const md = routeContextToMarkdown(ctx);
    expect(md).toContain("# Decks (Library)");
    expect(md).toContain("Bio deck first");
    expect(md).toContain("- [ ] Open Decks");
    expect(() => JSON.stringify(ctx)).not.toThrow();
  });
});

describe("matchRoute static sibling over param", () => {
  it("matches static siblings to themselves, not param index", () => {
    expect(matchRoute("/courses/forge")?.id).toBe("/courses/forge");
    expect(matchRoute("/modules/import")?.id).toBe("/modules/import");
    expect(matchRoute("/modules/prompter")?.id).toBe("/modules/prompter");
  });
});
