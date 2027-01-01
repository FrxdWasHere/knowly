import { Fragment, lazy, memo, Suspense, useMemo, useRef, useState } from "react";
import { MATH_SYMBOLS, splitMath } from "@/lib/math";
import { cn } from "@/lib/utils";

/**
 * Item 106: KaTeX is loaded on demand, not with the component. `splitMath`
 * (in `@/lib/math`) is KaTeX-free, so detecting maths costs nothing; the
 * renderer itself lives in `@/lib/latex` and is fetched the first time a
 * page actually shows an equation. `lazy` caches the import, so every
 * MathText on screen shares one load — and because the load is a Suspense
 * boundary (not an effect), server rendering resolves it too: the streamed
 * HTML carries typeset equations, with the raw source as the fallback
 * while the chunk is still in flight.
 */
const TypesetMath = lazy(async () => {
  const { latexHtml } = await import("@/lib/latex");
  return {
    default: ({ source, display }: { source: string; display: boolean }) => (
      <span dangerouslySetInnerHTML={{ __html: latexHtml(source, display) }} />
    ),
  };
});

/**
 * Renders text with inline LaTeX equations typeset by KaTeX (rendered
 * locally, no network). Plain text stays safe — it is never injected as HTML.
 *
 * Memoized: store-wide re-renders (answers, XP, navigation) re-run this
 * component on every screen that shows a question — skip that cost when the
 * text hasn't changed. While KaTeX is still loading, math segments show
 * their source text, then swap to typeset equations once the renderer
 * arrives — no blank flash, no layout jump from an empty span.
 */
export const MathText = memo(function MathText({
  text,
  className,
}: {
  text?: string;
  className?: string;
}) {
  const segments = useMemo(() => splitMath(text ?? ""), [text]);
  const hasMath = segments.some((s) => s.kind === "math");
  if (!hasMath) return <span className={cn("whitespace-pre-line", className)}>{text}</span>;
  return (
    <span className={cn("whitespace-pre-line", className)}>
      {segments.map((seg, i) =>
        seg.kind === "text" ? (
          <Fragment key={i}>{seg.source}</Fragment>
        ) : (
          <span key={i} className={cn("katex-chip", seg.display && "katex-chip-display")}>
            <Suspense fallback={seg.source}>
              <TypesetMath source={seg.source} display={seg.display} />
            </Suspense>
          </span>
        ),
      )}
    </span>
  );
});

/* ------------------------------------------------------------------ *
 * Symbol keypad for typed math answers
 * ------------------------------------------------------------------ */

/** Insert a symbol into a text field at the caret, touch and mouse friendly. */
export function insertAtCaret(
  input: HTMLInputElement | HTMLTextAreaElement | null,
  symbol: string,
  after: (value: string) => void,
) {
  if (!input) return after(symbol);
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const next = input.value.slice(0, start) + symbol + input.value.slice(end);
  after(next);
  // restore the caret after React re-renders the controlled input
  const caret = start + symbol.length;
  requestAnimationFrame(() => {
    input.focus();
    input.setSelectionRange(caret, caret);
  });
}

export function MathKeypad({
  target,
  onValue,
  className,
}: {
  /** the input to insert into (a ref's current element) */
  target: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  onValue: (value: string) => void;
  className?: string;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  // Roving tabindex (audit A10): the keypad is ONE tab stop — arrows
  // move between symbols, Enter/Space inserts — instead of tabIndex={-1}
  // on every button, which made keypad-only symbols (fraction/root
  // templates) unreachable by keyboard.
  const [activeIndex, setActiveIndex] = useState(0);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const moveFocus = (next: number) => {
    const wrapped = (next + MATH_SYMBOLS.length) % MATH_SYMBOLS.length;
    setActiveIndex(wrapped);
    buttonRefs.current[wrapped]?.focus();
  };
  return (
    <div ref={gridRef} className={cn("space-y-1.5", className)}>
      <p className="text-[11px] text-muted-foreground">Tap to add a symbol to your answer:</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Math symbols">
        {MATH_SYMBOLS.map((symbol, i) => (
          <button
            key={symbol.name}
            ref={(el) => {
              buttonRefs.current[i] = el;
            }}
            type="button"
            tabIndex={i === activeIndex ? 0 : -1}
            aria-label={symbol.name}
            onFocus={() => setActiveIndex(i)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                moveFocus(i + 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                moveFocus(i - 1);
              } else if (e.key === "Home") {
                e.preventDefault();
                moveFocus(0);
              } else if (e.key === "End") {
                e.preventDefault();
                moveFocus(MATH_SYMBOLS.length - 1);
              }
            }}
            onClick={(e) => {
              e.preventDefault();
              insertAtCaret(target.current, symbol.insert, onValue);
            }}
            className="min-h-8 min-w-8 rounded-md border border-border bg-surface-2/60 px-2 text-sm text-foreground/80 transition-colors hover:border-primary/60 hover:text-primary"
          >
            {symbol.label}
          </button>
        ))}
      </div>
    </div>
  );
}
