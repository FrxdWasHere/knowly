/**
 * Social profile display bits (Knowly 5.1 worker 4).
 *
 * `useProfiles` loads showcase rows for a set of user ids (friends, duel
 * opponents, league rows, feed authors) via `getProfilesByIds` and keeps a
 * `Map<userId, SocialProfile>` for rendering. `ProfileChip` renders an
 * avatar + display name from that map, falling back to a plain id label
 * while the row loads. Both degrade to "Signed out" / "Unavailable" states
 * instead of throwing — social is optional on top of the offline app.
 */
import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { getProfilesByIds } from "@/lib/social/profiles";
import type { SocialProfile } from "@/lib/social/types";
import { cn } from "@/lib/utils";

/**
 * Verified-account check mark. Render next to a display name whenever
 * the profile's `is_verified` flag is true — the flag is set only by
 * Fred in the Supabase dashboard, never by the account holder.
 */
export function VerifiedBadge({ className }: { className?: string }) {
  return (
    <span title="Verified by Knowly's operator" className="inline-flex shrink-0">
      <BadgeCheck
        className={cn("size-4 shrink-0 text-accent", className)}
        aria-label="Verified by Knowly's operator"
      />
    </span>
  );
}

export function useProfiles(userIds: string[]): {
  profiles: Map<string, SocialProfile>;
  loading: boolean;
  error: string | null;
} {
  const [profiles, setProfiles] = useState<Map<string, SocialProfile>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = [...new Set(userIds)].sort().join(",");
  useEffect(() => {
    const ids = [...new Set(userIds)].filter(Boolean);
    if (ids.length === 0) {
      setProfiles(new Map());
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void getProfilesByIds(ids).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setProfiles(new Map(result.data.map((p) => [p.id, p])));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { profiles, loading, error };
}

/** Display name for a user id ("You" for the signed-in user). */
export function profileName(
  profiles: Map<string, SocialProfile>,
  userId: string,
  myId?: string | null,
): string {
  if (myId && userId === myId) return "You";
  return profiles.get(userId)?.display_name ?? "Someone";
}

export function ProfileChip({
  profiles,
  userId,
  myId,
  size = "md",
}: {
  profiles: Map<string, SocialProfile>;
  userId: string;
  myId?: string | null;
  size?: "sm" | "md";
}) {
  const profile = profiles.get(userId);
  const name = profileName(profiles, userId, myId);
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full border border-border bg-primary/10",
          size === "sm" ? "size-7 text-xs" : "size-9 text-base",
        )}
        aria-hidden="true"
      >
        {profile?.avatar_emoji ?? name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="truncate text-sm font-medium">{name}</span>
      {profile?.is_verified ? <VerifiedBadge /> : null}
    </span>
  );
}
