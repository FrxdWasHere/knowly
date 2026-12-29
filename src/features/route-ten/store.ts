import type { RouteTenEntry } from "./types";

/**
 * Device-local state for the Route 10x10 panel.
 *
 * Follows the Potato Mode pattern: its own localStorage key, never
 * part of the synced account state, never in backups. Everything
 * here is honest local data — visits, pins, notes, timers — with
 * hard caps so a heavy user cannot grow it without bound.
 */

export const ROUTE_TEN_STORAGE_KEY = "knowly.route-ten.v1";

const MAX_RECENTS = 12;
const MAX_ACTIVITY = 200;
const MAX_SAVED_LINKS = 50;
const MAX_NOTE_CHARS = 4000;

export interface RecentVisit {
  routeId: string;
  path: string;
  title: string;
  at: number;
}

export interface ActivityItem {
  routeId: string;
  type:
    "visit" | "pin" | "unpin" | "copy-link" | "note" | "timer" | "goal" | "export" | "checklist";
  label: string;
  at: number;
}

export interface PinItem {
  routeId: string;
  path: string;
  title: string;
}

export interface SavedLink {
  routeId: string;
  path: string;
  label: string;
  at: number;
}

export interface RouteGoal {
  text: string;
  due: string;
  checkins: number;
}

export interface RouteTimer {
  /** Accumulated finished milliseconds. */
  accumulatedMs: number;
  /** Epoch ms when the current run started, or null when paused. */
  runningSince: number | null;
}

export interface RouteTenState {
  pins: PinItem[];
  recents: RecentVisit[];
  notes: Record<string, string>;
  activity: ActivityItem[];
  savedLinks: SavedLink[];
  goals: Record<string, RouteGoal>;
  timers: Record<string, RouteTimer>;
  checklists: Record<string, string[]>;
  visits: Record<string, number>;
  lastVisitAt: Record<string, number>;
  scroll: Record<string, number>;
  prefs: { width: "comfortable" | "compact"; textSize: "normal" | "large"; focusStrip: boolean };
}

export function emptyRouteTenState(): RouteTenState {
  return {
    pins: [],
    recents: [],
    notes: {},
    activity: [],
    savedLinks: [],
    goals: {},
    timers: {},
    checklists: {},
    visits: {},
    lastVisitAt: {},
    scroll: {},
    prefs: { width: "comfortable", textSize: "normal", focusStrip: false },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function stringRecord(v: unknown): Record<string, string> {
  if (!isRecord(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
  return out;
}

function numberRecord(v: unknown): Record<string, number> {
  if (!isRecord(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === "number" && Number.isFinite(val)) out[k] = val;
  }
  return out;
}

/** Parse persisted JSON defensively: unknown shapes degrade to empty. */
export function parseRouteTenState(raw: string | null): RouteTenState {
  const base = emptyRouteTenState();
  if (!raw) return base;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!isRecord(parsed)) return base;

  if (Array.isArray(parsed.pins)) {
    base.pins = parsed.pins.filter(
      (p): p is PinItem =>
        isRecord(p) &&
        typeof p.routeId === "string" &&
        typeof p.path === "string" &&
        typeof p.title === "string",
    );
  }
  if (Array.isArray(parsed.recents)) {
    base.recents = parsed.recents
      .filter(
        (r): r is RecentVisit =>
          isRecord(r) &&
          typeof r.routeId === "string" &&
          typeof r.path === "string" &&
          typeof r.title === "string" &&
          typeof r.at === "number",
      )
      .slice(0, MAX_RECENTS);
  }
  base.notes = stringRecord(parsed.notes);
  if (Array.isArray(parsed.activity)) {
    base.activity = parsed.activity
      .filter(
        (a): a is ActivityItem =>
          isRecord(a) &&
          typeof a.routeId === "string" &&
          typeof a.type === "string" &&
          typeof a.label === "string" &&
          typeof a.at === "number",
      )
      .slice(-MAX_ACTIVITY);
  }
  if (Array.isArray(parsed.savedLinks)) {
    base.savedLinks = parsed.savedLinks
      .filter(
        (s): s is SavedLink =>
          isRecord(s) &&
          typeof s.routeId === "string" &&
          typeof s.path === "string" &&
          typeof s.label === "string" &&
          typeof s.at === "number",
      )
      .slice(0, MAX_SAVED_LINKS);
  }
  if (isRecord(parsed.goals)) {
    for (const [k, v] of Object.entries(parsed.goals)) {
      if (isRecord(v) && typeof v.text === "string") {
        base.goals[k] = {
          text: v.text,
          due: typeof v.due === "string" ? v.due : "",
          checkins: typeof v.checkins === "number" ? v.checkins : 0,
        };
      }
    }
  }
  if (isRecord(parsed.timers)) {
    for (const [k, v] of Object.entries(parsed.timers)) {
      if (isRecord(v) && typeof v.accumulatedMs === "number") {
        base.timers[k] = {
          accumulatedMs: Math.max(0, v.accumulatedMs),
          runningSince: typeof v.runningSince === "number" ? v.runningSince : null,
        };
      }
    }
  }
  if (isRecord(parsed.checklists)) {
    for (const [k, v] of Object.entries(parsed.checklists)) {
      if (Array.isArray(v))
        base.checklists[k] = v.filter((x): x is string => typeof x === "string");
    }
  }
  base.visits = numberRecord(parsed.visits);
  base.lastVisitAt = numberRecord(parsed.lastVisitAt);
  base.scroll = numberRecord(parsed.scroll);
  if (isRecord(parsed.prefs)) {
    if (parsed.prefs.width === "compact") base.prefs.width = "compact";
    if (parsed.prefs.textSize === "large") base.prefs.textSize = "large";
    if (parsed.prefs.focusStrip === true) base.prefs.focusStrip = true;
  }
  return base;
}

export function loadRouteTenState(): RouteTenState {
  try {
    return parseRouteTenState(window.localStorage.getItem(ROUTE_TEN_STORAGE_KEY));
  } catch {
    return emptyRouteTenState();
  }
}

export function saveRouteTenState(state: RouteTenState): void {
  try {
    window.localStorage.setItem(ROUTE_TEN_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full/blocked: the panel keeps working in memory.
  }
}

function withActivity(state: RouteTenState, item: ActivityItem): RouteTenState {
  return { ...state, activity: [...state.activity, item].slice(-MAX_ACTIVITY) };
}

/**
 * Record a visit. A repeat of the same path within two seconds
 * (StrictMode double effects, remounts) counts once.
 */
export function recordVisit(
  state: RouteTenState,
  entry: Pick<RouteTenEntry, "id" | "title">,
  path: string,
  now: number,
): RouteTenState {
  const last = state.recents[0];
  if (last && last.path === path && now - last.at < 2000) return state;
  const recents = [
    { routeId: entry.id, path, title: entry.title, at: now },
    ...state.recents.filter((r) => r.path !== path),
  ].slice(0, MAX_RECENTS);
  return withActivity(
    {
      ...state,
      recents,
      visits: { ...state.visits, [entry.id]: (state.visits[entry.id] ?? 0) + 1 },
      lastVisitAt: { ...state.lastVisitAt, [entry.id]: now },
    },
    { routeId: entry.id, type: "visit", label: `Visited ${entry.title}`, at: now },
  );
}

export function isPinned(state: RouteTenState, routeId: string): boolean {
  return state.pins.some((p) => p.routeId === routeId);
}

export function togglePin(state: RouteTenState, pin: PinItem, now: number): RouteTenState {
  const pinned = isPinned(state, pin.routeId);
  return withActivity(
    {
      ...state,
      pins: pinned ? state.pins.filter((p) => p.routeId !== pin.routeId) : [...state.pins, pin],
    },
    {
      routeId: pin.routeId,
      type: pinned ? "unpin" : "pin",
      label: `${pinned ? "Unpinned" : "Pinned"} ${pin.title}`,
      at: now,
    },
  );
}

export function setNote(
  state: RouteTenState,
  routeId: string,
  note: string,
  title: string,
  now: number,
): RouteTenState {
  const notes = { ...state.notes };
  const trimmed = note.slice(0, MAX_NOTE_CHARS);
  if (trimmed.trim().length === 0) delete notes[routeId];
  else notes[routeId] = trimmed;
  return withActivity(
    { ...state, notes },
    { routeId, type: "note", label: `Saved note for ${title}`, at: now },
  );
}

export function addSavedLink(state: RouteTenState, link: SavedLink): RouteTenState {
  const savedLinks = [link, ...state.savedLinks.filter((s) => s.path !== link.path)].slice(
    0,
    MAX_SAVED_LINKS,
  );
  return { ...state, savedLinks };
}

export function removeSavedLink(state: RouteTenState, path: string): RouteTenState {
  return { ...state, savedLinks: state.savedLinks.filter((s) => s.path !== path) };
}

export function toggleChecklistItem(
  state: RouteTenState,
  routeId: string,
  item: string,
): RouteTenState {
  const current = state.checklists[routeId] ?? [];
  const next = current.includes(item) ? current.filter((i) => i !== item) : [...current, item];
  return { ...state, checklists: { ...state.checklists, [routeId]: next } };
}

export function timerElapsedMs(timer: RouteTimer | undefined, now: number): number {
  if (!timer) return 0;
  const running = timer.runningSince === null ? 0 : Math.max(0, now - timer.runningSince);
  return timer.accumulatedMs + running;
}

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Checklist steps derived from the route's own actions + next step. */
export function checklistItems(entry: RouteTenEntry): string[] {
  const items = [
    `Open ${entry.title}`,
    ...entry.actions.map((a) => a.label),
    entry.nextAction.label,
  ];
  return [...new Set(items)];
}

export interface RouteContextExport {
  route: { id: string; title: string; section: string; path: string };
  exportedAt: string;
  pinned: boolean;
  visits: number;
  note: string;
  goal: RouteGoal | null;
  checklist: { item: string; done: boolean }[];
  activity: ActivityItem[];
  nextAction: { label: string; href: string };
  related: string[];
}

export function buildRouteContextExport(
  entry: RouteTenEntry,
  state: RouteTenState,
  path: string,
  now: number,
): RouteContextExport {
  const done = new Set(state.checklists[entry.id] ?? []);
  return {
    route: { id: entry.id, title: entry.title, section: entry.section, path },
    exportedAt: new Date(now).toISOString(),
    pinned: isPinned(state, entry.id),
    visits: state.visits[entry.id] ?? 0,
    note: state.notes[entry.id] ?? "",
    goal: state.goals[entry.id] ?? null,
    checklist: checklistItems(entry).map((item) => ({ item, done: done.has(item) })),
    activity: state.activity.filter((a) => a.routeId === entry.id),
    nextAction: entry.nextAction,
    related: entry.related,
  };
}

export function routeContextToMarkdown(ctx: RouteContextExport): string {
  const lines = [
    `# ${ctx.route.title} (${ctx.route.section})`,
    "",
    `- Path: ${ctx.route.path}`,
    `- Exported: ${ctx.exportedAt}`,
    `- Pinned: ${ctx.pinned ? "yes" : "no"}`,
    `- Visits on this device: ${ctx.visits}`,
    `- Next step: ${ctx.nextAction.label} (${ctx.nextAction.href})`,
    "",
    "## Notes",
    ctx.note.trim() ? ctx.note : "_(none)_",
    "",
    "## Goal",
    ctx.goal
      ? `${ctx.goal.text}${ctx.goal.due ? ` (due ${ctx.goal.due})` : ""} — ${ctx.goal.checkins} check-in(s)`
      : "_(none)_",
    "",
    "## Checklist",
    ...ctx.checklist.map((c) => `- [${c.done ? "x" : " "}] ${c.item}`),
    "",
    "## Activity on this device",
    ...(ctx.activity.length
      ? ctx.activity.map((a) => `- ${new Date(a.at).toISOString()} — ${a.label}`)
      : ["_(none)_"]),
    "",
  ];
  return lines.join("\n");
}

export const ROUTE_TEN_CLEARED_EVENT = "knowly:route-ten-cleared";
/** Erase-everywhere: remove device-local route tools data and tell the mounted bar to reset in-memory state so it cannot re-save. */
export function clearRouteTenState(): void {
  try {
    window.localStorage.removeItem(ROUTE_TEN_STORAGE_KEY);
  } catch {
    /* verified by caller toast path */
  }
  try {
    window.dispatchEvent(new Event(ROUTE_TEN_CLEARED_EVENT));
  } catch {
    /* non-browser */
  }
}
