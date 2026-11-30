import { describe, expect, it } from "vitest";
import { findOverlappingSlot, type TimetableSlot } from "./timetable";

const slot = (over: Partial<TimetableSlot>): TimetableSlot => ({
  id: "s",
  day: 0,
  start: "09:00",
  end: "10:00",
  title: "Class",
  ...over,
});

describe("findOverlappingSlot", () => {
  it("finds a slot that starts during the candidate", () => {
    const existing = [slot({ id: "a", start: "09:30", end: "10:30" })];
    expect(findOverlappingSlot(existing, { day: 0, start: "09:00", end: "10:00" })?.id).toBe("a");
  });

  it("finds a slot the candidate starts inside, and one that contains it", () => {
    const existing = [slot({ id: "a", start: "08:00", end: "12:00" })];
    expect(findOverlappingSlot(existing, { day: 0, start: "09:00", end: "10:00" })?.id).toBe("a");
  });

  it("allows back-to-back classes and different days", () => {
    const existing = [
      slot({ id: "a", start: "08:00", end: "09:00" }),
      slot({ id: "b", start: "10:00", end: "11:00" }),
      slot({ id: "c", day: 1, start: "09:30", end: "10:30" }),
    ];
    expect(findOverlappingSlot(existing, { day: 0, start: "09:00", end: "10:00" })).toBeUndefined();
  });

  it("ignores the slot being edited", () => {
    const existing = [slot({ id: "a", start: "09:00", end: "10:00" })];
    expect(
      findOverlappingSlot(existing, { day: 0, start: "09:00", end: "10:00" }, "a"),
    ).toBeUndefined();
  });

  it("returns undefined for invalid times instead of guessing", () => {
    const existing = [slot({ id: "a" })];
    expect(findOverlappingSlot(existing, { day: 0, start: "", end: "10:00" })).toBeUndefined();
    expect(findOverlappingSlot(existing, { day: 0, start: "09:00", end: "25:00" })).toBeUndefined();
  });
});
