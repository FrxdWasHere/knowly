import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Flame, Trophy, Upload, Users, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { AvatarCropDialog } from "@/components/avatar-crop-dialog";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { SocialAvatar } from "@/components/social/social-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AVATAR_EMOJIS, GRADE_LEVELS, STUDY_REASONS, SUBJECT_SUGGESTIONS } from "@/lib/defaults";
import { fileToAvatarDataUrl } from "@/lib/avatar-store";
import { describeSocialError, suggestUsername } from "@/lib/friends-ui";
import { validateUsername } from "@/lib/social/usernames";
import {
  claimUsername,
  ensureInviteCode,
  getMyProfile,
  isSocialConfigured,
  lookupByUsername,
  syncShowcaseStats,
  upsertMyProfile,
} from "@/lib/social";
import { generateInviteCode } from "@/lib/social/invite-codes";
import type { SocialProfile } from "@/lib/social/types";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { useAuth } from "@/store/auth-context";
import { useKnowly } from "@/store/knowly";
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
        "press rounded-full border border-border px-3 py-1.5 text-[13px] transition-colors",
        active && "border-primary bg-primary/15 font-medium text-primary",
      )}
    >
      {children}
    </button>
  );
}

function SocialProfilePage() {
  const { state, updateSettings, setAvatar } = useKnowly();
  const { user } = useAuth();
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

  const avatarUrl = useAvatarUrl(avatarImage);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [pendingCropImage, setPendingCropImage] = useState<string | null>(null);

  useEffect(() => {
    if (!configured || !user || loadedProfile) return;
    let cancelled = false;
    void getMyProfile().then((result) => {
      if (cancelled) return;
      setLoadedProfile(true);
      if (result.ok && result.data) {
        setMyProfile(result.data);
        setUsername(result.data.username ?? "");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [configured, user, loadedProfile]);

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
      current_streak: progress.streak,
      longest_streak: progress.longestStreak,
    });
    setSaving(false);
    if (!synced.ok) {
      toast.success("Profile saved", {
        description: "Your XP and streak showcase didn't sync this time — it will on the next save.",
      });
      return;
    }
    toast.success("Social profile saved", {
      description: "Your friends will see your new name, avatar and showcase.",
    });
  };

  const showcase: { icon: typeof Zap; label: string; value: number; suffix?: string }[] = [
    { icon: Zap, label: "Total XP", value: progress.xp },
    { icon: Flame, label: "Current streak", value: progress.streak, suffix: " days" },
    { icon: Trophy, label: "Longest streak", value: progress.longestStreak, suffix: " days" },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="My social profile"
        description="This is what your friends see: your display name, username, avatar, and your XP and streak showcase. It starts from your local profile and syncs online when you're signed in."
        action={
          <Link to="/friends">
            <Button variant="outline" size="sm">
              <Users /> Friends
            </Button>
          </Link>
        }
      />

      <div className="space-y-6">
        {!configured && (
          <div className="rounded-2xl border border-border bg-card/80 p-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Supabase isn&apos;t configured on this device, so this profile is saved locally
              only. It will sync to your friends once social is set up and you&apos;re signed in.
            </p>
          </div>
        )}
        {configured && !user && (
          <div className="rounded-2xl border border-border bg-card/80 p-4">
            <p className="text-sm leading-6 text-muted-foreground">
              You&apos;re not signed in, so this profile is saved locally only.{" "}
              <Link to="/account" className="font-medium text-primary underline">
                Sign in
              </Link>{" "}
              to share it with friends.
            </p>
          </div>
        )}

        {/* Identity */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card/80">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-display text-base font-bold">Identity</h2>
          </div>
          <div className="space-y-5 px-4 py-4">
            <div className="flex items-center gap-4">
              <SocialAvatar
                avatarEmoji={avatarEmoji}
                avatarImage={avatarUrl}
                displayName={displayName || "Student"}
                size="lg"
              />
              <div>
                <p className="flex items-center gap-1.5 font-display text-xl font-bold">
                  <span>{displayName.trim() || "Student"}</span>
                  {myProfile?.is_verified ? <VerifiedBadge /> : null}
                </p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {myProfile?.username ? `@${myProfile.username}` : "No username claimed yet"}
                  {[school.trim(), gradeLevel].filter(Boolean).join(" · ")
                    ? ` · ${[school.trim(), gradeLevel].filter(Boolean).join(" · ")}`
                    : ""}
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
                      "press grid size-10 place-items-center rounded-xl border border-transparent text-lg transition-all hover:scale-110",
                      avatarEmoji === e && !avatarUrl && "scale-110 border-primary bg-primary/15",
                    )}
                  >
                    {e}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => avatarRef.current?.click()}
                  className={cn(
                    "press inline-flex h-10 items-center gap-1.5 rounded-lg border-2 border-border bg-surface px-3 text-sm font-semibold transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_0_var(--shadow-ink)]",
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
                    className="text-muted-foreground transition-colors hover:text-foreground"
                    title="Remove custom avatar"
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
                  <Check className="size-3.5" aria-hidden /> {usernameCheck}
                </p>
              ) : (
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                  3–20 characters, starts with a letter, letters, numbers and underscores only.
                  Your friends add you with this — pick one people can spell.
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
                          on
                            ? focusSubjects.filter((x) => x !== sub)
                            : [...focusSubjects, sub],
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

        {/* Showcase */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card/80">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-display text-base font-bold">Showcase — what friends see</h2>
            <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
              Your XP and streaks, from your local progress. They sync to your online profile
              when you save.
            </p>
          </div>
          <div className="grid grid-cols-3 divide-x divide-border">
            {showcase.map(({ icon: Icon, label, value, suffix }) => (
              <div key={label} className="px-4 py-4 text-center">
                <Icon className="mx-auto size-5 text-primary" aria-hidden />
                <p className="mt-2 font-display text-xl font-bold tabular-nums">
                  {value.toLocaleString()}
                  {suffix ?? ""}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
        </section>

        {saveError && (
          <p role="alert" className="text-sm leading-6 text-destructive">
            {saveError}
          </p>
        )}

        <Button size="lg" className="w-full" onClick={() => void save()} disabled={saving}>
          {saving ? "Saving…" : "Save social profile"}
        </Button>
        <p className="text-center text-xs leading-5 text-muted-foreground">
          Saving also updates your local profile, so your name and avatar stay the same
          everywhere — online or offline.
        </p>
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
