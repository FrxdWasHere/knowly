import { describe, expect, it } from "vitest";
import {
  DASHBOARD_PANEL_IDS,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_DASHBOARD_ORDER,
  DEFAULT_PANEL_SPANS,
  hasCustomDashboardLayout,
  movePanel,
  normalizeDashboardLayout,
  panelSpanClass,
  resetPanelSpan,
  resolveDashboardLayout,
  setPanelSpan,
  spanFromWidth,
  type DashboardLayout,
} from "./dashboard-layout";

describe("normalizeDashboardLayout", () => {
  it("repairs garbage to the empty (default) layout", () => {
    for (const bad of [undefined, null, "nope", 42, [], true]) {
      expect(normalizeDashboardLayout(bad)).toEqual({ order: [], spans: {} });
    }
  });

  it("drops unknown panel ids and collapses duplicates to first placement", () => {
    expect(
      normalizeDashboardLayout({
        order: ["goal", "not-a-panel", "goal", "decks", 7, null],
        spans: { goal: 6, "not-a-panel": 4 },
      }),
    ).toEqual({ order: ["goal", "decks"], spans: { goal: 6 } });
  });

  it("clamps spans to 1–12 and drops non-numeric spans", () => {
    expect(
      normalizeDashboardLayout({ order: [], spans: { goal: 99, level: 0, streak: 2.6, due: "4" } }),
    ).toEqual({ order: [], spans: { goal: 12, level: 1, streak: 3 } });
  });

  it("keeps a partial order partial — resolve fills in the rest", () => {
    expect(normalizeDashboardLayout({ order: ["decks"] })).toEqual({
      order: ["decks"],
      spans: {},
    });
  });
});

describe("resolveDashboardLayout", () => {
  it("resolves an empty layout to the shipped order and default spans", () => {
    const resolved = resolveDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
    expect(resolved.order).toEqual([...DEFAULT_DASHBOARD_ORDER]);
    expect(resolved.order).toHaveLength(DASHBOARD_PANEL_IDS.length);
    for (const id of DASHBOARD_PANEL_IDS) {
      expect(resolved.spans[id]).toBe(DEFAULT_PANEL_SPANS[id].xl);
    }
    expect(resolved.manualSpans.size).toBe(0);
  });

  it("packs the default desktop layout into balanced 12-column rows", () => {
    const rowRanges = [
      [0, 2],
      [2, 6],
      [6, 8],
      [8, 10],
      [10, 12],
      [12, 14],
      [14, 17],
      [17, 20],
    ] as const;
    for (const [start, end] of rowRanges) {
      const rowSpan = DEFAULT_DASHBOARD_ORDER.slice(start, end).reduce(
        (total, id) => total + DEFAULT_PANEL_SPANS[id].xl,
        0,
      );
      expect(rowSpan).toBe(12);
    }
  });

  it("keeps the saved order and appends unplaced panels in default order", () => {
    const resolved = resolveDashboardLayout({ order: ["decks", "goal"], spans: {} });
    expect(resolved.order.slice(0, 2)).toEqual(["decks", "goal"]);
    expect(resolved.order.slice(2)).toEqual(
      DEFAULT_DASHBOARD_ORDER.filter((id) => id !== "decks" && id !== "goal"),
    );
  });

  it("applies manual spans as overrides and marks them manual", () => {
    const resolved = resolveDashboardLayout({ order: [], spans: { goal: 6, decks: 4 } });
    expect(resolved.spans.goal).toBe(6);
    expect(resolved.spans.decks).toBe(4);
    expect(resolved.spans.level).toBe(DEFAULT_PANEL_SPANS.level.xl);
    expect([...resolved.manualSpans].sort()).toEqual(["decks", "goal"]);
  });

  it("round-trips through normalize: order + sizes survive a settings save/load", () => {
    const saved: DashboardLayout = {
      order: ["decks", "goal", "launcher"],
      spans: { decks: 6, goal: 4 },
    };
    const reloaded = normalizeDashboardLayout(JSON.parse(JSON.stringify(saved)));
    expect(reloaded).toEqual(saved);
    expect(resolveDashboardLayout(reloaded).order.slice(0, 3)).toEqual([
      "decks",
      "goal",
      "launcher",
    ]);
    expect(resolveDashboardLayout(reloaded).spans.decks).toBe(6);
  });
});

describe("movePanel", () => {
  const order = ["goal", "level", "streak", "due"] as const;

  it("moves a panel later and earlier", () => {
    expect(movePanel(order, "goal", 2)).toEqual(["level", "streak", "goal", "due"]);
    expect(movePanel(order, "due", 0)).toEqual(["due", "goal", "level", "streak"]);
  });

  it("clamps the target index and no-ops for an unknown id", () => {
    expect(movePanel(order, "goal", 99)).toEqual(["level", "streak", "due", "goal"]);
    expect(movePanel(order, "goal", -5)).toEqual(["goal", "level", "streak", "due"]);
    expect(movePanel(order, "decks", 0)).toEqual([...order]);
  });

  it("does not mutate the input order", () => {
    const input = [...order];
    movePanel(input, "goal", 3);
    expect(input).toEqual([...order]);
  });
});

describe("setPanelSpan / resetPanelSpan", () => {
  it("stores a manual span and drops it again when it equals the default", () => {
    const sized = setPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "goal", 6);
    expect(sized.spans.goal).toBe(6);
    expect(setPanelSpan(sized, "goal", DEFAULT_PANEL_SPANS.goal.xl)).toEqual(
      DEFAULT_DASHBOARD_LAYOUT,
    );
  });

  it("clamps and rounds spans", () => {
    expect(setPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "goal", 99).spans.goal).toBe(12);
    expect(setPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "goal", 0).spans.goal).toBe(1);
    expect(setPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "goal", 4.6).spans.goal).toBe(5);
  });

  it("resetPanelSpan returns a panel to auto-fit", () => {
    const sized = setPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "decks", 4);
    expect(resetPanelSpan(sized, "decks")).toEqual(DEFAULT_DASHBOARD_LAYOUT);
    expect(resetPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "decks")).toBe(DEFAULT_DASHBOARD_LAYOUT);
  });

  it("does not mutate the input layout", () => {
    const input: DashboardLayout = { order: ["goal"], spans: {} };
    setPanelSpan(input, "goal", 6);
    expect(input).toEqual({ order: ["goal"], spans: {} });
  });
});

describe("hasCustomDashboardLayout", () => {
  it("is false for the empty layout and true for any move or resize", () => {
    expect(hasCustomDashboardLayout(DEFAULT_DASHBOARD_LAYOUT)).toBe(false);
    expect(hasCustomDashboardLayout({ order: ["level", "goal"], spans: {} })).toBe(true);
    expect(hasCustomDashboardLayout({ order: [], spans: { goal: 6 } })).toBe(true);
    // A saved order identical to the default is not a custom layout.
    expect(hasCustomDashboardLayout({ order: [...DEFAULT_DASHBOARD_ORDER], spans: {} })).toBe(
      false,
    );
  });
});

describe("spanFromWidth", () => {
  it("maps a dragged width to the nearest column span", () => {
    // 1200px grid, 12 columns → 100px per column.
    expect(spanFromWidth(350, 1200)).toBe(4);
    expect(spanFromWidth(349, 1200)).toBe(3);
    expect(spanFromWidth(1200, 1200)).toBe(12);
    expect(spanFromWidth(10, 1200)).toBe(1);
    expect(spanFromWidth(5000, 1200)).toBe(12);
  });
});

describe("panelSpanClass", () => {
  it("keeps each panel's shipped classes when it has no manual span", () => {
    expect(panelSpanClass("launcher", 6, false)).toBe("md:col-span-2 xl:col-span-6");
    expect(panelSpanClass("goal", 3, false)).toBe("xl:col-span-3");
    expect(panelSpanClass("subjects", 6, false)).toBe("md:col-span-2 xl:col-span-6");
    expect(panelSpanClass("weak", 6, false)).toBe("md:col-span-2 xl:col-span-6");
    expect(panelSpanClass("continue", 6, false)).toBe("md:col-span-2 xl:col-span-6");
  });

  it("derives the md span from a manual span: wide panels take both md columns", () => {
    expect(panelSpanClass("goal", 8, true)).toBe("md:col-span-2 xl:col-span-8");
    expect(panelSpanClass("goal", 3, true)).toBe("xl:col-span-3");
    expect(panelSpanClass("goal", 7, true)).toBe("md:col-span-2 xl:col-span-7");
    expect(panelSpanClass("goal", 6, true)).toBe("xl:col-span-6");
  });
});

describe("auto-fit defaults", () => {
  it("no manual size means the panel hugs its content at its default span", () => {
    const resolved = resolveDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
    expect(resolved.manualSpans.size).toBe(0);
    // A manual resize is a per-panel override only: sizing one panel
    // leaves every other panel on its default span.
    const sized = setPanelSpan(DEFAULT_DASHBOARD_LAYOUT, "decks", 4);
    const after = resolveDashboardLayout(sized);
    expect(after.manualSpans.size).toBe(1);
    expect(after.spans.goal).toBe(DEFAULT_PANEL_SPANS.goal.xl);
  });
});

describe("hide/restore alongside layout", () => {
  it("layout and hiddenWidgets are independent settings keys that merge cleanly", () => {
    // updateSettings shallow-merges a patch into settings, so hiding a
    // widget and moving a panel are separate patches that never clobber
    // each other; the layout normalizer only ever touches its own key.
    const settings = {
      hiddenWidgets: ["goal"],
      dashboardLayout: normalizeDashboardLayout({ order: ["decks", "goal"], spans: { decks: 6 } }),
    };
    const afterHide = { ...settings, hiddenWidgets: ["goal", "decks"] };
    expect(afterHide.dashboardLayout).toEqual(settings.dashboardLayout);
    const afterMove = {
      ...settings,
      dashboardLayout: {
        order: ["goal", "decks"],
        spans: { decks: 6 },
      } satisfies DashboardLayout,
    };
    expect(afterMove.hiddenWidgets).toEqual(["goal"]);
    expect(resolveDashboardLayout(afterMove.dashboardLayout).spans.decks).toBe(6);
  });
});
