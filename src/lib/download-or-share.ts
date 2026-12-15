/**
 * Saving files on every platform — fix #18.
 *
 * iOS Safari and WebViews ignore the `download` attribute on blob URLs, so
 * a plain anchor download opens the file in a tab (or fails) instead of
 * saving it. On those devices the native share sheet is the working path:
 * `navigator.share({ files })` offers Save to Files, AirDrop, and so on.
 *
 * Desktop behaviour is unchanged: browsers that honour `a.download` keep
 * getting the plain anchor download. The share sheet is only used on iOS
 * and Android WebView, where the anchor download is known-broken.
 */

export type DownloadResult = "shared" | "downloaded" | "download-requested" | "cancelled";

/**
 * True for the devices where an anchor download is known-broken: iPhones
 * and iPads (including iPadOS 13+, which reports itself as Macintosh — the
 * touch check is the same one `src/components/app-install.tsx` uses) and
 * Android WebView (`; wv)` in the UA; regular Android Chrome downloads
 * fine, so it stays on the anchor path). Pure so it can be unit-tested
 * without a browser.
 */
export function shouldUseShareSheet(userAgent: string, maxTouchPoints: number): boolean {
  const isIos =
    /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  const isAndroidWebView = /Android/.test(userAgent) && /; wv\)/.test(userAgent);
  return isIos || isAndroidWebView;
}

function isShareFirstDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return shouldUseShareSheet(navigator.userAgent, navigator.maxTouchPoints);
}

/**
 * The plain anchor download every export used before — unchanged
 * behaviour. The anchor must be in the DOM for older Safari, and the
 * object URL is revoked only after a short delay so the download is not
 * aborted in browsers that revoke eagerly.
 */
export function downloadViaAnchor(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isShareAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/**
 * Save a blob: native share sheet on iOS / Android WebView, plain anchor
 * download everywhere else. Returns whether the file was shared,
 * downloaded, merely download-requested, or the user dismissed the share
 * sheet. "download-requested" is the share-first fallback: the anchor was
 * clicked on a device known to ignore `a.download`, so a saved file is
 * not confirmed and callers must not claim one.
 *
 * Never resolves "shared" unless the share actually completed. If the
 * share sheet can't be used (file type rejected, or the call lost the
 * user gesture after a long async export) it falls back to the anchor
 * download instead of failing. A dismissed sheet reports "cancelled" and
 * does not fall back to a download the user didn't ask for.
 */
export async function downloadOrShare(blob: Blob, filename: string): Promise<DownloadResult> {
  const shareFirst = isShareFirstDevice();
  if (shareFirst && typeof navigator.share === "function") {
    try {
      const file = new File([blob], filename, {
        type: blob.type || "application/octet-stream",
      });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return "shared";
      }
    } catch (error) {
      if (isShareAbort(error)) return "cancelled";
      // Fall through to the anchor download below.
    }
  }
  downloadViaAnchor(blob, filename);
  return shareFirst ? "download-requested" : "downloaded";
}

/**
 * Convert a `data:` URL (for example a PNG from canvas) to a Blob,
 * synchronously — no `fetch`, so the share call that follows still runs
 * inside the tap's user gesture.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const header = comma === -1 ? "" : dataUrl.slice(0, comma);
  const data = comma === -1 ? "" : dataUrl.slice(comma + 1);
  const mime = header.match(/data:([^;,]+)/)?.[1] ?? "";
  if (/;base64/i.test(header)) {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(data)], { type: mime });
}

/** Share-or-download a `data:` URL under the given filename. */
export function downloadDataUrlBlob(dataUrl: string, filename: string): Promise<DownloadResult> {
  return downloadOrShare(dataUrlToBlob(dataUrl), filename);
}
