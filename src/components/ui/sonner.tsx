"use client";

import { useEffect, useState } from "react";
import { Toaster as Sonner } from "sonner";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { THEME_CHANGE_EVENT } from "@/lib/theme-dom";
import { cn } from "@/lib/utils";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** The theme actually on the page right now (set by applyThemeToRoot). */
function appliedTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/**
 * Whether motion is currently stilled on this device: Potato Mode
 * (device-local, mirrored onto the root as `.potato-mode`) or the
 * reduced-motion setting (`.reduce-motion`, which Potato also forces).
 * Read from the root classes — the same source every CSS rule keys
 * off — so toasts can never disagree with the rest of the app.
 */
function motionStilled(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  return root.classList.contains("potato-mode") || root.classList.contains("reduce-motion");
}

/**
 * Sonner toasts (MIT, already a dependency) dressed in Paper & Ink:
 * a white sheet with a hairline edge and layered float elevation,
 * display-font title, tinted status icons, pill actions with a full
 * 44px touch target. No richColors — status reads from the icon and
 * its token colour, which keeps dark-mode contrast on the measured
 * AA pairs instead of Sonner's own palette.
 *
 * Motion: the stack expands on hover with Sonner's spring only when
 * motion is allowed. In Potato Mode / reduced motion `expand` is off
 * (toasts stack flat, no hover fan-out) and every toast transition is
 * killed outright, on top of the central `.potato-mode` /
 * `.reduce-motion` CSS rules — a toast simply appears and leaves.
 */
const Toaster = ({ className, toastOptions, ...props }: ToasterProps) => {
  const [theme, setTheme] = useState<"light" | "dark">(appliedTheme);
  const [stilled, setStilled] = useState<boolean>(motionStilled);

  useEffect(() => {
    // applyThemeToRoot dispatches this on every theme change, including
    // the shared-view toggle — which changes no setting, so no store
    // update would re-render this component otherwise. Toasts on a
    // shared view follow the shared theme, not the viewer's app setting.
    const onChange = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: unknown }>).detail?.mode;
      if (mode === "dark" || mode === "light") setTheme(mode);
      setStilled(motionStilled());
    };
    window.addEventListener(THEME_CHANGE_EVENT, onChange);
    // The theme event only fires when the light/dark mode flips, so a
    // Potato or reduced-motion toggle (root class only) would slip
    // past it. Watch the root class list directly — one observer on
    // one element, and it also catches the shared-view toggle.
    const observer =
      typeof MutationObserver === "function"
        ? new MutationObserver(() => {
            setTheme(appliedTheme());
            setStilled(motionStilled());
          })
        : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    setTheme(appliedTheme());
    setStilled(motionStilled());
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onChange);
      observer?.disconnect();
    };
  }, []);

  return (
    <Sonner
      className={cn(
        "toaster group font-sans",
        // Belt and braces over the central stilling rules: Sonner
        // animates transform/opacity from its own stylesheet, so in
        // Potato / reduced motion the toast elements themselves get
        // no transition and no animation, whatever the cascade does.
        stilled && "[&_[data-sonner-toast]]:animate-none [&_[data-sonner-toast]]:transition-none",
        className,
      )}
      gap={10}
      visibleToasts={3}
      icons={{
        success: <CircleCheck className="size-5 text-success" aria-hidden />,
        error: <CircleAlert className="size-5 text-destructive" aria-hidden />,
        warning: <TriangleAlert className="size-5 text-warning" aria-hidden />,
        info: <Info className="size-5 text-primary" aria-hidden />,
      }}
      toastOptions={{
        ...toastOptions,
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-surface group-[.toaster]:text-foreground group-[.toaster]:border group-[.toaster]:border-border group-[.toaster]:rounded-[20px] group-[.toaster]:p-4 group-[.toaster]:font-medium group-[.toaster]:shadow-float",
          title:
            "group-[.toast]:font-display group-[.toast]:text-[15px] group-[.toast]:font-semibold group-[.toast]:tracking-[-0.01em]",
          description: "group-[.toast]:leading-relaxed group-[.toast]:text-muted-foreground",
          icon: "group-[.toast]:mt-0.5 group-[.toast]:shrink-0",
          actionButton:
            "group-[.toast]:min-h-11 group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-full group-[.toast]:px-4 group-[.toast]:font-semibold group-[.toast]:hover:bg-primary-hover",
          cancelButton:
            "group-[.toast]:min-h-11 group-[.toast]:bg-surface-2 group-[.toast]:text-foreground group-[.toast]:rounded-full group-[.toast]:px-4 group-[.toast]:font-semibold group-[.toast]:hover:bg-surface-hover",
          closeButton:
            "group-[.toast]:border-border group-[.toast]:bg-surface group-[.toast]:text-muted-foreground",
          ...toastOptions?.classNames,
        },
      }}
      {...props}
      // Forced after props: the stilling guarantee is not a caller
      // preference. expand=false removes the hover fan-out and its
      // spring entirely; theme always follows the applied page theme.
      expand={!stilled}
      theme={theme}
    />
  );
};

export { Toaster };
