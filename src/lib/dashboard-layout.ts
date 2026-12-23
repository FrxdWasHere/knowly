/**
 * Dashboard panel layout — order, width and height overrides, persisted in settings.
 *
 * The dashboard grid is a 12-column grid at the `xl` breakpoint (2 columns
 * at `md`, 1 below that). Default tile widths form aligned bands; dense
 * placement fills gaps when conditional widgets are absent. Tiles use their
 * natural content height until manually resized.
 *
 * The saved shape is deliberately minimal: `order` holds only the panels
 * the user has placed (missing ids append in default order at resolve
 * time), and `spans` / `heights` hold only manual overrides. An empty
 * `{ order: [], spans: {}, heights: {} }` therefore
 * means "the layout as shipped", and older saves without this setting at
 * all resolve to exactly the current dashboard.
 *
 * Everything in this module is pure (no DOM, no React) so the layout
 * model, the settings merge and the span maths are unit-testable; the
 * pointer handling in `dashboard.tsx` is a thin shell over these helpers.
 * What can only be checked in a live browser: the drag actually moves a
 * panel under a real pointer, and the resize handle's pixel maths against
 * a real grid width.
 */

import type { KeyboardEventHandler, PointerEventHandler } from "react";

/**
 * The per-panel chrome the dashboard hands to a widget shell (`Widget` in
 * the dashboard route, `SocialWidget` in dashboard-social): its grid
 * position, its width, and the drag/resize handles. The handlers live in
 * the dashboard component; the shells only attach them, so both shells
 * behave identically.
 */
export interface DashboardPanelChrome {
  /** Visual position in the grid (applied as an inline `order` style). */
  order: number;
  /** Grid span classes for the panel's effective width. */
  spanClass: string;
  /** Manual height steps; omitted when the panel uses its natural height. */
  heightSteps?: number;
  /** True while this panel is being dragged. */
  dragging: boolean;
  /** True when the panel carries a manual width or height override. */
  manualSize: boolean;
  /** Drops manual size overrides, returning the panel to its default size. */
  onResetSize: () => void;
  /** Drag-to-move grip (pointer drag; arrow keys move one slot). */
  gripProps: {
    "aria-label": string;
    onPointerDown: PointerEventHandler<HTMLButtonElement>;
    onPointerMove: PointerEventHandler<HTMLButtonElement>;
    onPointerUp: PointerEventHandler<HTMLButtonElement>;
    onPointerCancel: PointerEventHandler<HTMLButtonElement>;
    onKeyDown: KeyboardEventHandler<HTMLButtonElement>;
  };
  /** Width resize handle (pointer drag; arrow keys grow/shrink a column). The shell hides the handle below `xl`, where the 12-column grid does not exist. */
  resizeProps: {
    "aria-label": string;
    onPointerDown: PointerEventHandler<HTMLButtonElement>;
    onPointerMove: PointerEventHandler<HTMLButtonElement>;
    onPointerUp: PointerEventHandler<HTMLButtonElement>;
    onPointerCancel: PointerEventHandler<HTMLButtonElement>;
    onKeyDown: KeyboardEventHandler<HTMLButtonElement>;
  } | null;
}

export const DASHBOARD_PANEL_IDS = [
  "launcher",
  "srs",
  "continue",
  "goal",
  "subjects",
  "level",
  "streak",
  "due",
  "exam-readiness",
  "activity",
  "weak",
  "decks",
  "courses",
  "papers",
  "achievements",
  "stats",
  "schedule",
  "notebooks",
  "league",
  "social-feed",
  "duels",
] as const;

export type DashboardPanelId = (typeof DASHBOARD_PANEL_IDS)[number];

/** Default flow: next actions, quick progress, then learning detail and community. */
export const DEFAULT_DASHBOARD_ORDER: readonly DashboardPanelId[] = [
  "continue",
  "launcher",
  "goal",
  "level",
  "due",
  "streak",
  "srs",
  "exam-readiness",
  "subjects",
  "activity",
  "weak",
  "decks",
  "courses",
  "schedule",
  "notebooks",
  "papers",
  "achievements",
  "stats",
  "league",
  "social-feed",
  "duels",
];

/** Default Metro-style tile widths on the dashboard's 12-column desktop grid.
 * The four KPI tiles (goal/level/due/streak) take 3 each — one full row.
 * At 2 they were ~185px at 1440px wide: titles truncated to "To…", the
 * progress ring squeezed the figures into one-word lines, and the streak
 * heatmap shrank to illegibility (23 Dec 2026 visual QA). */
export const DEFAULT_PANEL_SPANS: Readonly<Record<DashboardPanelId, { md: 1 | 2; xl: number }>> = {
  launcher: { md: 2, xl: 5 },
  srs: { md: 2, xl: 4 },
  continue: { md: 2, xl: 7 },
  goal: { md: 1, xl: 3 },
  "exam-readiness": { md: 2, xl: 4 },
  subjects: { md: 2, xl: 3 },
  level: { md: 1, xl: 3 },
  streak: { md: 1, xl: 3 },
  due: { md: 1, xl: 3 },
  activity: { md: 2, xl: 3 },
  weak: { md: 2, xl: 2 },
  decks: { md: 2, xl: 3 },
  courses: { md: 2, xl: 3 },
  papers: { md: 1, xl: 3 },
  achievements: { md: 1, xl: 3 },
  stats: { md: 1, xl: 3 },
  schedule: { md: 2, xl: 3 },
  notebooks: { md: 2, xl: 3 },
  league: { md: 1, xl: 3 },
  "social-feed": { md: 1, xl: 6 },
  duels: { md: 1, xl: 6 },
};

export const DASHBOARD_COLUMNS = 12;

/** Saved layout: order is a (possibly partial) placement, spans are manual `xl` overrides only. */
export interface DashboardLayout {
  order: DashboardPanelId[];
  spans: Partial<Record<DashboardPanelId, number>>;
  heights?: Partial<Record<DashboardPanelId, number>>;
}

/** The "no saved layout" value — resolves to the shipped dashboard. */
export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = { order: [], spans: {}, heights: {} };

export function isDashboardPanelId(value: unknown): value is DashboardPanelId {
  return typeof value === "string" && (DASHBOARD_PANEL_IDS as readonly string[]).includes(value);
}

function clampSpan(span: number, fallback = DASHBOARD_COLUMNS): number {
  if (!Number.isFinite(span)) return fallback;
  return Math.min(DASHBOARD_COLUMNS, Math.max(1, Math.round(span)));
}

function clampHeight(height: number): number {
  if (!Number.isFinite(height)) return 1;
  return Math.min(48, Math.max(5, Math.round(height)));
}

/**
 * Repairs a persisted/imported layout blob. Unknown panel ids are dropped,
 * duplicates collapse to their first placement, spans are clamped to
 * 1–12 and kept only for known panels. Never throws; garbage becomes the
 * empty (default) layout. Missing panels are NOT filled in here — see
 * `resolveDashboardLayout`.
 */
export function normalizeDashboardLayout(value: unknown): DashboardLayout {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { order: [], spans: {}, heights: {} };
  }
  const raw = value as Record<string, unknown>;
  const seen = new Set<DashboardPanelId>();
  const order: DashboardPanelId[] = [];
  if (Array.isArray(raw.order)) {
    for (const entry of raw.order) {
      if (isDashboardPanelId(entry) && !seen.has(entry)) {
        seen.add(entry);
        order.push(entry);
      }
    }
  }
  const spans: Partial<Record<DashboardPanelId, number>> = {};
  if (raw.spans && typeof raw.spans === "object" && !Array.isArray(raw.spans)) {
    for (const [key, entry] of Object.entries(raw.spans as Record<string, unknown>)) {
      if (!isDashboardPanelId(key)) continue;
      if (typeof entry !== "number" || !Number.isFinite(entry)) continue;
      spans[key] = clampSpan(entry);
    }
  }
  const heights: Partial<Record<DashboardPanelId, number>> = {};
  if (raw.heights && typeof raw.heights === "object" && !Array.isArray(raw.heights)) {
    for (const [key, entry] of Object.entries(raw.heights as Record<string, unknown>)) {
      if (!isDashboardPanelId(key)) continue;
      if (typeof entry !== "number" || !Number.isFinite(entry)) continue;
      heights[key] = clampHeight(entry);
    }
  }
  return { order, spans, heights };
}

export interface ResolvedDashboardLayout {
  /** Every panel, in display order: saved order first, unplaced panels appended in default order. */
  order: DashboardPanelId[];
  /** Effective `xl` span per panel (default unless manually overridden). */
  spans: Record<DashboardPanelId, number>;
  /** Panels carrying a manual span override (the only ones that are not auto-fit). */
  manualSpans: ReadonlySet<DashboardPanelId>;
  /** Effective manual height steps; absent means natural height. */
  heights: Partial<Record<DashboardPanelId, number>>;
  /** Panels carrying a manual height override. */
  manualHeights: ReadonlySet<DashboardPanelId>;
}

/** Merges a saved (possibly partial) layout with the defaults for rendering. */
export function resolveDashboardLayout(saved: DashboardLayout): ResolvedDashboardLayout {
  const order = [...saved.order];
  for (const id of DEFAULT_DASHBOARD_ORDER) {
    if (!order.includes(id)) order.push(id);
  }
  const spans = {} as Record<DashboardPanelId, number>;
  const manualSpans = new Set<DashboardPanelId>();
  const heights: Partial<Record<DashboardPanelId, number>> = {};
  const manualHeights = new Set<DashboardPanelId>();
  for (const id of DASHBOARD_PANEL_IDS) {
    const manual = saved.spans[id];
    if (typeof manual === "number") {
      spans[id] = clampSpan(manual);
      manualSpans.add(id);
    } else {
      spans[id] = DEFAULT_PANEL_SPANS[id].xl;
    }
    const manualHeight = saved.heights?.[id];
    if (typeof manualHeight === "number") {
      heights[id] = clampHeight(manualHeight);
      manualHeights.add(id);
    }
  }
  return { order, spans, manualSpans, heights, manualHeights };
}

/**
 * Moves a panel to a new position in an order list. Returns a new array; the input is untouched.
 * `toIndex` is the index in the array *after* the panel has been removed
 * (so moving one slot later is `movePanel(order, id, index + 1)` and one
 * slot earlier is `movePanel(order, id, index - 1)`).
 */
export function movePanel(
  order: readonly DashboardPanelId[],
  id: DashboardPanelId,
  toIndex: number,
): DashboardPanelId[] {
  const from = order.indexOf(id);
  if (from === -1) return [...order];
  const next = [...order];
  next.splice(from, 1);
  const clamped = Math.min(Math.max(0, Math.floor(toIndex)), next.length);
  next.splice(clamped, 0, id);
  return next;
}

/**
 * Sets a panel's manual `xl` span. A span equal to the panel's default
 * removes the override instead of storing it, so the panel returns to
 * auto-fit. Returns a new layout; the input is untouched.
 */
export function setPanelSpan(
  layout: DashboardLayout,
  id: DashboardPanelId,
  span: number,
): DashboardLayout {
  const clamped = clampSpan(span, DEFAULT_PANEL_SPANS[id].xl);
  const spans = { ...layout.spans };
  if (clamped === DEFAULT_PANEL_SPANS[id].xl) {
    delete spans[id];
  } else {
    spans[id] = clamped;
  }
  return { order: [...layout.order], spans, heights: { ...(layout.heights ?? {}) } };
}

/** Drops a panel's manual span override, returning it to auto-fit. */
export function resetPanelSpan(layout: DashboardLayout, id: DashboardPanelId): DashboardLayout {
  if (!(id in layout.spans)) return layout;
  const spans = { ...layout.spans };
  delete spans[id];
  return { order: [...layout.order], spans, heights: { ...(layout.heights ?? {}) } };
}

export function setPanelHeight(
  layout: DashboardLayout,
  id: DashboardPanelId,
  height: number,
): DashboardLayout {
  const heights = { ...(layout.heights ?? {}) };
  heights[id] = clampHeight(height);
  return { order: [...layout.order], spans: { ...layout.spans }, heights };
}

export function resetPanelHeight(layout: DashboardLayout, id: DashboardPanelId): DashboardLayout {
  if (!layout.heights || !(id in layout.heights)) return layout;
  const heights = { ...layout.heights };
  delete heights[id];
  return { order: [...layout.order], spans: { ...layout.spans }, heights };
}

/** True when the user has moved any panel or resized any panel away from the shipped layout. */
export function hasCustomDashboardLayout(layout: DashboardLayout): boolean {
  if (Object.keys(layout.spans).length > 0) return true;
  if (Object.keys(layout.heights ?? {}).length > 0) return true;
  if (layout.order.length === 0) return false;
  const resolved = resolveDashboardLayout(layout).order;
  return resolved.some((id, i) => id !== DEFAULT_DASHBOARD_ORDER[i]);
}

/**
 * Span for a panel dragged to `widthPx` inside a grid `gridWidthPx` wide
 * with `columns` columns (the grid gap is folded into the column pitch).
 * Pure maths for the resize handle in `dashboard.tsx`.
 */
export function spanFromWidth(
  widthPx: number,
  gridWidthPx: number,
  columns = DASHBOARD_COLUMNS,
): number {
  if (!Number.isFinite(widthPx) || !Number.isFinite(gridWidthPx) || gridWidthPx <= 0) return 1;
  return clampSpan(Math.round((widthPx / gridWidthPx) * columns));
}

/** Tailwind needs literal `col-span-*` classes, so every span maps through this table. */
const XL_SPAN_CLASS: Readonly<Record<number, string>> = {
  1: "xl:col-span-1",
  2: "xl:col-span-2",
  3: "xl:col-span-3",
  4: "xl:col-span-4",
  5: "xl:col-span-5",
  6: "xl:col-span-6",
  7: "xl:col-span-7",
  8: "xl:col-span-8",
  9: "xl:col-span-9",
  10: "xl:col-span-10",
  11: "xl:col-span-11",
  12: "xl:col-span-12",
};

/**
 * Grid classes for a panel's effective `xl` span. With no manual span the
 * panel keeps the exact classes it shipped with (including its `md`
 * span); with a manual span the `md` span follows the width — wide
 * panels (7+ columns) take both `md` columns, narrow ones take one.
 */
export function panelSpanClass(id: DashboardPanelId, span: number, manual: boolean): string {
  const xl = XL_SPAN_CLASS[clampSpan(span)] ?? XL_SPAN_CLASS[DEFAULT_PANEL_SPANS[id].xl];
  const md = manual ? span >= 7 : DEFAULT_PANEL_SPANS[id].md === 2;
  return md ? `md:col-span-2 ${xl}` : xl;
}
