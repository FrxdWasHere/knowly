import * as React from "react";

import { Skeleton as AstryxSkeleton } from "@astryxdesign/core/Skeleton";

import { cn } from "@/lib/utils";

/**
 * Skeleton placeholder — Astryx Skeleton in Paper & Ink tokens, sized
 * by the caller. The `.skeleton` utility still supplies the calm
 * opacity pulse (no shimmer sweep).
 *
 * The utility is an opacity pulse only: no shimmer sweep, no layout
 * shift, and the central `.potato-mode` / `.reduce-motion` rules in
 * styles.css still it completely, so a Potato laptop paints a flat
 * warm block and nothing moves. Size it with width/height utilities at
 * the call site so the placeholder occupies exactly the space the real
 * content will — that is what keeps the swap shift-free.
 *
 * Decorative by default (`aria-hidden`): the loading state itself
 * belongs on the region that owns it (`aria-busy` / a status line),
 * not announced once per bar.
 */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <AstryxSkeleton
      data-slot="skeleton"
      aria-hidden="true"
      width="100%"
      height="100%"
      radius={2}
      className={cn("skeleton", className)}
      {...props}
    />
  );
}

/**
 * A stack of text-line skeletons with a short last line, the way a
 * paragraph actually ends. Widths are fixed (not random) so server and
 * client markup agree and the block never reflows between renders.
 */
function SkeletonLines({
  lines = 3,
  className,
  lineClassName,
}: {
  lines?: number;
  className?: string;
  lineClassName?: string;
}) {
  const count = Math.max(1, Math.floor(lines));
  return (
    <div data-slot="skeleton-lines" aria-hidden="true" className={cn("space-y-2.5", className)}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton
          key={i}
          className={cn("h-3.5", i === count - 1 && count > 1 ? "w-2/5" : "w-full", lineClassName)}
        />
      ))}
    </div>
  );
}

/**
 * A whole sheet-shaped placeholder: icon tile, title bar, then lines.
 * For panels and cards whose content arrives async (notebooks from
 * IndexedDB, social cards), so the bento grid holds its shape instead
 * of collapsing and re-expanding around the late panel.
 */
function SkeletonCard({ className }: { className?: string }) {
  return (
    <div data-slot="skeleton-card" aria-hidden="true" className={cn("panel p-5 sm:p-6", className)}>
      <div className="mb-4 flex items-center gap-2.5">
        <Skeleton className="size-8 shrink-0 rounded-[calc(var(--radius)-2px)]" />
        <Skeleton className="h-3.5 w-32" />
      </div>
      <SkeletonLines lines={3} />
    </div>
  );
}

export { Skeleton, SkeletonLines, SkeletonCard };
