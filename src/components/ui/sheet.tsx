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
 * on the same Radix Dialog base as `dialog.tsx`, dressed in the Bound
 * Edition language: a floating inset sheet with a hairline edge and
 * layered elevation, so it reads as part of the same UI as a dialog.
 *
 * The member sheet is `side="right"`, inset 12px from the viewport
 * edges and capped at `max-w-sm`: on a phone it is near-full-screen
 * with paper showing around it, on a wider below-`lg` viewport it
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
      "fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 [--tw-ease:var(--ease-out-paper)] data-[state=open]:[--tw-animation-duration:var(--motion-standard)] data-[state=closed]:[--tw-animation-duration:var(--motion-fast)]",
      className,
    )}
    {...props}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const sheetVariants = cva(
  "fixed z-50 flex flex-col gap-5 rounded-[28px] border border-border bg-surface p-6 shadow-overlay [--tw-ease:var(--ease-out-paper)] data-[state=open]:[--tw-animation-duration:var(--motion-emphasized)] data-[state=closed]:[--tw-animation-duration:var(--motion-exit)] data-[state=open]:animate-in data-[state=closed]:animate-out",
  {
    variants: {
      side: {
        // Top/bottom sheets cap at 85dvh and scroll their own content:
        // without the cap, a tall sheet on a 320px phone (or a short
        // landscape window) ran past the viewport edge and its footer
        // actions were unreachable. Safe-area padding keeps the last
        // row clear of the home indicator / notch.
        top: "inset-x-3 top-3 max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain pt-[max(1.5rem,env(safe-area-inset-top))] data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-3 bottom-3 max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        left: "inset-y-3 left-3 w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left",
        right:
          "inset-y-3 right-3 w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right",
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
      <SheetPrimitive.Close className="absolute right-3 top-3 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground after:absolute after:-inset-1 after:content-[''] cursor-pointer transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none sm:right-4 sm:top-4">
        <X className="size-4" />
        <span className="sr-only">Close</span>
      </SheetPrimitive.Close>
    </SheetPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex shrink-0 flex-col gap-2 pr-10 text-left", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex shrink-0 flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end",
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
    className={cn("font-display text-xl font-semibold leading-snug tracking-tight", className)}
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
    className={cn("text-sm leading-relaxed text-muted-foreground", className)}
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
