import { useState } from "react";
import { ChevronDown, LayoutGrid } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  createSuperappTableState,
  SUPERAPP_ROWS,
  toggleSuperappRow,
  type SuperappDemoKind,
} from "@/lib/onboarding-demos";
import { FlashcardDemo } from "./flashcard-demo";
import { StudyRoundDemo } from "./study-round-demo";
import { SrsRingsDemo } from "./srs-rings-demo";
import { NotebookDemo } from "./notebook-demo";
import { ArenaDemo } from "./arena-demo";
import { HeatmapDemo } from "./heatmap-demo";

/**
 * SuperappTable — the README Part 1 superapp table: 10 tappable rows.
 * Tapping a row expands it to a short description; only one row is expanded
 * at a time. Rows with a demo embed the live demo inside the expanded row:
 * Memorize → FlashcardDemo + StudyRoundDemo, Remember long-term →
 * SrsRingsDemo, Write it out → NotebookDemo, Stay motivated → ArenaDemo,
 * See what's weak → HeatmapDemo. The other rows expand to a 1–2 sentence
 * description.
 */
export function SuperappTable() {
  const [state, setState] = useState(createSuperappTableState);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-4 py-3 text-sm font-bold text-foreground">
        <LayoutGrid className="size-4 text-primary" aria-hidden />
        One app for the whole study loop
        <span className="ml-auto text-xs font-semibold text-muted-foreground">
          Tap a row to try it
        </span>
      </div>
      <ul>
        {SUPERAPP_ROWS.map((row) => {
          const expanded = state.expandedId === row.id;
          return (
            <li key={row.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => setState((s) => toggleSuperappRow(s, row.id))}
                aria-expanded={expanded}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  expanded && "bg-surface-2",
                )}
              >
                <span className="text-sm font-bold text-foreground">
                  {row.title}
                </span>
                {row.demo && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
                    Try it
                  </span>
                )}
                <ChevronDown
                  className={cn(
                    "ml-auto size-4 shrink-0 text-muted-foreground transition-transform",
                    expanded && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>
              {expanded && (
                <div className="border-t border-border px-4 py-3 motion-safe:anim-fade-in">
                  <p className="text-sm text-muted-foreground">
                    {row.description}
                  </p>
                  {row.demo && (
                    <div className="mt-3">
                      <DemoEmbed kind={row.demo} />
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DemoEmbed({ kind }: { kind: SuperappDemoKind }) {
  switch (kind) {
    case "flashcard":
      // Memorize gets both the flip card and the study round.
      return (
        <div className="space-y-3">
          <FlashcardDemo />
          <StudyRoundDemo />
        </div>
      );
    case "srs-rings":
      return <SrsRingsDemo />;
    case "notebook":
      return <NotebookDemo />;
    case "arena":
      return <ArenaDemo />;
    case "heatmap":
      return <HeatmapDemo />;
    case "study-round":
      return <StudyRoundDemo />;
  }
}
