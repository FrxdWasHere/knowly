import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Data table (shadcn/ui pattern, MIT — reimplemented in Paper & Ink).
 * One table language app-wide instead of hand-rolled <table> markup per
 * route: mono eyebrow headers, hairline row rules, quiet hover fill,
 * tabular numerals, and a sticky header inside its scroll well.
 *
 * TanStack Table was evaluated and not adopted: Knowly's tables are
 * small, local and read-only, so sorting/pagination state would be
 * bundle weight with no user-facing gain. If a table ever needs
 * client sorting, adopt it there — the markup below stays the same.
 *
 * Dark mode follows the box rule: the header fill is a surface step in
 * light mode and transparent in dark (separation from the hairline),
 * never a sticking-out grey rectangle. No animation, so Potato Mode
 * and reduced motion need no special case.
 */
const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & { containerClassName?: string }
>(({ className, containerClassName, ...props }, ref) => (
  <div
    data-slot="table-container"
    className={cn("relative w-full overflow-x-auto", containerClassName)}
  >
    <table
      ref={ref}
      data-slot="table"
      className={cn("w-full caption-bottom text-left text-sm tabular-nums", className)}
      {...props}
    />
  </div>
));
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    data-slot="table-header"
    className={cn("[&_tr]:border-b [&_tr]:border-border", className)}
    {...props}
  />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    data-slot="table-body"
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      data-slot="table-row"
      className={cn(
        "border-b border-border/70 transition-colors hover:bg-surface-2/70 data-[state=selected]:bg-primary/10",
        className,
      )}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, scope = "col", ...props }, ref) => (
  <th
    ref={ref}
    data-slot="table-head"
    scope={scope}
    className={cn(
      "h-11 px-3 py-2 align-middle font-mono text-xs font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0",
      className,
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    data-slot="table-cell"
    className={cn("px-3 py-3 align-middle [&:has([role=checkbox])]:pr-0", className)}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    data-slot="table-caption"
    className={cn("mt-3 text-left text-xs text-muted-foreground", className)}
    {...props}
  />
));
TableCaption.displayName = "TableCaption";

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption };
