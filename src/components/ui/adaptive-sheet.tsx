"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

/**
 * Adaptive sheet (21st Adaptive Sheet id 43699 — inspiration only,
 * reimplemented on Knowly's existing Radix-based `ui/sheet` +
 * `ui/dialog`, no new dependency).
 *
 * One component API, two presentations of the same panel:
 *  - phone (below the `sm` breakpoint): a bottom sheet floating 12px
 *    off the viewport edges, with a grab handle, capped height and its
 *    own scroll — thumb-reachable, dismissible by overlay tap, the
 *    close button, or Escape (all Radix Dialog behaviour underneath).
 *  - wider screens: the centred dialog every other Knowly overlay
 *    uses, so member panels and friend actions stop being a second
 *    visual language on desktop.
 *
 * Both branches are the same Radix Dialog primitive, so focus
 * trapping, Escape, overlay dismissal and aria wiring are identical;
 * only the panel's shape changes. Crossing the breakpoint while open
 * remounts the panel in the other shape (state inside the panel that
 * must survive a resize belongs in the caller, as with any dialog).
 *
 * Motion comes from the sheet/dialog primitives' motion tokens, and
 * the central `.potato-mode` / `.reduce-motion` rules still it — the
 * panel simply appears. The grab handle is decorative (no drag
 * physics to gate, nothing for Potato to pay for).
 */

/** Phone = below Tailwind's `sm` breakpoint, where a centred dialog
 *  would crowd the screen edges. */
export const ADAPTIVE_SHEET_QUERY = "(max-width: 639px)";

const AdaptiveSheetContext = React.createContext<{ phone: boolean }>({ phone: false });

function useIsPhone(): boolean {
  // Desktop first paint: server markup and the first client render
  // agree, then the effect settles the real presentation before the
  // panel can be opened. A phone never sees a dialog flash because
  // the trigger is what paints first, not the panel.
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(ADAPTIVE_SHEET_QUERY);
    const onChange = () => setPhone(query.matches);
    onChange();
    // addEventListener on MediaQueryList is Chromium 109-safe; the
    // addListener fallback covers older Safari/WebViews.
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);
  return phone;
}

function AdaptiveSheet(props: React.ComponentProps<typeof Dialog>) {
  const phone = useIsPhone();
  const Root = phone ? Sheet : Dialog;
  return (
    <AdaptiveSheetContext.Provider value={{ phone }}>
      <Root {...props} />
    </AdaptiveSheetContext.Provider>
  );
}

function AdaptiveSheetTrigger(props: React.ComponentProps<typeof DialogTrigger>) {
  const { phone } = React.useContext(AdaptiveSheetContext);
  const Trigger = phone ? SheetTrigger : DialogTrigger;
  return <Trigger {...props} />;
}

function AdaptiveSheetClose(props: React.ComponentProps<typeof DialogClose>) {
  const { phone } = React.useContext(AdaptiveSheetContext);
  const Close = phone ? SheetClose : DialogClose;
  return <Close {...props} />;
}

const AdaptiveSheetContent = React.forwardRef<
  React.ElementRef<typeof DialogContent>,
  React.ComponentPropsWithoutRef<typeof DialogContent>
>(({ className, children, ...props }, ref) => {
  const { phone } = React.useContext(AdaptiveSheetContext);
  if (phone) {
    return (
      <SheetContent
        ref={ref}
        side="bottom"
        className={cn(
          "max-h-[85dvh] overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]",
          className,
        )}
        {...props}
      >
        {/* Grab handle: the bottom-sheet affordance, purely visual. */}
        <span
          aria-hidden="true"
          className="mx-auto -mt-1 block h-1.5 w-12 shrink-0 rounded-full bg-surface-hover"
        />
        {children}
      </SheetContent>
    );
  }
  return (
    <DialogContent ref={ref} className={className} {...props}>
      {children}
    </DialogContent>
  );
});
AdaptiveSheetContent.displayName = "AdaptiveSheetContent";

function AdaptiveSheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const { phone } = React.useContext(AdaptiveSheetContext);
  const Header = phone ? SheetHeader : DialogHeader;
  return <Header className={className} {...props} />;
}

function AdaptiveSheetFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const { phone } = React.useContext(AdaptiveSheetContext);
  const Footer = phone ? SheetFooter : DialogFooter;
  return <Footer className={className} {...props} />;
}

const AdaptiveSheetTitle = React.forwardRef<
  React.ElementRef<typeof DialogTitle>,
  React.ComponentPropsWithoutRef<typeof DialogTitle>
>(({ className, ...props }, ref) => {
  const { phone } = React.useContext(AdaptiveSheetContext);
  const Title = phone ? SheetTitle : DialogTitle;
  return <Title ref={ref} className={className} {...props} />;
});
AdaptiveSheetTitle.displayName = "AdaptiveSheetTitle";

const AdaptiveSheetDescription = React.forwardRef<
  React.ElementRef<typeof DialogDescription>,
  React.ComponentPropsWithoutRef<typeof DialogDescription>
>(({ className, ...props }, ref) => {
  const { phone } = React.useContext(AdaptiveSheetContext);
  const Description = phone ? SheetDescription : DialogDescription;
  return <Description ref={ref} className={className} {...props} />;
});
AdaptiveSheetDescription.displayName = "AdaptiveSheetDescription";

export {
  AdaptiveSheet,
  AdaptiveSheetTrigger,
  AdaptiveSheetClose,
  AdaptiveSheetContent,
  AdaptiveSheetHeader,
  AdaptiveSheetFooter,
  AdaptiveSheetTitle,
  AdaptiveSheetDescription,
};
