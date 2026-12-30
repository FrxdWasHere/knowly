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

/** Persist; returns false when storage is full/blocked so callers never confirm a save that did not happen. The panel keeps working in memory either way. */
export function saveRouteTenState(state: RouteTenState): boolean {
  try {
    window.localStorage.setItem(ROUTE_TEN_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * One shared state owner for every mounted bar (public + app) and,
 * via storage events plus a re-read before each write, for other
 * tabs. A bar can therefore never write a stale snapshot over a
 * newer note, and an erase in another tab cannot be undone by a
 * pre-erase snapshot writing itself back.
 */
let sharedState: RouteTenState | null = null;
/** Raw JSON storage is known to hold; undefined = not read yet. */
let sharedRaw: string | null | undefined = undefined;
const sharedListeners = new Set<() => void>();

function notifyShared(): void {
  for (const listener of [...sharedListeners]) listener();
}

function ensureSharedState(): RouteTenState {
  if (sharedState === null) {
    try {
      sharedRaw = window.localStorage.getItem(ROUTE_TEN_STORAGE_KEY);
    } catch {
      sharedRaw = undefined;
    }
    sharedState = parseRouteTenState(sharedRaw ?? null);
  }
  return sharedState;
}

export function getSharedRouteTenState(): RouteTenState {
  return ensureSharedState();
}

function onStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== ROUTE_TEN_STORAGE_KEY) return;
  ensureSharedState();
  const raw = event.key === null ? null : event.newValue;
  if (raw === sharedRaw) return;
  const erased = raw === null && sharedRaw !== null;
  sharedRaw = raw;
  sharedState = parseRouteTenState(raw);
  notifyShared();
  // Let mounted bars drop note/goal drafts of erased data too.
  if (erased) window.dispatchEvent(new Event(ROUTE_TEN_CLEARED_EVENT));
}

export function subscribeRouteTenState(listener: () => void): () => void {
  ensureSharedState();
  sharedListeners.add(listener);
  // addEventListener dedupes the same handler, so both mounted bars
  // share one storage listener; it must survive until the last
  // subscriber leaves, or one bar unmounting silently detaches
  // cross-tab sync for the other.
  window.addEventListener("storage", onStorageEvent);
  let subscribed = true;
  return () => {
    if (!subscribed) return;
    subscribed = false;
    sharedListeners.delete(listener);
    if (sharedListeners.size === 0) {
      window.removeEventListener("storage", onStorageEvent);
    }
  };
}

export interface RouteTenUpdateResult {
  state: RouteTenState;
  changed: boolean;
  /** False when the write failed and the change lives in memory only. */
  persisted: boolean;
}

export function updateRouteTenState(
  fn: (prev: RouteTenState) => RouteTenState,
): RouteTenUpdateResult {
  ensureSharedState();
  // Re-read before writing: if another tab wrote or erased since we
  // last looked, apply the change on top of that truth instead of
  // resurrecting our stale snapshot over it.
  let synced = false;
  try {
    const raw = window.localStorage.getItem(ROUTE_TEN_STORAGE_KEY);
    if (sharedRaw !== undefined && raw !== sharedRaw) {
      sharedRaw = raw;
      sharedState = parseRouteTenState(raw);
      synced = true;
    }
  } catch {
    // Storage blocked: keep working from memory.
  }
  const prev = sharedState as RouteTenState;
  const next = fn(prev);
  if (next === prev) {
    if (synced) notifyShared();
    return { state: prev, changed: false, persisted: true };
  }
  sharedState = next;
  const persisted = saveRouteTenState(next);
  if (persisted) sharedRaw = JSON.stringify(next);
  notifyShared();
  return { state: next, changed: true, persisted };
}

/**
 * Resource-selection search params that are safe to keep in copied /
 * saved addresses (room, print type/id, deck selectors…). Everything
 * else — auth tokens, codes, invite/returnTo, free-text queries —
 * is dropped, as is the hash.
 */
const SAFE_ADDRESS_PARAMS = new Set([
  "room",
  "rooms",
  "type",
  "id",
  "deckId",
  "deck",
  "paper",
  "print",
  "assessment",
  "page",
  "rival",
  "activityId",
  "stageId",
  "part",
  "mode",
  "subjects",
  "bookmarkedOnly",
  "count",
  "seed",
]);

export function safeRouteAddress(href: string): string {
  const url = new URL(href, "http://knowly.invalid");
  const params = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (
      SAFE_ADDRESS_PARAMS.has(key) &&
      value.length <= 200 &&
      ![...value].some((ch) => ch.charCodeAt(0) < 32)
    ) {
      params.append(key, value);
    }
  });
  const query = params.toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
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
/**
 * Erase-everywhere: remove device-local route tools data, verify the
 * key is actually gone, and tell mounted bars to reset in-memory
 * state (and drafts) so nothing can re-save. Removal failures
 * propagate so the erase caller reports failure instead of success.
 */
export function clearRouteTenState(): void {
  window.localStorage.removeItem(ROUTE_TEN_STORAGE_KEY);
  if (window.localStorage.getItem(ROUTE_TEN_STORAGE_KEY) !== null) {
    throw new Error("Route tools data could not be removed from this device.");
  }
  sharedState = emptyRouteTenState();
  sharedRaw = null;
  notifyShared();
  window.dispatchEvent(new Event(ROUTE_TEN_CLEARED_EVENT));
}
