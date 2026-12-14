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
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `"smooth"` normally, `"auto"` (instant) under reduced motion. */
export function smoothScrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}
