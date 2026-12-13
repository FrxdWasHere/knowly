"use client";

import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Sheet (drawer) primitive — the Radix Dialog-based slide-in panel the
 * chat member list uses on phones (see `src/routes/_authenticated/chat.tsx`).
 * There was no drawer primitive in `src/components/ui/` before this one,
 * only one-off custom drawers, so this follows the shadcn sheet pattern
 * on the same Radix Dialog base as `dialog.tsx`, dressed in Knowly's
 * frame language (3px border, hard offset shadow, surface background)
 * so a sheet reads as part of the same UI as a dialog.
 *
 * The member sheet is `side="right"` and `w-full max-w-sm`: on a phone
 * that is effectively full-screen, on a wider below-`lg` viewport it
 * caps at the usual drawer width. Desktop never mounts it — the route
 * gates the sheet on a below-`lg` media query and keeps the inline
 * member aside there, so a Radix modal never traps focus behind a
 * visually hidden panel.
 *
 * Note for tests: like `DialogContent`, the panel renders through a
 * Radix Portal, which renders nothing under `renderToStaticMarkup`
 * (see `sheet.test.tsx`). The trigger and the `sheetVariants` class
 * strings are what static tests can assert.
 */
const Sheet = SheetPrimitive.Root;

const SheetTrigger = SheetPrimitive.Trigger;

const SheetClose = SheetPrimitive.Close;

const SheetPortal = SheetPrimitive.Portal;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/55 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 [--tw-ease:var(--ease-out-paper)] data-[state=open]:[--tw-animation-duration:var(--motion-standard)] data-[state=closed]:[--tw-animation-duration:var(--motion-fast)]",
      className,
    )}
    {...props}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const sheetVariants = cva(
  "fixed z-50 flex flex-col gap-4 border-[3px] border-border bg-surface p-4 shadow-[8px_8px_0_0_var(--shadow-ink)] [--tw-ease:var(--ease-out-paper)] data-[state=open]:[--tw-animation-duration:var(--motion-emphasized)] data-[state=closed]:[--tw-animation-duration:var(--motion-exit)] data-[state=open]:animate-in data-[state=closed]:animate-out",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top rounded-b-2xl shadow-[8px_8px_0_0_var(--shadow-ink)]",
        bottom:
          "inset-x-0 bottom-0 border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom rounded-t-2xl shadow-[8px_-8px_0_0_var(--shadow-ink)]",
        left: "inset-y-0 left-0 h-full w-full max-w-sm border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left rounded-r-2xl shadow-[8px_8px_0_0_var(--shadow-ink)]",
        right:
          "inset-y-0 right-0 h-full w-full max-w-sm border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right rounded-l-2xl shadow-[-8px_8px_0_0_var(--shadow-ink)]",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

interface SheetContentProps
  extends
    React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay />
    <SheetPrimitive.Content ref={ref} className={cn(sheetVariants({ side }), className)} {...props}>
      {children}
      <SheetPrimitive.Close className="absolute right-2.5 top-2.5 grid size-9 shrink-0 place-items-center rounded-lg border-2 border-transparent opacity-70 after:absolute after:-inset-1 after:content-[''] ring-offset-background cursor-pointer transition-paper hover:border-border hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground sm:right-3 sm:top-3">
        <X className="size-4" />
        <span className="sr-only">Close</span>
      </SheetPrimitive.Close>
    </SheetPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex shrink-0 flex-col space-y-1.5 pr-8 text-center sm:text-left", className)}
    {...props}
  />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex shrink-0 flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className,
    )}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  sheetVariants,
};
