import { useEffect, useState } from "react";
import { Toaster as Sonner } from "sonner";
import { THEME_CHANGE_EVENT } from "@/lib/theme-dom";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** The theme actually on the page right now (set by applyThemeToRoot). */
function appliedTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

const Toaster = ({ ...props }: ToasterProps) => {
  const [theme, setTheme] = useState<"light" | "dark">(appliedTheme);

  useEffect(() => {
    // applyThemeToRoot dispatches this on every theme change, including
    // the shared-view toggle — which changes no setting, so no store
    // update would re-render this component otherwise. Toasts on a
    // shared view follow the shared theme, not the viewer's app setting.
    const onChange = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: unknown }>).detail?.mode;
      if (mode === "dark" || mode === "light") setTheme(mode);
    };
    window.addEventListener(THEME_CHANGE_EVENT, onChange);
    setTheme(appliedTheme());
    return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  }, []);

  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-surface group-[.toaster]:text-foreground group-[.toaster]:border-[3px] group-[.toaster]:border-border group-[.toaster]:rounded-xl group-[.toaster]:font-medium group-[.toaster]:shadow-[5px_5px_0_0_var(--shadow-ink)]",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-lg group-[.toast]:border-[2px] group-[.toast]:border-border group-[.toast]:font-bold",
          cancelButton:
            "group-[.toast]:bg-surface-2 group-[.toast]:text-foreground group-[.toast]:rounded-lg group-[.toast]:border-[2px] group-[.toast]:border-border",
        },
      }}
      {...props}
      theme={theme}
    />
  );
};

export { Toaster };
