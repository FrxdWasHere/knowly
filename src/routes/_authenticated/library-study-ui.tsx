/**
 * Shared Library / Deck / Study revamp primitives (Phase 2+3, 15 Dec 2026).
 *
 * Element sources, all reimplemented in Paper & Ink — no vendored code:
 * - HyperUI neobrutalism (MIT) — sticker cards/chips: thick ink borders,
 *   hard offset shadows, flat blocks. The `.sticker-card` / `.sticker-chip`
 *   / `.desk-grid` classes come from the shared foundations in styles.css.
 * - bazza/ui Data Table Filter (MIT) — faceted filter pattern only:
 *   subject/tag chips with live counts, one facet value at a time.
 * - 21st Circle Progress id 1737 (licence unverified, inspiration only) —
 *   SVG mastery ring, trivially reimplemented below.
 * - 21st Flashcard Deck id 48077 / Spaced Repetition id 38653 (licence
 *   unverified, inspiration only) — framed flashcard stage, CSS flip on
 *   reveal, keyboard grading. Flip is transform-only and becomes an
 *   instant swap under Potato Mode / reduced motion (global rules in
 *   styles.css kill the transition; FlipReveal also skips its two-frame
 *   cover when motion is calmed, so there is no cover flash).
 *
 * Everything here is presentation + pure filter maths. No data, routes,
 * grading or answer-shuffle logic lives in this file.
 */
import { useEffect, useState, type ReactNode } from "react";
import { LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";

import {
  clampPercent,
  ringGeometry,
  visibleFacets,
  type Facet,
  type LibraryView,
} from "./library-study-logic";

export type { Facet, LibraryView } from "./library-study-logic";

/* ------------------------------------------------------------------ */
/* Facet chips + view toggle                                           */
/* ------------------------------------------------------------------ */

export function FacetChips({
  label,
  facets,
  selected,
  onSelect,
  totalCount,
  allLabel = "All",
  prefix = "",
  showCounts = true,
}: {
  label: string;
  facets: readonly Facet[];
  selected: string | null;
  onSelect: (value: string | null) => void;
  totalCount: number;
  allLabel?: string;
  prefix?: string;
  showCounts?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (facets.length === 0) return null;
  const { shown, hiddenCount } = visibleFacets(facets, selected, expanded);

  const chip = (value: string | null, text: string, count: number) => {
    const active = selected === value;
    return (
      <button
        key={value ?? "__all"}
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(active ? null : value)}
        className="press inline-flex min-h-11 items-center rounded-full px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <span
          className={cn(
            "sticker-chip transition-paper",
            active
              ? "bg-primary text-primary-foreground"
              : "bg-surface text-foreground hover:bg-surface-2",
          )}
        >
          {text}
          {showCounts && (
            <span className="font-mono text-[10px] font-semibold tabular-nums opacity-70">
              {count}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1" role="group" aria-label={label}>
      <span className="eyebrow mr-1">{label}</span>
      {chip(null, allLabel, totalCount)}
      {shown.map((facet) => chip(facet.value, `${prefix}${facet.value}`, facet.count))}
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="press inline-flex min-h-11 items-center rounded-full px-2 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          +{hiddenCount} more
        </button>
      )}
      {expanded && facets.length > 12 && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="press inline-flex min-h-11 items-center rounded-full px-2 text-xs font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          Show fewer
        </button>
      )}
    </div>
  );
}

export function ViewToggle({
  view,
  onChange,
  label,
}: {
  view: LibraryView;
  onChange: (view: LibraryView) => void;
  label: string;
}) {
  const option = (value: LibraryView, text: string, Icon: typeof LayoutGrid) => (
    <button
      type="button"
      aria-pressed={view === value}
      aria-label={`${text} view`}
      onClick={() => onChange(value)}
      className={cn(
        "press inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        view === value
          ? "bg-primary text-primary-foreground shadow-sheet"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {text}
    </button>
  );
  return (
    <div
      className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-border bg-surface-2/60 p-1"
      role="group"
      aria-label={label}
    >
      {option("grid", "Grid", LayoutGrid)}
      {option("list", "List", List)}
    </div>
  );
}

/** Removable chip announcing an active search term. */
export function SearchChip({ query, onClear }: { query: string; onClear: () => void }) {
  if (!query.trim()) return null;
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={`Clear search “${query}”`}
      className="press inline-flex min-h-11 items-center rounded-full px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <span className="sticker-chip bg-accent text-accent-foreground">
        Search: {query}
        <span aria-hidden className="font-mono text-[10px]">
          ✕
        </span>
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Fancy empty state                                                   */
/* ------------------------------------------------------------------ */

export function FancyEmpty({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "desk-grid relative overflow-hidden rounded-[calc(var(--radius)+10px)] border-[1.5px] border-dashed border-border bg-surface px-6 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden
        className="absolute -left-4 top-8 size-14 rotate-[-8deg] rounded-2xl border-[1.5px] border-border bg-primary/10"
      />
      <span
        aria-hidden
        className="absolute -right-5 bottom-10 size-16 rotate-[10deg] rounded-2xl border-[1.5px] border-border bg-accent/10"
      />
      <span
        aria-hidden
        className="sticker-chip absolute right-6 top-5 rotate-[4deg] bg-surface text-muted-foreground"
      >
        blank page
      </span>
      <div className="relative flex flex-col items-center gap-3">
        <span className="icon-tile size-14 rotate-[-3deg] border-[1.5px] border-foreground bg-surface text-primary shadow-[3px_3px_0_var(--shadow-ink)]">
          {icon}
        </span>
        <p className="font-display text-xl font-semibold tracking-tight text-foreground">{title}</p>
        {children && <p className="max-w-md text-sm leading-6 text-muted-foreground">{children}</p>}
        {action}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ScaleX progress bar + mastery ring                                  */
/* ------------------------------------------------------------------ */

export function ScaleProgress({
  value,
  label,
  className,
  barClassName = "bg-primary",
  barStyle,
  minFillPercent = 0,
}: {
  /** 0–100. The accessible value; never inflated for looks. */
  value: number;
  /** Visual-only minimum fill for small nonzero values. */
  minFillPercent?: number;
  label: string;
  className?: string;
  barClassName?: string;
  barStyle?: React.CSSProperties;
}) {
  const pct = clampPercent(value);
  return (
    <div
      className={cn(
        "h-2.5 overflow-hidden rounded-full border border-border bg-surface-2 p-[2px]",
        className,
      )}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div
        className={cn("h-full w-full origin-left rounded-full transition-paper", barClassName)}
        style={{
          ...barStyle,
          transform: `scaleX(${Math.max(pct, pct > 0 ? minFillPercent : 0) / 100})`,
        }}
      />
    </div>
  );
}

export function MasteryRing({
  value,
  label,
  sublabel,
  size = 112,
  stroke = 9,
  color = "var(--primary)",
  className,
}: {
  /** 0–100 */
  value: number;
  label: string;
  sublabel?: string;
  size?: number;
  stroke?: number;
  color?: string;
  className?: string;
}) {
  const { pct, r, circumference, offset } = ringGeometry(value, size, stroke);
  const centre = size / 2;
  return (
    <div
      className={cn("relative grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${Math.round(pct)}%`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={centre}
          cy={centre}
          r={r + stroke / 2 + 3}
          fill="none"
          strokeWidth={1}
          strokeDasharray="2 5"
          className="stroke-border"
        />
        <circle
          cx={centre}
          cy={centre}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-surface-hover"
        />
        <circle
          cx={centre}
          cy={centre}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          stroke={color}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset var(--motion-emphasized) var(--ease-out-paper)" }}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-center">
        <span>
          <span className="font-display block text-2xl font-bold leading-none tabular-nums tracking-tight">
            {Math.round(pct)}%
          </span>
          <span className="mt-1 block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {sublabel ?? label}
          </span>
        </span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Flashcard stage frame + flip reveal                                 */
/* ------------------------------------------------------------------ */

export function StageFrame({
  children,
  tapeLabel,
  className,
}: {
  children: ReactNode;
  tapeLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "desk-grid relative rounded-[1.5rem] border-[1.5px] border-border bg-surface-2/50 p-2 shadow-sheet sm:p-3",
        className,
      )}
    >
      {tapeLabel && (
        <span
          aria-hidden
          className="sticker-chip absolute -top-3 left-6 z-10 max-w-[70%] rotate-[-2deg] truncate bg-surface text-foreground"
        >
          {tapeLabel}
        </span>
      )}
      <span
        aria-hidden
        className="absolute -right-2 top-10 z-10 size-8 rotate-[12deg] rounded-lg border-[1.5px] border-border bg-accent/15"
      />
      {children}
    </div>
  );
}

function motionIsCalm(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  if (root.classList.contains("potato-mode") || root.classList.contains("reduce-motion")) {
    return true;
  }
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Reveal panel that flips in on the Y axis (`.flash-*` foundations).
 * The cover face is decorative and aria-hidden; the answer face is in
 * normal flow so the stage height is always the answer's real height —
 * long answers and grade buttons never clip. Under Potato Mode /
 * reduced motion the flip state is set on mount, so the swap is instant
 * with no cover flash; the global CSS rules also kill the transition.
 */
export function FlipReveal({
  children,
  coverLabel = "Answer",
  className,
}: {
  children: ReactNode;
  coverLabel?: string;
  className?: string;
}) {
  const [flipped, setFlipped] = useState(false);

  useEffect(() => {
    if (motionIsCalm()) {
      setFlipped(true);
      return;
    }
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setFlipped(true));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      if (inner) window.cancelAnimationFrame(inner);
    };
  }, []);

  return (
    <div className={cn("flash-stage", className)}>
      <div className="flash-inner relative" data-flipped={flipped}>
        <div
          aria-hidden
          className="flash-face pointer-events-none absolute inset-0 grid place-items-center rounded-2xl border-[1.5px] border-dashed border-border bg-surface-2"
        >
          <span className="sticker-chip rotate-[-2deg] bg-surface text-muted-foreground">
            {coverLabel}
          </span>
        </div>
        <div
          className="flash-face flash-face--back"
          style={{ pointerEvents: flipped ? "auto" : "none" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Small keyboard hint, sticker-styled. Decorative — the button label speaks. */
export function KeyHint({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      aria-hidden
      className={cn(
        "hidden rounded-md border border-current/30 bg-surface/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums opacity-70 sm:inline",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
