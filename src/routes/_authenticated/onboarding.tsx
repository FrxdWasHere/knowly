import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Flame,
  HardDrive,
  Wand2,
  ClipboardCopy,
  Bot,
  FileJson,
  DatabaseBackup,
  GraduationCap,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  UserRound,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Swords,
  BarChart3,
  Rocket,
  Check,
  Palette,
  Plus,
  Clock,
  Sparkles,
  X,
  Users,
  UserPlus,
  QrCode,
  Copy,
  Send,
} from "lucide-react";
import QRCode from "qrcode";
import {
  acceptFriendRequest,
  claimUsername,
  createDuel,
  createRoom,
  ensureInviteCode,
  formatInviteCode,
  generateInviteCode,
  getProfilesByIds,
  isSocialConfigured,
  joinRoomByCode,
  listIncomingRequests,
  lookupByInviteCode,
  lookupByUsername,
  sendFriendRequest,
  syncProfileFromSettings,
  upsertMyProfile,
  validateUsername,
  type PublicProfileSummary,
} from "@/lib/social";
import {
  duelQuestionCount,
  friendlySocialError,
  newDuelSeed,
  pickDuelDeck,
  resolveFirstSocialMoment,
  socialStepNote,
  suggestUsername,
} from "@/lib/social-onboarding";
import { Logo } from "@/components/brand/logo";
import { ThemePicker } from "@/components/theme-picker";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { Button } from "@/components/ui/button";
import { CopyrightNotice } from "@/components/copyright-notice";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  AVATAR_EMOJIS,
  GRADE_LEVELS,
  SESSION_LENGTHS,
  STUDY_REASONS,
  STUDY_TIMES,
  SUBJECT_SUGGESTIONS,
  DEFAULT_SETTINGS,
} from "@/lib/defaults";
import { validateDeckJson, type ValidationResult } from "@/lib/schema";
import { fileToAvatarDataUrl } from "@/lib/avatar-store";
import { cn } from "@/lib/utils";

import { useKnowly } from "@/store/knowly";
import { useAuth } from "@/store/auth-context";
import { getAuthProfilePrefill } from "@/lib/auth-profile";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import {
  clearOnboardingStep,
  readOnboardingStep,
  saveOnboardingStep,
} from "@/lib/onboarding-resume";
import { queueProfileSync } from "@/lib/profile-sync-queue";
import { PromptForgeDemo } from "@/components/onboarding/prompt-forge-demo";
import { SuperappTable } from "@/components/onboarding/superapp-table";

export const Route = createFileRoute("/_authenticated/onboarding")({
  validateSearch: (search: Record<string, unknown>) =>
    typeof search.returnTo === "string" ? { returnTo: search.returnTo } : {},
  head: () => ({
    meta: [
      { title: "Welcome to Knowly" },
      {
        name: "description",
        content:
          "Set up your Knowly profile, find your friends, and bring your library — add a deck or restore a full backup.",
      },
      { property: "og:title", content: "Welcome to Knowly" },
      {
        property: "og:description",
        content:
          "Build your profile, claim your handle, add your friends and start studying — together or solo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Onboarding,
});

/**
 * Bug-bash-2 bug #25: where onboarding sends the user after `finish()`.
 * The three deep links that need their own route params keep their
 * special cases; every other same-origin `returnTo` path is restored
 * generically. Anything missing, unsafe, or pointing back at onboarding
 * itself falls back to the button's default destination. Pure so it can
 * be unit-tested without a router harness; `finish()` only performs the
 * navigation.
 */
export type OnboardingFinishDestination =
  | {
      kind: "study";
      deckId: string;
      part?: string;
      stageId?: string;
      activityId?: string;
    }
  | { kind: "arena"; deckId: string }
  | { kind: "quiz"; deckId?: string }
  | { kind: "path"; to: string; search: Record<string, string> }
  | { kind: "fallback"; to: "/dashboard" | "/generate" | "/format" | "/decks" };

export type OnboardingFinishFallback = "/dashboard" | "/generate" | "/format" | "/decks";

/** Same-origin path, not onboarding itself, with nothing smuggled in it. */
function isSafeReturnToPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (path === "/onboarding" || path.startsWith("/onboarding/")) return false;
  // No backslashes, colons (scheme tricks) or whitespace: a returnTo is a
  // plain in-app path, and deck ids never contain these.
  if (/[\s\\:]/.test(path)) return false;
  return true;
}

export function resolveOnboardingReturnTo(
  returnTo: string | undefined,
  fallback: OnboardingFinishFallback,
): OnboardingFinishDestination {
  const [path, query = ""] = (returnTo ?? "").split("?", 2);
  const search = new URLSearchParams(query);
  const decodedDeckId = (value: string) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return "";
    }
  };

  if (path.startsWith("/study/")) {
    const deckId = decodedDeckId(path.slice("/study/".length));
    if (deckId) {
      return {
        kind: "study",
        deckId,
        part: search.get("part") ?? undefined,
        stageId: search.get("stageId") ?? undefined,
        activityId: search.get("activityId") ?? undefined,
      };
    }
    return { kind: "fallback", to: fallback };
  }
  if (path.startsWith("/arena/")) {
    const deckId = decodedDeckId(path.slice("/arena/".length));
    if (deckId) {
      return { kind: "arena", deckId };
    }
    return { kind: "fallback", to: fallback };
  }
  if (path === "/quiz") {
    return { kind: "quiz", deckId: search.get("deckId") ?? undefined };
  }
  if (isSafeReturnToPath(path)) {
    return { kind: "path", to: path, search: Object.fromEntries(search.entries()) };
  }
  return { kind: "fallback", to: fallback };
}

/**
 * The 5.1 social onboarding order: profile first (who you are), then
 * friends, then what you study — the pitch and the library come after the
 * people, and the flow ends with one social thing instead of an empty
 * dashboard. Every social step is skippable; a signed-out, offline user
 * walks the same flow solo. Exported for the step-order tests.
 */
export const STEP_META = [
  { label: "Welcome", icon: Flame },
  { label: "Your profile", icon: UserRound },
  { label: "Find friends", icon: Users },
  { label: "Subjects & plan", icon: BarChart3 },
  { label: "How it works", icon: Bot },
  { label: "What you get", icon: Sparkles },
  { label: "Look & feel", icon: Palette },
  { label: "Your library", icon: FileJson },
  { label: "Your first move", icon: Swords },
] as const;

export const STEP_TIPS = [
  "One workspace for your decks, courses, notebooks, quizzes and progress — offline, on your device, with your data. And now, the people you study with.",
  "Your handle is how friends find you — it has to be unique, so claim it early. Your display name and avatar can change any time.",
  "Friends are invite-only: you add people you know by handle or code. Nobody can browse strangers, and every social step can be skipped.",
  "These choices tune your daily goal, subject hints and weak-topic suggestions — and tell friends and leagues what you're about. Nothing is locked in.",
  "You bring the AI, Knowly does the rest — Prompt Forge writes the prompt, your favourite AI writes the JSON, and Knowly checks what comes back.",
  "Most study apps do one thing. Knowly does the whole loop — memorise, understand, write, remember, focus, plan and print.",
  "The comfort settings can all be changed later from Settings.",
  "Bring a deck, restore a full backup, or skip this step and start with a clean library.",
  "Your data is yours — local-first, offline by default, portable JSON export. Sign in for free sync, or never sign in at all.",
];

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
      onClick={onClick}
      className={cn(
        "press rounded-full border border-border px-3 py-1.5 text-xs transition-all duration-200 hover:border-primary/60",
        active && "border-primary bg-primary/15 text-primary",
      )}
    >
      {children}
    </button>
  );
}

interface BackupPreview {
  decks: number;
  cards: number;
  sessions: number;
  xp: number;
  owner: string;
  version: number | null;
}

/** Summarises a Knowly backup file without applying it. */
function previewBackup(
  text: string,
): { ok: true; preview: BackupPreview } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "We can't read that file — is it the right backup file?" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "That file doesn't look like a Knowly backup." };
  }
  const data = parsed as Record<string, unknown>;
  if (!Array.isArray(data.decks)) {
    return { ok: false, error: "That file doesn't look like a Knowly backup (missing decks)." };
  }
  const decks = data.decks as { questions?: unknown }[];
  const cards = decks.reduce(
    (n, d) => n + (Array.isArray(d?.questions) ? d.questions.length : 0),
    0,
  );
  const sessions = Array.isArray(data.history) ? data.history.length : 0;
  const progress = (data.progress ?? {}) as { lifetimeXp?: unknown; xp?: unknown };
  const xp =
    typeof progress.lifetimeXp === "number"
      ? progress.lifetimeXp
      : typeof progress.xp === "number"
        ? progress.xp
        : 0;
  const settings = (data.settings ?? {}) as { displayName?: unknown };
  return {
    ok: true,
    preview: {
      decks: decks.length,
      cards,
      sessions,
      xp,
      owner: typeof settings.displayName === "string" ? settings.displayName : "",
      version: typeof data.version === "number" ? data.version : null,
    },
  };
}

function Onboarding() {
  const { returnTo } = Route.useSearch();
  // Item 144: resume where a refresh left off — the saved step is
  // restored on mount (clamped to the real step list) and cleared by
  // finish(). A fresh start still begins at step 0.
  const [step, setStep] = useState(() => {
    const saved = readOnboardingStep();
    return saved !== null && saved < STEP_META.length ? saved : 0;
  });
  const [dir, setDir] = useState(1);
  const { state, hydrated, completeOnboarding, updateSettings, addDeck, importState, setAvatar } =
    useKnowly();
  const { user } = useAuth();
  const navigate = useNavigate();
  const settings = state.settings;
  const avatarUrl = useAvatarUrl(state.settings.avatarImage);
  const profilePrefill = getAuthProfilePrefill(user?.user_metadata);

  const [raw, setRaw] = useState("");
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [imported, setImported] = useState(false);
  const [libraryMode, setLibraryMode] = useState<"deck" | "backup">("deck");
  const [backupText, setBackupText] = useState("");
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupRestored, setBackupRestored] = useState(false);
  const [customSubject, setCustomSubject] = useState("");
  const [studyTime, setStudyTime] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const profilePrefillApplied = useRef(false);

  // The signed-in account already knows the learner's first name and photo.
  // Apply them once the saved state has hydrated, so a fresh account starts
  // as the person instead of as the defaults, without ever overwriting a name
  // or image they picked themselves.
  useEffect(() => {
    if (!hydrated || !user || state.onboardingComplete) return;
    if (profilePrefillApplied.current) return;
    profilePrefillApplied.current = true;

    const nameIsUntouched =
      !settings.displayName.trim() || settings.displayName === DEFAULT_SETTINGS.displayName;
    if (profilePrefill.firstName && nameIsUntouched) {
      updateSettings({ displayName: profilePrefill.firstName });
    }

    const avatarIsUntouched =
      !settings.avatarImage && settings.avatarEmoji === DEFAULT_SETTINGS.avatarEmoji;
    if (profilePrefill.avatarUrl && avatarIsUntouched) {
      setAvatar(profilePrefill.avatarUrl);
    }
  }, [
    hydrated,
    user,
    state.onboardingComplete,
    settings.avatarImage,
    settings.displayName,
    settings.avatarEmoji,
    profilePrefill.firstName,
    profilePrefill.avatarUrl,
    updateSettings,
    setAvatar,
  ]);

  // --- 5.1 social onboarding -------------------------------------------------
  // Every social call below goes through the social lib, which returns a
  // SocialResult and never throws: when Supabase is unconfigured or the
  // user is signed out the step degrades to a short explanation and a skip,
  // never a crash and never a block. Local Settings stay the source of
  // truth offline; the server profile is a mirror of them.
  const socialAvailable = isSocialConfigured();
  const signedIn = Boolean(user);
  const socialNote = socialStepNote({ signedIn, socialAvailable });
  const displayNameOrFallback = settings.displayName.trim() || "Scholar";

  const [claimedUsername, setClaimedUsername] = useState<string | null>(null);
  const [usernameInput, setUsernameInput] = useState("");
  const [usernameAvailability, setUsernameAvailability] = useState<
    "unknown" | "available" | "taken"
  >("unknown");
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [usernameMessage, setUsernameMessage] = useState<string | null>(null);
  const [profileSyncNote, setProfileSyncNote] = useState<string | null>(null);

  const [myInviteCode, setMyInviteCode] = useState<string | null>(null);
  const [myInviteQr, setMyInviteQr] = useState<string | null>(null);
  const [inviteCodeBusy, setInviteCodeBusy] = useState(false);

  const [friendSearchMode, setFriendSearchMode] = useState<"username" | "code">("username");
  const [friendSearchInput, setFriendSearchInput] = useState("");
  const [friendSearchBusy, setFriendSearchBusy] = useState(false);
  const [friendSearchMessage, setFriendSearchMessage] = useState<string | null>(null);
  const [foundPerson, setFoundPerson] = useState<PublicProfileSummary | null>(null);
  const [requestBusy, setRequestBusy] = useState(false);
  const [addedFriends, setAddedFriends] = useState<PublicProfileSummary[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<
    { friendshipId: string; person: PublicProfileSummary | null }[]
  >([]);
  const [incomingBusy, setIncomingBusy] = useState(false);

  const [duelFriendId, setDuelFriendId] = useState("");
  const [duelDeckId, setDuelDeckId] = useState("");
  const [duelBusy, setDuelBusy] = useState(false);
  const [duelSentTo, setDuelSentTo] = useState<string | null>(null);
  const [roomDeckId, setRoomDeckId] = useState("");
  const [roomBusy, setRoomBusy] = useState(false);
  const [createdRoom, setCreatedRoom] = useState<{ code: string; deckTitle: string } | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinMessage, setJoinMessage] = useState<string | null>(null);
  const [joinedRoom, setJoinedRoom] = useState<{ code: string } | null>(null);

  const decksWithQuestions = state.decks.filter((d) => d.questions.length > 0);
  const firstMoment = resolveFirstSocialMoment({
    signedIn,
    socialAvailable,
    friends: addedFriends.map((f) => ({ id: f.id, displayName: f.display_name })),
    decks: decksWithQuestions.map((d) => ({
      id: d.id,
      title: d.title,
      questionCount: d.questions.length,
    })),
  });
  const suggestedDuelDeck = pickDuelDeck(
    decksWithQuestions.map((d) => ({
      id: d.id,
      title: d.title,
      questionCount: d.questions.length,
    })),
  );
  const usernameValidation = validateUsername(usernameInput);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Couldn't copy — copy it by hand");
    }
  };

  /** Mirror local Settings into the server profile (username/claims excluded). */
  const syncSocialProfile = async (markComplete = false) => {
    if (!user || !socialAvailable) return false;
    // Item 97 + feature 144: one shared upsert (syncProfileFromSettings),
    // and a failed sync is queued BOTH ways — the localStorage queue
    // (feature 144, retried from the Account page) and the
    // profileSyncPending flag (item 97, retried by Chat's backfill and
    // the Account page). Either retry landing the profile clears the
    // flag; the queue drops the entry on success.
    const result = await syncProfileFromSettings(settings, markComplete);
    if (!result.ok) {
      // Finishing onboarding offline must not leave the account without
      // a server profile and no retry — queue it for the Account page
      // to retry when back online.
      queueProfileSync({
        userId: user.id,
        queuedAt: Date.now(),
        fields: {
          display_name: displayNameOrFallback,
          avatar_emoji: settings.avatarEmoji,
          avatar_image: settings.avatarImage,
          grade_level: settings.gradeLevel,
          school: settings.school,
          study_reason: settings.studyReason,
          focus_subjects: settings.focusSubjects,
          daily_goal: settings.dailyGoal,
          ...(markComplete ? { onboarding_complete: true } : {}),
        },
      });
    }
    // Item 97: a failed sync used to vanish — the note below promised a
    // retry "later" that nothing ever performed, so an offline onboarding
    // left no server profile row. Queue it instead: Chat's backfill and
    // the Account page retry it, and clear the flag when one succeeds.
    updateSettings({ profileSyncPending: !result.ok });
    setProfileSyncNote(
      result.ok
        ? "Saved to your Knowly profile."
        : "Couldn't reach Knowly social — your local profile is saved and we'll try again later.",
    );
    return result.ok;
  };

  /** A profile row must exist before claimUsername / ensureInviteCode can update it. */
  const ensureProfileRow = async () => {
    if (!user || !socialAvailable) return false;
    const result = await upsertMyProfile({
      display_name: displayNameOrFallback,
      avatar_emoji: settings.avatarEmoji,
      avatar_image: settings.avatarImage,
      grade_level: settings.gradeLevel,
      school: settings.school,
      study_reason: settings.studyReason,
      focus_subjects: settings.focusSubjects,
      daily_goal: settings.dailyGoal,
    });
    return result.ok;
  };

  // Suggest a handle from the display name the first time the profile step
  // is shown, so the field is never blank for a named user.
  const usernameSuggestionApplied = useRef(false);
  useEffect(() => {
    if (step !== 1 || usernameSuggestionApplied.current) return;
    const suggestion = suggestUsername(settings.displayName);
    if (suggestion) {
      usernameSuggestionApplied.current = true;
      setUsernameInput(suggestion);
    }
  }, [step, settings.displayName]);

  // My invite code (and its QR) loads when the find-friends or first-move
  // step is shown; the code is created on first use and stable after that.
  useEffect(() => {
    if (step !== 2 && step !== 8) return;
    if (!user || !socialAvailable || myInviteCode || inviteCodeBusy) return;
    setInviteCodeBusy(true);
    void (async () => {
      await ensureProfileRow();
      const code = await ensureInviteCode(generateInviteCode);
      setInviteCodeBusy(false);
      if (code.ok) setMyInviteCode(code.data);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, user, socialAvailable, myInviteCode]);

  useEffect(() => {
    if (!myInviteCode) {
      setMyInviteQr(null);
      return;
    }
    let alive = true;
    QRCode.toDataURL(myInviteCode, { margin: 1, width: 168 })
      .then((url) => {
        if (alive) setMyInviteQr(url);
      })
      .catch(() => {
        if (alive) setMyInviteQr(null);
      });
    return () => {
      alive = false;
    };
  }, [myInviteCode]);

  // Incoming friend requests, with names, whenever the find-friends step
  // is shown. Re-fetches on each visit so an accepted request disappears.
  useEffect(() => {
    if (step !== 2 || !user || !socialAvailable) return;
    let alive = true;
    setIncomingBusy(true);
    void (async () => {
      const requests = await listIncomingRequests();
      if (!alive) return;
      if (!requests.ok || requests.data.length === 0) {
        setIncomingRequests([]);
        setIncomingBusy(false);
        return;
      }
      const people = await getProfilesByIds(requests.data.map((r) => r.requester_id));
      if (!alive) return;
      const byId = new Map(
        (people.ok ? people.data : []).map((p) => [p.id, p as PublicProfileSummary]),
      );
      setIncomingRequests(
        requests.data.map((r) => ({
          friendshipId: r.id,
          person: byId.get(r.requester_id) ?? null,
        })),
      );
      setIncomingBusy(false);
    })();
    return () => {
      alive = false;
    };
  }, [step, user, socialAvailable]);

  const checkUsername = async () => {
    const validation = validateUsername(usernameInput);
    if (!validation.ok) {
      setUsernameAvailability("unknown");
      setUsernameMessage(validation.error);
      return;
    }
    if (!user || !socialAvailable) {
      setUsernameAvailability("unknown");
      setUsernameMessage(
        "That handle looks good — sign in to claim it. Your name and avatar work solo right now.",
      );
      return;
    }
    setUsernameBusy(true);
    const found = await lookupByUsername(validation.normalized);
    setUsernameBusy(false);
    if (!found.ok) {
      setUsernameAvailability("unknown");
      setUsernameMessage(friendlySocialError(found.error));
      return;
    }
    if (found.data) {
      setUsernameAvailability("taken");
      setUsernameMessage(`@${validation.normalized} is already taken — try another.`);
      return;
    }
    setUsernameAvailability("available");
    setUsernameMessage(`@${validation.normalized} is free.`);
  };

  const claimHandle = async () => {
    const validation = validateUsername(usernameInput);
    if (!validation.ok) {
      setUsernameMessage(validation.error);
      return;
    }
    if (!user || !socialAvailable) {
      setUsernameMessage("Sign in to claim a handle — your name and avatar work solo right now.");
      return;
    }
    setUsernameBusy(true);
    const rowReady = await ensureProfileRow();
    if (!rowReady) {
      setUsernameBusy(false);
      setUsernameMessage("Couldn't reach Knowly social — try again, or skip this step.");
      return;
    }
    const claimed = await claimUsername(validation.normalized);
    setUsernameBusy(false);
    if (!claimed.ok) {
      setUsernameAvailability("unknown");
      setUsernameMessage(
        claimed.error === "conflict"
          ? "Someone just took that handle — try another."
          : friendlySocialError(claimed.error),
      );
      return;
    }
    setClaimedUsername(validation.normalized);
    setUsernameAvailability("available");
    setUsernameMessage(`@${validation.normalized} is yours — friends can find you with it.`);
    toast.success(`Your handle is @${validation.normalized}`);
  };

  const searchFriend = async () => {
    const query = friendSearchInput.trim();
    setFoundPerson(null);
    if (friendSearchMode === "username") {
      const validation = validateUsername(query);
      if (!validation.ok) {
        setFriendSearchMessage(validation.error);
        return;
      }
      setFriendSearchBusy(true);
      const found = await lookupByUsername(validation.normalized);
      setFriendSearchBusy(false);
      if (!found.ok) {
        setFriendSearchMessage(friendlySocialError(found.error));
        return;
      }
      if (!found.data) {
        setFriendSearchMessage(
          `No one uses @${validation.normalized} yet — check the spelling, or share your code with them instead.`,
        );
        return;
      }
      if (found.data.id === user?.id) {
        setFriendSearchMessage("That's you! Search for a friend instead.");
        return;
      }
      setFoundPerson(found.data);
      setFriendSearchMessage(null);
      return;
    }
    setFriendSearchBusy(true);
    const found = await lookupByInviteCode(query);
    setFriendSearchBusy(false);
    if (!found.ok) {
      setFriendSearchMessage(friendlySocialError(found.error));
      return;
    }
    if (!found.data) {
      setFriendSearchMessage(
        "No one has that invite code — check for a misread letter (codes never use 0, 1, I or L).",
      );
      return;
    }
    if (found.data.id === user?.id) {
      setFriendSearchMessage("That's your own code! Share it with a friend instead.");
      return;
    }
    setFoundPerson(found.data);
    setFriendSearchMessage(null);
  };

  const sendRequest = async () => {
    if (!foundPerson) return;
    setRequestBusy(true);
    const sent = await sendFriendRequest(foundPerson.id);
    setRequestBusy(false);
    if (!sent.ok) {
      setFriendSearchMessage(
        sent.error === "conflict"
          ? "You've already sent a request to this person."
          : friendlySocialError(sent.error),
      );
      return;
    }
    setAddedFriends((list) =>
      list.some((f) => f.id === foundPerson.id) ? list : [...list, foundPerson],
    );
    setFoundPerson(null);
    setFriendSearchInput("");
    toast.success(`Friend request sent to ${foundPerson.display_name}`);
  };

  const acceptRequest = async (friendshipId: string, person: PublicProfileSummary | null) => {
    const accepted = await acceptFriendRequest(friendshipId);
    if (!accepted.ok) {
      toast.error(friendlySocialError(accepted.error));
      return;
    }
    setIncomingRequests((list) => list.filter((r) => r.friendshipId !== friendshipId));
    if (person) {
      setAddedFriends((list) => (list.some((f) => f.id === person.id) ? list : [...list, person]));
      toast.success(`${person.display_name} is now your friend`);
    } else {
      toast.success("Friend request accepted");
    }
  };

  const sendDuel = async () => {
    const friendId = duelFriendId || (firstMoment.kind === "duel" ? firstMoment.friendId : "");
    const deckId = duelDeckId || (firstMoment.kind === "duel" ? firstMoment.deckId : "");
    const friend = addedFriends.find((f) => f.id === friendId);
    const deck = state.decks.find((d) => d.id === deckId);
    if (!friend || !deck) return;
    setDuelBusy(true);
    const created = await createDuel({
      challenged_id: friend.id,
      deck_snapshot_id: deck.id,
      deck_title: deck.title,
      question_count: duelQuestionCount(deck.questions.length),
      seed: newDuelSeed(),
    });
    setDuelBusy(false);
    if (!created.ok) {
      toast.error(friendlySocialError(created.error));
      return;
    }
    setDuelSentTo(friend.display_name);
    toast.success(`Duel sent to ${friend.display_name}`);
  };

  const startRoom = async () => {
    const deckId = roomDeckId || suggestedDuelDeck?.id || "";
    const deck = state.decks.find((d) => d.id === deckId);
    if (!deck) return;
    setRoomBusy(true);
    const created = await createRoom({
      deck_snapshot_id: deck.id,
      deck_title: deck.title,
      question_count: duelQuestionCount(deck.questions.length),
      seed: newDuelSeed(),
      display_name: displayNameOrFallback,
    });
    setRoomBusy(false);
    if (!created.ok) {
      toast.error(friendlySocialError(created.error));
      return;
    }
    setCreatedRoom({ code: created.data.code, deckTitle: deck.title });
    toast.success(`Room created — share the code ${formatInviteCode(created.data.code)}`);
  };

  const joinRoom = async () => {
    const code = joinCode.trim();
    if (!code) {
      setJoinMessage("Enter the 6-character room code your friend shared.");
      return;
    }
    setJoinBusy(true);
    const joined = await joinRoomByCode(code, displayNameOrFallback);
    setJoinBusy(false);
    if (!joined.ok) {
      setJoinMessage(
        joined.error === "not-found"
          ? "No room uses that code — check it and try again."
          : friendlySocialError(joined.error),
      );
      return;
    }
    setJoinedRoom({ code: joined.data.code });
    setJoinMessage(null);
    toast.success(`You're in room ${formatInviteCode(joined.data.code)}`);
  };
  // --- end 5.1 social onboarding -------------------------------------------

  const evaluate = (text: string) => {
    setRaw(text);
    setImported(false);
    setResult(text.trim() ? validateDeckJson(text) : null);
  };

  const evaluateBackup = (text: string) => {
    setBackupText(text);
    setBackupRestored(false);
    if (!text.trim()) {
      setBackupPreview(null);
      setBackupError(null);
      return;
    }
    const checked = previewBackup(text);
    if (checked.ok) {
      setBackupPreview(checked.preview);
      setBackupError(null);
    } else {
      setBackupPreview(null);
      setBackupError(checked.error);
    }
  };

  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  const addCustomSubject = () => {
    const value = customSubject.trim();
    if (!value) return;
    if (!settings.focusSubjects.includes(value)) {
      updateSettings({ focusSubjects: [...settings.focusSubjects, value] });
    }
    setCustomSubject("");
  };

  const go = (next: number) => {
    // Leaving the profile or subjects step mirrors the local settings into
    // the server profile (fire-and-forget — a failed sync never blocks).
    if ((step === 1 || step === 3) && next !== step) void syncSocialProfile();
    setDir(next > step ? 1 : -1);
    setStep(next);
    // Item 144: persist the step so a refresh resumes here.
    saveOnboardingStep(next);
  };

  const finish = (to: OnboardingFinishFallback) => {
    completeOnboarding();
    // Item 144: onboarding is done — the resume point goes away.
    clearOnboardingStep();
    // Mark the server profile complete too; local completion is what gates
    // the route, so this never blocks the navigation.
    void syncSocialProfile(true);
    const destination = resolveOnboardingReturnTo(returnTo, to);
    switch (destination.kind) {
      case "study":
        navigate({
          to: "/study/$deckId",
          params: { deckId: destination.deckId },
          search: {
            part: destination.part,
            stageId: destination.stageId,
            activityId: destination.activityId,
          },
          replace: true,
        });
        return;
      case "arena":
        navigate({ to: "/arena/$deckId", params: { deckId: destination.deckId }, replace: true });
        return;
      case "quiz":
        navigate({
          to: "/quiz",
          search: destination.deckId ? { deckId: destination.deckId } : {},
          replace: true,
        });
        return;
      case "path":
        navigate({
          to: destination.to as never,
          search: destination.search as never,
          replace: true,
        });
        return;
      case "fallback":
        navigate({ to: destination.to });
        return;
    }
  };

  const doImport = () => {
    if (!result?.ok || !result.deck) return;
    addDeck(result.deck);
    setImported(true);
    setBackupRestored(false);
    toast.success(`Imported "${result.deck.title}"`);
  };

  const restoreBackup = () => {
    if (!backupText.trim() || !backupPreview) return;
    const ok = importState(backupText);
    if (!ok) {
      toast.error("That file isn't a valid Knowly backup");
      return;
    }
    setBackupRestored(true);
    setImported(false);
    toast.success(`Backup restored — ${backupPreview.decks} decks, ${backupPreview.cards} cards`);
  };

  const last = STEP_META.length - 1;
  const progress = ((step + 1) / STEP_META.length) * 100;
  const StepIcon = STEP_META[step].icon;
  const librarySummary = backupRestored
    ? "Backup restored"
    : imported
      ? "Deck imported"
      : "Fresh workspace";
  const shortStep = step === 0 || step === 4 || step === 5 || step === 8;

  return (
    <div className="relative flex h-dvh min-h-dvh flex-col overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_18%_20%,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_38%),radial-gradient(ellipse_at_85%_75%,color-mix(in_oklab,var(--accent)_10%,transparent),transparent_42%)] bg-[length:180%_180%] motion-safe:anim-aurora"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -left-20 top-24 size-64 rounded-full bg-block-lemon/30 blur-3xl motion-safe:anim-float"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 bottom-16 size-72 rounded-full bg-block-sky/20 blur-3xl motion-safe:anim-float-fast"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.045] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px] motion-safe:anim-grid-drift"
      />

      <header className="relative z-20 flex min-h-16 shrink-0 items-center justify-between gap-4 border-b border-border/70 bg-background/75 px-4 backdrop-blur-md sm:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border-2 border-border bg-block-lemon shadow-[2px_2px_0_0_var(--shadow-ink)]">
            <Logo className="size-7 rounded-lg" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-base font-bold leading-tight tracking-tight">Knowly</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Your study space
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-xs font-semibold text-muted-foreground sm:inline">
            {STEP_META[step].label}
          </span>
          <div
            role="progressbar"
            aria-label="Onboarding progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress)}
            className="h-2 w-20 overflow-hidden rounded-full bg-border/70 sm:w-32"
          >
            <div
              className="h-full rounded-full bg-[linear-gradient(90deg,var(--primary),var(--accent))] transition-[width] duration-700 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <span className="text-xs font-bold tabular-nums text-foreground">
            {String(step + 1).padStart(2, "0")}
            <span className="text-muted-foreground">
              /{String(STEP_META.length).padStart(2, "0")}
            </span>
          </span>
        </div>
      </header>

      <main className="relative z-10 flex min-h-0 flex-1 flex-col">
        <div className="relative flex min-h-0 flex-1">
          <div className="grid min-h-0 w-full flex-1 overflow-hidden bg-background/55 lg:grid-cols-[0.82fr_1.18fr]">
            <aside className="relative hidden flex-col overflow-hidden border-r border-border/60 bg-surface-2/65 p-8 text-foreground lg:flex">
              <div
                aria-hidden
                className="absolute -right-10 -top-10 size-32 rotate-12 rounded-2xl border-[3px] border-border bg-block-lemon opacity-80 motion-safe:anim-float"
              />
              <div
                aria-hidden
                className="absolute -bottom-12 -left-10 size-28 -rotate-12 rounded-2xl border-[3px] border-border bg-block-sky opacity-80 motion-safe:anim-float-fast"
              />
              <div
                aria-hidden
                className="absolute inset-0 opacity-[0.06] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_78%)]"
              />

              <div className="relative flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                  <Sparkles className="size-3.5" />
                  Knowly · Setup
                </div>
                <span className="rounded-full border border-border bg-foreground/[0.04] px-2.5 py-1 text-[10px] font-medium tabular-nums text-muted-foreground">
                  {String(step + 1).padStart(2, "0")} / {String(STEP_META.length).padStart(2, "0")}
                </span>
              </div>

              <div className="relative mt-4 flex flex-1 flex-col items-center justify-center sm:mt-6">
                <div className="relative">
                  <div
                    aria-hidden
                    className="absolute inset-0 scale-125 rounded-full bg-primary/25 blur-2xl"
                  />
                  <div className="relative grid size-16 place-items-center rounded-[1.25rem] border border-primary/20 bg-primary/10 shadow-lg sm:size-24 sm:rounded-[1.75rem] lg:size-32 lg:rounded-[2rem]">
                    <div
                      aria-hidden
                      className="absolute inset-2.5 rounded-[1rem] border border-primary/15 sm:inset-3 sm:rounded-[1.35rem] lg:rounded-[1.45rem]"
                    />
                    <StepIcon className="relative size-7 sm:size-10 lg:size-14" strokeWidth={1.4} />
                  </div>
                  <span className="absolute -left-16 top-1 hidden rounded-full border border-border bg-foreground/5 px-2.5 py-1 text-[10px] font-medium text-foreground/80 shadow-sm sm:block">
                    Local-first
                  </span>
                  <span className="absolute -right-14 bottom-1 hidden rounded-full border border-accent/30 bg-accent/15 px-2.5 py-1 text-[10px] font-medium text-foreground/80 shadow-sm sm:block">
                    Backup file
                  </span>
                  <span className="absolute -right-10 -top-5 hidden rounded-full border border-border bg-foreground/5 px-2.5 py-1 text-[10px] font-medium text-foreground/80 shadow-sm sm:block">
                    9-step setup
                  </span>
                </div>
                <div className="mt-5 text-center">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-muted-foreground/70">
                    Now setting up
                  </p>
                  <p className="mt-1 font-display text-lg font-semibold text-foreground">
                    {STEP_META[step].label}
                  </p>
                </div>
              </div>

              <div className="relative mt-4 hidden rounded-2xl border-[3px] border-border bg-surface p-3 shadow-[3px_3px_0_0_var(--shadow-ink)] sm:block">
                <div className="flex items-center gap-3">
                  <div className="relative grid size-11 shrink-0 place-items-center">
                    <svg
                      viewBox="0 0 36 36"
                      className="absolute inset-0 size-full -rotate-90 text-primary"
                      aria-hidden
                    >
                      <circle
                        cx="18"
                        cy="18"
                        r="15.5"
                        fill="none"
                        style={{ stroke: "color-mix(in oklab, currentColor 15%, transparent)" }}
                        strokeWidth="3"
                      />
                      <circle
                        cx="18"
                        cy="18"
                        r="15.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={`${Math.max(1, progress * 0.974)} 100`}
                        className="transition-all duration-500 ease-out"
                      />
                    </svg>
                    <span className="text-[10px] font-semibold tabular-nums text-foreground">
                      {Math.round(progress)}%
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-foreground">Setup progress</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {step + 1} of {STEP_META.length} steps
                    </p>
                  </div>
                </div>
              </div>

              <p className="relative mt-3 hidden text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70 lg:block">
                Jump to a step
              </p>
              <nav
                aria-label="Setup steps"
                className="relative mt-1.5 hidden flex-col gap-0.5 lg:flex lg:min-h-0 lg:overflow-y-auto"
              >
                {STEP_META.map((s, i) => {
                  const done = i < step;
                  const active = i === step;
                  return (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => go(i)}
                      aria-current={active ? "step" : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-xl px-3 py-1.5 text-left text-[13px] transition-colors",
                        active && "bg-foreground/10 text-foreground ring-1 ring-primary/25",
                        done && "text-foreground/70 hover:bg-foreground/5 hover:text-foreground",
                        !done &&
                          !active &&
                          "text-muted-foreground hover:bg-foreground/5 hover:text-foreground/80",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-6 shrink-0 place-items-center rounded-full border",
                          active
                            ? "border-primary/40 bg-primary/20"
                            : done
                              ? "border-success/40 bg-success/15 text-success"
                              : "border-border",
                        )}
                      >
                        {done ? <Check className="size-3" /> : <s.icon className="size-3" />}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{s.label}</span>
                      {active && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
                    </button>
                  );
                })}
              </nav>

              <div className="relative mt-3 hidden items-start gap-2 text-[11px] leading-5 text-muted-foreground sm:flex lg:mt-auto">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/60" />
                <span>
                  Decks, notes, courses and progress save as you go. Save a backup file whenever you
                  want a copy you can move.
                </span>
              </div>
            </aside>

            <section className="relative flex min-h-0 flex-col overflow-hidden bg-background">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,color-mix(in_oklab,var(--primary)_10%,transparent),transparent_45%)]"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 opacity-[0.035] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:20px_20px]"
              />
              <span
                aria-hidden
                className="pointer-events-none absolute -right-1 top-20 font-display text-[9rem] font-black leading-none text-foreground/[0.025]"
              >
                {String(step + 1).padStart(2, "0")}
              </span>

              <div className="relative h-1 shrink-0 bg-border/60">
                <div
                  className="h-full bg-[linear-gradient(90deg,var(--primary),var(--primary-glow))] shadow-[0_0_10px_var(--primary)] transition-all duration-500 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="relative shrink-0 border-b border-border px-5 py-4 sm:px-8">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary shadow-[0_10px_28px_-14px_var(--primary)] ring-1 ring-primary/25">
                      <StepIcon className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                        {STEP_META[step].label}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-muted-foreground">
                        {librarySummary} · Saved as you go
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div
                key={step}
                className={cn(
                  "relative min-h-0 flex-1 overflow-y-auto p-5 sm:p-8",
                  dir > 0 ? "anim-fade-up" : "anim-fade-in",
                )}
              >
                <div
                  className={cn(
                    "flex min-h-full flex-col",
                    shortStep ? "justify-center" : "justify-start",
                  )}
                >
                  {step === 0 && (
                    <div>
                      <span className="anim-pop inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary">
                        <HardDrive className="size-3.5" /> The study superapp
                      </span>
                      <h1 className="mt-4 font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                        {settings.displayName
                          ? `Welcome back, ${settings.displayName}.`
                          : "Welcome to the study superapp."}
                      </h1>
                      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                        You&apos;ve got a lecture PDF. You&apos;ve got a Google Doc of notes.
                        You&apos;ve got a Quizlet deck someone shared. You&apos;ve got a Notion page
                        that&apos;s half-finished. And somehow, none of it talks to each other. Then
                        exam week hits, and you&apos;re not studying — you&apos;re organising.
                      </p>
                      <p className="mt-3 max-w-2xl text-sm leading-6 text-foreground sm:text-base">
                        Knowly exists to kill that chaos. It&apos;s one workspace where your decks,
                        courses, notebooks, quizzes, and progress all live together — and it works
                        offline, on your device, with your data.
                      </p>
                      <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                        The part that was missing: the people. Set up who you are, find your
                        friends, and challenge them to the decks you&apos;re already studying — or
                        skip all of that and study solo, exactly as before. Every social step in
                        this setup is optional.
                      </p>
                      <ul className="stagger mt-8 grid gap-3 text-sm sm:grid-cols-3">
                        {[
                          "One workspace — decks, courses, notebooks, quizzes and progress together",
                          "Offline by default — on your device, with your data",
                          "No subscriptions. No lock-in. No “your free trial has ended.”",
                        ].map((p) => (
                          <li
                            key={p}
                            className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-4"
                          >
                            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                            <span>{p}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {step === 4 && (
                    <div>
                      <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                        The magic trick: you bring the AI, Knowly does the rest
                      </h1>
                      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                        Most AI study tools lock you into their model, their subscription, their
                        servers. Knowly flips that.
                      </p>
                      <div className="stagger mt-8 grid gap-3 sm:grid-cols-4">
                        {[
                          {
                            icon: Wand2,
                            label: "Open Prompt Forge",
                            line: "Pick what you're building — a deck, a course, a module, an expanded deck.",
                          },
                          {
                            icon: ClipboardCopy,
                            label: "Copy the prompt",
                            line: "A strict, well-engineered prompt that tells your AI exactly what JSON to return.",
                          },
                          {
                            icon: Bot,
                            label: "Paste it into your favorite AI",
                            line: "ChatGPT, Gemini, Claude — whatever you already pay for, or Ollama on your own machine.",
                          },
                          {
                            icon: FileJson,
                            label: "Bring the JSON back",
                            line: "Knowly validates it, catches mistakes, and imports it cleanly.",
                          },
                        ].map((s, i) => (
                          <div
                            key={s.label}
                            className="hover-lift relative rounded-xl border border-border bg-surface/60 p-4 text-center"
                          >
                            <span className="absolute left-2 top-2 text-[10px] font-bold text-muted-foreground">
                              {i + 1}
                            </span>
                            <s.icon className="mx-auto size-5 text-primary" />
                            <p className="mt-2 text-xs font-medium">{s.label}</p>
                            <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
                              {s.line}
                            </p>
                          </div>
                        ))}
                      </div>
                      <p className="mt-6 max-w-2xl text-sm leading-6 text-muted-foreground">
                        Your prompts even ask the AI to include tutor notes — plain-words
                        explanations, mnemonics, examples, and &ldquo;why this option is
                        wrong&rdquo; for every distractor — so your decks arrive already explained.
                      </p>
                      <div className="mt-6">
                        <PromptForgeDemo />
                      </div>
                    </div>
                  )}

                  {step === 5 && (
                    <div>
                      <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                        What you get once a deck lands
                      </h1>
                      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                        Most study apps do one thing. Knowly does the whole loop.
                      </p>
                      <div className="mt-8">
                        <SuperappTable />
                      </div>
                      <p className="mt-6 text-sm font-semibold leading-6 text-foreground sm:text-base">
                        That&apos;s not a flashcard app. That&apos;s a study superapp.
                      </p>
                    </div>
                  )}

                  {step === 1 && (
                    <div className="space-y-8">
                      <div>
                        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          Who are you on Knowly?
                        </h1>
                        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                          This is your Knowly identity — the name, handle and avatar your friends
                          see on leaderboards, in duels and in live rooms. It works solo too: your
                          dashboard, reports and arena results all use it.
                        </p>
                      </div>

                      <div className="flex flex-col gap-6 rounded-xl border border-border bg-surface/60 p-5 sm:flex-row sm:items-center">
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt="Your avatar"
                            className="size-20 shrink-0 rounded-lg object-cover border border-primary/40 shadow-[3px_3px_0_0_var(--shadow-ink)]"
                          />
                        ) : (
                          <div className="anim-pop grid size-20 shrink-0 place-items-center rounded-lg border border-primary/40 bg-primary/10 text-4xl">
                            {settings.avatarEmoji || "🌊"}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Label className="text-xs">What should we call you?</Label>
                          <Input
                            value={settings.displayName}
                            onChange={(e) => updateSettings({ displayName: e.target.value })}
                            placeholder="Your name"
                            maxLength={40}
                            className="text-base"
                          />
                          <p className="text-[11px] text-muted-foreground">
                            Used on your dashboard, reports and arena results.
                          </p>
                        </div>
                      </div>

                      <div>
                        <Label className="text-xs">Pick an avatar</Label>
                        <div className="stagger mt-2 flex flex-wrap items-center gap-1.5">
                          {AVATAR_EMOJIS.map((e) => (
                            <button
                              key={e}
                              onClick={() => {
                                updateSettings({ avatarEmoji: e });
                                setAvatar(null); // Clear image if switching to emoji
                              }}
                              className={cn(
                                "press grid aspect-square min-h-[44px] size-10 place-items-center rounded-xl border border-transparent text-lg transition-all hover:scale-110",
                                settings.avatarEmoji === e &&
                                  !avatarUrl &&
                                  "scale-110 border-primary bg-primary/15",
                              )}
                            >
                              {e}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => avatarRef.current?.click()}
                            className={cn(
                              "press inline-flex items-center gap-1.5 px-3 h-10 rounded-lg border-2 border-border bg-surface text-sm font-semibold transition-all hover:shadow-[3px_3px_0_0_var(--shadow-ink)] hover:-translate-x-0.5 hover:-translate-y-0.5",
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
                                const next = await fileToAvatarDataUrl(file);
                                setAvatar(next);
                                toast.success("Avatar updated");
                              } catch (err) {
                                toast.error((err as Error).message);
                              }
                            }}
                          />
                          {avatarUrl && (
                            <button
                              type="button"
                              onClick={() => setAvatar(null)}
                              className="text-muted-foreground hover:text-foreground transition-colors"
                              title="Remove custom avatar"
                            >
                              <X className="size-4" />
                            </button>
                          )}
                        </div>
                        {avatarUrl && (
                          <div className="mt-3 flex items-center gap-2">
                            <img
                              src={avatarUrl}
                              alt="Your custom avatar preview"
                              className="size-12 rounded-lg object-cover border border-border"
                            />
                            <p className="text-xs text-muted-foreground">Custom avatar preview</p>
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-border bg-surface/60 p-5">
                        <Label className="text-xs">Your handle — how friends find you</Label>
                        <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                          Unique across Knowly, 3–20 characters, starting with a letter. Your
                          friends search for this; your display name above is what they see.
                        </p>
                        {claimedUsername ? (
                          <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-primary">
                            <CheckCircle2 className="size-4" />@{claimedUsername} is yours
                          </p>
                        ) : (
                          <>
                            <div className="mt-3 flex gap-2">
                              <div className="relative min-w-0 flex-1">
                                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                  @
                                </span>
                                <Input
                                  value={usernameInput}
                                  onChange={(e) => {
                                    setUsernameInput(e.target.value);
                                    setUsernameAvailability("unknown");
                                    setUsernameMessage(null);
                                  }}
                                  onBlur={() => {
                                    if (usernameInput.trim()) void checkUsername();
                                  }}
                                  placeholder="your_handle"
                                  maxLength={20}
                                  className="pl-7 text-base"
                                  aria-label="Username"
                                />
                              </div>
                              <Button
                                variant="outline"
                                className="press shrink-0"
                                disabled={usernameBusy || !usernameInput.trim()}
                                onClick={() => void checkUsername()}
                              >
                                {usernameBusy ? "Checking…" : "Check"}
                              </Button>
                              <Button
                                className="press shrink-0"
                                disabled={
                                  usernameBusy ||
                                  usernameAvailability !== "available" ||
                                  !signedIn ||
                                  !socialAvailable
                                }
                                onClick={() => void claimHandle()}
                              >
                                Claim it
                              </Button>
                            </div>
                            {usernameInput.trim() && !usernameValidation.ok && (
                              <p className="mt-2 text-xs text-destructive">
                                {usernameValidation.error}
                              </p>
                            )}
                            {usernameMessage && (
                              <p
                                className={cn(
                                  "mt-2 text-xs",
                                  usernameAvailability === "available"
                                    ? "text-success"
                                    : usernameAvailability === "taken"
                                      ? "text-destructive"
                                      : "text-muted-foreground",
                                )}
                              >
                                {usernameMessage}
                              </p>
                            )}
                            {(!signedIn || !socialAvailable) && (
                              <p className="mt-2 text-xs text-muted-foreground">
                                Handles live on your Knowly account — sign in to claim one. Your
                                name and avatar above already work solo.
                              </p>
                            )}
                          </>
                        )}
                        {profileSyncNote && (
                          <p className="mt-2 text-[11px] text-muted-foreground">
                            {profileSyncNote}
                          </p>
                        )}
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label className="text-xs">School / institution</Label>
                          <Input
                            value={settings.school}
                            onChange={(e) => updateSettings({ school: e.target.value })}
                            placeholder="Optional"
                            maxLength={80}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Level</Label>
                          <select
                            value={settings.gradeLevel}
                            onChange={(e) => updateSettings({ gradeLevel: e.target.value })}
                            className="h-9 w-full rounded-md border border-border bg-surface/60 px-3 text-sm outline-none focus-visible:border-primary"
                          >
                            <option value="">Prefer not to say</option>
                            {GRADE_LEVELS.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 2 && (
                    <div className="space-y-8">
                      <div>
                        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          Find your people
                        </h1>
                        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                          Knowly is better with friends — duels, live rooms, weekly leagues. Add
                          people you know by handle or invite code. This step is optional: skip it
                          and add friends later, or never.
                        </p>
                      </div>

                      {socialNote ? (
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <p className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                            <Users className="mt-0.5 size-4 shrink-0 text-primary" />
                            {socialNote}
                          </p>
                          <p className="mt-3 text-xs leading-5 text-muted-foreground">
                            When you sign in, this step lights up: your own invite code and QR, a
                            way to find friends, and any requests waiting for you.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="rounded-xl border border-border bg-surface/60 p-5">
                            <Label className="text-xs">Your invite code</Label>
                            <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
                              {myInviteQr ? (
                                <img
                                  src={myInviteQr}
                                  alt="QR code for your Knowly invite code"
                                  className="size-28 shrink-0 rounded-lg border border-border bg-white p-1"
                                />
                              ) : (
                                <div className="grid size-28 shrink-0 place-items-center rounded-lg border border-border bg-surface text-muted-foreground">
                                  <QrCode className="size-8" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="font-mono text-2xl font-bold tracking-[0.2em]">
                                  {myInviteCode ? formatInviteCode(myInviteCode) : "······"}
                                </p>
                                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                  Share this code — or let a friend scan the QR — and they can find
                                  you from this same step. Your code never changes.
                                </p>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="press mt-3"
                                  disabled={!myInviteCode || inviteCodeBusy}
                                  onClick={() =>
                                    myInviteCode && void copyText(myInviteCode, "Invite code")
                                  }
                                >
                                  <Copy className="size-4" /> Copy code
                                </Button>
                              </div>
                            </div>
                          </div>

                          <div className="rounded-xl border border-border bg-surface/60 p-5">
                            <Label className="text-xs">Add a friend</Label>
                            <div className="mt-3 flex flex-wrap gap-2">
                              {(["username", "code"] as const).map((mode) => (
                                <Chip
                                  key={mode}
                                  active={friendSearchMode === mode}
                                  onClick={() => {
                                    setFriendSearchMode(mode);
                                    setFoundPerson(null);
                                    setFriendSearchMessage(null);
                                  }}
                                >
                                  {mode === "username" ? "By username" : "By invite code"}
                                </Chip>
                              ))}
                            </div>
                            <div className="mt-3 flex gap-2">
                              <Input
                                value={friendSearchInput}
                                onChange={(e) => {
                                  setFriendSearchInput(e.target.value);
                                  setFoundPerson(null);
                                  setFriendSearchMessage(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void searchFriend();
                                  }
                                }}
                                placeholder={
                                  friendSearchMode === "username"
                                    ? "@username or username"
                                    : "ABC-DEF"
                                }
                                maxLength={20}
                                className="font-mono"
                              />
                              <Button
                                className="press shrink-0"
                                disabled={friendSearchBusy || !friendSearchInput.trim()}
                                onClick={() => void searchFriend()}
                              >
                                {friendSearchBusy ? "Finding…" : "Find"}
                              </Button>
                            </div>
                            {friendSearchMessage && (
                              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                                {friendSearchMessage}
                              </p>
                            )}
                            {foundPerson && (
                              <div className="anim-fade-up mt-4 flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/10 p-4 sm:flex-row sm:items-center">
                                {foundPerson.avatar_image ? (
                                  <img
                                    src={foundPerson.avatar_image}
                                    alt=""
                                    className="size-12 shrink-0 rounded-lg object-cover border border-border"
                                  />
                                ) : (
                                  <div className="grid size-12 shrink-0 place-items-center rounded-lg border border-border bg-surface text-2xl">
                                    {foundPerson.avatar_emoji || "🌊"}
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="flex min-w-0 items-center gap-1 truncate text-sm font-semibold">
                                    <span className="truncate">{foundPerson.display_name}</span>
                                    {foundPerson.is_verified ? (
                                      <VerifiedBadge className="size-3.5" />
                                    ) : null}
                                  </p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {foundPerson.username
                                      ? `@${foundPerson.username}`
                                      : "No handle yet"}
                                    {" · "}
                                    {foundPerson.current_streak}-day streak
                                    {" · "}
                                    {foundPerson.total_xp.toLocaleString()} XP
                                  </p>
                                </div>
                                <Button
                                  className="press shrink-0"
                                  disabled={requestBusy}
                                  onClick={() => void sendRequest()}
                                >
                                  <UserPlus className="size-4" />
                                  {requestBusy ? "Sending…" : "Send request"}
                                </Button>
                              </div>
                            )}
                          </div>

                          {incomingBusy && incomingRequests.length === 0 && (
                            <p className="text-xs text-muted-foreground">
                              Checking for friend requests…
                            </p>
                          )}
                          {incomingRequests.length > 0 && (
                            <div className="rounded-xl border border-border bg-surface/60 p-5">
                              <Label className="text-xs">Requests waiting for you</Label>
                              <ul className="mt-3 space-y-3">
                                {incomingRequests.map(({ friendshipId, person }) => (
                                  <li
                                    key={friendshipId}
                                    className="flex items-center gap-3 rounded-xl border border-border bg-background/50 p-3"
                                  >
                                    <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-surface text-xl">
                                      {person?.avatar_emoji || "🌊"}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="flex min-w-0 items-center gap-1 truncate text-sm font-semibold">
                                        <span className="truncate">
                                          {person?.display_name ?? "A Knowly user"}
                                        </span>
                                        {person?.is_verified ? (
                                          <VerifiedBadge className="size-3.5" />
                                        ) : null}
                                      </p>
                                      <p className="truncate text-xs text-muted-foreground">
                                        {person?.username
                                          ? `@${person.username} wants to be friends`
                                          : "wants to be friends"}
                                      </p>
                                    </div>
                                    <Button
                                      size="sm"
                                      className="press shrink-0"
                                      onClick={() => void acceptRequest(friendshipId, person)}
                                    >
                                      Accept
                                    </Button>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {addedFriends.length > 0 && (
                            <div className="rounded-xl border border-border bg-surface/60 p-5">
                              <Label className="text-xs">Friends added</Label>
                              <div className="mt-3 flex flex-wrap gap-2">
                                {addedFriends.map((f) => (
                                  <span
                                    key={f.id}
                                    className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary"
                                  >
                                    <span>{f.avatar_emoji || "🌊"}</span>
                                    {f.display_name}
                                    {f.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
                                    {f.username ? ` (@${f.username})` : ""}
                                  </span>
                                ))}
                              </div>
                              <p className="mt-2 text-[11px] text-muted-foreground">
                                They&apos;ll show up on the final step when you send your first
                                duel.
                              </p>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {step === 3 && (
                    <div className="space-y-8">
                      <div>
                        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          What are you studying?
                        </h1>
                        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                          Pick as many or as few as you like — it tunes your goals, reports and
                          weak-topic hints, and tells friends and leagues what you&apos;re about.
                        </p>
                      </div>

                      <div className="rounded-xl border border-border bg-surface/60 p-5">
                        <Label className="text-xs">
                          Subjects you're focusing on
                          {settings.focusSubjects.length > 0 && (
                            <span className="ml-2 text-primary">
                              {settings.focusSubjects.length} selected
                            </span>
                          )}
                        </Label>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {[
                            ...SUBJECT_SUGGESTIONS,
                            ...settings.focusSubjects.filter(
                              (s) => !SUBJECT_SUGGESTIONS.includes(s),
                            ),
                          ].map((sub) => (
                            <Chip
                              key={sub}
                              active={settings.focusSubjects.includes(sub)}
                              onClick={() =>
                                updateSettings({
                                  focusSubjects: toggle(settings.focusSubjects, sub),
                                })
                              }
                            >
                              {sub}
                            </Chip>
                          ))}
                        </div>
                        <div className="mt-4 flex gap-2">
                          <Input
                            value={customSubject}
                            onChange={(e) => setCustomSubject(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addCustomSubject();
                              }
                            }}
                            placeholder="Add your own subject"
                            maxLength={40}
                            className="max-w-xs"
                          />
                          <Button variant="outline" className="press" onClick={addCustomSubject}>
                            <Plus /> Add
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-2">
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <Label className="text-xs">Why are you studying?</Label>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {STUDY_REASONS.map((r) => (
                              <Chip
                                key={r}
                                active={settings.studyReason === r}
                                onClick={() =>
                                  updateSettings({
                                    studyReason: settings.studyReason === r ? "" : r,
                                  })
                                }
                              >
                                {r}
                              </Chip>
                            ))}
                          </div>
                        </div>
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <Label className="flex items-center gap-2 text-xs">
                            <Clock className="size-3.5 text-primary" /> When do you usually study?
                          </Label>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {STUDY_TIMES.map((t) => (
                              <Chip
                                key={t}
                                active={studyTime === t}
                                onClick={() => setStudyTime(studyTime === t ? "" : t)}
                              >
                                {t}
                              </Chip>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-border bg-surface/60 p-5">
                        <Label className="text-xs">Session style</Label>
                        <div className="stagger mt-3 grid gap-3 sm:grid-cols-4">
                          {SESSION_LENGTHS.map((s) => (
                            <button
                              key={s.label}
                              onClick={() => updateSettings({ dailyGoal: s.goal })}
                              className={cn(
                                "press hover-lift rounded-xl border border-border bg-background/50 p-3 text-left transition-all",
                                settings.dailyGoal === s.goal && "border-primary bg-primary/12",
                              )}
                            >
                              <p className="text-sm font-semibold">{s.label}</p>
                              <p className="mt-1 text-[11px] text-muted-foreground">{s.detail}</p>
                            </button>
                          ))}
                        </div>
                        <div className="mt-5 space-y-2">
                          <Label className="text-xs">
                            Daily goal — {settings.dailyGoal} questions
                          </Label>
                          <input
                            type="range"
                            min={5}
                            max={200}
                            step={5}
                            value={settings.dailyGoal}
                            onChange={(e) => updateSettings({ dailyGoal: Number(e.target.value) })}
                            className="w-full accent-[var(--primary)]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 6 && (
                    <div className="space-y-8">
                      <div>
                        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          Make it look right
                        </h1>
                        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                          Tune the comfort settings to taste. Everything here can be changed later.
                        </p>
                      </div>

                      <div className="rounded-xl border border-border bg-surface/60 p-5">
                        <Label className="text-xs">Theme</Label>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Light, dark, or follow your device. You can change this later in Settings.
                        </p>
                        <ThemePicker className="px-0 pb-0 pt-3" />
                      </div>

                      <div className="grid gap-4 lg:grid-cols-2">
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <Label className="text-xs">Layout density</Label>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {(["compact", "cozy", "spacious"] as const).map((d) => (
                              <Chip
                                key={d}
                                active={settings.density === d}
                                onClick={() => updateSettings({ density: d })}
                              >
                                {d[0].toUpperCase() + d.slice(1)}
                              </Chip>
                            ))}
                          </div>
                        </div>
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <Label className="text-xs">Comfort toggles</Label>
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {[
                              {
                                label: "Potato Mode",
                                desc: "Barebones — no fancy graphics",
                                on: settings.potatoMode,
                                set: () => updateSettings({ potatoMode: !settings.potatoMode }),
                              },
                              {
                                label: "Reduced motion",
                                desc: "Calmer transitions",
                                on: settings.reducedMotion,
                                set: () =>
                                  updateSettings({ reducedMotion: !settings.reducedMotion }),
                              },
                              {
                                label: "High contrast",
                                desc: "Stronger borders and text",
                                on: settings.highContrast,
                                set: () => updateSettings({ highContrast: !settings.highContrast }),
                              },
                              {
                                label: "XP and levels",
                                desc: "Gamified progress",
                                on: settings.xpEnabled,
                                set: () => updateSettings({ xpEnabled: !settings.xpEnabled }),
                              },
                              {
                                label: "Strong focus indicators",
                                desc: "Clear outline when tabbing",
                                on: settings.focusIndicators,
                                set: () =>
                                  updateSettings({ focusIndicators: !settings.focusIndicators }),
                              },
                            ].map((o) => (
                              <button
                                key={o.label}
                                onClick={o.set}
                                className={cn(
                                  "press flex items-center justify-between gap-3 rounded-xl border border-border bg-background/50 p-3 text-left",
                                  o.on && "border-primary/60 bg-primary/10",
                                )}
                              >
                                <span>
                                  <span className="block text-sm font-medium">{o.label}</span>
                                  <span className="block text-[11px] text-muted-foreground">
                                    {o.desc}
                                  </span>
                                </span>
                                <span
                                  className={cn(
                                    "grid size-5 shrink-0 place-items-center rounded border border-border",
                                    o.on && "border-primary bg-primary text-primary-foreground",
                                  )}
                                >
                                  {o.on && <Check className="size-3" />}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 7 && (
                    <div className="space-y-6">
                      <div>
                        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          Bring your library
                        </h1>
                        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                          Add a single deck your AI made — or restore a full Knowly backup with your
                          decks, progress, settings and history. Or skip; you can always do this
                          later.
                        </p>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setLibraryMode("deck")}
                          aria-pressed={libraryMode === "deck"}
                          className={cn(
                            "press group flex items-center gap-4 rounded-2xl border border-border bg-surface/60 p-5 text-left transition-all",
                            libraryMode === "deck" && "border-primary bg-primary/12",
                          )}
                        >
                          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25 transition-transform duration-300 group-hover:scale-110">
                            <FileJson className="size-5" />
                          </span>
                          <span>
                            <span className="block text-sm font-semibold">Import a deck</span>
                            <span className="block text-xs text-muted-foreground">
                              One deck your AI made
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLibraryMode("backup")}
                          aria-pressed={libraryMode === "backup"}
                          className={cn(
                            "press group flex items-center gap-4 rounded-2xl border border-border bg-surface/60 p-5 text-left transition-all",
                            libraryMode === "backup" && "border-primary bg-primary/12",
                          )}
                        >
                          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25 transition-transform duration-300 group-hover:scale-110">
                            <DatabaseBackup className="size-5" />
                          </span>
                          <span>
                            <span className="block text-sm font-semibold">Restore backup</span>
                            <span className="block text-xs text-muted-foreground">
                              Full library and progress
                            </span>
                          </span>
                        </button>
                      </div>

                      {libraryMode === "deck" ? (
                        <div className="space-y-4 rounded-xl border border-border bg-surface/60 p-5">
                          <Button
                            variant="outline"
                            className="press"
                            onClick={() => fileRef.current?.click()}
                          >
                            <Upload /> Choose a deck file
                          </Button>
                          <input
                            ref={fileRef}
                            type="file"
                            accept="application/json,.json"
                            hidden
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              evaluate(await file.text());
                            }}
                          />

                          <Textarea
                            value={raw}
                            onChange={(e) => evaluate(e.target.value)}
                            placeholder={"Or paste the deck text here…"}
                            className="min-h-40 font-mono text-xs"
                          />

                          {result && (
                            <div
                              className={cn(
                                "anim-fade-up rounded-xl border p-4 text-sm",
                                result.ok
                                  ? "border-success/50 bg-success/10"
                                  : "border-destructive/50 bg-destructive/10",
                              )}
                            >
                              <p className="flex items-center gap-2 font-medium">
                                {result.ok ? (
                                  <CheckCircle2 className="size-4 text-success" />
                                ) : (
                                  <AlertTriangle className="size-4 text-destructive" />
                                )}
                                {result.ok
                                  ? `Looks good — ${result.deck?.questions.length} questions ready`
                                  : "This deck isn't ready to bring in yet"}
                              </p>
                              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                                {[...result.errors, ...result.warnings].slice(0, 6).map((m) => (
                                  <li key={m}>· {m}</li>
                                ))}
                              </ul>
                              {result.ok && (
                                <Button
                                  className="press mt-4"
                                  disabled={imported}
                                  onClick={doImport}
                                >
                                  {imported ? "Imported" : "Import this deck"}
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-4 rounded-xl border border-border bg-surface/60 p-5">
                          <p className="text-sm text-muted-foreground">
                            Choose the backup file you saved in Settings or Snapshots. Restoring
                            replaces everything currently on this device.
                          </p>
                          <Button
                            variant="outline"
                            className="press"
                            onClick={() => backupFileRef.current?.click()}
                          >
                            <Upload /> Choose a backup file
                          </Button>
                          <input
                            ref={backupFileRef}
                            type="file"
                            accept="application/json,.json"
                            hidden
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              evaluateBackup(await file.text());
                            }}
                          />

                          {backupError && (
                            <div className="anim-fade-up rounded-xl border border-destructive/50 bg-destructive/10 p-4 text-sm">
                              <p className="flex items-center gap-2 font-medium">
                                <AlertTriangle className="size-4 text-destructive" />
                                {backupError}
                              </p>
                            </div>
                          )}

                          {backupPreview && (
                            <div className="anim-fade-up rounded-xl border border-success/50 bg-success/10 p-4 text-sm">
                              <p className="flex items-center gap-2 font-medium">
                                <CheckCircle2 className="size-4 text-success" />
                                Backup file looks good
                                {backupPreview.owner ? ` — ${backupPreview.owner}` : ""}
                              </p>
                              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                <div className="rounded-lg border border-border bg-background/50 p-3">
                                  <dt className="text-muted-foreground">Decks</dt>
                                  <dd className="mt-1 text-base font-semibold">
                                    {backupPreview.decks}
                                  </dd>
                                </div>
                                <div className="rounded-lg border border-border bg-background/50 p-3">
                                  <dt className="text-muted-foreground">Cards</dt>
                                  <dd className="mt-1 text-base font-semibold">
                                    {backupPreview.cards}
                                  </dd>
                                </div>
                                <div className="rounded-lg border border-border bg-background/50 p-3">
                                  <dt className="text-muted-foreground">Sessions</dt>
                                  <dd className="mt-1 text-base font-semibold">
                                    {backupPreview.sessions}
                                  </dd>
                                </div>
                                <div className="rounded-lg border border-border bg-background/50 p-3">
                                  <dt className="text-muted-foreground">Lifetime XP</dt>
                                  <dd className="mt-1 text-base font-semibold">
                                    {backupPreview.xp.toLocaleString()}
                                  </dd>
                                </div>
                              </dl>
                              <Button
                                className="press mt-4"
                                disabled={backupRestored}
                                onClick={restoreBackup}
                              >
                                {backupRestored ? "Restored" : "Restore this backup"}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {step === 8 && (
                    <div className="space-y-8">
                      <div>
                        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          Your first move
                        </h1>
                        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                          Don&apos;t land on an empty dashboard. Do one social thing now — or skip
                          it and go solo. Everything here is optional, and every card below works
                          with what you already have.
                        </p>
                      </div>

                      {firstMoment.kind === "solo" && (
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <p className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                            <Users className="mt-0.5 size-4 shrink-0 text-primary" />
                            {socialNote ??
                              "You're set up solo — sign in any time to claim a handle, add friends and duel. Nothing here needs an account."}
                          </p>
                        </div>
                      )}

                      {signedIn &&
                        socialAvailable &&
                        addedFriends.length > 0 &&
                        decksWithQuestions.length > 0 && (
                          <div className="rounded-xl border border-primary/40 bg-primary/[0.06] p-5">
                            <p className="flex items-center gap-2 text-sm font-semibold">
                              <Swords className="size-4 text-primary" />
                              {firstMoment.kind === "duel"
                                ? "Your first duel — one tap"
                                : "Challenge a friend to a duel"}
                            </p>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              Same deck, same questions, both sides play when they want. Score, then
                              time, decides the winner — losing still counts as studying.
                            </p>
                            {duelSentTo ? (
                              <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-primary">
                                <CheckCircle2 className="size-4" />
                                Duel sent to {duelSentTo} — they play their side when they&apos;re
                                ready.
                              </p>
                            ) : (
                              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                                <div className="space-y-1.5">
                                  <Label className="text-xs">Challenge</Label>
                                  <select
                                    value={
                                      duelFriendId ||
                                      (firstMoment.kind === "duel"
                                        ? firstMoment.friendId
                                        : (addedFriends[0]?.id ?? ""))
                                    }
                                    onChange={(e) => setDuelFriendId(e.target.value)}
                                    className="h-9 w-full rounded-md border border-border bg-surface/60 px-3 text-sm outline-none focus-visible:border-primary"
                                  >
                                    {addedFriends.map((f) => (
                                      <option key={f.id} value={f.id}>
                                        {f.display_name}
                                        {f.username ? ` (@${f.username})` : ""}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="space-y-1.5">
                                  <Label className="text-xs">On deck</Label>
                                  <select
                                    value={
                                      duelDeckId ||
                                      (firstMoment.kind === "duel"
                                        ? firstMoment.deckId
                                        : (suggestedDuelDeck?.id ?? ""))
                                    }
                                    onChange={(e) => setDuelDeckId(e.target.value)}
                                    className="h-9 w-full rounded-md border border-border bg-surface/60 px-3 text-sm outline-none focus-visible:border-primary"
                                  >
                                    {decksWithQuestions.map((d) => (
                                      <option key={d.id} value={d.id}>
                                        {d.title} ({d.questions.length} questions)
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <Button
                                  className="press"
                                  disabled={duelBusy}
                                  onClick={() => void sendDuel()}
                                >
                                  <Send className="size-4" />
                                  {duelBusy ? "Sending…" : "Send duel"}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}

                      {signedIn && socialAvailable && decksWithQuestions.length > 0 && (
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <p className="flex items-center gap-2 text-sm font-semibold">
                            <Users className="size-4 text-primary" />
                            Start a live room
                          </p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            Get a 6-character code, paste it in the class group chat, and everyone
                            races the same questions live. No friend list needed — the code is the
                            invitation.
                          </p>
                          {createdRoom ? (
                            <div className="mt-4 rounded-xl border border-primary/40 bg-primary/10 p-4 text-center">
                              <p className="text-xs text-muted-foreground">
                                Room code for {createdRoom.deckTitle} — share it
                              </p>
                              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.2em]">
                                {formatInviteCode(createdRoom.code)}
                              </p>
                              <Button
                                variant="outline"
                                size="sm"
                                className="press mt-3"
                                onClick={() => void copyText(createdRoom.code, "Room code")}
                              >
                                <Copy className="size-4" /> Copy code
                              </Button>
                            </div>
                          ) : (
                            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                              <div className="space-y-1.5">
                                <Label className="text-xs">Deck for the room</Label>
                                <select
                                  value={roomDeckId || suggestedDuelDeck?.id || ""}
                                  onChange={(e) => setRoomDeckId(e.target.value)}
                                  className="h-9 w-full rounded-md border border-border bg-surface/60 px-3 text-sm outline-none focus-visible:border-primary"
                                >
                                  {decksWithQuestions.map((d) => (
                                    <option key={d.id} value={d.id}>
                                      {d.title} ({d.questions.length} questions)
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <Button
                                className="press"
                                disabled={roomBusy}
                                onClick={() => void startRoom()}
                              >
                                {roomBusy ? "Creating…" : "Create room"}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}

                      {signedIn && socialAvailable && (
                        <div className="rounded-xl border border-border bg-surface/60 p-5">
                          <p className="flex items-center gap-2 text-sm font-semibold">
                            <QrCode className="size-4 text-primary" />
                            Join a room with a code
                          </p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            A friend already started a room? Paste their 6-character code and
                            you&apos;re in — the host starts it when everyone&apos;s ready.
                          </p>
                          {joinedRoom ? (
                            <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-primary">
                              <CheckCircle2 className="size-4" />
                              You&apos;re in room {formatInviteCode(joinedRoom.code)} — the host
                              starts it when everyone&apos;s ready.
                            </p>
                          ) : (
                            <>
                              <div className="mt-4 flex gap-2">
                                <Input
                                  value={joinCode}
                                  onChange={(e) => {
                                    setJoinCode(e.target.value);
                                    setJoinMessage(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void joinRoom();
                                    }
                                  }}
                                  placeholder="ABC-DEF"
                                  maxLength={7}
                                  className="font-mono"
                                />
                                <Button
                                  variant="outline"
                                  className="press shrink-0"
                                  disabled={joinBusy || !joinCode.trim()}
                                  onClick={() => void joinRoom()}
                                >
                                  {joinBusy ? "Joining…" : "Join room"}
                                </Button>
                              </div>
                              {joinMessage && (
                                <p className="mt-2 text-xs text-muted-foreground">{joinMessage}</p>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {signedIn &&
                        socialAvailable &&
                        addedFriends.length === 0 &&
                        decksWithQuestions.length === 0 && (
                          <div className="rounded-xl border border-border bg-surface/60 p-5">
                            <p className="flex items-center gap-2 text-sm font-semibold">
                              <UserPlus className="size-4 text-primary" />
                              Invite your first friend
                            </p>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              No deck and no friends yet — so the move is the invitation itself.
                              Share your code and the duels and rooms unlock when someone adds you.
                            </p>
                            <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
                              {myInviteQr && (
                                <img
                                  src={myInviteQr}
                                  alt="QR code for your Knowly invite code"
                                  className="size-24 shrink-0 rounded-lg border border-border bg-white p-1"
                                />
                              )}
                              <div>
                                <p className="font-mono text-2xl font-bold tracking-[0.2em]">
                                  {myInviteCode ? formatInviteCode(myInviteCode) : "······"}
                                </p>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="press mt-2"
                                  disabled={!myInviteCode}
                                  onClick={() =>
                                    myInviteCode && void copyText(myInviteCode, "Invite code")
                                  }
                                >
                                  <Copy className="size-4" /> Copy code
                                </Button>
                              </div>
                            </div>
                          </div>
                        )}

                      <div className="text-center">
                        <div className="anim-pop mx-auto grid size-20 place-items-center rounded-[28px] border-[3px] border-border bg-block-lemon text-ink shadow-[5px_5px_0_0_var(--shadow-ink)]">
                          <Rocket className="size-9" />
                        </div>
                        <h1 className="mt-6 font-display text-3xl leading-tight tracking-tight sm:text-4xl">
                          The forge is lit{settings.displayName ? `, ${settings.displayName}` : ""}.
                        </h1>
                        <p className="mx-auto mt-4 max-w-md text-muted-foreground">
                          {backupRestored
                            ? "Your backup is restored. Jump back into your dashboard and keep studying."
                            : imported
                              ? "Your first deck is in. Jump into your library and start a session."
                              : "Head to Prompt Forge to build your first deck — it stays on this device, and you can save a backup any time."}
                        </p>
                        <div className="anim-fade-up mt-6 flex flex-wrap justify-center gap-2 text-xs">
                          <span className="rounded-full border border-border bg-surface/60 px-3 py-1.5 text-muted-foreground">
                            {settings.focusSubjects.length > 0
                              ? `${settings.focusSubjects.length} subject${settings.focusSubjects.length === 1 ? "" : "s"}`
                              : "No subjects picked"}
                          </span>
                          <span className="rounded-full border border-border bg-surface/60 px-3 py-1.5 text-muted-foreground">
                            {settings.dailyGoal} questions / day
                          </span>
                          <span className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-primary">
                            {librarySummary}
                          </span>
                        </div>
                        <div className="anim-fade-up mx-auto mt-6 max-w-md rounded-xl border border-border bg-surface/60 p-4 text-left [animation-delay:60ms]">
                          <p className="flex items-center gap-2 text-sm font-semibold">
                            <ShieldCheck className="size-4 text-primary" /> Your data is yours
                          </p>
                          <p className="mt-2 text-xs leading-5 text-muted-foreground">
                            Local-first. Offline by default. Portable — export everything as JSON
                            whenever you want a backup. Optional cloud — sign in for free account
                            sync across devices, or never sign in at all. Your call. No AI calls, no
                            tracking, no nonsense.
                          </p>
                        </div>
                        <p className="anim-fade-up mx-auto mt-6 max-w-md text-sm leading-6 text-muted-foreground [animation-delay:90ms]">
                          Made with love by Frederic Liam De Guzman, for the kind students of the
                          School of Our Lady of La Salette — and for anyone who studies anything.
                        </p>
                        <p className="anim-fade-up mt-2 text-sm font-semibold text-foreground [animation-delay:110ms]">
                          To God be all the glory. 🙏
                        </p>
                        <div className="anim-fade-up mt-8 flex flex-wrap justify-center gap-3 [animation-delay:120ms]">
                          <Button
                            className="press"
                            onClick={() =>
                              finish(
                                backupRestored ? "/dashboard" : imported ? "/decks" : "/generate",
                              )
                            }
                          >
                            {backupRestored
                              ? "Go to dashboard"
                              : imported
                                ? "Go to my library"
                                : "Open Prompt Forge"}{" "}
                            <ArrowRight />
                          </Button>
                          <Button
                            variant="outline"
                            className="press"
                            onClick={() => finish(backupRestored ? "/decks" : "/dashboard")}
                          >
                            {backupRestored ? "Browse decks" : "Go to dashboard"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-8 flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/[0.06] p-4">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Sparkles className="size-4" />
                    </span>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
                        Good to know
                      </p>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        {STEP_TIPS[step]}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="relative shrink-0 border-t border-border bg-surface/40 px-5 py-4 sm:px-8">
                <div className="mb-3 flex gap-1.5" aria-hidden>
                  {STEP_META.map((_, i) => (
                    <span
                      key={i}
                      className={
                        i === step
                          ? "h-1.5 w-8 rounded-full bg-primary transition-all duration-300"
                          : "h-1.5 w-3 rounded-full bg-border transition-all duration-300"
                      }
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => finish("/dashboard")}
                    className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Skip setup
                  </button>
                  <div className="flex items-center gap-2">
                    {step > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="press"
                        onClick={() => go(step - 1)}
                      >
                        <ArrowLeft className="size-4" /> Back
                      </Button>
                    )}
                    {step < last ? (
                      <Button size="sm" className="press group" onClick={() => go(step + 1)}>
                        Continue
                        <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
                      </Button>
                    ) : (
                      <span className="px-1 text-[11px] text-muted-foreground">You're all set</span>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <div className="anim-fade-in flex shrink-0 flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t border-border/60 bg-background/75 px-4 py-2 text-xs text-muted-foreground backdrop-blur-md">
          <button
            type="button"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            onClick={() => finish("/format")}
          >
            Show me what a deck file looks like first
          </button>
          <button
            type="button"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            onClick={() => go(7)}
          >
            I have a deck or backup — bring it now
          </button>
        </div>
      </main>
      <footer className="relative z-10 shrink-0 px-4 py-1.5 text-center">
        <CopyrightNotice className="mx-auto max-w-3xl" />
      </footer>
    </div>
  );
}
