import type { ReactNode } from "react";

/** Shared scrolling region for printable source lists. Search stays outside it. */
export function PrintSelectionList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      tabIndex={0}
      className="max-h-64 space-y-2 overflow-y-auto overscroll-contain rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
    >
      {children}
    </section>
  );
}
