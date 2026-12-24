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
          "relative grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary",
        )}
      >
        <Icon className="size-4" aria-hidden />
        {icon.id === "review" && dueCount != null && dueCount > 0 && (
          <span
            className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-foreground shadow-sheet"
            aria-label={`${dueCount} cards due`}
          >
            {dueCount > 99 ? "99+" : dueCount}
          </span>
        )}
      </span>
      <span className="min-w-0 truncate text-sm font-medium text-foreground">{icon.label}</span>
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
    <div role="list" aria-label="Quick launch" className="launcher-grid grid grid-cols-2 gap-1">
      {icons.map((icon) => {
        const sharedClass =
          "group flex min-h-11 w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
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
