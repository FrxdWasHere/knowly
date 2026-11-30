import { useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Eraser, Highlighter, LassoSelect, NotebookPen, Pen, StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  addNotebookMark,
  clearNotebookMarks,
  createNotebookState,
  NOTEBOOK_TOOLS,
  selectNotebookTool,
  toggleNotebookTape,
  type NotebookTool,
} from "@/lib/onboarding-demos";

const TOOL_ICONS: Record<NotebookTool, typeof Pen> = {
  pen: Pen,
  highlighter: Highlighter,
  lasso: LassoSelect,
};

/**
 * NotebookDemo — a miniature lined notebook page with a pen / highlighter /
 * lasso tool row. Pick a tool, then tap the page to leave a mark: a pen dot,
 * a highlighter swipe, or a lasso loop. Marks are plain positioned divs —
 * no canvas, no library. A "study tape" strip at the bottom reveals a
 * taped-on revision note.
 *
 * Motion is `motion-safe:anim-pop` on new marks only; the lined paper is a
 * static background image (no animation or transition inline styles).
 */
export function NotebookDemo() {
  const [state, setState] = useState(createNotebookState);
  const pageRef = useRef<HTMLDivElement>(null);

  const handlePageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    setState((s) => addNotebookMark(s, x, y));
  };

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
        <NotebookPen className="size-4 text-primary" aria-hidden />
        Notebook
        <span className="ml-auto text-xs font-semibold text-muted-foreground">
          {state.marks.length} mark{state.marks.length === 1 ? "" : "s"}
        </span>
      </div>

      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Drawing tools"
      >
        {NOTEBOOK_TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const selected = state.tool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setState((s) => selectNotebookTool(s, tool.id))}
              aria-pressed={selected}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface-2 text-foreground hover:bg-surface-hover",
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {tool.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setState(clearNotebookMarks)}
          disabled={state.marks.length === 0}
          className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-border bg-surface-2 px-3 py-1.5 text-xs font-bold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
        >
          <Eraser className="size-3.5" aria-hidden />
          Clear
        </button>
      </div>

      {/* Lined page. The rules are a static repeating gradient — no motion. */}
      <div
        ref={pageRef}
        onClick={handlePageClick}
        role="button"
        tabIndex={0}
        aria-label="Notebook page. Activate to add a mark with the selected tool."
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setState((s) => addNotebookMark(s, 50, 50));
          }
        }}
        className="relative mt-3 h-44 w-full cursor-crosshair overflow-hidden rounded-xl border-2 border-border bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{
          backgroundImage:
            "repeating-linear-gradient(to bottom, transparent 0, transparent 27px, var(--border) 27px, var(--border) 28px)",
        }}
      >
        <p className="pointer-events-none absolute top-2 left-3 text-sm font-semibold text-muted-foreground select-none">
          Osmosis — potato lab notes
        </p>
        <p className="pointer-events-none absolute top-9 left-3 text-sm text-foreground/80 select-none">
          water → salty side · strip gains mass
        </p>
        {state.marks.map((mark) => (
          <span
            key={mark.id}
            aria-hidden
            className={cn(
              "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 motion-safe:anim-pop",
              mark.tool === "pen" && "size-2 rounded-full bg-primary",
              mark.tool === "highlighter" &&
                "h-3 w-16 rounded-sm bg-block-lemon/60",
              mark.tool === "lasso" &&
                "size-9 rounded-full border-2 border-dashed border-destructive bg-transparent",
            )}
            style={{ left: `${mark.x}%`, top: `${mark.y}%` }}
          />
        ))}
        <p className="pointer-events-none absolute right-3 bottom-2 text-[11px] font-semibold text-muted-foreground select-none">
          Tap the page to write
        </p>
      </div>

      <button
        type="button"
        onClick={() => setState(toggleNotebookTape)}
        aria-expanded={state.tapeRevealed}
        className="mt-3 w-full cursor-pointer rounded-xl border-2 border-dashed border-border bg-surface-2 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center justify-between font-bold text-foreground">
          <span className="flex items-center gap-1.5">
            <StickyNote className="size-4 text-primary" aria-hidden />
            Study tape
          </span>
          <span className="text-xs font-semibold text-muted-foreground">
            {state.tapeRevealed ? "Tap to hide" : "Tap to reveal"}
          </span>
        </span>
        {state.tapeRevealed && (
          <span className="mt-1 block text-sm text-foreground motion-safe:anim-fade-in">
            “Osmosis = water moves toward the saltier side.” — taped to the
            page so it survives the next review.
          </span>
        )}
      </button>
    </div>
  );
}
