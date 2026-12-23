/**
 * Reduced-motion checks for JS-driven motion.
 *
 * The global CSS rule in `styles.css` neutralises CSS animation and
 * transition durations under `prefers-reduced-motion`, but it cannot
 * reach imperative scrolling: `scrollIntoView({ behavior: "smooth" })`
 * and friends ignore the preference unless the call site checks. Route
 * every smooth scroll through `smoothScrollBehavior()` so the
 * preference is honoured in one place.
 */

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  // The in-app Reduce Motion setting and Potato Mode paint
  // `.reduce-motion` / `.potato-mode` on <html> (theme-dom.ts) and the
  // CSS rules still every animation — but imperative smooth scrolling
  // kept gliding for exactly the users who asked Knowly itself to stop
  // moving, because only the OS preference was checked here.
  const root = typeof document !== "undefined" ? document.documentElement : null;
  if (root?.classList.contains("reduce-motion") || root?.classList.contains("potato-mode")) {
    return true;
  }
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `"smooth"` normally, `"auto"` (instant) under reduced motion. */
export function smoothScrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}
