import { cn } from "@/lib/utils";

/**
 * A social profile avatar: a custom uploaded image when one exists, else
 * the emoji avatar. Bound Edition dress: a quiet coral wash behind the emoji (or the
 * uploaded image), hairline edge and sheet shadow — no sticker border
 * or offset shadow. Sized by the caller; callers may round it fully.
 */
export function SocialAvatar({
  avatarEmoji,
  avatarImage,
  displayName,
  size = "md",
  className,
}: {
  avatarEmoji: string;
  avatarImage: string | null | undefined;
  displayName: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeClass =
    size === "sm" ? "size-9 text-lg" : size === "lg" ? "size-16 text-3xl" : "size-12 text-2xl";
  if (avatarImage) {
    return (
      <img
        src={avatarImage}
        referrerPolicy="no-referrer"
        alt={`${displayName}'s avatar`}
        className={cn(
          "shrink-0 rounded-2xl border border-border object-cover shadow-sheet",
          sizeClass,
          className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-2xl border border-border bg-primary/10 shadow-sheet",
        sizeClass,
        className,
      )}
    >
      {avatarEmoji || "🌊"}
    </span>
  );
}
