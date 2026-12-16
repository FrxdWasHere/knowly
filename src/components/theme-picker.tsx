import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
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
      <SegmentedControl
        value={theme}
        onChange={(next) => updateSettings({ theme: next as ThemeMode })}
        label="App theme"
        layout="fill"
      >
        {THEME_MODES.map((mode) => {
          const Icon = MODE_ICONS[mode];
          return (
            <SegmentedControlItem
              key={mode}
              value={mode}
              label={themeModeLabel(mode)}
              icon={<Icon className="size-4" aria-hidden />}
            />
          );
        })}
      </SegmentedControl>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">
        System follows your device&apos;s light/dark setting. Shared links always open light unless
        the viewer switches them.
      </p>
    </div>
  );
}
