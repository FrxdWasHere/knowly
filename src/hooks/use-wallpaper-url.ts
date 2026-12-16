/**
 * Settings store a data URL for the wallpaper. This hook exists so the
 * rest of the UI can keep asking for a renderable URL without caring
 * how the image is stored.
 */
import { isSafeImageDataUrl } from "@/lib/safe-url";

export function useWallpaperUrl(value: string | null): string | null {
  // Imported backups can carry any string here; only raster data URLs
  // may reach url(...) in the shell (CSS-injection guard).
  return isSafeImageDataUrl(value) ? value : null;
}
