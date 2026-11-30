import { describe, expect, it } from "vitest";
import {
  duelQuestionCount,
  friendlySocialError,
  newDuelSeed,
  pickDuelDeck,
  resolveFirstSocialMoment,
  socialStepNote,
  suggestUsername,
} from "./social-onboarding";

describe("suggestUsername", () => {
  it("derives a handle from a display name", () => {
    expect(suggestUsername("Fred De Guzman")).toBe("fred_de_guzman");
    expect(suggestUsername("Jade")).toBe("jade");
    expect(suggestUsername("@Jan Concepcion")).toBe("jan_concepcion");
  });

  it("returns empty when no valid handle can be derived", () => {
    expect(suggestUsername("Jo")).toBe("");
    expect(suggestUsername("123abc")).toBe("");
    expect(suggestUsername("")).toBe("");
    expect(suggestUsername("   ")).toBe("");
  });

  it("truncates a long name to the 20-character limit", () => {
    const suggestion = suggestUsername("Alexandria Constantine-Worthington");
    expect(suggestion.length).toBeLessThanOrEqual(20);
    expect(suggestion).toBe("alexandria_constanti");
  });
});

describe("pickDuelDeck", () => {
  it("returns null with no decks or no questions", () => {
    expect(pickDuelDeck([])).toBeNull();
    expect(
      pickDuelDeck([{ id: "d1", title: "Empty", questionCount: 0 }]),
    ).toBeNull();
  });

  it("picks the deck with the most questions", () => {
    expect(
      pickDuelDeck([
        { id: "d1", title: "Small", questionCount: 5 },
        { id: "d2", title: "Big", questionCount: 40 },
        { id: "d3", title: "Mid", questionCount: 12 },
      ]),
    ).toEqual({ id: "d2", title: "Big", questionCount: 40 });
  });

  it("skips question-less decks when picking", () => {
    expect(
      pickDuelDeck([
        { id: "d1", title: "Empty", questionCount: 0 },
        { id: "d2", title: "Real", questionCount: 8 },
      ]),
    ).toEqual({ id: "d2", title: "Real", questionCount: 8 });
  });
});

describe("duelQuestionCount", () => {
  it("caps a duel at 10 questions", () => {
    expect(duelQuestionCount(40)).toBe(10);
    expect(duelQuestionCount(10)).toBe(10);
  });

  it("plays the whole small deck", () => {
    expect(duelQuestionCount(7)).toBe(7);
    expect(duelQuestionCount(1)).toBe(1);
  });

  it("never drops below one question", () => {
    expect(duelQuestionCount(0)).toBe(1);
    expect(duelQuestionCount(-3)).toBe(1);
  });
});

describe("newDuelSeed", () => {
  it("has the duel-<time>-<hex> shape", () => {
    expect(newDuelSeed()).toMatch(/^duel-[0-9a-z]+-[0-9a-f]{8}$/);
  });

  it("two seeds are not the same string", () => {
    expect(newDuelSeed()).not.toBe(newDuelSeed());
  });
});

describe("resolveFirstSocialMoment", () => {
  const friend = { id: "u-jade", displayName: "Jade" };
  const deck = { id: "d-bio", title: "Cell Biology", questionCount: 20 };

  it("is solo when signed out or social is unavailable", () => {
    expect(
      resolveFirstSocialMoment({
        signedIn: false,
        socialAvailable: true,
        friends: [friend],
        decks: [deck],
      }),
    ).toEqual({ kind: "solo" });
    expect(
      resolveFirstSocialMoment({
        signedIn: true,
        socialAvailable: false,
        friends: [friend],
        decks: [deck],
      }),
    ).toEqual({ kind: "solo" });
    expect(
      resolveFirstSocialMoment({
        signedIn: false,
        socialAvailable: false,
        friends: [],
        decks: [],
      }),
    ).toEqual({ kind: "solo" });
  });

  it("leads with a duel when there is a friend and a deck", () => {
    expect(
      resolveFirstSocialMoment({
        signedIn: true,
        socialAvailable: true,
        friends: [friend],
        decks: [deck],
      }),
    ).toEqual({
      kind: "duel",
      friendId: "u-jade",
      friendName: "Jade",
      deckId: "d-bio",
      deckTitle: "Cell Biology",
    });
  });

  it("leads with a live room when there is a deck but no friend", () => {
    expect(
      resolveFirstSocialMoment({
        signedIn: true,
        socialAvailable: true,
        friends: [],
        decks: [deck],
      }),
    ).toEqual({ kind: "room", deckId: "d-bio", deckTitle: "Cell Biology" });
  });

  it("leads with joining a room when there are friends but no deck", () => {
    expect(
      resolveFirstSocialMoment({
        signedIn: true,
        socialAvailable: true,
        friends: [friend],
        decks: [],
      }),
    ).toEqual({ kind: "join" });
  });

  it("leads with sharing the invite code when signed in with neither", () => {
    expect(
      resolveFirstSocialMoment({
        signedIn: true,
        socialAvailable: true,
        friends: [],
        decks: [],
      }),
    ).toEqual({ kind: "invite" });
  });

  it("uses the biggest deck for the duel or room", () => {
    expect(
      resolveFirstSocialMoment({
        signedIn: true,
        socialAvailable: true,
        friends: [friend],
        decks: [
          { id: "d-small", title: "Small", questionCount: 4 },
          { id: "d-big", title: "Big", questionCount: 30 },
        ],
      }),
    ).toEqual({
      kind: "duel",
      friendId: "u-jade",
      friendName: "Jade",
      deckId: "d-big",
      deckTitle: "Big",
    });
  });
});

describe("socialStepNote", () => {
  it("is null when social is usable", () => {
    expect(socialStepNote({ signedIn: true, socialAvailable: true })).toBeNull();
  });

  it("explains why social is off, and that solo still works", () => {
    const signedOut = socialStepNote({ signedIn: false, socialAvailable: true });
    expect(signedOut).toContain("not signed in");
    expect(signedOut).toContain("solo");
    const unconfigured = socialStepNote({ signedIn: true, socialAvailable: false });
    expect(unconfigured).toContain("sync");
    expect(unconfigured).toContain("skip");
  });
});

describe("friendlySocialError", () => {
  it("maps signed-out and unavailable to skippable explanations", () => {
    expect(friendlySocialError("signed-out")).toContain("skippable");
    expect(friendlySocialError("unavailable")).toContain("skip");
    expect(friendlySocialError("network")).toContain("connection");
    expect(friendlySocialError("unknown")).toContain("skip");
  });
});
