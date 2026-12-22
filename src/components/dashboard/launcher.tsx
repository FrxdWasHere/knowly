/**
 * Dashboard launcher (Bound Edition): a quiet icon grid. Each tile is a
 * small brand-tint square — the one place a solid block tint is allowed,
 * because it is a tile, not a fill behind text — with soft sheet
 * elevation instead of the old hard offset shadow. Tiles are real links
 * (or buttons for the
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
          "icon-tile relative size-12 border border-border text-ink shadow-sheet transition-paper group-hover:-translate-y-0.5 group-hover:shadow-lift group-active:translate-y-0 group-active:shadow-sheet sm:size-14",
          icon.tone,
        )}
      >
        <Icon className="size-5 sm:size-6" aria-hidden />
        {icon.id === "review" && dueCount != null && dueCount > 0 && (
          <span
            className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-foreground shadow-sheet"
            aria-label={`${dueCount} cards due`}
          >
            {dueCount > 99 ? "99+" : dueCount}
          </span>
        )}
      </span>
      <span className="mt-1.5 line-clamp-2 w-full text-center text-xs font-medium leading-tight text-muted-foreground transition-colors group-hover:text-foreground">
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
      className="grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-5"
    >
      {icons.map((icon) => {
        const sharedClass =
          "group press flex min-h-11 w-full flex-col items-center rounded-2xl px-1 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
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
              <Link to={icon.to} aria-label={`Open ${icon.label}`} className={sharedClass}>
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
  return <p className="eyebrow mb-4">{children}</p>;
}
