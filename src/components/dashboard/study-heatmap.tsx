import { cn } from "@/lib/utils";

/**
 * Study heatmap — a GitHub-style activity calendar reimplemented as
 * one static SVG (react-activity-calendar, MIT, is the inspiration
 * only; no code or dependency taken).
 *
 * Data is the real per-day answer count the store already keeps
 * (`Progress.studyDays`, local `YYYY-MM-DD` → questions answered that
 * day). Nothing is interpolated or backfilled: a day with no entry is
 * an empty cell, a future day is a blank slot, and the aria summary
 * counts only what is actually shown.
 *
 * Colour is a coral-ink density ramp built from the existing tokens —
 * `var(--primary)` at rising fill opacity over a `var(--surface-hover)`
 * empty cell — so light, dark, colourblind and contrast-high themes
 * all re-tint it through the same variables as the rest of the app,
 * with no colour-mix/oklch additions (Chromium 109 paints it as-is).
 * There is no animation at all, which makes it Potato-perfect by
 * construction rather than by override.
 */

export interface HeatmapDay {
  /** Local day key, `YYYY-MM-DD`. */
  key: string;
  /** Questions answered that day (0 when the store has no entry). */
  count: number;
  /** Density bucket 0–4 (see heatmapLevel). */
  level: 0 | 1 | 2 | 3 | 4;
  /** After today: rendered as a blank slot, never counted. */
  future: boolean;
  /** Today itself, outlined so the eye lands on it. */
  today: boolean;
}

/**
 * Density buckets, anchored to the default daily goal of 20: a light
 * day, a solid day, a goal day, and a big day. Fixed thresholds (not
 * scaled to the user's max) so the same colour always means the same
 * amount of study, week over week.
 */
export function heatmapLevel(count: number): HeatmapDay["level"] {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count < 5) return 1;
  if (count < 10) return 2;
  if (count < 20) return 3;
  return 4;
}

function dayKeyOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Build the week columns ending with the current week (Monday-first,
 * matching the timetable). Pure and clock-injectable so bucketing,
 * week alignment and future-day handling are unit-testable.
 */
export function buildStudyHeatmap(
  dayCounts: Readonly<Record<string, number>>,
  weeks = 16,
  today: Date = new Date(),
): HeatmapDay[][] {
  const columnCount = Math.max(1, Math.floor(weeks));
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Monday of the current week: getDay() is Sunday-first, so shift.
  const mondayOffset = (end.getDay() + 6) % 7;
  const start = new Date(end);
  start.setDate(end.getDate() - mondayOffset - (columnCount - 1) * 7);

  const columns: HeatmapDay[][] = [];
  for (let week = 0; week < columnCount; week += 1) {
    const column: HeatmapDay[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + week * 7 + weekday);
      const key = dayKeyOf(date);
      const future = date.getTime() > end.getTime();
      const raw = dayCounts[key];
      const count = future || !Number.isFinite(raw) || raw < 0 ? 0 : Math.floor(raw);
      column.push({
        key,
        count,
        level: heatmapLevel(count),
        future,
        today: date.getTime() === end.getTime(),
      });
    }
    columns.push(column);
  }
  return columns;
}

/** Honest totals over exactly the days shown (future slots excluded). */
export function summarizeStudyHeatmap(columns: readonly (readonly HeatmapDay[])[]): {
  activeDays: number;
  totalAnswered: number;
  shownDays: number;
} {
  let activeDays = 0;
  let totalAnswered = 0;
  let shownDays = 0;
  for (const column of columns) {
    for (const day of column) {
      if (day.future) continue;
      shownDays += 1;
      totalAnswered += day.count;
      if (day.count > 0) activeDays += 1;
    }
  }
  return { activeDays, totalAnswered, shownDays };
}

const CELL = 10;
const GAP = 3;
const STEP = CELL + GAP;
const LABEL_LEFT = 26;
const LABEL_TOP = 14;

/** Coral density ramp: token colour, opacity does the stepping. */
const LEVEL_FILL: Record<HeatmapDay["level"], { fill: string; opacity: number }> = {
  0: { fill: "var(--surface-hover)", opacity: 0.55 },
  1: { fill: "var(--primary)", opacity: 0.28 },
  2: { fill: "var(--primary)", opacity: 0.5 },
  3: { fill: "var(--primary)", opacity: 0.75 },
  4: { fill: "var(--primary)", opacity: 1 },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_LABELS: Record<number, string> = { 0: "Mon", 2: "Wed", 4: "Fri" };

function prettyDay(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

export function StudyHeatmap({
  dayCounts,
  weeks = 16,
  today,
  className,
}: {
  /** Local `YYYY-MM-DD` → questions answered (Progress.studyDays). */
  dayCounts: Readonly<Record<string, number>>;
  weeks?: number;
  /** Injectable clock for tests/storybook; defaults to now. */
  today?: Date;
  className?: string;
}) {
  const columns = buildStudyHeatmap(dayCounts, weeks, today);
  const { activeDays, totalAnswered } = summarizeStudyHeatmap(columns);
  // +2 so today's outline stroke on the final column is not clipped by
  // the viewBox edge (the stray bracket artifact in visual QA).
  const width = LABEL_LEFT + columns.length * STEP - GAP + 2;
  const height = LABEL_TOP + 7 * STEP - GAP;
  const summary =
    activeDays === 0
      ? `Study activity for the last ${columns.length} weeks: no questions answered yet.`
      : `Study activity for the last ${columns.length} weeks: ${totalAnswered} questions answered across ${activeDays} active ${activeDays === 1 ? "day" : "days"}.`;

  // Month label over the first column whose Monday starts a new month.
  const monthLabels: { x: number; label: string }[] = [];
  let lastMonth = -1;
  columns.forEach((column, index) => {
    const month = Number(column[0]?.key.slice(5, 7)) - 1;
    if (month !== lastMonth) {
      monthLabels.push({ x: LABEL_LEFT + index * STEP, label: MONTHS[month] ?? "" });
      lastMonth = month;
    }
  });

  return (
    <figure className={cn("min-w-0", className)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
        role="img"
        aria-label={summary}
      >
        {monthLabels.map((label) => (
          <text
            key={`${label.label}-${label.x}`}
            x={Math.min(label.x, width - 20)}
            y={9}
            fontSize="8"
            fill="var(--muted-foreground)"
            style={{ fontFamily: "var(--font-mono-family)" }}
          >
            {label.label}
          </text>
        ))}
        {Object.entries(WEEKDAY_LABELS).map(([row, label]) => (
          <text
            key={label}
            x={0}
            y={LABEL_TOP + Number(row) * STEP + CELL - 2}
            fontSize="8"
            fill="var(--muted-foreground)"
            style={{ fontFamily: "var(--font-mono-family)" }}
          >
            {label}
          </text>
        ))}
        {columns.map((column, weekIndex) =>
          column.map((day, weekday) =>
            day.future ? null : (
              <rect
                key={day.key}
                x={LABEL_LEFT + weekIndex * STEP}
                y={LABEL_TOP + weekday * STEP}
                width={CELL}
                height={CELL}
                rx={2.5}
                fill={LEVEL_FILL[day.level].fill}
                fillOpacity={LEVEL_FILL[day.level].opacity}
                stroke={day.today ? "var(--foreground)" : undefined}
                strokeWidth={day.today ? 1.4 : undefined}
              >
                <title>{`${prettyDay(day.key)}: ${
                  day.count === 0
                    ? "no questions answered"
                    : `${day.count} question${day.count === 1 ? "" : "s"} answered`
                }`}</title>
              </rect>
            ),
          ),
        )}
      </svg>
      <figcaption className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          {activeDays === 0
            ? "No study days in this window yet"
            : `${totalAnswered.toLocaleString()} answered · ${activeDays} active ${activeDays === 1 ? "day" : "days"}`}
        </span>
        <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          Less
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span
              key={level}
              aria-hidden="true"
              className="inline-block size-2.5 rounded-[3px]"
              style={{
                background: LEVEL_FILL[level].fill,
                opacity: LEVEL_FILL[level].opacity,
              }}
            />
          ))}
          More
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * Last seven days ending today, oldest first — the streak widget's
 * week bars (Phase 3 streak-tracker pattern, reimplemented). Counts
 * are the real per-day answers; nothing is interpolated, and bar
 * height scales against the busiest of the seven (floor of 1 so an
 * all-zero week renders flat rest bars, never NaN heights).
 */
export function lastSevenDays(
  dayCounts: Readonly<Record<string, number>>,
  today: Date = new Date(),
): { key: string; count: number; today: boolean; heightPct: number }[] {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(end);
    date.setDate(end.getDate() - (6 - index));
    const key = dayKeyOf(date);
    const raw = dayCounts[key];
    const count = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
    return { key, count, today: index === 6 };
  });
  const max = Math.max(1, ...days.map((day) => day.count));
  return days.map((day) => ({ ...day, heightPct: Math.round((day.count / max) * 100) }));
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function StudyWeekBars({
  dayCounts,
  today,
  className,
}: {
  dayCounts: Readonly<Record<string, number>>;
  today?: Date;
  className?: string;
}) {
  const days = lastSevenDays(dayCounts, today);
  const total = days.reduce((sum, day) => sum + day.count, 0);
  return (
    <figure className={cn("min-w-0", className)}>
      <div
        className="week-bars"
        role="img"
        aria-label={`Questions answered in the last 7 days: ${total} total. ${days
          .map((day) => `${prettyDay(day.key)} ${day.count}`)
          .join(", ")}.`}
      >
        {days.map((day) => (
          <span
            key={day.key}
            aria-hidden="true"
            className="week-bar"
            data-studied={day.count > 0}
            data-today={day.today}
            style={{ height: `${Math.max(8, day.heightPct)}%` }}
            title={`${prettyDay(day.key)}: ${day.count} answered`}
          />
        ))}
      </div>
      <figcaption className="mt-1.5 flex gap-1.5" aria-hidden="true">
        {days.map((day) => {
          const [year, month, date] = day.key.split("-").map(Number);
          const weekday = WEEKDAY_SHORT[new Date(year ?? 0, (month ?? 1) - 1, date ?? 1).getDay()];
          return (
            <span
              key={day.key}
              className={cn(
                "flex-1 text-center font-mono text-[10px] uppercase tracking-wide",
                day.today ? "font-bold text-primary" : "text-muted-foreground",
              )}
            >
              {weekday?.slice(0, 2)}
            </span>
          );
        })}
      </figcaption>
    </figure>
  );
}
