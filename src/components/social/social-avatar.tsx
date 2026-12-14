import { cn } from "@/lib/utils";

/**
 * A social profile avatar: a custom uploaded image when one exists, else
 * the emoji avatar. Same look as the Settings profile banner, sized by
 * the caller.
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
          "shrink-0 rounded-lg border-[3px] border-border object-cover shadow-[3px_3px_0_0_var(--shadow-ink)]",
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
        "grid shrink-0 place-items-center rounded-lg border-[3px] border-border bg-block-lemon text-ink shadow-[3px_3px_0_0_var(--shadow-ink)]",
        sizeClass,
        className,
      )}
    >
      {avatarEmoji || "🌊"}
    </span>
  );
}
