import { describe, expect, it } from "vitest";
import { rankRoomPlayers, reduceRoomState, type RoomState } from "./room-logic";

const base = (): RoomState => ({
  status: "lobby",
  host_id: "host",
  current_question_index: 0,
  question_count: 3,
  players: [
    {
      user_id: "host",
      display_name: "Host",
      score: 0,
      correct_count: 0,
      joined_at: "2026-11-30T10:00:00Z",
      left_at: null,
    },
    {
      user_id: "p2",
      display_name: "P2",
      score: 0,
      correct_count: 0,
      joined_at: "2026-11-30T10:01:00Z",
      left_at: null,
    },
  ],
});

describe("start", () => {
  it("host starts a lobby with 2+ players", () => {
    const next = reduceRoomState(base(), { type: "start", actor_id: "host" });
    expect(next.ok).toBe(true);
    if (next.ok) {
      expect(next.state.status).toBe("active");
      expect(next.state.current_question_index).toBe(0);
    }
  });

  it("a non-host cannot start", () => {
    const next = reduceRoomState(base(), { type: "start", actor_id: "p2" });
    expect(next).toEqual({ ok: false, error: "Only the host can start the room." });
  });

  it("cannot start with fewer than 2 players", () => {
    const solo = base();
    solo.players = solo.players.slice(0, 1);
    expect(reduceRoomState(solo, { type: "start", actor_id: "host" }).ok).toBe(false);
  });

  it("cannot start twice", () => {
    const started = reduceRoomState(base(), { type: "start", actor_id: "host" });
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(reduceRoomState(started.state, { type: "start", actor_id: "host" }).ok).toBe(false);
    }
  });
});

describe("advance / finish", () => {
  const active = (): RoomState => {
    const started = reduceRoomState(base(), { type: "start", actor_id: "host" });
    if (!started.ok) throw new Error("setup failed");
    return started.state;
  };

  it("advances through questions and finishes past the last one", () => {
    let state = active();
    for (const index of [1, 2]) {
      const next = reduceRoomState(state, { type: "advance", actor_id: "host" });
      expect(next.ok).toBe(true);
      if (next.ok) {
        state = next.state;
        expect(state.current_question_index).toBe(index);
        expect(state.status).toBe("active");
      }
    }
    const finished = reduceRoomState(state, { type: "advance", actor_id: "host" });
    expect(finished.ok).toBe(true);
    if (finished.ok) expect(finished.state.status).toBe("finished");
  });

  it("a non-host cannot advance", () => {
    expect(reduceRoomState(active(), { type: "advance", actor_id: "p2" }).ok).toBe(false);
  });

  it("host can finish early", () => {
    const next = reduceRoomState(active(), { type: "finish", actor_id: "host" });
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.state.status).toBe("finished");
  });

  it("finished is terminal", () => {
    const finished = reduceRoomState(active(), { type: "finish", actor_id: "host" });
    expect(finished.ok).toBe(true);
    if (finished.ok) {
      expect(reduceRoomState(finished.state, { type: "advance", actor_id: "host" }).ok).toBe(false);
      expect(reduceRoomState(finished.state, { type: "finish", actor_id: "host" }).ok).toBe(false);
    }
  });
});

describe("join", () => {
  it("adds a player in the lobby", () => {
    const next = reduceRoomState(base(), {
      type: "join",
      user_id: "p3",
      display_name: "P3",
      joined_at: "2026-11-30T10:02:00Z",
    });
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.state.players).toHaveLength(3);
  });

  it("rejects a duplicate join", () => {
    expect(
      reduceRoomState(base(), {
        type: "join",
        user_id: "p2",
        display_name: "P2",
        joined_at: "2026-11-30T10:02:00Z",
      }),
    ).toEqual({ ok: false, error: "Already in this room." });
  });

  it("rejects late join once active", () => {
    const started = reduceRoomState(base(), { type: "start", actor_id: "host" });
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(
        reduceRoomState(started.state, {
          type: "join",
          user_id: "p3",
          display_name: "P3",
          joined_at: "2026-11-30T10:02:00Z",
        }),
      ).toEqual({ ok: false, error: "This room already started — late join is not allowed." });
    }
  });

  it("lets a player who left the lobby rejoin", () => {
    const left = reduceRoomState(base(), { type: "leave", user_id: "p2" });
    expect(left.ok).toBe(true);
    if (left.ok) {
      const rejoined = reduceRoomState(left.state, {
        type: "join",
        user_id: "p2",
        display_name: "P2",
        joined_at: "2026-11-30T10:03:00Z",
      });
      expect(rejoined.ok).toBe(true);
      if (rejoined.ok) {
        expect(rejoined.state.players).toHaveLength(2);
        expect(rejoined.state.players.find((p) => p.user_id === "p2")?.left_at).toBeNull();
      }
    }
  });
});

describe("leave / host migration", () => {
  it("a non-host leaving in the lobby just leaves", () => {
    const next = reduceRoomState(base(), { type: "leave", user_id: "p2" });
    expect(next.ok).toBe(true);
    if (next.ok) {
      expect(next.state.host_id).toBe("host");
      expect(next.state.players.find((p) => p.user_id === "p2")?.left_at).not.toBeNull();
    }
  });

  it("host leaving the lobby migrates host to the earliest-joined remaining player", () => {
    const withThird = reduceRoomState(base(), {
      type: "join",
      user_id: "p3",
      display_name: "P3",
      joined_at: "2026-11-30T10:02:00Z",
    });
    expect(withThird.ok).toBe(true);
    if (withThird.ok) {
      const next = reduceRoomState(withThird.state, { type: "leave", user_id: "host" });
      expect(next.ok).toBe(true);
      if (next.ok) {
        expect(next.state.host_id).toBe("p2");
        expect(next.state.status).toBe("lobby");
      }
    }
  });

  it("host leaving mid-game migrates host and the game continues", () => {
    const started = reduceRoomState(base(), { type: "start", actor_id: "host" });
    expect(started.ok).toBe(true);
    if (started.ok) {
      const next = reduceRoomState(started.state, { type: "leave", user_id: "host" });
      expect(next.ok).toBe(true);
      if (next.ok) {
        expect(next.state.host_id).toBe("p2");
        expect(next.state.status).toBe("active");
      }
    }
  });

  it("host leaving as the last player finishes the room", () => {
    const started = reduceRoomState(base(), { type: "start", actor_id: "host" });
    expect(started.ok).toBe(true);
    if (started.ok) {
      const p2Left = reduceRoomState(started.state, { type: "leave", user_id: "p2" });
      expect(p2Left.ok).toBe(true);
      if (p2Left.ok) {
        const hostLeft = reduceRoomState(p2Left.state, { type: "leave", user_id: "host" });
        expect(hostLeft.ok).toBe(true);
        if (hostLeft.ok) expect(hostLeft.state.status).toBe("finished");
      }
    }
  });

  it("leaving when not in the room is an error", () => {
    expect(reduceRoomState(base(), { type: "leave", user_id: "ghost" }).ok).toBe(false);
  });
});

describe("rankRoomPlayers", () => {
  it("ranks by score, then correct count, then earliest join", () => {
    const players = [
      {
        user_id: "a",
        display_name: "A",
        score: 10,
        correct_count: 2,
        joined_at: "2026-11-30T10:02:00Z",
        left_at: null,
      },
      {
        user_id: "b",
        display_name: "B",
        score: 10,
        correct_count: 3,
        joined_at: "2026-11-30T10:01:00Z",
        left_at: null,
      },
      {
        user_id: "c",
        display_name: "C",
        score: 20,
        correct_count: 1,
        joined_at: "2026-11-30T10:00:00Z",
        left_at: null,
      },
    ];
    expect(rankRoomPlayers(players).map((p) => p.user_id)).toEqual(["c", "b", "a"]);
  });
});
