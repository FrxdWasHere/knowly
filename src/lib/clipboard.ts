/**
 * Copy text to the clipboard without ever rejecting.
 *
 * The Clipboard API rejects when permission is denied, the document is
 * not focused, or the page is not in a secure context — all reachable
 * from an ordinary button click (found by the v6 exhaustive
 * click-through: "Copy prompt" in exams.forge threw an unhandled
 * PAGEERROR, and fire-and-forget call sites toasted "copied" anyway).
 * Callers must toast success only when this resolves true.
 *
 * Falls back to a temporary textarea + execCommand("copy") for older
 * browsers (Chromium 109 floor included) and denied permissions.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea path.
  }
  try {
    if (typeof document === "undefined") return false;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.select();
      return document.execCommand("copy");
    } finally {
      textarea.remove();
    }
  } catch {
    return false;
  }
}
