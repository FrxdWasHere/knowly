import type { CSSProperties } from "react";
import { cheatSheetStats, type CheatSheet } from "@/lib/cheat-sheets";
import { cn } from "@/lib/utils";

/**
 * The cheat sheet as a printable card: short titled sections in a two-column
 * grid of clean tiles — dense but readable, one page where possible.
 *
 * Screen: theme tokens, so dark mode and Potato Mode behave like the rest of
 * the app (no animations here to kill). Print: the injected stylesheet pins
 * light paper and dark ink, like the module/course papers — a dark theme's
 * near-white foreground must never reach paper.
 */

/** Renders `**bold**` inline; everything else is plain text. */
export function CheatSheetPointText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return <strong key={index}>{part.slice(2, -2)}</strong>;
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}

function cheatSheetPrintStylesheet(): string {
  return `@media print {
  .cheat-sheet {
    background: #ffffff !important;
    color: #111827 !important;
    box-shadow: none !important;
    border-color: #d1d5db !important;
  }
  .cheat-sheet * {
    color: #111827 !important;
    border-color: #d1d5db !important;
    background-color: transparent !important;
    box-shadow: none !important;
  }
  .cheat-sheet .cheat-sheet-accent {
    background-color: var(--cheat-accent, #3b5bdb) !important;
  }
  .cheat-sheet .cheat-sheet-dot {
    background-color: var(--cheat-accent, #3b5bdb) !important;
  }
  .cheat-sheet .cheat-sheet-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  }
  .cheat-sheet .cheat-sheet-section {
    break-inside: avoid;
    page-break-inside: avoid;
    background: #ffffff !important;
    border-color: #d1d5db !important;
  }
  .cheat-sheet .cheat-sheet-section-title {
    background: #f3f4f6 !important;
  }
}`;
}

export function CheatSheetSheet({ sheet }: { sheet: CheatSheet }) {
  const stats = cheatSheetStats(sheet);
  return (
    <div
      className="cheat-sheet rounded-2xl border border-border bg-card text-card-foreground"
      style={{ "--cheat-accent": sheet.color } as CSSProperties}
    >
      <style>{cheatSheetPrintStylesheet()}</style>
      <div className="border-b border-border px-5 pb-4 pt-5">
        <div
          className="cheat-sheet-accent h-1.5 w-16 rounded-full"
          style={{ background: sheet.color }}
        />
        <h2 className="mt-3 font-display text-xl font-semibold leading-tight">{sheet.title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {[sheet.subject, `${stats.sections} sections`, `${stats.filledPoints} key points`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="cheat-sheet-grid grid gap-3 p-4 sm:grid-cols-2">
        {sheet.sections.map((section) => (
          <section
            key={section.id}
            className="cheat-sheet-section overflow-hidden rounded-xl border border-border bg-surface/50"
          >
            <h3 className="cheat-sheet-section-title border-b border-border bg-surface-2/60 px-3 py-2 text-[13px] font-semibold leading-snug">
              {section.title.trim() || "Untitled section"}
            </h3>
            <ul className="space-y-1.5 px-3 py-2.5">
              {section.points.map((point) => (
                <li
                  key={point.id}
                  className={cn(
                    "flex gap-2 text-[13px] leading-snug",
                    point.text.trim() ? "text-foreground" : "italic text-muted-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className="cheat-sheet-dot mt-[7px] size-1.5 shrink-0 rounded-full"
                    style={{ background: sheet.color }}
                  />
                  <span>
                    {point.text.trim() ? <CheatSheetPointText text={point.text} /> : "Empty point"}
                  </span>
                </li>
              ))}
              {section.points.length === 0 && (
                <li className="text-[13px] italic leading-snug text-muted-foreground">
                  No points yet
                </li>
              )}
            </ul>
          </section>
        ))}
        {sheet.sections.length === 0 && (
          <p className="text-sm italic text-muted-foreground">
            No sections yet — add one to start your cheat sheet.
          </p>
        )}
      </div>
    </div>
  );
}
