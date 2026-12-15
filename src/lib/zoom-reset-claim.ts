/**
 * Ctrl/Cmd+0 ownership (CodeRabbit, PR #78).
 *
 * Two window keydown handlers want Ctrl/Cmd+0: the desktop zoom reset
 * (global) and the notebook canvas fit-width (while a notebook is open).
 * Both listen on `window`, so `preventDefault()` cannot arbitrate and
 * listener registration order must not decide. Instead the notebook
 * claims the shortcut while mounted; the zoom handler stands down for
 * exactly as long as a claim is held and keeps the global reset
 * everywhere else.
 */
let claims = 0;

/** Claim Ctrl/Cmd+0; returns the release function (idempotent). */
export function claimZoomResetShortcut(): () => void {
  claims += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    claims = Math.max(0, claims - 1);
  };
}

export function isZoomResetClaimed(): boolean {
  return claims > 0;
}
