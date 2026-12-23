import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import {
  StudyHeatmap,
  buildStudyHeatmap,
  heatmapLevel,
  lastSevenDays,
  summarizeStudyHeatmap,
} from "./study-heatmap";

describe("heatmapLevel", () => {
  it("buckets counts on the fixed density thresholds", () => {
    expect(heatmapLevel(0)).toBe(0);
    expect(heatmapLevel(-3)).toBe(0);
    expect(heatmapLevel(Number.NaN)).toBe(0);
    expect(heatmapLevel(1)).toBe(1);
    expect(heatmapLevel(4)).toBe(1);
    expect(heatmapLevel(5)).toBe(2);
    expect(heatmapLevel(9)).toBe(2);
    expect(heatmapLevel(10)).toBe(3);
    expect(heatmapLevel(19)).toBe(3);
    expect(heatmapLevel(20)).toBe(4);
    expect(heatmapLevel(250)).toBe(4);
  });
});

describe("buildStudyHeatmap", () => {
  // Tuesday 15 December 2026, local time.
  const today = new Date(2026, 11, 15);

  it("ends with the current Monday-first week and marks future days", () => {
    const columns = buildStudyHeatmap({}, 2, today);
    expect(columns).toHaveLength(2);
    expect(columns[0]).toHaveLength(7);
    // Current week starts Monday 14 Dec; Tue 15th is today.
    expect(columns[1]?.[0]?.key).toBe("2026-12-14");
    expect(columns[1]?.[1]?.key).toBe("2026-12-15");
    expect(columns[1]?.[1]?.today).toBe(true);
    expect(columns[1]?.[2]?.future).toBe(true);
    expect(columns[1]?.[6]?.future).toBe(true);
    expect(columns[0]?.[0]?.key).toBe("2026-12-07");
  });

  it("reads real counts, ignores future/garbage entries, never invents days", () => {
    const columns = buildStudyHeatmap(
      { "2026-12-14": 12, "2026-12-15": 3, "2026-12-20": 99, "2026-12-13": -5 },
      2,
      today,
    );
    const flat = columns.flat();
    expect(flat.find((d) => d.key === "2026-12-14")).toMatchObject({ count: 12, level: 3 });
    expect(flat.find((d) => d.key === "2026-12-15")).toMatchObject({ count: 3, level: 1 });
    // A future entry is a blank slot, not study that has not happened.
    expect(flat.find((d) => d.key === "2026-12-20")).toMatchObject({
      count: 0,
      future: true,
    });
    expect(flat.find((d) => d.key === "2026-12-13")?.count).toBe(0);
    expect(flat.find((d) => d.key === "2026-12-08")?.count).toBe(0);
  });

  it("summarises only the days shown", () => {
    const columns = buildStudyHeatmap({ "2026-12-14": 12, "2026-12-15": 3 }, 2, today);
    expect(summarizeStudyHeatmap(columns)).toEqual({
      activeDays: 2,
      totalAnswered: 15,
      shownDays: 9,
    });
  });
});

describe("StudyHeatmap", () => {
  it("renders a static SVG with an honest aria summary and per-day titles", () => {
    const html = renderToStaticMarkup(
      createElement(StudyHeatmap, {
        dayCounts: { "2026-12-14": 12, "2026-12-15": 1 },
        weeks: 2,
        today: new Date(2026, 11, 15),
      }),
    );
    expect(html).toContain('role="img"');
    expect(html).toContain("13 questions answered across 2 active days");
    expect(html).toContain("14 Dec 2026: 12 questions answered");
    expect(html).toContain("15 Dec 2026: 1 question answered");
    expect(html).toContain("Less");
    expect(html).toContain("More");
    // Token ramp only: no colour-mix/oklch literals of its own.
    expect(html).not.toContain("color-mix");
    expect(html).not.toContain("oklch");
  });

  it("says so plainly when the window is empty", () => {
    const html = renderToStaticMarkup(
      createElement(StudyHeatmap, {
        dayCounts: {},
        weeks: 4,
        today: new Date(2026, 11, 15),
      }),
    );
    expect(html).toContain("no questions answered yet");
    expect(html).toContain("No study days in this window yet");
  });
});

describe("lastSevenDays", () => {
  it("ends today, scales heights to the busiest day, zeroes gaps", () => {
    const days = lastSevenDays(
      { "2026-12-15": 10, "2026-12-13": 5, "2026-12-09": 99 },
      new Date(2026, 11, 15),
    );
    expect(days).toHaveLength(7);
    expect(days[0]?.key).toBe("2026-12-09");
    expect(days[6]).toMatchObject({ key: "2026-12-15", count: 10, today: true });
    // 99 on the first day is the max, so today scales to 10%.
    expect(days[6]?.heightPct).toBe(10);
    expect(days[1]).toMatchObject({ count: 0, heightPct: 0 });
  });

  it("never divides by zero on an empty week", () => {
    const days = lastSevenDays({}, new Date(2026, 11, 15));
    expect(days.every((day) => day.heightPct === 0)).toBe(true);
  });
});
