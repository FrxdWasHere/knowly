import { describe, expect, it } from "vitest";
import {
  addFriendBlockReason,
  describeSocialError,
  displayHandle,
  fallbackProfileForId,
  isOfflineSocialError,
  otherUserId,
  parseInviteCodeInput,
  parseUsernameInput,
  requestDirection,
  splitFriendshipRows,
  suggestInviteCode,
  suggestUsername,
} from "./friends-ui";
import type { Friendship, PublicProfileSummary } from "./social/types";

const friendship = (overrides: Partial<Friendship> = {}): Friendship => ({
  id: "f-1",
  requester_id: "user-a",
  addressee_id: "user-b",
  status: "pending",
  created_at: "2026-11-30T00:00:00Z",
  updated_at: "2026-11-30T00:00:00Z",
  ...overrides,
});

const profile = (overrides: Partial<PublicProfileSummary> = {}): PublicProfileSummary => ({
  id: "user-b",
  username: "jade",
  display_name: "Jade",
  avatar_emoji: "🌊",
  avatar_image: null,
  is_verified: false,
  total_xp: 120,
  current_streak: 5,
  longest_streak: 9,
  grade_level: "Grade 10",
  school: "",
  ...overrides,
});

describe("username input handling", () => {
  it("normalises a forgiving handle into the strict form", () => {
    expect(parseUsernameInput("@Fred De-Guzman")).toEqual({
      ok: true,
      normalized: "fred_de_guzman",
    });
    expect(suggestUsername("  @Fred De-Guzman ")).toBe("fred_de_guzman");
  });

  it("accepts a clean handle unchanged", () => {
    expect(parseUsernameInput("jade_10")).toEqual({ ok: true, normalized: "jade_10" });
  });

  it("rejects empty, too-short and letter-less handles", () => {
    expect(parseUsernameInput("")).toEqual({ ok: false, error: "Enter a username." });
    expect(parseUsernameInput("ab")).toEqual({
      ok: false,
      error: "Usernames are at least 3 characters.",
    });
    expect(parseUsernameInput("9lives")).toEqual({
      ok: false,
      error: "Usernames start with a letter and use only letters, numbers and underscores.",
    });
  });

  it("rejects handles over 20 characters", () => {
    expect(parseUsernameInput("a".repeat(21))).toEqual({
      ok: false,
      error: "Usernames are at most 20 characters.",
    });
  });
});

describe("invite-code parsing in UI", () => {
  it("normalises lowercase, spaced and hyphenated input", () => {
    expect(parseInviteCodeInput("abc-def")).toEqual({ ok: true, normalized: "ABCDEF" });
    expect(parseInviteCodeInput(" ab c234 ")).toEqual({ ok: true, normalized: "ABC234" });
    expect(suggestInviteCode("ab c-234")).toBe("ABC234");
  });

  it("rejects look-alike letters instead of guessing", () => {
    expect(parseInviteCodeInput("ABC01L")).toEqual({
      ok: false,
      error: "Invite codes never use 0, 1, I or L — check for a misread letter.",
    });
  });

  it("rejects empty and wrong-length codes", () => {
    expect(parseInviteCodeInput("")).toEqual({ ok: false, error: "Enter an invite code." });
    expect(parseInviteCodeInput("ABCDE")).toEqual({
      ok: false,
      error: "Invite codes are 6 characters.",
    });
    expect(parseInviteCodeInput("ABCDEFG")).toEqual({
      ok: false,
      error: "Invite codes are 6 characters.",
    });
  });
});

describe("request list states", () => {
  it("tells incoming from outgoing by who the addressee is", () => {
    const incoming = friendship({ requester_id: "user-b", addressee_id: "user-a" });
    const outgoing = friendship({ requester_id: "user-a", addressee_id: "user-b" });
    expect(requestDirection(incoming, "user-a")).toBe("incoming");
    expect(requestDirection(outgoing, "user-a")).toBe("outgoing");
    expect(requestDirection(null, "user-a")).toBe("none");
  });

  it("classifies accepted, declined and blocked rows", () => {
    expect(requestDirection(friendship({ status: "accepted" }), "user-a")).toBe("accepted");
    expect(requestDirection(friendship({ status: "declined" }), "user-a")).toBe("declined");
    expect(requestDirection(friendship({ status: "blocked" }), "user-a")).toBe("blocked");
  });

  it("splits a mixed list into friends, incoming and outgoing", () => {
    const rows = [
      friendship({ id: "f-1", status: "accepted" }),
      friendship({ id: "f-2", requester_id: "user-b", addressee_id: "user-a" }),
      friendship({ id: "f-3", requester_id: "user-a", addressee_id: "user-b" }),
      friendship({ id: "f-4", status: "declined" }),
      friendship({ id: "f-5", status: "blocked" }),
    ];
    const split = splitFriendshipRows(rows, "user-a");
    expect(split.friends.map((r) => r.id)).toEqual(["f-1"]);
    expect(split.incoming.map((r) => r.id)).toEqual(["f-2"]);
    expect(split.outgoing.map((r) => r.id)).toEqual(["f-3"]);
  });

  it("finds the other side of a friendship", () => {
    expect(otherUserId(friendship(), "user-a")).toBe("user-b");
    expect(otherUserId(friendship(), "user-b")).toBe("user-a");
    expect(otherUserId(friendship(), "user-c")).toBeNull();
  });
});

describe("add-friend guards", () => {
  it("allows a clean add", () => {
    expect(addFriendBlockReason(profile(), "user-a", null)).toBeNull();
  });

  it("blocks adding yourself", () => {
    expect(addFriendBlockReason(profile({ id: "user-a" }), "user-a", null)).toBe(
      "That's you — you can't add yourself as a friend.",
    );
  });

  it("explains each existing relationship instead of letting the server fail", () => {
    expect(addFriendBlockReason(profile(), "user-a", friendship({ status: "accepted" }))).toBe(
      "You're already friends.",
    );
    expect(addFriendBlockReason(profile(), "user-a", friendship())).toBe(
      "You already sent this person a friend request.",
    );
    expect(
      addFriendBlockReason(
        profile(),
        "user-a",
        friendship({ requester_id: "user-b", addressee_id: "user-a" }),
      ),
    ).toBe("They already sent you a friend request — accept it from your requests below.");
    expect(addFriendBlockReason(profile(), "user-a", friendship({ status: "blocked" }))).toBe(
      "You can't send a friend request to this person.",
    );
    // Item 12: a declined row no longer blocks a new request — sending
    // revives it to pending — so a declined row allows the add.
    expect(addFriendBlockReason(profile(), "user-a", friendship({ status: "declined" }))).toBe(
      null,
    );
  });

  it("requires sign-in", () => {
    expect(addFriendBlockReason(profile(), null, null)).toBe("Sign in to send friend requests.");
  });
});

describe("social error messages", () => {
  it("explains unconfigured and signed-out states honestly", () => {
    expect(describeSocialError("unavailable", "fallback")).toContain("Supabase isn't configured");
    expect(describeSocialError("signed-out", "fallback")).toContain("Sign in to use friends");
    expect(describeSocialError("not-found", "fallback")).toContain("No one matches that");
    expect(describeSocialError("network", "fallback")).toContain("Couldn't reach the server");
  });

  it("falls back to the caller's message for unknown errors", () => {
    expect(describeSocialError("unknown", "Something odd happened.")).toBe(
      "Something odd happened.",
    );
  });
});

describe("isOfflineSocialError", () => {
  it("treats an unreachable backend as offline, not a load failure", () => {
    // Regression: in local builds with the backend unreachable, the
    // Friends page hard-failed with "Couldn't reach the server" instead
    // of degrading to its offline state. Only these two codes degrade.
    expect(isOfflineSocialError("network")).toBe(true);
    expect(isOfflineSocialError("unavailable")).toBe(true);
  });

  it("keeps real failures as hard errors", () => {
    expect(isOfflineSocialError("signed-out")).toBe(false);
    expect(isOfflineSocialError("forbidden")).toBe(false);
    expect(isOfflineSocialError("not-found")).toBe(false);
    expect(isOfflineSocialError("conflict")).toBe(false);
    expect(isOfflineSocialError("unknown")).toBe(false);
  });
});

describe("displayHandle", () => {
  it("prefixes the username with @, and falls back to a short id", () => {
    expect(displayHandle(profile())).toBe("@jade");
    expect(displayHandle(profile({ username: null, id: "user-abcdef1234" }))).toBe("user-user-abc");
  });
});

describe("fallbackProfileForId", () => {
  it("renders a request row even when the counterpart's profile never loads", () => {
    // Regression (Knowly 5.2.1): the Friends page dropped incoming rows
    // whose profile lookup came back empty, so no Accept button rendered.
    // The fallback keeps the row — and its actions — on screen.
    const fallback = fallbackProfileForId("22222222-2222-2222-2222-222222222222");
    expect(fallback.id).toBe("22222222-2222-2222-2222-222222222222");
    expect(fallback.display_name).toBe("Someone");
    expect(fallback.username).toBeNull();
    expect(fallback.is_verified).toBe(false);
    expect(fallback.total_xp).toBe(0);
    expect(fallback.current_streak).toBe(0);
    // Item 80: the zeroes are placeholders — the page hides the stats
    // line instead of rendering them as a real record.
    expect(fallback.statsUnknown).toBe(true);
    expect(displayHandle(fallback)).toBe("user-22222222");
  });
});
