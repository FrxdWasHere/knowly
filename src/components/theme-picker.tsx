import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { THEME_MODES, effectiveThemeMode, themeModeLabel } from "@/lib/theme-dom";
import type { ThemeMode } from "@/lib/types";
import { useKnowly } from "@/store/knowly";

const MODE_ICONS: Record<ThemeMode, LucideIcon> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

/**
 * ThemePicker — Light / Dark / System segmented control for the app
 * theme (Settings.theme). Reads and writes through the store, so it
 * works unchanged in Settings → Appearance and in onboarding.
 *
 * "System" follows the OS preference; shared (/share/) views never
 * follow it — they default to light with their own in-page toggle.
 * Reading (document) themes are separate and stay exactly as the author
 * set them, whatever the app theme is.
 */
export function ThemePicker({ className }: { className?: string }) {
  const { state, updateSettings } = useKnowly();
  // Show the theme this device actually displays: its own choice when
  // it has one, else the account setting (settings.theme alone is the
  // account value and may differ from what is on screen).
  const theme: ThemeMode = effectiveThemeMode(state.settings);

  return (
    <div className={cn("px-5 py-4", className)}>
      <p className="mb-3 text-sm font-semibold">Theme</p>
      <div
        role="group"
        aria-label="App theme"
        className="flex rounded-full border border-border bg-surface-2 p-1"
      >
        {THEME_MODES.map((mode) => {
          const active = mode === theme;
          const Icon = MODE_ICONS[mode];
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={active}
              onClick={() => updateSettings({ theme: mode })}
              className={cn(
                "press flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-[13px] font-medium transition-paper",
                active
                  ? "bg-surface font-semibold text-foreground shadow-sheet"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {themeModeLabel(mode)}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">
        System follows your device&apos;s light/dark setting. Shared links always open light unless
        the viewer switches them.
      </p>
    </div>
  );
}
