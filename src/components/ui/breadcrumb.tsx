import * as React from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Breadcrumb (shadcn pattern; 21st Breadcrumb id 23681 / folder-menu
 * id 29229 as inspiration): where-am-I trail for nested surfaces
 * (course → module → lesson, library paths). Semantic nav + ol,
 * aria-current on the last crumb, middle crumbs collapse to an
 * ellipsis on small screens instead of wrapping into a paragraph.
 * Callers pass real links (TanStack Link asChild-style via `render`
 * or plain anchors); the primitive owns only the trail anatomy.
 */
export interface Crumb {
  label: React.ReactNode;
  /** Link element for this crumb; omit for the current page. */
  link?: React.ReactNode;
}

export function Breadcrumb({ items, className }: { items: readonly Crumb[]; className?: string }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label="Breadcrumb" data-slot="breadcrumb" className={className}>
      <ol className="flex min-w-0 flex-wrap items-center gap-1 text-[13px] font-medium text-muted-foreground">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          const middle = !last && i > 0;
          return (
            <React.Fragment key={i}>
              {i > 0 && (
                <li aria-hidden="true" className={cn(middle && "hidden sm:list-item")}>
                  <ChevronRight className="size-3.5" />
                </li>
              )}
              {middle && i === 1 && items.length > 3 && (
                <li aria-hidden="true" className="sm:hidden">
                  …
                </li>
              )}
              <li
                className={cn(
                  "min-w-0 truncate",
                  middle && items.length > 3 && "hidden sm:list-item",
                  last && "font-semibold text-foreground",
                )}
                aria-current={last ? "page" : undefined}
              >
                {item.link ?? item.label}
              </li>
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
