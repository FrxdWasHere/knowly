import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

/* Paper & Ink buttons (Unslop): calm 10px corners tied to the radius
 * setting (not pills — chips/avatars keep those), one solid accent.
 * The primary carries the signature hard offset shadow, 3px 3px 0 in
 * ink; dark mode drops it (no-box rule wins over the signature).
 *
 * Sizes come from the shared control ladder in styles.css
 * (--control-h-* / --control-px-* / --control-fs-*). That keeps every button,
 * input and select on one rhythm, gives touch screens a taller target, and
 * lets Settings > Button size shift the whole ladder in one place. */
const buttonVariants = cva(
  "inline-flex min-w-0 max-w-full cursor-pointer items-center justify-center gap-2 rounded-[calc(var(--radius)*0.45)] border-[1.5px] border-transparent text-center font-semibold leading-tight transition-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[3px_3px_0_var(--shadow-ink)] hover:-translate-y-px hover:bg-primary-hover hover:shadow-[4px_4px_0_var(--shadow-ink)] active:translate-x-px active:translate-y-px active:shadow-[1px_1px_0_var(--shadow-ink)] dark:shadow-none dark:hover:shadow-none dark:active:shadow-none",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sheet hover:-translate-y-px hover:bg-destructive-hover hover:shadow-lift active:translate-y-0 active:shadow-sheet",
        outline:
          "border-foreground bg-surface text-foreground shadow-[3px_3px_0_var(--shadow-ink)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[4px_4px_0_var(--shadow-ink)] active:translate-x-px active:translate-y-px active:shadow-[1px_1px_0_var(--shadow-ink)] dark:border-border dark:shadow-none dark:hover:shadow-none dark:active:shadow-none",
        secondary:
          "border-border bg-secondary text-secondary-foreground hover:border-foreground hover:bg-surface-hover hover:text-foreground active:translate-y-px active:bg-surface-hover dark:hover:border-border",
        ghost:
          "bg-transparent text-muted-foreground hover:bg-surface-2 hover:text-foreground active:translate-y-px active:bg-surface-hover",
        link: "text-primary underline-offset-4 hover:text-primary-hover hover:underline active:scale-[0.98]",
      },
      size: {
        default:
          "min-h-[var(--control-h)] px-[var(--control-px)] py-2 [font-size:var(--control-fs)]",
        sm: "min-h-[var(--control-h-sm)] px-[var(--control-px-sm)] py-1.5 [font-size:var(--control-fs-sm)]",
        lg: "min-h-[var(--control-h-lg)] px-[var(--control-px-lg)] py-2.5 [font-size:var(--control-fs-lg)]",
        icon: "size-[var(--control-icon)] shrink-0 p-0",
      },
      defaultVariants: {
        variant: "default",
        size: "default",
      },
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * Async action in flight: shows a spinner, sets aria-busy and disables
   * the button so the action cannot double-fire. The label stays put —
   * loading never claims success, it only says "still working". With
   * asChild there is nowhere to put the spinner, so only aria-busy and
   * data-loading are forwarded to the child.
   */
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  // Explicit defaults: a missing `size`/`variant` must never mean "no classes"
  // (an unstyled button has no fill, no padding and no hover state).
  (
    {
      className,
      variant = "default",
      size = "default",
      asChild = false,
      loading = false,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        data-knowly-btn=""
        data-size={size ?? "default"}
        data-loading={loading || undefined}
        aria-busy={loading || undefined}
        disabled={disabled || loading}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      >
        {asChild ? (
          children
        ) : (
          <>
            {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
