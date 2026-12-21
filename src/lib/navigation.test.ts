import { describe, expect, it } from "vitest";
import {
  getMobilePrimaryNavItems,
  isNavItemActive,
  MOBILE_PRIMARY_ROUTES,
  NAV_GROUPS,
} from "./navigation";
import { DEFAULT_SIDEBAR_GROUPS } from "./sidebar-preferences";

const group = (id: string) => NAV_GROUPS.find((entry) => entry.id === id)!;
const tos = (id: string) => group(id).items.map((item) => item.to);

/**
 * The full destination inventory. The restructure moves items between sections
 * but must not lose, duplicate, or orphan any destination.
 */
const ALL_DESTINATIONS = [
  "/dashboard",
  "/generate",
  "/import",
  "/forge",
  "/modules/forge",
  "/deck-tools",
  "/decks",
  "/modules",
  "/courses",
  "/exams",
  "/library",
  "/notes",
  "/cheat-sheets",
  "/timetable",
  "/review",
  "/cram",
  "/quiz",
  "/exam",
  "/print",
  "/print?type=proper-exam",
  "/print?type=module",
  "/print?type=course",
  "/print?type=cheat-sheet",
  "/print?type=flashcard",
  "/papers",
  "/focus",
  "/cards",
  "/question-bank",
  "/tags",
  "/bookmarks",
  "/stats",
  "/gradebook",
  "/goals",
  "/achievements",
  "/weak-spots",
  "/leeches",
  "/report",
  "/journal",
  "/friends",
  "/social-profile",
  "/chat",
  // No "/study-rooms": 5.2.3 merged rooms into /chat (the route is a
  // redirect now, not a nav destination).
  "/settings",
  "/snapshots",
  "/shortcuts",
  "/labels",
];

describe("sidebar navigation structure", () => {
  it("Library holds decks, modules, courses, exams, and the public library", () => {
    expect(tos("Library")).toEqual(["/decks", "/modules", "/courses", "/exams", "/library"]);
  });

  it("every destination appears in exactly one section, none lost or orphaned", () => {
    const all = NAV_GROUPS.flatMap((entry) => entry.items.map((item) => item.to));
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...ALL_DESTINATIONS].sort());
  });

  it("moved items live in their new homes", () => {
    // Card-browsing tools are study tools.
    expect(tos("Study")).toEqual(
      expect.arrayContaining(["/cards", "/question-bank", "/tags", "/bookmarks"]),
    );
    // Deck manipulation is building study material.
    expect(tos("Create")).toContain("/deck-tools");
    // Notebooks sit with the class schedule — and so do cheat sheets.
    expect(tos("Learning")).toEqual(["/notes", "/cheat-sheets", "/timetable"]);
    // The journal reflects on how studying went.
    expect(tos("Progress")).toContain("/journal");
    // The gradebook is a progress view, not a study tool.
    expect(tos("Progress")).toContain("/gradebook");
    // Binder labels are a global organisation preference.
    expect(tos("Settings")).toContain("/labels");
    // Friends and the social profile live under Home, not their own section.
    // Chat is social too, so it lives under Home as well — and since
    // 5.2.3 it is also where study rooms live (no separate entry).
    expect(tos("Home")).toEqual(["/dashboard", "/friends", "/social-profile", "/chat"]);
  });

  it("sidebar sections cover exactly the default-order sections", () => {
    expect(NAV_GROUPS.map((entry) => entry.id).sort()).toEqual(
      DEFAULT_SIDEBAR_GROUPS.map((entry) => entry.id).sort(),
    );
  });

  it("the Print group holds the six print studios in Fred's order", () => {
    expect(tos("Print")).toEqual([
      "/print",
      "/print?type=proper-exam",
      "/print?type=module",
      "/print?type=course",
      "/print?type=cheat-sheet",
      "/print?type=flashcard",
    ]);
    // "Print Exam" moved out of Study (renamed "Exam Print"); the shelf
    // and the cheat-sheet library stay where they were.
    expect(tos("Study")).not.toContain("/print");
    expect(tos("Study")).toContain("/papers");
    expect(tos("Learning")).toContain("/cheat-sheets");
  });

  it("the Print entries read in Title Case", () => {
    expect(group("Print").items.map((item) => item.label)).toEqual([
      "Deck Print",
      "Exam Print",
      "Module Print",
      "Course Print",
      "Cheat Sheet Print",
      "Flashcard Print",
    ]);
  });

  it("the sidebar highlights the print type in the URL, not always Deck Print", () => {
    const printItems = group("Print").items;
    const activeLabels = (pathname: string, search = "") =>
      printItems
        .filter((item) => isNavItemActive(item, pathname, search, printItems))
        .map((item) => item.label);
    // Bare /print is the deck print builder (renamed from Exam Print, 21 Dec 2026).
    expect(activeLabels("/print")).toEqual(["Deck Print"]);
    expect(activeLabels("/print", "?type=proper-exam")).toEqual(["Exam Print"]);
    // Each type param highlights its own entry — and only that entry.
    expect(activeLabels("/print", "?type=module")).toEqual(["Module Print"]);
    expect(activeLabels("/print", "?type=course")).toEqual(["Course Print"]);
    expect(activeLabels("/print", "?type=cheat-sheet")).toEqual(["Cheat Sheet Print"]);
    expect(activeLabels("/print", "?type=flashcard")).toEqual(["Flashcard Print"]);
    // An unknown type, or the reprint lock, falls back to Deck Print.
    expect(activeLabels("/print", "?type=bogus")).toEqual(["Deck Print"]);
    expect(activeLabels("/print", "?deckId=abc123")).toEqual(["Deck Print"]);
    // Other pages never highlight a print entry.
    expect(activeLabels("/decks")).toEqual([]);
    expect(activeLabels("/decks", "?type=module")).toEqual([]);
  });

  it("default sidebar order is home, create, library, learning, study, print, progress, settings", () => {
    expect(DEFAULT_SIDEBAR_GROUPS.map((entry) => entry.id)).toEqual([
      "Home",
      "Create",
      "Library",
      "Learning",
      "Study",
      "Print",
      "Progress",
      "Settings",
    ]);
  });
});

describe("mobile primary nav (F1)", () => {
  it("pins the daily-loop destinations as pills, in order", () => {
    expect(MOBILE_PRIMARY_ROUTES).toEqual(["/dashboard", "/review", "/decks", "/chat"]);
    expect(getMobilePrimaryNavItems().map((item) => item.label)).toEqual([
      "Dashboard",
      "Daily Review",
      "Deck Library",
      "Chat",
    ]);
  });

  it("every primary route resolves to a real nav item, with no action handler", () => {
    const items = getMobilePrimaryNavItems();
    expect(items).toHaveLength(MOBILE_PRIMARY_ROUTES.length);
    for (const item of items) {
      // A pill must navigate — an onClick action item (e.g. Import) would
      // be wrong here, since pills render as links.
      expect(item.onClick).toBeUndefined();
    }
  });

  it("primary items come from NAV_GROUPS, so they cannot drift from the sidebar", () => {
    const all = NAV_GROUPS.flatMap((group) => group.items);
    for (const item of getMobilePrimaryNavItems()) {
      expect(all).toContain(item);
    }
  });

  it("has no duplicate routes", () => {
    const routes = getMobilePrimaryNavItems().map((item) => item.to);
    expect(new Set(routes).size).toBe(routes.length);
  });
});
