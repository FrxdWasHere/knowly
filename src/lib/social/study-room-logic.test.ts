import { describe, expect, it } from "vitest";
import {
  FOCUS_BREAK_MINUTES,
  FOCUS_MINUTES_MAX,
  FOCUS_MINUTES_MIN,
  STUDY_AWAY_AFTER_MS,
  STUDY_ROOM_MEMBER_CAP,
  buildRoomRecap,
  buildRoomRecapEvent,
  focusCycleState,
  focusPhase,
  focusRemainingMs,
  formatFocusRemaining,
  isMemberAway,
  pickNextHost,
  pickNextStudyRoomHost,
  sortOpenRooms,
  sortRoomMembers,
  studyingLabel,
  validateFocusMinutes,
  validateStudyRoomTitle,
  validateStudyingText,
} from "./study-room-logic";
import type { StudyRoom, StudyRoomMember } from "./types";

function room(overrides: Partial<StudyRoom> = {}): StudyRoom {
  return {
    id: "room-1",
    code: "ABC123",
    host_id: "host-1",
    title: "Night study",
    focus_minutes: 25,
    focus_started_at: null,
    status: "open",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function member(overrides: Partial<StudyRoomMember> = {}): StudyRoomMember {
  return {
    room_id: "room-1",
    user_id: "user-1",
    display_name: "Fred",
    studying: "Science mock",
    joined_at: "2026-12-01T00:00:00Z",
    last_seen: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("validateStudyRoomTitle", () => {
  it("requires a title of 1–100 chars", () => {
    expect(validateStudyRoomTitle("  ").ok).toBe(false);
    expect(validateStudyRoomTitle("Night study")).toEqual({ ok: true, value: "Night study" });
    expect(validateStudyRoomTitle("x".repeat(101)).ok).toBe(false);
  });
});

describe("validateFocusMinutes", () => {
  it("accepts 5–120 whole minutes", () => {
    expect(validateFocusMinutes("5")).toEqual({ ok: true, value: 5 });
    expect(validateFocusMinutes("120")).toEqual({ ok: true, value: 120 });
    expect(validateFocusMinutes("25")).toEqual({ ok: true, value: 25 });
    expect(FOCUS_MINUTES_MIN).toBe(5);
    expect(FOCUS_MINUTES_MAX).toBe(120);
  });
  it("rejects out-of-range and non-integer values", () => {
    expect(validateFocusMinutes("4").ok).toBe(false);
    expect(validateFocusMinutes("121").ok).toBe(false);
    expect(validateFocusMinutes("12.5").ok).toBe(false);
    expect(validateFocusMinutes("abc").ok).toBe(false);
  });
});

describe("validateStudyingText", () => {
  it("allows empty text and up to 200 chars", () => {
    expect(validateStudyingText("")).toEqual({ ok: true, value: "" });
    expect(validateStudyingText("x".repeat(200)).ok).toBe(true);
    expect(validateStudyingText("x".repeat(201)).ok).toBe(false);
  });
});

describe("isMemberAway", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  it("is present within 3 minutes of the last heartbeat", () => {
    expect(isMemberAway("2026-12-01T09:57:01Z", now)).toBe(false);
    expect(isMemberAway("2026-12-01T10:00:00Z", now)).toBe(false);
  });
  it("is away after 3 minutes without a heartbeat", () => {
    expect(isMemberAway("2026-12-01T09:56:59Z", now)).toBe(true);
    expect(isMemberAway("2026-12-01T09:00:00Z", now)).toBe(true);
  });
  it("treats an unparseable timestamp as away", () => {
    expect(isMemberAway("not-a-date", now)).toBe(true);
  });
  it("keeps the away threshold at 3 minutes", () => {
    expect(STUDY_AWAY_AFTER_MS).toBe(3 * 60_000);
  });
  it("keeps the room cap at 30 members", () => {
    expect(STUDY_ROOM_MEMBER_CAP).toBe(30);
  });
});

describe("focusRemainingMs / focusPhase", () => {
  const started = "2026-12-01T10:00:00Z";
  const startedMs = Date.parse(started);
  it("is null / idle before the host starts", () => {
    expect(focusRemainingMs(room(), startedMs)).toBeNull();
    expect(focusPhase(room(), startedMs)).toBe("idle");
  });
  it("counts down from the start time", () => {
    const r = room({ focus_started_at: started, focus_minutes: 25 });
    expect(focusRemainingMs(r, startedMs + 60_000)).toBe(24 * 60_000);
    expect(focusPhase(r, startedMs + 60_000)).toBe("focusing");
  });
  it("clamps at zero and reports done past the end", () => {
    const r = room({ focus_started_at: started, focus_minutes: 25 });
    expect(focusRemainingMs(r, startedMs + 26 * 60_000)).toBe(0);
    expect(focusPhase(r, startedMs + 26 * 60_000)).toBe("done");
    expect(focusRemainingMs(r, startedMs + 25 * 60_000)).toBe(0);
  });
  it("respects the room's focus_minutes", () => {
    const r = room({ focus_started_at: started, focus_minutes: 50 });
    expect(focusRemainingMs(r, startedMs + 30 * 60_000)).toBe(20 * 60_000);
  });
});

describe("formatFocusRemaining", () => {
  it("renders mm:ss, rounding up to the next second", () => {
    expect(formatFocusRemaining(25 * 60_000)).toBe("25:00");
    expect(formatFocusRemaining(24 * 60_000 + 59_400)).toBe("25:00");
    expect(formatFocusRemaining(61_000)).toBe("1:01");
    expect(formatFocusRemaining(0)).toBe("0:00");
    expect(formatFocusRemaining(-5000)).toBe("0:00");
  });
});

describe("sortOpenRooms", () => {
  it("orders newest first", () => {
    const a = room({ id: "a", created_at: "2026-11-01T00:00:00Z" });
    const b = room({ id: "b", created_at: "2026-12-01T00:00:00Z" });
    expect(sortOpenRooms([a, b]).map((r) => r.id)).toEqual(["b", "a"]);
  });
});

describe("sortRoomMembers", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  it("puts present members before away ones, each in join order", () => {
    const away = member({
      user_id: "away-1",
      last_seen: "2026-12-01T09:00:00Z",
      joined_at: "2026-12-01T08:00:00Z",
    });
    const presentLate = member({
      user_id: "present-2",
      last_seen: "2026-12-01T09:59:00Z",
      joined_at: "2026-12-01T08:02:00Z",
    });
    const presentEarly = member({
      user_id: "present-1",
      last_seen: "2026-12-01T09:59:00Z",
      joined_at: "2026-12-01T08:01:00Z",
    });
    expect(sortRoomMembers([away, presentLate, presentEarly], now).map((m) => m.user_id)).toEqual([
      "present-1",
      "present-2",
      "away-1",
    ]);
  });
});

describe("studyingLabel", () => {
  it("falls back to 'Just studying' for blank text", () => {
    expect(studyingLabel(member({ studying: "   " }))).toBe("Just studying");
    expect(studyingLabel(member({ studying: "AP mock" }))).toBe("AP mock");
  });
});

describe("pickNextStudyRoomHost (Item 75)", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  const fresh = "2026-12-01T09:59:00Z";
  const stale = "2026-12-01T09:00:00Z";
  const members = [
    member({ user_id: "host-1", joined_at: "2026-12-01T08:00:00Z", last_seen: stale }),
    member({ user_id: "user-b", joined_at: "2026-12-01T08:30:00Z", last_seen: fresh }),
    member({ user_id: "user-c", joined_at: "2026-12-01T08:15:00Z", last_seen: fresh }),
  ];
  it("picks the earliest-joined member who is still here", () => {
    expect(pickNextStudyRoomHost(members, "host-1", now)).toBe("user-c");
  });
  it("never picks the host themself", () => {
    expect(pickNextStudyRoomHost(members, "user-c", now)).toBe("user-b");
  });
  it("skips away members even when they joined first", () => {
    const away = members.map((m) => (m.user_id === "user-c" ? { ...m, last_seen: stale } : m));
    expect(pickNextStudyRoomHost(away, "host-1", now)).toBe("user-b");
  });
  it("returns null when nobody here qualifies", () => {
    expect(pickNextStudyRoomHost([members[0]], "host-1", now)).toBeNull();
    const allAway = members.map((m) => ({ ...m, last_seen: stale }));
    expect(pickNextStudyRoomHost(allAway, "host-1", now)).toBeNull();
  });
});

describe("focusCycleState — feature 140, Pomodoro cycles", () => {
  const START = Date.parse("2026-12-01T09:00:00Z");
  const started = room({ focus_minutes: 25, focus_started_at: "2026-12-01T09:00:00Z" });

  it("is null when no block has started", () => {
    expect(focusCycleState(room())).toBeNull();
  });

  it("breaks are a fixed 5 minutes", () => {
    expect(FOCUS_BREAK_MINUTES).toBe(5);
  });

  it("is in focus for the first block, then break, then focus again", () => {
    const first = focusCycleState(started, START + 10 * 60_000);
    expect(first?.phase).toBe("focus");
    expect(first?.cycleIndex).toBe(0);
    expect(first?.remainingMs).toBe(15 * 60_000);

    const brk = focusCycleState(started, START + 27 * 60_000);
    expect(brk?.phase).toBe("break");
    expect(brk?.cycleIndex).toBe(0);
    expect(brk?.remainingMs).toBe(3 * 60_000);

    const second = focusCycleState(started, START + 31 * 60_000);
    expect(second?.phase).toBe("focus");
    expect(second?.cycleIndex).toBe(1);
    expect(second?.remainingMs).toBe(24 * 60_000);
  });
});

describe("pickNextHost — feature 140, host handover", () => {
  const now = Date.parse("2026-12-01T09:59:00Z");
  const host = member({
    user_id: "host-1",
    joined_at: "2026-12-01T08:00:00Z",
    last_seen: "2026-12-01T09:59:00Z",
  });
  const early = member({
    user_id: "early",
    display_name: "Early",
    joined_at: "2026-12-01T08:01:00Z",
    last_seen: "2026-12-01T09:59:00Z",
  });
  const late = member({
    user_id: "late",
    display_name: "Late",
    joined_at: "2026-12-01T08:05:00Z",
    last_seen: "2026-12-01T09:59:00Z",
  });
  const awayEarly = member({
    user_id: "away-early",
    joined_at: "2026-12-01T08:00:30Z",
    last_seen: "2026-12-01T09:00:00Z",
  });

  it("hands over to the longest-present member still here", () => {
    expect(pickNextHost([host, late, early], "host-1", now)?.user_id).toBe("early");
  });

  it("skips away members when someone present is available", () => {
    expect(pickNextHost([host, awayEarly, late], "host-1", now)?.user_id).toBe("late");
  });

  it("falls back to the earliest joiner when everyone is away", () => {
    const allAway = [host, awayEarly];
    expect(pickNextHost(allAway, "host-1", now)?.user_id).toBe("away-early");
  });

  it("returns null when the host is the only member", () => {
    expect(pickNextHost([host], "host-1", now)).toBeNull();
  });
});

describe("buildRoomRecap — feature 140, room recap", () => {
  const now = Date.parse("2026-12-01T09:45:00Z");
  const started = room({
    focus_minutes: 25,
    focus_started_at: "2026-12-01T09:00:00Z",
  });
  const members = [
    member({ user_id: "a", display_name: "Ana", last_seen: "2026-12-01T09:44:00Z" }),
    member({ user_id: "b", display_name: "Ben", last_seen: "2026-12-01T09:44:00Z" }),
    member({ user_id: "c", display_name: "Cid", last_seen: "2026-12-01T09:00:00Z" }),
  ];

  it("counts focus minutes (not breaks) and names who was still here", () => {
    // 09:00–09:25 focus (25), 09:25–09:30 break, 09:30–09:45 focus (15) = 40.
    const recap = buildRoomRecap(started, members, now);
    expect(recap.totalFocusMinutes).toBe(40);
    expect(recap.focusedNames).toEqual(["Ana", "Ben"]);
    expect(recap.presentCount).toBe(2);
    expect(recap.memberCount).toBe(3);
  });

  it("is zero minutes with no focus block, and builds the feed event", () => {
    const recap = buildRoomRecap(room(), members, now);
    expect(recap.totalFocusMinutes).toBe(0);
    expect(buildRoomRecapEvent(recap)).toEqual({
      action_type: "study_room_recap",
      deck_title: "Night study",
      score: 0,
    });
  });
});
