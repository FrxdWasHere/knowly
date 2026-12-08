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
    <div className="space-y-4">
      <p className="text-xs leading-5 text-muted-foreground">
        Choose which apps appear here, and in what order. Your selection
        replaces the most-used ranking until you reset it.
      </p>

      <ul className="space-y-1.5" aria-label="Selected launcher apps">
        {selected.map((icon, index) => {
          const Icon = icon.icon;
          const isOnly = selected.length === 1;
          return (
            <li
              key={icon.id}
              className="flex items-center gap-2 rounded-xl border border-border/70 bg-surface px-2 py-1.5"
            >
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-lg border border-border text-ink",
                  icon.tone,
                )}
              >
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {icon.label}
              </span>
              <span className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  aria-label={`Move ${icon.label} earlier`}
                  title="Move earlier"
                  disabled={index === 0}
                  onClick={() => onMove(icon.id, -1)}
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/10"
                >
                  <ArrowUp className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${icon.label} later`}
                  title="Move later"
                  disabled={index === selected.length - 1}
                  onClick={() => onMove(icon.id, 1)}
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/10"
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
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-black/5 hover:text-destructive disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/10"
                >
                  <X className="size-4" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>

      <div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          Add apps {atCap ? `· ${LAUNCHER_MAX_ICONS} of ${LAUNCHER_MAX_ICONS} — remove one to add another` : `· ${selected.length} of ${LAUNCHER_MAX_ICONS}`}
        </p>
        {available.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Every app is already in your launcher.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1.5" aria-label="Apps you can add">
            {available.map((icon) => {
              const Icon = icon.icon;
              return (
                <li key={icon.id}>
                  <button
                    type="button"
                    onClick={() => onAdd(icon.id)}
                    disabled={atCap}
                    aria-label={`Add ${icon.label} to launcher`}
                    title={atCap ? "Launcher is full — remove an app first" : `Add ${icon.label}`}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-full border border-border/70 bg-surface px-2.5 py-1 text-xs font-semibold transition-colors hover:border-primary/40 hover:bg-surface-hover disabled:opacity-40 disabled:hover:border-border/70 disabled:hover:bg-surface"
                  >
                    <span
                      className={cn(
                        "grid size-5 place-items-center rounded-md border border-border text-ink",
                        icon.tone,
                      )}
                    >
                      <Icon className="size-3" aria-hidden />
                    </span>
                    {icon.label}
                    <Plus className="size-3.5 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
        <button
          type="button"
          onClick={onDone}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Check className="size-4" aria-hidden /> Done
        </button>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border/70 bg-surface px-3 py-2 text-sm font-semibold transition-colors hover:bg-surface-hover"
        >
          <RotateCcw className="size-4" aria-hidden /> Reset to most-used
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[40px] items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
