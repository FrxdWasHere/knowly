import { useMemo } from "react";

/**
 * Hook to get a safely renderable avatar URL.
 * Returns a local image data URL, a trusted Google profile photo URL,
 * or an image from this project's own Supabase Storage bucket
 * (uploaded banners / group icons, 5.2.3). Anything else is rejected
 * — the allowlist stays explicit, never any host.
 */
export function useAvatarUrl(avatarImage: string | null | undefined): string | null {
  return useMemo(() => {
    if (!avatarImage) return null;
    if (avatarImage.startsWith("data:image/")) return avatarImage;
    try {
      const url = new URL(avatarImage);
      if (
        url.protocol === "https:" &&
        (url.hostname === "googleusercontent.com" ||
          url.hostname.endsWith(".googleusercontent.com"))
      ) {
        return url.href;
      }
      const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
      if (supabaseUrl && url.protocol === "https:") {
        const supabaseHost = new URL(supabaseUrl).hostname;
        if (
          url.hostname === supabaseHost &&
          url.pathname.startsWith("/storage/v1/object/public/")
        ) {
          return url.href;
        }
      }
    } catch {
      return null;
    }
    return null;
  }, [avatarImage]);
}
