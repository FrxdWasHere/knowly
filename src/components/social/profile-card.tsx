/**
 * Discord-style profile card (Knowly 5.2.1).
 *
 * Layout follows Discord's full profile as documented in Discord support
 * ("Custom Profiles") and profile mockups — banner across the top, a
 * circular avatar overlapping the banner with a status dot, display name
 * + username + badges below, then small-caps sections: ABOUT ME, current
 * activity, MEMBER SINCE, and the XP / streak showcase. Knowly's own
 * look throughout: theme tokens only (no hardcoded light-only colours),
 * Knowly coral/grape palette, no Discord branding or assets.
 *
 * Pure presentational component (props in, markup out) so it renders
 * with renderToStaticMarkup in node tests. Live activity is NEVER faked:
 * `activity` is null unless the caller genuinely has a current study
 * room or a recent feed event — see the social-profile page. Status is
 * "offline" unless the caller knows otherwise (own page: signed in =
 * online). Profile effects are pure CSS overlays; Potato Mode and
 * reduced-motion hide them entirely (see src/styles.css).
 */
import { BookOpen, Flame, Trophy, Zap } from "lucide-react";
import { VerifiedBadge } from "./profile-chip";
import {
  normalizeProfileCustomization,
  resolveAvatarFrameStyle,
  resolveBannerBackground,
  resolveNameplateStyle,
  resolveProfileEffectClass,
} from "@/lib/social/profile-customization";
import type { SocialProfile } from "@/lib/social/types";
import { cn } from "@/lib/utils";

export type ProfileStatus = "online" | "offline";

/** Genuinely-known activity — never invented by this component. */
export interface ProfileActivity {
  /** "study-room": in a study room right now. "recent": latest feed event. */
  kind: "study-room" | "recent";
  /** e.g. "Studying in Math grind" or "Finished Biology deck". */
  title: string;
  /** Studying text / deck title / duel result, when known. */
  detail?: string | null;
  /** Focus start / event time, for the elapsed label. */
  startedAt?: string | null;
}

function elapsedLabel(startedAt: string | null | undefined): string | null {
  if (!startedAt) return null;
  const ms = Date.now() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m elapsed`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m elapsed`;
  return `${Math.floor(hours / 24)}d elapsed`;
}

const STATUS_DOT: Record<ProfileStatus, string> = {
  online: "#22c55e",
  offline: "#6b7280",
};

export function ProfileCard({
  profile,
  avatarUrl,
  status = "offline",
  activity = null,
  friendsCount = null,
  mutualFriends = null,
}: {
  profile: SocialProfile;
  /** Resolved avatar image URL (useAvatarUrl), or null for the emoji avatar. */
  avatarUrl?: string | null;
  status?: ProfileStatus;
  activity?: ProfileActivity | null;
  /** Own profile: how many friends I have. Omit when unknown. */
  friendsCount?: number | null;
  /** Viewing someone else: friends we share. Omit when unknown. */
  mutualFriends?: number | null;
}) {
  const custom = normalizeProfileCustomization(profile);
  const effectClass = resolveProfileEffectClass(custom.profileEffect);
  const nameplateStyle = resolveNameplateStyle(custom.nameplate, custom.themeColor);
  const frameStyle = resolveAvatarFrameStyle(custom.avatarFrame, custom.themeColor);
  const memberSince = new Date(profile.created_at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const elapsed = elapsedLabel(activity?.startedAt);
  const showcase = [
    { icon: Zap, label: "Total XP", value: profile.total_xp },
    { icon: Flame, label: "Current streak", value: profile.current_streak, suffix: " days" },
    { icon: Trophy, label: "Longest streak", value: profile.longest_streak, suffix: " days" },
  ];

  return (
    <article className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
      {/* Banner — Discord puts the image/colour across the whole top. */}
      <div className="relative h-28 sm:h-32" style={resolveBannerBackground(custom.banner)}>
        {effectClass ? <div aria-hidden className={cn(effectClass, "absolute inset-0")} /> : null}
      </div>

      <div className="px-4 pb-4 sm:px-5">
        {/* Avatar overlapping the banner, status dot on its corner. */}
        <div className="relative -mt-10 mb-3 flex items-end justify-between">
          <div className="relative">
            <div
              className="rounded-full border-4 border-solid bg-card"
              style={{ borderColor: "var(--card)" }}
            >
              <div
                className="grid size-20 place-items-center overflow-hidden rounded-full"
                style={frameStyle ?? undefined}
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={`${profile.display_name}'s avatar`}
                    className="size-20 rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-20 place-items-center rounded-full bg-primary/10 text-4xl"
                  >
                    {profile.avatar_emoji || "🌊"}
                  </span>
                )}
              </div>
            </div>
            <span
              aria-label={status === "online" ? "Online" : "Offline"}
              title={status === "online" ? "Online" : "Offline"}
              className="absolute bottom-1 right-1 size-5 rounded-full border-[3px] border-solid"
              style={{ backgroundColor: STATUS_DOT[status], borderColor: "var(--card)" }}
            />
          </div>
          <p className="pb-1 text-xs font-medium text-muted-foreground">
            {status === "online" ? "● Online" : "○ Offline"}
          </p>
        </div>

        {/* Names + badges — display name big, username muted below it. */}
        <div>
          <p className="flex flex-wrap items-center gap-1.5 font-display text-2xl font-bold leading-tight">
            <span style={nameplateStyle ?? undefined}>{profile.display_name}</span>
            {profile.is_verified ? <VerifiedBadge /> : null}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {profile.username ? `@${profile.username}` : "No username claimed yet"}
            {[profile.school, profile.grade_level].filter(Boolean).join(" · ")
              ? ` · ${[profile.school, profile.grade_level].filter(Boolean).join(" · ")}`
              : ""}
          </p>
        </div>

        {/* About Me — Discord caps this at 190 characters. */}
        <section className="mt-4">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            About Me
          </h3>
          <p className="mt-1 text-sm leading-6">
            {custom.bio ? (
              custom.bio
            ) : (
              <span className="text-muted-foreground">
                No bio yet — tell your friends a little about you.
              </span>
            )}
          </p>
        </section>

        {/* Activity — only when genuinely known; never a fake presence. */}
        {activity ? (
          <section className="mt-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {activity.kind === "study-room" ? "Current Activity" : "Recent Activity"}
            </h3>
            <div
              className="mt-1.5 flex items-start gap-3 rounded-2xl border border-border bg-surface px-3 py-2.5"
              style={{ borderLeftWidth: 3, borderLeftColor: custom.themeColor }}
            >
              <BookOpen
                className="mt-0.5 size-5 shrink-0"
                style={{ color: custom.themeColor }}
                aria-hidden
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{activity.title}</p>
                {activity.detail ? (
                  <p className="truncate text-[13px] text-muted-foreground">{activity.detail}</p>
                ) : null}
                {elapsed ? <p className="mt-0.5 text-xs text-muted-foreground">{elapsed}</p> : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* Social context — member since, friends / mutual friends. */}
        <section className="mt-4">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Member Since
          </h3>
          <p className="mt-1 text-sm">
            {memberSince}
            {mutualFriends !== null ? (
              <span className="text-muted-foreground">
                {" "}
                · {mutualFriends} mutual friend{mutualFriends === 1 ? "" : "s"}
              </span>
            ) : friendsCount !== null ? (
              <span className="text-muted-foreground">
                {" "}
                · {friendsCount} friend{friendsCount === 1 ? "" : "s"}
              </span>
            ) : null}
          </p>
        </section>

        {/* Showcase — Knowly's answer to Discord's roles/badges row. */}
        <section className="mt-4">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Showcase
          </h3>
          <div className="mt-1.5 grid grid-cols-3 divide-x divide-border rounded-2xl border border-border bg-surface">
            {showcase.map(({ icon: Icon, label, value, suffix }) => (
              <div key={label} className="px-3 py-3 text-center">
                <Icon className="mx-auto size-4" style={{ color: custom.themeColor }} aria-hidden />
                <p className="mt-1.5 font-display text-lg font-bold tabular-nums">
                  {value.toLocaleString()}
                  {suffix ?? ""}
                </p>
                <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </article>
  );
}
