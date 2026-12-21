import { Moon, Sun } from "lucide-react";
import { useAppliedDark } from "@/hooks/use-applied-dark";
import { useKnowlyActions } from "@/store/knowly";
import { cn } from "@/lib/utils";

/**
 * Light/dark toggle for the signed-out surfaces (landing, login).
 *
 * Fred, 16 Dec 2026: landing and login rendered light even though dark
 * was set — there was no way to choose signed-out, and the account
 * setting did not apply there. This toggle writes the same setting
 * Settings uses; updateSettings also persists it device-locally
 * (DEVICE_THEME_KEY), so the choice applies signed-out, survives
 * sign-out, and the signed-in app on this device follows it too.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { updateSettings } = useKnowlyActions();
  const isDark = useAppliedDark();
  return (
    <button
      type="button"
      aria-pressed={isDark}
      aria-label={
        isDark ? "Dark mode on. Switch to light mode" : "Light mode on. Switch to dark mode"
      }
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => updateSettings({ theme: isDark ? "light" : "dark" })}
      className={cn(
        "press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-sm font-semibold text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
    >
      {isDark ? (
        <Sun className="size-4" aria-hidden="true" />
      ) : (
        <Moon className="size-4" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">{isDark ? "Light" : "Dark"}</span>
    </button>
  );
}
