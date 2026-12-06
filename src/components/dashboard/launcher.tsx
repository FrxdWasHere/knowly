/**
 * Dashboard launcher: an iOS-style icon grid. Each tile is a rounded
 * square in a brand colour with a glyph, and the label underneath — tap
 * to launch the destination. Tiles are real links (or buttons for the
 * action items like Import), keyboard-focusable, and at least 44px tall.
 *
 * The grid itself is dumb: the dashboard hands it the icons to show
 * (the ranked most-used set, or the fixed empty-state set) and the
 * current SRS due count for the Daily Review badge.
 */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { LauncherIconDef } from "@/lib/dashboard-launcher";

function TileBody({ icon, dueCount }: { icon: LauncherIconDef; dueCount?: number }) {
  const Icon = icon.icon;
  return (
    <>
      <span
        className={cn(
          "relative grid size-14 place-items-center rounded-[24%] border-2 border-border text-ink shadow-[2px_2px_0_0_var(--shadow-ink)] transition-all group-hover:-translate-y-0.5 group-hover:shadow-[3px_3px_0_0_var(--shadow-ink)] group-active:translate-x-0 group-active:translate-y-0 group-active:shadow-none sm:size-16",
          icon.tone,
        )}
      >
        <Icon className="size-6 sm:size-7" aria-hidden />
        {icon.id === "review" && dueCount != null && dueCount > 0 && (
          <span
            className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full border border-border bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground"
            aria-label={`${dueCount} cards due`}
          >
            {dueCount > 99 ? "99+" : dueCount}
          </span>
        )}
      </span>
      <span className="mt-1.5 line-clamp-2 w-full text-center text-[11px] font-semibold leading-tight text-foreground sm:text-xs">
        {icon.label}
      </span>
    </>
  );
}

export function LauncherGrid({
  icons,
  dueCount,
}: {
  icons: LauncherIconDef[];
  /** Cards due now — shown as a badge on the Daily Review tile. */
  dueCount?: number;
}) {
  return (
    <div
      role="list"
      aria-label="Quick launch"
      className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-5"
    >
      {icons.map((icon) => {
        const sharedClass =
          "group flex min-h-[44px] w-full flex-col items-center rounded-xl px-1 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
        const body = <TileBody icon={icon} dueCount={dueCount} />;
        return (
          <div key={icon.id} role="listitem">
            {icon.onClick ? (
              <button
                type="button"
                onClick={icon.onClick}
                aria-label={`Open ${icon.label}`}
                className={sharedClass}
              >
                {body}
              </button>
            ) : (
              <Link
                to={icon.to}
                aria-label={`Open ${icon.label}`}
                className={sharedClass}
              >
                {body}
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The launcher section heading used on the empty dashboard. */
export function LauncherHeading({ children }: { children: ReactNode }) {
  return (
    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
      {children}
    </p>
  );
}
