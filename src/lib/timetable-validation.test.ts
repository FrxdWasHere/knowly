import { describe, expect, it } from "vitest";
import { isValidTime, toMinutes } from "./timetable";

// Bug #27: save() used to accept a cleared Starts field because toMinutes("")
// returns 0, so an empty start passed the "end after start" check. The guard
// is isValidTime on both fields, so these are the cases it must catch.
describe("isValidTime (timetable save guard)", () => {
  it("accepts HH:MM times", () => {
    expect(isValidTime("09:00")).toBe(true);
    expect(isValidTime("00:00")).toBe(true);
    expect(isValidTime("23:59")).toBe(true);
  });

  it("rejects an empty time — the cleared-field case", () => {
    expect(isValidTime("")).toBe(false);
  });

  it("rejects out-of-range and malformed times", () => {
    expect(isValidTime("24:00")).toBe(false);
    expect(isValidTime("09:60")).toBe(false);
    expect(isValidTime("9:00")).toBe(false);
    expect(isValidTime("09:00:00")).toBe(false);
    expect(isValidTime("noon")).toBe(false);
  });
});

describe("timetable save guard composition", () => {
  // Mirrors the save() checks: both times valid and end after start.
  const canSave = (start: string, end: string) =>
    isValidTime(start) && isValidTime(end) && toMinutes(end) > toMinutes(start);

  it("rejects a cleared start even when the end is later", () => {
    expect(canSave("", "10:00")).toBe(false);
  });

  it("rejects a cleared end", () => {
    expect(canSave("09:00", "")).toBe(false);
  });

  it("accepts a normal slot", () => {
    expect(canSave("09:00", "10:00")).toBe(true);
  });

  it("rejects end before or equal to start", () => {
    expect(canSave("10:00", "09:00")).toBe(false);
    expect(canSave("09:00", "09:00")).toBe(false);
  });
});
