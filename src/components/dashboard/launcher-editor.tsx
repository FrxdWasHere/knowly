/**
 * Launcher editor: the "Customise" mode of the dashboard launcher panel.
 *
 * The user picks exactly which apps appear in the launcher and in what
 * order — that selection is the whole launcher (usage ranking does not
 * fill it in or reorder it). Everything here is a plain button, so it
 * works with mouse, touch and keyboard alike; reordering is up/down
 * buttons rather than a drag, which keeps the editor usable on touch
 * screens and with a keyboard. The parent owns the draft list and
 * persists it; this component only renders it and reports edits.
 *
 * - Selected apps: one row each, with up/down buttons to reorder and a
 *   remove button. The last remaining app cannot be removed — an empty
 *   selection means "no customisation", so removing it would silently
 *   switch the launcher back to the ranked set; "Reset to most-used"
 *   below is the explicit way to do that.
 * - Add apps: every candidate not already selected, as add buttons.
 *   Adding is disabled at the 10-app cap — remove one first.
 */
import { ArrowDown, ArrowUp, Check, Plus, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { LAUNCHER_MAX_ICONS, type LauncherIconDef } from "@/lib/dashboard-launcher";

export function LauncherEditor({
  selected,
  available,
  onMove,
  onRemove,
  onAdd,
  onDone,
  onReset,
  onCancel,
}: {
  /** The draft selection, in order. */
  selected: LauncherIconDef[];
  /** Candidates not in the draft, in default order. */
  available: LauncherIconDef[];
  onMove: (id: string, direction: -1 | 1) => void;
  onRemove: (id: string) => void;
  onAdd: (id: string) => void;
  /** Saves the draft as the launcher. */
  onDone: () => void;
  /** Clears the custom selection (back to the most-used ranking). */
  onReset: () => void;
  /** Discards the draft without saving. */
  onCancel: () => void;
}) {
  const atCap = selected.length >= LAUNCHER_MAX_ICONS;
  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-muted-foreground">
        Choose which apps appear here, and in what order. Your selection replaces the most-used
        ranking until you reset it.
      </p>

      <ul className="space-y-2" aria-label="Selected launcher apps">
        {selected.map((icon, index) => {
          const Icon = icon.icon;
          const isOnly = selected.length === 1;
          return (
            <li
              key={icon.id}
              className="panel-quiet flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2"
            >
              <span
                className={cn(
                  "icon-tile size-9 shrink-0 border border-border text-ink shadow-sheet",
                  icon.tone,
                )}
              >
                <Icon className="size-4" aria-hidden />
              </span>
              {/* min-w-28 keeps the label readable: below that the
                  controls wrap to a second row instead of crushing it. */}
              <span className="min-w-28 flex-1 truncate text-sm font-semibold">{icon.label}</span>
              <span className="ml-auto flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  aria-label={`Move ${icon.label} earlier`}
                  title="Move earlier"
                  disabled={index === 0}
                  onClick={() => onMove(icon.id, -1)}
                  className="grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <ArrowUp className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${icon.label} later`}
                  title="Move later"
                  disabled={index === selected.length - 1}
                  onClick={() => onMove(icon.id, 1)}
                  className="grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <ArrowDown className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${icon.label} from launcher`}
                  title={
                    isOnly
                      ? "Keep at least one app — use “Reset to most-used” to go back to the ranked launcher"
                      : `Remove ${icon.label}`
                  }
                  disabled={isOnly}
                  onClick={() => onRemove(icon.id)}
                  className="grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <X className="size-4" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>

      <div>
        <p className="eyebrow mb-3">
          Add apps{" "}
          {atCap
            ? `· ${LAUNCHER_MAX_ICONS} of ${LAUNCHER_MAX_ICONS} — remove one to add another`
            : `· ${selected.length} of ${LAUNCHER_MAX_ICONS}`}
        </p>
        {available.length === 0 ? (
          <p className="text-xs text-muted-foreground">Every app is already in your launcher.</p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Apps you can add">
            {available.map((icon) => {
              const Icon = icon.icon;
              return (
                <li key={icon.id} className="max-w-full">
                  <button
                    type="button"
                    onClick={() => onAdd(icon.id)}
                    disabled={atCap}
                    aria-label={`Add ${icon.label} to launcher`}
                    title={atCap ? "Launcher is full — remove an app first" : `Add ${icon.label}`}
                    className="press flex min-h-11 max-w-full items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium shadow-sheet transition-colors hover:border-primary/40 hover:bg-surface-2 disabled:opacity-40 disabled:shadow-none disabled:hover:border-border disabled:hover:bg-surface"
                  >
                    <span
                      className={cn(
                        "icon-tile size-6 shrink-0 border border-border text-ink",
                        icon.tone,
                      )}
                    >
                      <Icon className="size-3" aria-hidden />
                    </span>
                    <span className="min-w-0 truncate">{icon.label}</span>
                    <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <button
          type="button"
          onClick={onDone}
          className="press inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sheet transition-colors hover:bg-primary-hover"
        >
          <Check className="size-4 shrink-0" aria-hidden /> <span className="min-w-0">Done</span>
        </button>
        <button
          type="button"
          onClick={onReset}
          className="press inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2 text-left text-sm font-semibold shadow-sheet transition-colors hover:bg-surface-2"
        >
          <RotateCcw className="size-4 shrink-0" aria-hidden />{" "}
          <span className="min-w-0">Reset to most-used</span>
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="press inline-flex min-h-11 max-w-full items-center rounded-full px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
