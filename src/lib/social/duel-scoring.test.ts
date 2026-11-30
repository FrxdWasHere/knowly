import { describe, expect, it } from "vitest";
import {
  compareDuelResults,
  decideDuelWinner,
  isDuelDecided,
  isDuelExpired,
} from "./duel-scoring";
import type { DuelResult } from "./types";

const result = (over: Partial<DuelResult>): DuelResult => ({
  score: 8,
  total: 10,
  time_ms: 60_000,
  hints_used: 0,
  ...over,
});

describe("compareDuelResults", () => {
  it("higher score wins", () => {
    expect(compareDuelResults(result({ score: 9 }), result({ score: 8 }))).toBe(1);
    expect(compareDuelResults(result({ score: 7 }), result({ score: 8 }))).toBe(-1);
  });

  it("ties on score break by lower time", () => {
    expect(compareDuelResults(result({ time_ms: 50_000 }), result({ time_ms: 60_000 }))).toBe(1);
    expect(compareDuelResults(result({ time_ms: 70_000 }), result({ time_ms: 60_000 }))).toBe(-1);
  });

  it("ties on score and time break by fewer hints", () => {
    expect(compareDuelResults(result({ hints_used: 0 }), result({ hints_used: 2 }))).toBe(1);
    expect(compareDuelResults(result({ hints_used: 3 }), result({ hints_used: 1 }))).toBe(-1);
  });

  it("identical results are a dead tie", () => {
    expect(compareDuelResults(result({}), result({}))).toBe(0);
  });
});

describe("decideDuelWinner", () => {
  it("returns incomplete while either side has not played", () => {
    expect(decideDuelWinner(null, result({}))).toBe("incomplete");
    expect(decideDuelWinner(result({}), null)).toBe("incomplete");
    expect(decideDuelWinner(null, null)).toBe("incomplete");
  });

  it("names the winning side", () => {
    expect(decideDuelWinner(result({ score: 9 }), result({ score: 8 }))).toBe("challenger");
    expect(decideDuelWinner(result({ score: 8 }), result({ score: 9 }))).toBe("challenged");
  });

  it("applies the time tie-break", () => {
    expect(
      decideDuelWinner(result({ time_ms: 40_000 }), result({ time_ms: 50_000 })),
    ).toBe("challenger");
  });

  it("returns draw on a dead tie", () => {
    expect(decideDuelWinner(result({}), result({}))).toBe("draw");
  });
});

describe("isDuelDecided", () => {
  it("is true only once both sides posted", () => {
    expect(isDuelDecided(result({}), result({}))).toBe(true);
    expect(isDuelDecided(result({}), null)).toBe(false);
  });
});

describe("isDuelExpired", () => {
  it("expires at the deadline", () => {
    const expires = "2026-12-07T00:00:00.000Z";
    expect(isDuelExpired(expires, new Date("2026-12-06T23:59:59Z"))).toBe(false);
    expect(isDuelExpired(expires, new Date("2026-12-07T00:00:00Z"))).toBe(true);
    expect(isDuelExpired(expires, new Date("2026-12-08T00:00:00Z"))).toBe(true);
  });
});
