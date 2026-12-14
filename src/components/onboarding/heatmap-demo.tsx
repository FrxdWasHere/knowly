import { Fragment, useState } from "react";
import { Check, Grid3x3, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  createHeatmapState,
  drillHeatmapCell,
  heatmapEffectiveAccuracy,
  heatmapLevel,
  HEATMAP_CELLS,
  HEATMAP_CONCEPTS,
  HEATMAP_WEEKS,
  selectHeatmapCell,
  type HeatLevel,
} from "@/lib/onboarding-demos";

const LEVEL_CLASSES: Record<HeatLevel, string> = {
  // Cold and hot are distinct in both themes: cold is the muted surface,
  // warm/hot are the always-bright brand blocks (paired with ink text).
  cold: "bg-muted text-muted-foreground hover:bg-surface-hover",
  warm: "bg-block-lemon text-ink hover:brightness-95",
  hot: "bg-block-coral text-ink hover:brightness-95",
};

const LEVEL_LABELS: Record<HeatLevel, string> = {
  cold: "Cold — needs work",
  warm: "Warm — getting there",
  hot: "Hot — solid",
};

/**
 * HeatmapDemo — a concept × week grid where cold cells are muted and hot
 * cells are bright. Tap a cell to see that concept's detail below
 * (accuracy, due count). "Drill this" warms the cell by +15 accuracy and
 * can move it up a band.
 */
export function HeatmapDemo() {
  const [state, setState] = useState(createHeatmapState);
  const selected = HEATMAP_CELLS.find((c) => c.id === state.selectedId) ?? null;

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
        <Grid3x3 className="size-4 text-primary" aria-hidden />
        Concept heatmap
        <span className="ml-auto text-xs font-semibold text-muted-foreground">
          Tap a cell for detail
        </span>
      </div>

      <div
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `auto repeat(${HEATMAP_WEEKS.length}, 1fr)` }}
        role="grid"
        aria-label="Concept accuracy heatmap"
      >
        <span aria-hidden />
        {HEATMAP_WEEKS.map((week) => (
          <span
            key={week}
            className="pb-1 text-center text-[11px] font-bold text-muted-foreground"
          >
            {week}
          </span>
        ))}
        {HEATMAP_CONCEPTS.map((concept) => (
          <Fragment key={concept}>
            <span
              className="flex items-center pr-1 text-[11px] font-bold text-foreground"
            >
              {concept}
            </span>
            {HEATMAP_WEEKS.map((week) => {
              const cell = HEATMAP_CELLS.find(
                (c) => c.concept === concept && c.week === week,
              )!;
              const accuracy = heatmapEffectiveAccuracy(state, cell);
              const level = heatmapLevel(accuracy);
              const drilled = state.drilledIds.includes(cell.id);
              const isSelected = state.selectedId === cell.id;
              return (
                <button
                  key={cell.id}
                  type="button"
                  role="gridcell"
                  onClick={() => setState((s) => selectHeatmapCell(s, cell.id))}
                  aria-label={`${concept}, ${week}: ${accuracy}% accuracy, ${cell.due} due. ${LEVEL_LABELS[level]}${drilled ? ". Drilled." : ""}`}
                  aria-pressed={isSelected}
                  className={cn(
                    "flex h-11 cursor-pointer flex-col items-center justify-center rounded-lg border-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    LEVEL_CLASSES[level],
                    isSelected ? "border-primary" : "border-transparent",
                  )}
                >
                  <span>{accuracy}%</span>
                  <span className="text-[10px] font-semibold opacity-80">
                    {cell.due} due
                  </span>
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-muted" aria-hidden />
          Cold (&lt;55%)
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-block-lemon" aria-hidden />
          Warm (55–79%)
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-block-coral" aria-hidden />
          Hot (80%+)
        </span>
      </div>

      {selected ? (
        <div className="mt-3 rounded-xl border border-border bg-surface-2 p-3 motion-safe:anim-fade-in">
          <p className="text-sm font-bold text-foreground">
            {selected.concept} · {selected.week}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Accuracy{" "}
            <span className="font-bold text-foreground">
              {heatmapEffectiveAccuracy(state, selected)}%
            </span>{" "}
            ·{" "}
            <span className="font-bold text-foreground">{selected.due} cards due</span>{" "}
            · {LEVEL_LABELS[heatmapLevel(heatmapEffectiveAccuracy(state, selected))]}
          </p>
          {state.drilledIds.includes(selected.id) ? (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-success px-3 py-1.5 text-xs font-bold text-success-foreground">
              <Check className="size-3.5" aria-hidden />
              Drilled — warmed +15%
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setState((s) => drillHeatmapCell(s, selected.id))}
              className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-border bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground transition-paper hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Target className="size-3.5" aria-hidden />
              Drill this
            </button>
          )}
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-dashed border-border px-3 py-2 text-center text-sm text-muted-foreground">
          Tap a cell to see its accuracy and due count.
        </p>
      )}
    </div>
  );
}
