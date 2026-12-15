import { useEffect, useRef, type MouseEvent } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Reading outline — the sticky "In this module" list, shared by the module
 * reader and (via the course backport) the course lesson reader.
 *
 * The contract is OutlineList with exactly these props; the course reader
 * imports it from here, so do not rename it or change its props.
 *
 * Clicking an entry scrolls to that section instead of relying on the
 * browser's native `#` jump. The native jump silently does nothing when
 * the target id is not in the DOM yet — the markdown chunk loads lazily
 * (Suspense fallback shows raw text with no heading ids), so an early
 * click on a plain anchor just changed the hash and stayed put. The
 * handler below scrolls explicitly (scrollIntoView respects the headings'
 * `scroll-mt-24`, so the sticky header offset is honoured), syncs the
 * hash via replaceState (keeping the history entry's state, so the
 * router's scroll-restoration key survives), and retries briefly while
 * the lazy chunk is still loading. The scroll-spy highlight follows on
 * its own: the IntersectionObserver in the reader fires once the heading
 * is in view.
 */

/** How long an outline click keeps retrying for a not-yet-rendered heading. */
const SCROLL_RETRY_MS = 100;
const SCROLL_RETRY_ATTEMPTS = 20;

/**
 * Scroll to the heading with this id, retrying briefly if it is not in
 * the DOM yet (lazy markdown chunk still loading). Returns a cancel
 * function for the pending retries. The URL hash is synced either way,
 * so the link stays deep-linkable.
 */
export function scrollToOutlineHeading(id: string): () => void {
  try {
    history.replaceState(history.state, "", `#${id}`);
  } catch {
    // Non-browser runtimes (tests) may not have a history — scrolling
    // below still works off document alone.
  }
  let cancelled = false;
  let attempts = 0;
  const tryScroll = () => {
    if (cancelled) return;
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView();
      return;
    }
    attempts += 1;
    if (attempts < SCROLL_RETRY_ATTEMPTS) {
      window.setTimeout(tryScroll, SCROLL_RETRY_MS);
    }
  };
  tryScroll();
  return () => {
    cancelled = true;
  };
}

export function OutlineList({
  headings,
  showObjectives,
  activeId,
  fractions = {},
  onNavigate,
}: {
  headings: { id: string; level: number; text: string }[];
  showObjectives: boolean;
  activeId: string | null;
  /** Feature 134: per-section read fractions (id -> 0–1) for the progress bars. */
  fractions?: Record<string, number>;
  onNavigate?: () => void;
}) {
  const cancelPendingRef = useRef<(() => void) | null>(null);
  // A pending lazy-chunk retry must not scroll after the reader unmounts.
  useEffect(() => () => cancelPendingRef.current?.(), []);

  const handleNavigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    cancelPendingRef.current?.();
    cancelPendingRef.current = scrollToOutlineHeading(id);
    onNavigate?.();
  };

  return (
    <ol className="space-y-1">
      {showObjectives && (
        <li>
          <a
            href="#objectives"
            onClick={(event) => handleNavigate(event, "objectives")}
            className={cn(
              "press relative flex min-h-11 items-center gap-2 rounded-2xl px-3 py-2 text-sm transition-colors hover:bg-surface-2",
              activeId === "objectives"
                ? "bg-primary/10 font-semibold text-primary before:absolute before:left-0 before:top-1/2 before:h-5 before:w-1 before:-translate-y-1/2 before:rounded-full before:bg-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Check className="size-3.5 shrink-0" /> Objectives
          </a>
        </li>
      )}
      {headings.map((heading) => {
        const fraction = fractions[heading.id] ?? 0;
        return (
          <li
            key={heading.id}
            className={
              heading.level === 2
                ? "pl-3"
                : heading.level === 3
                  ? "pl-6"
                  : heading.level === 4
                    ? "pl-9"
                    : heading.level === 5
                      ? "pl-12"
                      : heading.level === 6
                        ? "pl-14"
                        : undefined
            }
          >
            <a
              href={`#${heading.id}`}
              onClick={(event) => handleNavigate(event, heading.id)}
              className={cn(
                "press relative block min-h-11 rounded-2xl px-3 py-2 text-sm leading-6 transition-colors hover:bg-surface-2",
                activeId === heading.id
                  ? "bg-primary/10 font-semibold text-primary before:absolute before:left-0 before:top-1/2 before:h-5 before:w-1 before:-translate-y-1/2 before:rounded-full before:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
                heading.level === 1 && "font-medium",
              )}
            >
              {heading.text}
              {/* Feature 134: per-section reading progress — a thin bar
                  under the heading, filled by how far through that
                  section the reader has got. */}
              <span
                className="mt-1.5 block h-0.5 overflow-hidden rounded-full bg-surface-hover"
                role="progressbar"
                aria-label={`Read ${Math.round(fraction * 100)}% of ${heading.text}`}
                aria-valuenow={Math.round(fraction * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${Math.round(fraction * 100)}%` }}
                />
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
