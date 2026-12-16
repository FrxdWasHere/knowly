import { Avatar } from "@astryxdesign/core/Avatar";

import { cn } from "@/lib/utils";

/**
 * A social profile avatar: Astryx Avatar for uploaded images and for
 * the initials fallback; the user's chosen emoji avatar stays theirs
 * (identity, not chrome decoration). Sized by the caller.
 */
export function SocialAvatar({
  avatarEmoji,
  avatarImage,
  displayName,
  size = "md",
  shape = "rounded",
  className,
}: {
  avatarEmoji: string;
  avatarImage: string | null | undefined;
  displayName: string;
  size?: "sm" | "md" | "lg";
  shape?: "rounded" | "circle";
  className?: string;
}) {
  const px = size === "sm" ? 36 : size === "lg" ? 64 : 48;
  const sizeClass =
    size === "sm" ? "size-9 text-lg" : size === "lg" ? "size-16 text-3xl" : "size-12 text-2xl";
  if (avatarImage || !avatarEmoji) {
    return (
      <Avatar
        src={avatarImage ?? undefined}
        name={displayName}
        size={px as 36 | 48 | 64}
        shape={shape}
        tooltip={false}
        className={cn("shrink-0 border border-border shadow-sheet", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center border border-border bg-primary/10 shadow-sheet",
        shape === "circle" ? "rounded-full" : "rounded-2xl",
        sizeClass,
        className,
      )}
    >
      {avatarEmoji}
    </span>
  );
}
