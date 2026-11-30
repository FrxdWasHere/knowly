import { describe, expect, it } from "vitest";
import { resolveOnboardingReturnTo } from "./onboarding";

/**
 * Bug-bash-2 bug #25: onboarding `finish()` only restored `returnTo` for
 * /study/*, /arena/* and /quiz — every other deep-linked destination fell
 * through to the dashboard. The generic restore is a pure function of the
 * `returnTo` search param and the button's default destination, so it is
 * tested here without a router harness. Written against the fix first and
 * must fail on unfixed code.
 */

describe("resolveOnboardingReturnTo — special cases are kept", () => {
  it("restores /study/<deckId> with its part/stage/activity search", () => {
    expect(
      resolveOnboardingReturnTo("/study/deck-1?part=learn&stageId=s1&activityId=a1", "/dashboard"),
    ).toEqual({
      kind: "study",
      deckId: "deck-1",
      part: "learn",
      stageId: "s1",
      activityId: "a1",
    });
  });

  it("restores /arena/<deckId>", () => {
    expect(resolveOnboardingReturnTo("/arena/deck-2", "/dashboard")).toEqual({
      kind: "arena",
      deckId: "deck-2",
    });
  });

  it("restores /quiz with its deckId search", () => {
    expect(resolveOnboardingReturnTo("/quiz?deckId=deck-3", "/dashboard")).toEqual({
      kind: "quiz",
      deckId: "deck-3",
    });
  });

  it("falls back when a special-case path has no deck id", () => {
    expect(resolveOnboardingReturnTo("/study/", "/decks")).toEqual({
      kind: "fallback",
      to: "/decks",
    });
    expect(resolveOnboardingReturnTo("/arena/", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
  });
});

describe("resolveOnboardingReturnTo — generic restore (bug #25)", () => {
  it("restores /timetable", () => {
    expect(resolveOnboardingReturnTo("/timetable", "/dashboard")).toEqual({
      kind: "path",
      to: "/timetable",
      search: {},
    });
  });

  it("restores /decks/<id> and /courses/<id>", () => {
    expect(resolveOnboardingReturnTo("/decks/deck-9", "/dashboard")).toEqual({
      kind: "path",
      to: "/decks/deck-9",
      search: {},
    });
    expect(resolveOnboardingReturnTo("/courses/course-1", "/dashboard")).toEqual({
      kind: "path",
      to: "/courses/course-1",
      search: {},
    });
  });

  it("restores a path with its query string, e.g. /review?deck=… and /print?deckId=…", () => {
    expect(resolveOnboardingReturnTo("/review?deck=deck-4", "/dashboard")).toEqual({
      kind: "path",
      to: "/review",
      search: { deck: "deck-4" },
    });
    expect(resolveOnboardingReturnTo("/print?deckId=deck-5", "/dashboard")).toEqual({
      kind: "path",
      to: "/print",
      search: { deckId: "deck-5" },
    });
    expect(resolveOnboardingReturnTo("/notes/nb-1?page=p2", "/dashboard")).toEqual({
      kind: "path",
      to: "/notes/nb-1",
      search: { page: "p2" },
    });
  });

  it("restores the bare dashboard path itself", () => {
    expect(resolveOnboardingReturnTo("/dashboard", "/decks")).toEqual({
      kind: "path",
      to: "/dashboard",
      search: {},
    });
  });

  it("falls back to the button destination when there is no returnTo", () => {
    expect(resolveOnboardingReturnTo(undefined, "/generate")).toEqual({
      kind: "fallback",
      to: "/generate",
    });
    expect(resolveOnboardingReturnTo("", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
  });

  it("never restores /onboarding itself", () => {
    expect(resolveOnboardingReturnTo("/onboarding", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("/onboarding?returnTo=/timetable", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("/onboarding/0", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
  });

  it("rejects absolute, protocol-relative and otherwise unsafe destinations", () => {
    expect(resolveOnboardingReturnTo("https://evil.example/x", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("//evil.example/x", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("javascript:alert(1)", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("/decks\\..\\settings", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("/decks:evil", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
    expect(resolveOnboardingReturnTo("dashboard", "/dashboard")).toEqual({
      kind: "fallback",
      to: "/dashboard",
    });
  });
});
