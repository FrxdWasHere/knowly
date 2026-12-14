import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { THEME_MODES, isThemeMode, themeModeLabel } from "@/lib/theme-dom";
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
  const raw = state.settings.theme;
  const theme: ThemeMode = isThemeMode(raw) ? raw : "light";

  return (
    <div className={cn("px-4 py-3", className)}>
      <p className="mb-2 text-[15px]">Theme</p>
      <div role="group" aria-label="App theme" className="flex rounded-xl bg-muted p-1">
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
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] transition-paper",
                active
                  ? "bg-background font-medium shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              {themeModeLabel(mode)}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
        System follows your device&apos;s light/dark setting. Shared links always open light
        unless the viewer switches them.
      </p>
    </div>
  );
}
