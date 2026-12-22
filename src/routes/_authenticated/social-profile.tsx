import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Flame, Palette, Trophy, Upload, Users, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { AvatarCropDialog } from "@/components/avatar-crop-dialog";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { ProfileCard, type ProfileActivity } from "@/components/social/profile-card";
import { SocialAvatar } from "@/components/social/social-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AVATAR_EMOJIS, GRADE_LEVELS, STUDY_REASONS, SUBJECT_SUGGESTIONS } from "@/lib/defaults";
import { fileToAvatarDataUrl } from "@/lib/avatar-store";
import { describeSocialError, suggestUsername } from "@/lib/friends-ui";
import { validateUsername } from "@/lib/social/usernames";
import {
  ACCENT_PRESETS,
  AVATAR_FRAMES,
  BANNER_PRESETS,
  BIO_MAX_LENGTH,
  DEFAULT_CUSTOMIZATION,
  NAMEPLATES,
  PROFILE_EFFECTS,
  isValidBannerValue,
  normalizeBio,
  normalizeProfileCustomization,
  type AvatarFrameId,
  type NameplateId,
  type ProfileEffectId,
} from "@/lib/social/profile-customization";
import {
  claimUsername,
  ensureInviteCode,
  getFriendIds,
  getFriendsFeed,
  getMyProfile,
  isSocialConfigured,
  listMyStudyRooms,
  lookupByUsername,
  syncShowcaseStats,
  updateMyProfileCustomization,
  uploadBannerImage,
  upsertMyProfile,
  validateImageFile,
} from "@/lib/social";
import { isMemberAway, studyingLabel } from "@/lib/social/study-room-logic";
import { rivalrySeasonLabel } from "@/lib/social-helpers";
import { demoUpdateMyProfile } from "@/lib/social/demo-social";
import { generateInviteCode } from "@/lib/social/invite-codes";
import type { ActivityEvent, SocialProfile } from "@/lib/social/types";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { useAuth } from "@/store/auth-context";
import { useKnowly } from "@/store/knowly";
import { currentStreak } from "@/lib/gamification";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/social-profile")({
  head: () => ({
    meta: [
      { title: "My social profile — Knowly" },
      {
        name: "description",
        content:
          "Your Knowly identity for friends: display name, username, avatar and the XP and streak showcase your friends see.",
      },
      { property: "og:title", content: "My social profile — Knowly" },
      {
        property: "og:description",
        content: "Display name, username, avatar and showcase for friends.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <SocialProfilePage />
    </AppPage>
  ),
});

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "press min-h-11 rounded-full border border-border bg-surface px-4 py-2 text-[13px] font-medium transition-paper hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary",
        active && "border-primary/60 bg-primary/10 text-primary",
      )}
    >
      {children}
    </button>
  );
}

/** Card header rhythm shared by the profile sections (Phase 6). */
function SectionHead({
  eyebrow,
  title,
  description,
  icon,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="border-b border-border px-5 py-5 sm:px-6">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-1.5 flex items-center gap-3 font-display text-lg font-semibold tracking-tight">
        {icon}
        {title}
      </h2>
      {description && (
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{description}</p>
      )}
    </div>
  );
}

/** Turn my latest feed event into the card's "Recent Activity" line. */
function recentActivityFromEvent(event: ActivityEvent): ProfileActivity {
  switch (event.action_type) {
    case "quiz_completed":
      return {
        kind: "recent",
        title: event.deck_title ? `Finished a quiz on ${event.deck_title}` : "Finished a quiz",
        detail: event.percentage !== null ? `Scored ${event.percentage}%` : null,
        startedAt: event.created_at,
      };
    case "deck_finished":
      return {
        kind: "recent",
        title: event.deck_title ? `Finished ${event.deck_title}` : "Finished a deck",
        detail: event.percentage !== null ? `Scored ${event.percentage}%` : null,
        startedAt: event.created_at,
      };
    case "streak_milestone":
      return {
        kind: "recent",
        title:
          event.score !== null ? `Reached a ${event.score}-day streak` : "Hit a streak milestone",
        startedAt: event.created_at,
      };
    case "duel_won":
      return {
        kind: "recent",
        title: event.deck_title ? `Won a duel on ${event.deck_title}` : "Won a duel",
        startedAt: event.created_at,
      };
    case "duel_completed":
      return {
        kind: "recent",
        title: event.deck_title ? `Finished a duel on ${event.deck_title}` : "Finished a duel",
        startedAt: event.created_at,
      };
    case "level_up":
      return { kind: "recent", title: "Levelled up", startedAt: event.created_at };
    case "deck_published":
      return {
        kind: "recent",
        title: event.deck_title ? `Published ${event.deck_title}` : "Published a deck",
        startedAt: event.created_at,
      };
    case "live_room":
      return {
        kind: "recent",
        title: event.deck_title
          ? `Finished a live room on ${event.deck_title}`
          : "Finished a live room",
        startedAt: event.created_at,
      };
    // Features 138 / 140: the new season-end and room-recap events.
    case "rivalry_season_ended":
      return {
        kind: "recent",
        title: event.result_ref
          ? `Ended the ${rivalrySeasonLabel(event.result_ref)} rivalry season`
          : "Ended a rivalry season",
        detail:
          event.score !== null
            ? `${event.score} ${event.score === 1 ? "duel" : "duels"} · ${event.percentage ?? 0}% wins`
            : null,
        startedAt: event.created_at,
      };
    case "study_room_recap":
      return {
        kind: "recent",
        title: event.deck_title
          ? `Wrapped up a study room — ${event.deck_title}`
          : "Wrapped up a study room",
        detail: event.score !== null ? `${event.score} min focused` : null,
        startedAt: event.created_at,
      };
  }
}

function SocialProfilePage() {
  const { state, updateSettings, setAvatar } = useKnowly();
  const { user, isDemoSession } = useAuth();
  const s = state.settings;
  const progress = state.progress;
  const configured = isSocialConfigured();

  // Draft state starts from local Settings — local stays the source of truth
  // offline, and the server copy is synced from it on save.
  const [displayName, setDisplayName] = useState(s.displayName);
  const [avatarEmoji, setAvatarEmoji] = useState(s.avatarEmoji);
  const [avatarImage, setAvatarImage] = useState<string | null>(s.avatarImage);
  const [gradeLevel, setGradeLevel] = useState(s.gradeLevel);
  const [school, setSchool] = useState(s.school);
  const [focusSubjects, setFocusSubjects] = useState<string[]>(s.focusSubjects);
  const [studyReason, setStudyReason] = useState(s.studyReason);
  const [dailyGoal, setDailyGoal] = useState(s.dailyGoal);

  const [myProfile, setMyProfile] = useState<SocialProfile | null>(null);
  const [username, setUsername] = useState("");
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameCheck, setUsernameCheck] = useState<string | null>(null);
  const [checkingUsername, setCheckingUsername] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadedProfile, setLoadedProfile] = useState(false);

  // 5.2.1 Discord-style customization — free for everyone. Draft state
  // starts at the defaults and hydrates from the server row when it loads.
  const [bio, setBio] = useState("");
  const [banner, setBanner] = useState(DEFAULT_CUSTOMIZATION.banner);
  const [bannerUrl, setBannerUrl] = useState("");
  const [bannerUploadBusy, setBannerUploadBusy] = useState(false);
  const [bannerUploadError, setBannerUploadError] = useState<string | null>(null);
  const bannerUploadRef = useRef<HTMLInputElement>(null);
  const [themeColor, setThemeColor] = useState(DEFAULT_CUSTOMIZATION.themeColor);
  const [avatarFrame, setAvatarFrame] = useState<AvatarFrameId>(DEFAULT_CUSTOMIZATION.avatarFrame);
  const [nameplate, setNameplate] = useState<NameplateId>(DEFAULT_CUSTOMIZATION.nameplate);
  const [profileEffect, setProfileEffect] = useState<ProfileEffectId>(
    DEFAULT_CUSTOMIZATION.profileEffect,
  );

  // Live activity + friends count for the card. Activity is only ever
  // what the app genuinely knows: a study room I am in right now (fresh
  // heartbeat), else my latest feed event. No presence is ever faked.
  const [activity, setActivity] = useState<ProfileActivity | null>(null);
  const [friendsCount, setFriendsCount] = useState<number | null>(null);
  const [loadedActivity, setLoadedActivity] = useState(false);

  const avatarUrl = useAvatarUrl(avatarImage);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [pendingCropImage, setPendingCropImage] = useState<string | null>(null);

  useEffect(() => {
    // A demo session counts as signed in here: the demo blob is Alex's
    // profile, so the page hydrates from it exactly like the server row.
    if (loadedProfile) return;
    if (!user && !isDemoSession) return;
    if (!configured && !isDemoSession) return;
    let cancelled = false;
    void getMyProfile().then((result) => {
      if (cancelled) return;
      setLoadedProfile(true);
      if (result.ok && result.data) {
        setMyProfile(result.data);
        setUsername(result.data.username ?? "");
        const custom = normalizeProfileCustomization(result.data);
        setBio(custom.bio);
        setBanner(custom.banner);
        setBannerUrl(custom.banner.startsWith("http") ? custom.banner : "");
        setThemeColor(custom.themeColor);
        setAvatarFrame(custom.avatarFrame);
        setNameplate(custom.nameplate);
        setProfileEffect(custom.profileEffect);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [configured, user, isDemoSession, loadedProfile]);

  // Live activity + friends count, loaded once the profile is in. A study
  // room I am sitting in (heartbeat fresher than 3 minutes) wins; otherwise
  // the latest of my own feed events is the recent activity. Either can
  // fail quietly — the card simply shows no activity section.
  useEffect(() => {
    if (!loadedProfile || loadedActivity) return;
    if (!user && !isDemoSession) return;
    if (!configured && !isDemoSession) return;
    let cancelled = false;
    setLoadedActivity(true);
    void (async () => {
      const [rooms, friends] = await Promise.all([listMyStudyRooms(), getFriendIds()]);
      if (cancelled) return;
      if (friends.ok) setFriendsCount(friends.data.length);
      if (rooms.ok) {
        const hereNow = rooms.data.find((j) => !isMemberAway(j.member.last_seen));
        if (hereNow) {
          setActivity({
            kind: "study-room",
            title: `Studying in ${hereNow.room.title}`,
            detail: studyingLabel(hereNow.member),
            startedAt: hereNow.room.focus_started_at ?? hereNow.member.joined_at,
          });
          return;
        }
      }
      const feed = await getFriendsFeed(20);
      if (cancelled || !feed.ok) return;
      const mine = feed.data.find((item) => item.is_me);
      if (mine) setActivity(recentActivityFromEvent(mine.event));
    })();
    return () => {
      cancelled = true;
    };
  }, [configured, user, isDemoSession, loadedProfile, loadedActivity]);

  const usernameValidation = validateUsername(username);

  const checkAvailability = async () => {
    if (!usernameValidation.ok) {
      setUsernameError(usernameValidation.error);
      setUsernameCheck(null);
      return;
    }
    if (myProfile?.username === usernameValidation.normalized) {
      setUsernameCheck("That's your current username.");
      setUsernameError(null);
      return;
    }
    setCheckingUsername(true);
    const result = await lookupByUsername(usernameValidation.normalized);
    setCheckingUsername(false);
    if (!result.ok) {
      setUsernameError(describeSocialError(result.error, result.message));
      setUsernameCheck(null);
      return;
    }
    if (result.data) {
      setUsernameError(`@${usernameValidation.normalized} is already taken.`);
      setUsernameCheck(null);
    } else {
      setUsernameError(null);
      setUsernameCheck(`@${usernameValidation.normalized} is available.`);
    }
  };

  // Banner file upload (5.2.3): JPEG/PNG/WebP/GIF, 5 MB max, into the
  // knowly-images bucket (5.2.3 migration §3). The uploaded URL becomes
  // the draft banner — it only persists when the page is saved, like
  // the presets and the URL field. If the bucket isn't set up yet the
  // upload fails honestly and says so instead of faking it.
  const handleBannerFile = async (file: File | undefined) => {
    if (!file) return;
    setBannerUploadError(null);
    const valid = validateImageFile(file);
    if (!valid.ok) {
      setBannerUploadError(valid.error);
      return;
    }
    setBannerUploadBusy(true);
    const uploaded = await uploadBannerImage(file);
    setBannerUploadBusy(false);
    if (!uploaded.ok) {
      setBannerUploadError(describeSocialError(uploaded.error, uploaded.message));
      return;
    }
    setBanner(uploaded.data);
    setBannerUrl(uploaded.data);
    toast.success("Banner uploaded — save below to keep it.");
  };

  const save = async () => {
    setSaveError(null);
    setUsernameError(null);
    const name = displayName.trim();
    // Local first: local Settings stay the source of truth offline.
    updateSettings({
      displayName: name,
      avatarEmoji,
      gradeLevel,
      school: school.trim(),
      focusSubjects,
      studyReason,
      dailyGoal,
    });
    if (avatarImage !== s.avatarImage) setAvatar(avatarImage);

    // Demo session: keep the demo blob's profile in step with the local
    // edit instead of the Supabase upsert — the demo never touches the
    // network, and the username claim routes to the demo dataset too.
    if (isDemoSession) {
      setSaving(true);
      const updated = demoUpdateMyProfile({
        display_name: name || "Student",
        avatar_emoji: avatarEmoji,
        avatar_image: avatarImage,
        grade_level: gradeLevel,
        school: school.trim(),
        bio: normalizeBio(bio),
        banner,
        theme_color: themeColor,
        avatar_frame: avatarFrame,
        nameplate,
        profile_effect: profileEffect,
      });
      if (!updated.ok) {
        setSaving(false);
        setSaveError(
          `Saved on this device, but the demo profile couldn't be updated: ${describeSocialError(updated.error, updated.message)}`,
        );
        return;
      }
      setMyProfile(updated.data);

      // Username is claimed separately so a settings sync can never clobber it.
      const normalized = username.trim() ? suggestUsername(username) : "";
      if (normalized && normalized !== updated.data.username) {
        const claimed = await claimUsername(normalized);
        if (!claimed.ok) {
          setSaving(false);
          setUsernameError(
            claimed.error === "conflict"
              ? `That username is already taken.`
              : describeSocialError(claimed.error, claimed.message),
          );
          setSaveError("Everything else saved — only the username needs another try.");
          return;
        }
        setMyProfile(claimed.data);
        setUsername(claimed.data.username ?? normalized);
      }
      setSaving(false);
      toast.success("Profile saved in the demo", {
        description: "Your demo friends see this profile — it stays on this device.",
      });
      return;
    }

    if (!configured || !user) {
      toast.success("Profile saved on this device", {
        description: "Sign in with Supabase configured to share it with friends.",
      });
      return;
    }

    setSaving(true);
    const upserted = await upsertMyProfile({
      display_name: name || "Student",
      avatar_emoji: avatarEmoji,
      avatar_image: avatarImage,
      grade_level: gradeLevel,
      school: school.trim(),
      study_reason: studyReason || undefined,
      focus_subjects: focusSubjects,
      daily_goal: dailyGoal,
    });
    if (!upserted.ok) {
      setSaving(false);
      setSaveError(
        `Saved on this device, but the online profile couldn't be saved: ${describeSocialError(upserted.error, upserted.message)}`,
      );
      return;
    }
    setMyProfile(upserted.data);

    // Username is claimed separately so a settings sync can never clobber it.
    const normalized = username.trim() ? suggestUsername(username) : "";
    if (normalized && normalized !== upserted.data.username) {
      const claimed = await claimUsername(normalized);
      if (!claimed.ok) {
        setSaving(false);
        setUsernameError(
          claimed.error === "conflict"
            ? `That username is already taken.`
            : describeSocialError(claimed.error, claimed.message),
        );
        setSaveError("Everything else saved — only the username needs another try.");
        return;
      }
      setMyProfile(claimed.data);
      setUsername(claimed.data.username ?? normalized);
    }

    // Everyone with a profile gets an invite code to share.
    const code = await ensureInviteCode(() => generateInviteCode());
    if (!code.ok) {
      setSaving(false);
      setSaveError(
        `Profile saved, but your invite code couldn't be created: ${describeSocialError(code.error, code.message)}`,
      );
      return;
    }

    const synced = await syncShowcaseStats({
      total_xp: progress.xp,
      current_streak: currentStreak(progress),
      longest_streak: progress.longestStreak,
    });
    if (!synced.ok) {
      setSaving(false);
      toast.success("Profile saved", {
        description:
          "Your XP and streak showcase didn't sync this time — it will on the next save.",
      });
      return;
    }

    // Customization saves separately (see updateMyProfileCustomization):
    // the six columns only exist after the 5.2.1 migration, and a failed
    // customization save must never undo the profile save above.
    const customized = await updateMyProfileCustomization({
      bio: normalizeBio(bio),
      banner,
      theme_color: themeColor,
      avatar_frame: avatarFrame,
      nameplate,
      profile_effect: profileEffect,
    });
    setSaving(false);
    if (!customized.ok) {
      toast.success("Profile saved", {
        description:
          customized.error === "unavailable"
            ? "Your new look is saved on this device — it'll sync to your friends once the 5.2.1 update lands."
            : `Your new look didn't sync online this time: ${describeSocialError(customized.error, customized.message)}`,
      });
      return;
    }
    setMyProfile(customized.data);
    toast.success("Social profile saved", {
      description: "Your friends will see your new name, avatar, look and showcase.",
    });
  };

  const showcase: { icon: typeof Zap; label: string; value: number; suffix?: string }[] = [
    { icon: Zap, label: "Total XP", value: progress.xp },
    { icon: Flame, label: "Current streak", value: currentStreak(progress), suffix: " days" },
    { icon: Trophy, label: "Longest streak", value: progress.longestStreak, suffix: " days" },
  ];

  // Live preview for the card above the editor: the server row merged
  // with the local drafts, so every picker updates the card instantly.
  const previewProfile: SocialProfile = {
    id: myProfile?.id ?? user?.id ?? "local",
    username: myProfile?.username ?? (username.trim() ? suggestUsername(username) : null),
    display_name: displayName.trim() || "Student",
    avatar_emoji: avatarEmoji,
    avatar_image: avatarImage,
    is_verified: myProfile?.is_verified ?? false,
    total_xp: progress.xp,
    current_streak: currentStreak(progress),
    longest_streak: progress.longestStreak,
    grade_level: gradeLevel,
    school: school.trim(),
    created_at: myProfile?.created_at ?? new Date().toISOString(),
    updated_at: myProfile?.updated_at ?? new Date().toISOString(),
    bio: normalizeBio(bio),
    banner,
    theme_color: themeColor,
    avatar_frame: avatarFrame,
    nameplate,
    profile_effect: profileEffect,
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Social"
        title="My social profile"
        description="Your Discord-style profile card — banner, avatar, About Me and live activity — with free customization for everyone. It starts from your local profile and syncs online when you're signed in."
        action={
          <Link to="/friends">
            <Button variant="outline" size="sm">
              <Users /> Friends
            </Button>
          </Link>
        }
      />

      <div className="space-y-8">
        {!configured && (
          <div className="panel p-5 sm:p-6">
            <p className="text-sm leading-6 text-muted-foreground">
              Supabase isn&apos;t configured on this device, so this profile is saved locally only.
              It will sync to your friends once social is set up and you&apos;re signed in.
            </p>
          </div>
        )}
        {configured && !user && !isDemoSession && (
          <div className="panel p-5 sm:p-6">
            <p className="text-sm leading-6 text-muted-foreground">
              You&apos;re not signed in, so this profile is saved locally only.{" "}
              <Link
                to="/account"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Sign in
              </Link>{" "}
              to share it with friends.
            </p>
          </div>
        )}

        {/* Live preview — what your friends see, as you edit it. */}
        <section aria-label="Profile card preview" className="panel dot-grid-soft p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="eyebrow">Live preview</p>
            <span className="chip font-mono tabular-nums">
              {user || isDemoSession ? "Online" : "Offline"}
              {friendsCount !== null && ` · ${friendsCount} friend${friendsCount === 1 ? "" : "s"}`}
            </span>
          </div>
          <div className="anim-fade-in">
            <ProfileCard
              profile={previewProfile}
              avatarUrl={avatarUrl}
              status={user || isDemoSession ? "online" : "offline"}
              activity={activity}
              friendsCount={friendsCount}
            />
          </div>
          <p className="mt-4 text-center text-xs leading-5 text-muted-foreground">
            Live preview — change anything below and the card updates instantly.
          </p>
        </section>

        {/* Identity */}
        <section className="panel overflow-hidden">
          <SectionHead
            eyebrow="Who you are"
            title="Identity"
            description="Name, username and avatar — the parts friends recognise first."
          />
          <div className="space-y-6 px-5 py-6 sm:px-6">
            <div className="panel-quiet flex flex-wrap items-center gap-4 px-5 py-4">
              <SocialAvatar
                avatarEmoji={avatarEmoji}
                avatarImage={avatarUrl}
                displayName={displayName || "Student"}
                size="lg"
              />
              <div>
                <p className="flex items-center gap-1.5 font-display text-xl font-semibold tracking-tight">
                  <span>{displayName.trim() || "Student"}</span>
                  {myProfile?.is_verified ? <VerifiedBadge /> : null}
                </p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {myProfile?.username ? `@${myProfile.username}` : "No username claimed yet"}
                  {[school.trim(), gradeLevel].filter(Boolean).join(" · ")
                    ? ` · ${[school.trim(), gradeLevel].filter(Boolean).join(" · ")}`
                    : ""}
                </p>
                <p className="mt-2.5 flex flex-wrap gap-1.5">
                  <span className="chip font-mono tabular-nums">Goal {dailyGoal}/day</span>
                  <span className="chip font-mono tabular-nums">
                    {focusSubjects.length} focus subject{focusSubjects.length === 1 ? "" : "s"}
                  </span>
                  <span className="chip font-mono tabular-nums">
                    {bio.length}/{BIO_MAX_LENGTH} bio
                  </span>
                </p>
              </div>
            </div>

            <div>
              <Label>Avatar</Label>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {AVATAR_EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => {
                      setAvatarEmoji(e);
                      if (avatarUrl) setAvatarImage(null);
                    }}
                    aria-pressed={avatarEmoji === e && !avatarUrl}
                    className={cn(
                      "press grid size-11 place-items-center rounded-2xl border border-transparent text-lg transition-paper hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary",
                      avatarEmoji === e &&
                        !avatarUrl &&
                        "border-primary/60 bg-primary/10 ring-2 ring-primary/30",
                    )}
                  >
                    {e}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => avatarRef.current?.click()}
                  className={cn(
                    "press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-sm font-semibold shadow-sheet transition-paper hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-primary",
                    avatarUrl && "border-primary bg-primary/10",
                  )}
                  title="Upload a custom image"
                >
                  <Upload className="size-4" />
                  Upload
                </button>
                <input
                  ref={avatarRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      const dataUrl = await fileToAvatarDataUrl(file);
                      setPendingCropImage(dataUrl);
                      setCropDialogOpen(true);
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                />
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarImage(null)}
                    className="hit-44 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-destructive"
                    title="Remove custom avatar"
                    aria-label="Remove custom avatar"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <Label htmlFor="social-display-name">Display name</Label>
              <Input
                id="social-display-name"
                className="mt-1.5"
                value={displayName}
                maxLength={40}
                placeholder="Your name"
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="social-username">Username</Label>
              <div className="mt-1.5 flex gap-2">
                <Input
                  id="social-username"
                  value={username}
                  maxLength={20}
                  autoCapitalize="none"
                  autoCorrect="off"
                  placeholder={suggestUsername(displayName) || "e.g. jade_10"}
                  onChange={(e) => {
                    setUsername(suggestUsername(e.target.value));
                    setUsernameError(null);
                    setUsernameCheck(null);
                  }}
                />
                <Button
                  variant="outline"
                  onClick={() => void checkAvailability()}
                  disabled={checkingUsername || !configured || !user}
                >
                  {checkingUsername ? "Checking…" : "Check"}
                </Button>
              </div>
              {usernameError ? (
                <p role="alert" className="mt-1.5 text-xs leading-5 text-destructive">
                  {usernameError}
                </p>
              ) : usernameCheck ? (
                <p className="mt-1.5 flex items-center gap-1 text-xs leading-5 text-muted-foreground">
                  <Check className="size-3.5 text-success" aria-hidden /> {usernameCheck}
                </p>
              ) : (
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                  3–20 characters, starts with a letter, letters, numbers and underscores only. Your
                  friends add you with this — pick one people can spell.
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="social-school">School</Label>
              <Input
                id="social-school"
                className="mt-1.5"
                value={school}
                maxLength={80}
                placeholder="Optional"
                onChange={(e) => setSchool(e.target.value)}
              />
            </div>

            <div>
              <Label>Grade level</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {GRADE_LEVELS.map((g) => (
                  <Chip key={g} active={gradeLevel === g} onClick={() => setGradeLevel(g)}>
                    {g}
                  </Chip>
                ))}
              </div>
            </div>

            <div>
              <Label>Focus subjects</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUBJECT_SUGGESTIONS.map((sub) => {
                  const on = focusSubjects.includes(sub);
                  return (
                    <Chip
                      key={sub}
                      active={on}
                      onClick={() =>
                        setFocusSubjects(
                          on ? focusSubjects.filter((x) => x !== sub) : [...focusSubjects, sub],
                        )
                      }
                    >
                      {sub}
                    </Chip>
                  );
                })}
              </div>
            </div>

            <div>
              <Label>Why are you studying?</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {STUDY_REASONS.map((r) => (
                  <Chip
                    key={r}
                    active={studyReason === r}
                    onClick={() => setStudyReason(studyReason === r ? "" : r)}
                  >
                    {r}
                  </Chip>
                ))}
              </div>
            </div>

            <div>
              <Label htmlFor="social-daily-goal">Daily goal (questions)</Label>
              <Input
                id="social-daily-goal"
                className="mt-1.5 w-32"
                type="number"
                min={1}
                max={500}
                value={dailyGoal}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value));
                  if (Number.isFinite(v)) setDailyGoal(Math.min(500, Math.max(1, v)));
                }}
              />
            </div>
          </div>
        </section>

        {/* Customize — Discord-style, free for everyone. No paywall, no tiers. */}
        <section className="panel overflow-hidden">
          <SectionHead
            eyebrow="Make it yours"
            title="Customize your profile"
            description="Banners, theme colours, avatar frames, nameplates and effects — all free, for everyone. Your card above previews every choice as you make it."
            icon={
              <span className="icon-tile size-9 bg-primary/10 text-primary">
                <Palette className="size-4" aria-hidden />
              </span>
            }
          />
          <div className="space-y-7 px-5 py-6 sm:px-6">
            <div>
              <Label htmlFor="social-bio">About Me</Label>
              <Textarea
                id="social-bio"
                className="mt-1.5"
                value={bio}
                maxLength={BIO_MAX_LENGTH}
                rows={3}
                placeholder="A little about you — favourite subjects, a quote, what you're studying…"
                onChange={(e) => setBio(e.target.value)}
              />
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {bio.length}/{BIO_MAX_LENGTH}
                </span>{" "}
                characters — shown on your card under “About Me”.
              </p>
            </div>

            <div>
              <Label>Banner</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {BANNER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setBanner(preset.id)}
                    aria-pressed={banner === preset.id}
                    title={preset.label}
                    className={cn(
                      "press h-14 w-24 rounded-2xl border transition-paper hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-primary",
                      banner === preset.id
                        ? "border-primary ring-2 ring-primary/40"
                        : "border-border",
                    )}
                    style={{ background: preset.background }}
                  >
                    <span className="sr-only">{preset.label}</span>
                  </button>
                ))}
              </div>
              <Label htmlFor="social-banner-url" className="mt-4 block">
                Or use your own banner image
              </Label>
              <Input
                id="social-banner-url"
                className="mt-1.5"
                value={bannerUrl}
                maxLength={500}
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="https://example.com/my-banner.png"
                onChange={(e) => {
                  const raw = e.target.value;
                  setBannerUrl(raw);
                  const v = raw.trim();
                  if (v === "") {
                    if (banner.startsWith("http")) setBanner(DEFAULT_CUSTOMIZATION.banner);
                    return;
                  }
                  if (isValidBannerValue(v)) setBanner(v);
                }}
              />
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                {bannerUrl.trim() !== "" && !isValidBannerValue(bannerUrl.trim())
                  ? "That doesn't look like an http(s) image link — pick a preset above or paste a full https:// link."
                  : "Any public https:// image link works. Leave it empty to use a preset above."}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => bannerUploadRef.current?.click()}
                  disabled={!configured || bannerUploadBusy}
                >
                  <Upload className="size-4" aria-hidden />
                  {bannerUploadBusy ? "Uploading…" : "Upload an image"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  JPEG, PNG, WebP or GIF, up to 5 MB — saved to your profile when you save below.
                </span>
              </div>
              {bannerUploadError && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {bannerUploadError}
                </p>
              )}
              <input
                ref={bannerUploadRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                aria-hidden
                tabIndex={-1}
                onChange={(event) => {
                  void handleBannerFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </div>

            <div>
              <Label>Theme colour</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setThemeColor(preset.value)}
                    aria-pressed={themeColor.toLowerCase() === preset.value}
                    title={preset.label}
                    className={cn(
                      "press size-11 rounded-full border transition-paper hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-primary",
                      themeColor.toLowerCase() === preset.value
                        ? "border-primary ring-2 ring-primary/40"
                        : "border-border",
                    )}
                    style={{ backgroundColor: preset.value }}
                  >
                    <span className="sr-only">{preset.label}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                Colours your nameplate, avatar frame and activity card.
              </p>
            </div>

            <div>
              <Label>Avatar frame</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {AVATAR_FRAMES.map((frame) => (
                  <Chip
                    key={frame.id}
                    active={avatarFrame === frame.id}
                    onClick={() => setAvatarFrame(frame.id)}
                  >
                    {frame.label}
                  </Chip>
                ))}
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                {AVATAR_FRAMES.find((f) => f.id === avatarFrame)?.description}
              </p>
            </div>

            <div>
              <Label>Nameplate</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {NAMEPLATES.map((plate) => (
                  <Chip
                    key={plate.id}
                    active={nameplate === plate.id}
                    onClick={() => setNameplate(plate.id)}
                  >
                    {plate.label}
                  </Chip>
                ))}
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                {NAMEPLATES.find((n) => n.id === nameplate)?.description}
              </p>
            </div>

            <div>
              <Label>Profile effect</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PROFILE_EFFECTS.map((effect) => (
                  <Chip
                    key={effect.id}
                    active={profileEffect === effect.id}
                    onClick={() => setProfileEffect(effect.id)}
                  >
                    {effect.label}
                  </Chip>
                ))}
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                {PROFILE_EFFECTS.find((e) => e.id === profileEffect)?.description} Effects are
                subtle by design, and they pause entirely in Potato Mode or with reduced motion on.
              </p>
            </div>
          </div>
        </section>

        {/* Showcase */}
        <section className="panel overflow-hidden">
          <SectionHead
            eyebrow="Showcase"
            title="What friends see"
            description="Your XP and streaks, from your local progress. They sync to your online profile when you save."
          />
          <div className="grid grid-cols-3 divide-x divide-border">
            {showcase.map(({ icon: Icon, label, value, suffix }) => (
              <div key={label} className="px-4 py-6 text-center">
                <span className="icon-tile mx-auto size-10 bg-primary/10 text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                <p className="kpi-value mt-3">
                  {value.toLocaleString()}
                  {suffix ?? ""}
                </p>
                <p className="kpi-label mt-1">{label}</p>
              </div>
            ))}
          </div>
        </section>

        {saveError && (
          <p role="alert" className="text-sm leading-6 text-destructive">
            {saveError}
          </p>
        )}

        <div className="panel sticky bottom-4 z-10 p-3 shadow-float sm:flex sm:items-center sm:gap-4 sm:p-4">
          <p className="px-2 pb-2.5 text-xs leading-5 text-muted-foreground sm:flex-1 sm:pb-0">
            <span className="chip mr-2 align-middle font-mono">Local first</span>
            Saving also updates your local profile, so your name and avatar stay the same everywhere
            — online or offline.
          </p>
          <Button
            size="lg"
            className="w-full shrink-0 shadow-lift sm:w-auto"
            onClick={() => void save()}
            loading={saving}
          >
            {saving ? "Saving…" : "Save social profile"}
          </Button>
        </div>
      </div>

      <AvatarCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        imageUrl={pendingCropImage || ""}
        onCropComplete={(croppedDataUrl) => {
          setAvatarImage(croppedDataUrl);
        }}
        onCancel={() => {
          setPendingCropImage(null);
        }}
      />
    </div>
  );
}
