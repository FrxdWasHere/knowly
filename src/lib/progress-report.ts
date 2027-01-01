/**
 * Honest progress arithmetic for the Report / Statistics / Achievements /
 * Weak Spots surfaces.
 *
 * History records store one answered/correct pair per SESSION plus the list
 * of deck titles that session touched — there is no per-deck breakdown.
 * Crediting a multi-deck session's full totals to every deck (the old
 * report behaviour) fabricates per-deck accuracy and double-counts
 * questions, so only single-deck sessions are attributed to a deck here;
 * multi-deck sessions are reported separately as unattributed.
 *
 * Everything is defensive about corrupt/legacy numbers: non-finite or
 * negative counts read as 0, correct is clamped to answered, and a rate
 * with no denominator is `null` (render "—"), never 0% or NaN%.
 */
import { dayKey } from "./answers";
import type { SessionSummary } from "./types";

/** Longest report window we will chart day-by-day (one leap year). */
export const MAX_REPORT_DAYS = 366;

export function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** Percentage 0–100, or null when there is nothing to take a rate of. */
export function accuracyPercent(correct: unknown, total: unknown): number | null {
  const denominator = safeCount(total);
  if (denominator === 0) return null;
  const numerator = Math.min(safeCount(correct), denominator);
  return Math.round((numerator / denominator) * 100);
}

export interface ReportRange {
  valid: boolean;
  error: string | null;
  fromTs: number;
  toTs: number;
  /** Calendar days in the window, inclusive. 0 when invalid. */
  days: number;
}

function parseIsoDay(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(y, m - 1, d);
  // Reject rollovers like 2026-02-31 silently becoming 2026-03-03.
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return { y, m, d };
}

/**
 * Validates a report date window. Calendar arithmetic (not fixed
 * 86_400_000 ms steps) so DST transitions neither skip nor repeat a day.
 */
export function parseReportRange(from: string, to: string): ReportRange {
  const invalid = (error: string): ReportRange => ({
    valid: false,
    error,
    fromTs: Number.NaN,
    toTs: Number.NaN,
    days: 0,
  });
  const start = parseIsoDay(from);
  const end = parseIsoDay(to);
  if (!start || !end) return invalid("Pick both a start and an end date.");
  const fromDate = new Date(start.y, start.m - 1, start.d);
  const toDate = new Date(end.y, end.m - 1, end.d, 23, 59, 59, 999);
  if (fromDate.getTime() > toDate.getTime()) {
    return invalid("The start date is after the end date — swap them to see a report.");
  }
  // Count calendar days via UTC noon anchors, immune to DST day lengths.
  const days =
    Math.round(
      (Date.UTC(end.y, end.m - 1, end.d) - Date.UTC(start.y, start.m - 1, start.d)) / 86_400_000,
    ) + 1;
  if (days > MAX_REPORT_DAYS) {
    return invalid(`That range is ${days} days — reports cover at most ${MAX_REPORT_DAYS} days.`);
  }
  return { valid: true, error: null, fromTs: fromDate.getTime(), toTs: toDate.getTime(), days };
}

/** Every local calendar day key in [from, to], inclusive, DST-safe. */
export function calendarDayKeys(from: string, to: string): string[] {
  const start = parseIsoDay(from);
  const range = parseReportRange(from, to);
  if (!start || !range.valid) return [];
  return Array.from({ length: range.days }, (_, i) =>
    dayKey(new Date(start.y, start.m - 1, start.d + i)),
  );
}

/**
 * The last `count` local calendar day keys ending today (oldest first).
 * Stepping by calendar date — not by fixed 24h — keeps exactly one cell
 * per day across DST changes, where `now - i * DAY_MS` duplicates a day in
 * autumn and skips one in spring.
 */
export function recentDayKeys(count: number, now: Date = new Date()): string[] {
  const n = safeCount(count);
  return Array.from({ length: n }, (_, i) =>
    dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i))),
  );
}

export interface DeckReportRow {
  title: string;
  sessions: number;
  answered: number;
  correct: number;
  accuracy: number | null;
}

export interface ReportSummary {
  sessions: number;
  answered: number;
  correct: number;
  accuracy: number | null;
  xp: number;
  minutes: number;
  studyDays: number;
  /** Single-deck sessions only — the only ones history can attribute. */
  perDeck: DeckReportRow[];
  /** Multi-deck (or untitled) sessions whose answers can't be split by deck. */
  unattributed: { sessions: number; answered: number };
  /** One entry per calendar day in range, zero-filled. */
  daily: { key: string; answered: number }[];
}

export function summarizeReport(
  history: SessionSummary[],
  from: string,
  to: string,
): ReportSummary {
  const range = parseReportRange(from, to);
  const dailyKeys = calendarDayKeys(from, to);
  const daily = dailyKeys.map((key) => ({ key, answered: 0 }));
  const dailyByKey = new Map(daily.map((d) => [d.key, d]));
  const empty: ReportSummary = {
    sessions: 0,
    answered: 0,
    correct: 0,
    accuracy: null,
    xp: 0,
    minutes: 0,
    studyDays: 0,
    perDeck: [],
    unattributed: { sessions: 0, answered: 0 },
    daily,
  };
  if (!range.valid) return empty;

  const sessions = (Array.isArray(history) ? history : []).filter(
    (s) =>
      s &&
      typeof s.date === "number" &&
      Number.isFinite(s.date) &&
      s.date >= range.fromTs &&
      s.date <= range.toTs,
  );

  const deckMap = new Map<string, DeckReportRow>();
  let answered = 0;
  let correct = 0;
  let xp = 0;
  let timeMs = 0;
  const unattributed = { sessions: 0, answered: 0 };

  for (const s of sessions) {
    const sAnswered = safeCount(s.answered);
    const sCorrect = Math.min(safeCount(s.correct), sAnswered);
    answered += sAnswered;
    correct += sCorrect;
    xp += safeCount(s.xpEarned);
    timeMs += safeCount(s.durationMs);
    const day = dailyByKey.get(dayKey(s.date));
    if (day) day.answered += sAnswered;

    const titles = Array.isArray(s.deckTitles)
      ? [...new Set(s.deckTitles.filter((t) => typeof t === "string" && t.trim()))]
      : [];
    if (titles.length === 1) {
      const row = deckMap.get(titles[0]) ?? {
        title: titles[0],
        sessions: 0,
        answered: 0,
        correct: 0,
        accuracy: null,
      };
      row.sessions += 1;
      row.answered += sAnswered;
      row.correct += sCorrect;
      deckMap.set(titles[0], row);
    } else {
      // Zero or several decks: history cannot say which deck each answer
      // belonged to, so none of it is credited to any single deck.
      unattributed.sessions += 1;
      unattributed.answered += sAnswered;
    }
  }

  const perDeck = [...deckMap.values()]
    .map((row) => ({ ...row, accuracy: accuracyPercent(row.correct, row.answered) }))
    .sort((a, b) => b.answered - a.answered || a.title.localeCompare(b.title));

  return {
    sessions: sessions.length,
    answered,
    correct,
    accuracy: accuracyPercent(correct, answered),
    xp,
    minutes: Math.round(timeMs / 60_000),
    studyDays: daily.filter((d) => d.answered > 0).length,
    perDeck,
    unattributed,
    daily,
  };
}

export interface ConceptMasteryRow {
  name: string;
  correct: number;
  total: number;
  pct: number;
}

/** Concept stats with no-data and over-100% rows repaired, weakest first. */
export function conceptMastery(
  stats: Record<string, { correct: number; total: number }> | null | undefined,
): ConceptMasteryRow[] {
  if (!stats || typeof stats !== "object") return [];
  return Object.entries(stats)
    .flatMap(([name, s]) => {
      const total = safeCount(s?.total);
      if (!name || total === 0) return [];
      const correct = Math.min(safeCount(s?.correct), total);
      return [{ name, correct, total, pct: Math.round((correct / total) * 100) }];
    })
    .sort((a, b) => a.pct - b.pct || b.total - a.total || a.name.localeCompare(b.name));
}

export interface AchievementProgress {
  unlockedCount: number;
  lockedCount: number;
  total: number;
  percent: number;
  unlockedIds: Set<string>;
}

/**
 * Counts only known, de-duplicated achievement ids, so legacy/duplicate/
 * unknown entries in stored progress can never push completion past 100%
 * or the locked count below zero.
 */
export function achievementProgress(
  unlocked: readonly string[] | null | undefined,
  allIds: readonly string[],
): AchievementProgress {
  const known = new Set(allIds);
  const unlockedIds = new Set(
    (Array.isArray(unlocked) ? unlocked : []).filter((id) => known.has(id)),
  );
  const total = known.size;
  const unlockedCount = unlockedIds.size;
  return {
    unlockedCount,
    lockedCount: total - unlockedCount,
    total,
    percent: total ? Math.min(100, Math.round((unlockedCount / total) * 100)) : 0,
    unlockedIds,
  };
}
