/**
 * Shared-view theme toggle (decision 2). Shared views default to LIGHT
 * and never follow the viewer's app setting or OS — the recipient picks
 * explicitly, and the choice is stored in knowly.share-theme.v1.
 *
 * The toggle reads the APPLIED theme (documentElement) rather than the
 * store setting, because on a shared view the applied theme comes from
 * the override, not the setting. Clicking writes the override and
 * re-applies; the THEME_CHANGE_EVENT keeps the button in sync if the
 * theme changes elsewhere (e.g. the bootstrap script on load).
 */
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";
import {
  THEME_CHANGE_EVENT,
  applyThemeToRoot,
  setSharedThemeOverride,
} from "@/lib/theme-dom";

function appliedIsDark(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

export function SharedThemeToggle({ size = "default" }: { size?: "default" | "sm" }) {
  const { state } = useKnowly();
  const [isDark, setIsDark] = useState(appliedIsDark);

  useEffect(() => {
    const sync = () => setIsDark(appliedIsDark());
    sync();
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync);
  }, []);

  const toggle = () => {
    const next = isDark ? "light" : "dark";
    setSharedThemeOverride(next);
    applyThemeToRoot(state.settings);
    setIsDark(next === "dark");
  };

  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={toggle}
      aria-pressed={isDark}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      {isDark ? "Light" : "Dark"}
    </Button>
  );
}
