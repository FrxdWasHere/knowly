import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, HardDrive, Lock, Mail, NotebookPen, Play } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { CloudLoadErrorPanel } from "@/components/cloud-load-error-panel";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CopyrightNotice } from "@/components/copyright-notice";
import { LoginFeatureShowcase } from "@/components/login-feature-showcase";
import { PaperTexture } from "@/components/paper-texture";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Banner } from "@astryxdesign/core/Banner";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { discardCorruptState, loadCorruptState, useKnowly } from "@/store/knowly";
import { isCloudOnboardingStateSettled, resolveOnboardingRoute } from "@/lib/post-signin-redirect";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { cn } from "@/lib/utils";
import { loadSampleNotebook } from "@/lib/sample-notes";
import { loadDemoSocial } from "@/lib/social/demo-social";
import {
  cacheDemoAssetsForOffline,
  exitDemoSession,
  getDemoSessionProfile,
  isDemoSessionStored,
  notifyDemoSessionChanged,
} from "@/lib/demo-session";
import { toast } from "sonner";
import { CONTACT_ISSUES_URL, NOINDEX_META } from "@/lib/site-metadata";

export const Route = createFileRoute("/login")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — Knowly" },
      {
        name: "description",
        content:
          "Sign in to Knowly to sync your study library across devices, or keep studying locally without an account.",
      },
      NOINDEX_META,
    ],
  }),
  component: LoginPage,
});

type Mode = "signin" | "signup" | "reset";

const MODE_COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  signin: {
    title: "Welcome back",
    subtitle: "Sign in and your decks, notebooks and progress are waiting.",
    submit: "Sign in",
  },
  signup: {
    title: "Create your Knowly",
    subtitle: "One account for every deck, notebook and study streak.",
    submit: "Create account",
  },
  reset: {
    title: "Reset your password",
    subtitle: "We’ll email you a link to choose a new password.",
    submit: "Send reset link",
  },
};

// The demo account is local-only; its credentials are never sent to an auth provider.
const DEMO_EMAIL = "alex.rivera@knowly.dev";
const DEMO_PASSWORD = "Knowly";

type FieldErrors = {
  email?: string;
  password?: string;
  agreement?: string;
};

// Mirrors MIN_PASSWORD_LENGTH in src/store/auth.tsx; the server policy may
// be stricter, and friendlyAuthError maps that case back to this wording.
const PASSWORD_MIN_LENGTH = 8;

function validateAuthFields({
  mode,
  email,
  password,
  agreed,
}: {
  mode: Mode;
  email: string;
  password: string;
  agreed: boolean;
}): FieldErrors {
  const errors: FieldErrors = {};
  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    errors.email = "Enter your email address.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    errors.email = "That doesn't look like an email address.";
  }
  if (mode !== "reset") {
    if (!password) {
      errors.password = mode === "signup" ? "Choose a password." : "Enter your password.";
    } else if (mode === "signup" && password.length < PASSWORD_MIN_LENGTH) {
      errors.password = `Use a password of at least ${PASSWORD_MIN_LENGTH} characters.`;
    }
  }
  if (mode === "signup" && !agreed) {
    errors.agreement =
      "Agree to the Terms and Privacy Policy, and confirm your age or guardian permission.";
  }
  return errors;
}

function LoginPage() {
  const {
    configured,
    loading,
    user,
    isDemoSession,
    error: sessionError,
    signInWithEmail,
    signUpWithEmail,
    resendConfirmationEmail,
    sendPasswordReset,
    signOut,
  } = useAuth();
  const {
    state,
    hydrated,
    loadFailed,
    acknowledgeLoadFailure,
    exportState,
    importState,
    updateSettings,
    completeOnboarding,
  } = useKnowly();
  const { status: cloudStatus, error: cloudError, retry: retryCloudLoad } = useCloudSync();
  const navigate = useNavigate();
  // A demo session counts as signed in here: visiting /login while Alex's
  // demo is loaded bounces straight back into the app.
  const isAuthenticated = Boolean(user) || isDemoSession;
  // Item 99: a failed cloud load is not settled — routing on the local
  // flag would guess. "Continue offline" is the explicit opt-in to route
  // on the local flag anyway.
  const [continueOffline, setContinueOffline] = useState(false);
  const cloudSettled =
    isCloudOnboardingStateSettled({
      configured,
      userId: user?.id,
      status: cloudStatus,
    }) || continueOffline;
  // Where this account goes after sign-in. Null while the account's own
  // cloud state is still loading — routing on the local flag before then
  // would send a returning account to onboarding (or a new one past it).
  const postSignInDestination = resolveOnboardingRoute({
    hydrated,
    authenticated: isAuthenticated,
    cloudConfigured: configured,
    cloudSettled,
    onboardingComplete: state.onboardingComplete,
  });
  const [mode, setMode] = useState<Mode>("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  // Themed replacement for the old window.confirm before the demo
  // replaces a local workspace: { quarantined } while awaiting the
  // user's call, null when no confirmation is pending.
  const [demoConfirm, setDemoConfirm] = useState<{ quarantined: boolean } | null>(null);
  // FOSS audit items 5/22: explicit agreement + age/guardian
  // attestation at signup, unticked by default, signup mode only.
  const [agreed, setAgreed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [resendingConfirmation, setResendingConfirmation] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const agreementInputRef = useRef<HTMLInputElement>(null);
  const errorSummaryRef = useRef<HTMLParagraphElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const avatarUrl = useAvatarUrl(state.settings.avatarImage);
  // Demo-entry ownership: each attempt gets a generation token, invalidated
  // on unmount and when a real account appears. Every write in
  // enterDemoProfile re-checks it, so a stale demo fetch can never replace
  // work that started after it (a sign-in, or leaving this page).
  const demoGenerationRef = useRef(0);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;

  useEffect(() => {
    return () => {
      demoGenerationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    // A real account arriving mid-demo-load owns the workspace now.
    if (user?.id) {
      demoGenerationRef.current += 1;
    }
  }, [user?.id]);

  useEffect(() => {
    if (!loading && isAuthenticated && postSignInDestination) {
      void navigate({ to: postSignInDestination, replace: true });
    }
  }, [loading, isAuthenticated, postSignInDestination, navigate]);

  useEffect(() => {
    if (message) messageRef.current?.focus({ preventScroll: true });
  }, [message]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setMessage("");
    setFieldErrors({});
  };

  const focusFirstFieldError = (errors: FieldErrors) => {
    if (errors.email) emailInputRef.current?.focus();
    else if (errors.password) passwordInputRef.current?.focus();
    else if (errors.agreement) agreementInputRef.current?.focus();
  };

  const enterDemoProfile = async (replacementConfirmed = false) => {
    const generation = ++demoGenerationRef.current;
    // Still ours to write? Same attempt, page still mounted (unmount bumps
    // the generation), and no real account has taken over meanwhile.
    const ownsDemo = () => demoGenerationRef.current === generation && userIdRef.current === null;
    setError("");
    setMessage("");
    if (loading) {
      setError("Account status is still loading. Try the demo again in a moment.");
      return;
    }
    if (user) {
      setError("Sign out of your online account before opening the local demo profile.");
      return;
    }
    if (!hydrated) {
      setError("Your local workspace is still loading. Try the demo again in a moment.");
      return;
    }
    // An unreadable library is not an empty one: when the load failed (or a
    // quarantined recovery copy is still preserved), the in-memory state
    // is an empty fallback and must not skip the replacement confirmation
    // or lose its recovery copy to a demo load that then fails.
    const quarantined = loadFailed ? true : (await loadCorruptState()) !== null;
    if (!ownsDemo()) return;
    const hasExistingWorkspace =
      quarantined ||
      state.onboardingComplete ||
      state.decks.length > 0 ||
      state.courses.length > 0 ||
      state.modules.length > 0 ||
      state.cheatSheets.length > 0 ||
      state.exams.length > 0 ||
      state.examAttempts.length > 0 ||
      state.templates.length > 0 ||
      state.history.length > 0 ||
      state.results.length > 0 ||
      state.savedQuizSessions.length > 0 ||
      state.journal.length > 0 ||
      state.timetable.length > 0 ||
      state.labels.length > 0 ||
      state.papers.length > 0 ||
      state.readingHighlights.length > 0 ||
      state.progress.lifetimeXp > 0;
    if (hasExistingWorkspace && !replacementConfirmed) {
      setDemoConfirm({ quarantined });
      return;
    }
    if (!ownsDemo()) return;

    // Snapshot the prior workspace so a demo setup failure after the
    // library swap can put it back instead of stranding a half-demo.
    const priorWorkspace = exportState();
    const hadDemoSession = isDemoSessionStored();
    const rollbackDemoSession = () => {
      if (!hadDemoSession && isDemoSessionStored()) exitDemoSession();
    };

    // Fetch both files before writing anything: the demo is the profile
    // AND the friends/chats. (The demo login used to load only the
    // profile, so Alex's friends and conversations never appeared.)
    let sample: unknown;
    let social: { me?: { id?: unknown } };
    // Clones kept for the offline cache write after a successful
    // entry (see cacheDemoAssetsForOffline): entry may precede
    // service-worker control, so the SW fetch handler cannot be
    // relied on to have runtime-cached these responses.
    let demoCacheCopies: Response[] = [];
    try {
      const [profileRes, socialRes] = await Promise.all([
        fetch("/sample-profile.json"),
        fetch("/sample-social.json"),
      ]);
      if (!ownsDemo()) return;
      if (!profileRes.ok || !socialRes.ok) {
        setError("Couldn't load demo profile data. Try rebuilding the project.");
        return;
      }
      demoCacheCopies = [profileRes.clone(), socialRes.clone()];
      [sample, social] = await Promise.all([profileRes.json(), socialRes.json()]);
    } catch {
      if (ownsDemo()) {
        setError("Couldn't load demo profile data. Check your connection and try again.");
      }
      return;
    }
    if (!ownsDemo()) return;

    // Prove the demo identity/social data can actually be saved BEFORE
    // replacing the library: loadDemoSocial swallows storage errors, so
    // verify the stored session is really there (and is Alex's). A failure
    // here leaves the prior workspace — and any quarantined copy — intact.
    loadDemoSocial(social as Parameters<typeof loadDemoSocial>[0]);
    const storedProfile = getDemoSessionProfile();
    if (!isDemoSessionStored() || !storedProfile || storedProfile.id !== social?.me?.id) {
      rollbackDemoSession();
      if (ownsDemo()) {
        setError(
          "Couldn't save the demo account on this device (storage may be full or blocked). Your local workspace was not changed.",
        );
      }
      return;
    }
    try {
      if (!ownsDemo()) {
        rollbackDemoSession();
        return;
      }
      await loadSampleNotebook();
    } catch (loadError) {
      rollbackDemoSession();
      if (ownsDemo()) {
        setError(
          loadError instanceof Error
            ? `Couldn't create the demo notebook: ${loadError.message} Your local workspace was not changed.`
            : "Couldn't create the demo notebook. Your local workspace was not changed.",
        );
      }
      return;
    }
    if (!ownsDemo()) {
      rollbackDemoSession();
      return;
    }

    // Replace the library, but keep the autosave hold and the quarantined
    // recovery copy until the demo session is fully ready below.
    if (!importState(JSON.stringify(sample), { preserveLoadFailure: true })) {
      rollbackDemoSession();
      if (ownsDemo()) {
        setError("Couldn't load Alex's demo profile. Your local workspace was not changed.");
      }
      return;
    }
    if (!ownsDemo()) return;
    // Trying the demo must not silently grant developer mode: the sample
    // profile ships with it off, and we keep it off explicitly so a demo
    // workspace never inherits dev tools the user didn't ask for.
    updateSettings({ developerMode: false });
    completeOnboarding();
    // The demo session starts here: the auth layer re-reads the demo
    // dataset and presents Alex as signed in (no login prompts).
    notifyDemoSessionChanged();

    // Demo is ready and verified: only now may the preserved recovery copy
    // go and the autosave hold lift. (Discard first, while the hold still
    // prevents the demo state overwriting the original blob.)
    if (quarantined || loadFailed) {
      await discardCorruptState();
      if (!ownsDemo()) return;
      acknowledgeLoadFailure();
    }
    if (!ownsDemo()) return;
    // Final honesty check: never report success or navigate into a demo
    // session that is not actually stored.
    if (!isDemoSessionStored()) {
      importState(priorWorkspace, { preserveLoadFailure: true });
      if (ownsDemo()) {
        setError(
          "The demo account couldn't be saved on this device, so your previous workspace was restored.",
        );
      }
      return;
    }
    // Entry succeeded: explicitly cache both demo JSON responses for
    // offline re-entry. Page-side Cache Storage, so this also works
    // when entry preceded service-worker control; best-effort and
    // network-free, so it cannot fail the entry or break the demo
    // network gate.
    await cacheDemoAssetsForOffline(demoCacheCopies);
    if (!ownsDemo()) return;
    toast.success("Demo account ready. Alex Rivera's sample workspace is loaded.");
    void navigate({ to: "/dashboard", replace: true });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const isDemoAttempt =
      mode !== "reset" && email.trim().toLowerCase() === DEMO_EMAIL && password === DEMO_PASSWORD;
    const errors = validateAuthFields({ mode, email, password, agreed });
    // The local demo credentials predate the password floor and are never
    // sent to an auth provider; do not let signup validation block Alex.
    if (isDemoAttempt) delete errors.password;
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstFieldError(errors);
      return;
    }
    setBusy(true);
    try {
      if (isDemoAttempt) {
        await enterDemoProfile();
      } else if (mode === "signin") {
        await signInWithEmail(email, password);
      } else if (mode === "signup") {
        const signedIn = await signUpWithEmail(email, password);
        if (signedIn) {
          setConfirmationEmail("");
          setMessage("Your account is ready. You are signed in.");
        } else {
          setConfirmationEmail(email.trim());
          setMessage(
            "Check your email for a confirmation link, then return here to sign in. Check your spam folder too.",
          );
        }
      } else {
        await sendPasswordReset(email);
        setMessage(
          "If an account exists for that address, a password-reset link is on its way. Check your inbox and spam folder, then use the link to choose a new password.",
        );
      }
    } catch (authError) {
      const messageText =
        authError instanceof Error ? authError.message : "Authentication failed. Try again.";
      // friendlyAuthError already mapped raw Supabase messages to generic,
      // non-enumerating copy; attach the ones that belong to a field.
      if (/confirm your email/i.test(messageText)) {
        setConfirmationEmail(email.trim());
        setFieldErrors({ email: messageText });
        emailInputRef.current?.focus();
      } else if (/cannot be used to create an account/i.test(messageText)) {
        setFieldErrors({ email: messageText });
        emailInputRef.current?.focus();
      } else if (/password of at least/i.test(messageText)) {
        setFieldErrors({ password: messageText });
        passwordInputRef.current?.focus();
      } else if (/email or password is incorrect/i.test(messageText)) {
        setFieldErrors({ password: messageText });
        passwordInputRef.current?.focus();
      } else {
        setError(messageText);
        requestAnimationFrame(() => errorSummaryRef.current?.focus({ preventScroll: true }));
      }
    } finally {
      setBusy(false);
    }
  };

  const resendConfirmation = async () => {
    if (!confirmationEmail || resendingConfirmation) return;
    setError("");
    setResendingConfirmation(true);
    try {
      await resendConfirmationEmail(confirmationEmail);
      setMessage(
        `Confirmation email sent again to ${confirmationEmail}. Check your inbox and spam folder, then return here to sign in.`,
      );
    } catch (authError) {
      setError(
        authError instanceof Error
          ? authError.message
          : "Could not resend the confirmation email. Try again.",
      );
      requestAnimationFrame(() => errorSummaryRef.current?.focus({ preventScroll: true }));
    } finally {
      setResendingConfirmation(false);
    }
  };

  const useDifferentEmail = () => {
    setConfirmationEmail("");
    setMessage("");
    setFieldErrors((current) => ({ ...current, email: undefined }));
    emailInputRef.current?.focus();
    emailInputRef.current?.select();
  };

  const signOutHere = async () => {
    setError("");
    setBusy(true);
    try {
      await signOut();
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Could not sign out. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // Visible demo entry (configured and unconfigured builds alike): the
  // same local-only Alex Rivera sample the demo credentials load, fully
  // offline, never presented as a real sign-in. enterDemoProfile keeps
  // its own guards (signed-in account, still loading, replace-workspace
  // confirmation); this wrapper only adds busy/error presentation.
  const openDemoProfile = async (replacementConfirmed = false) => {
    setDemoBusy(true);
    try {
      await enterDemoProfile(replacementConfirmed);
    } catch (demoError) {
      setError(
        demoError instanceof Error
          ? demoError.message
          : "Couldn't load the demo profile. Try again.",
      );
      requestAnimationFrame(() => errorSummaryRef.current?.focus({ preventScroll: true }));
    } finally {
      setDemoBusy(false);
    }
  };

  const copy = MODE_COPY[mode];
  // Local + demo entry, offered in every signed-out state — including
  // builds where Supabase is not configured, which used to dead-end here.
  // Both are honest about what they are: a local account lives only on
  // this device; the demo is Alex Rivera's offline sample workspace, not
  // a real account and never sent to an auth provider.
  const localAndDemoOptions = (
    <div className="space-y-3 border-t border-border pt-5">
      <p className="eyebrow">Other ways in</p>
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="press w-full"
        onClick={() =>
          void navigate({ to: state.onboardingComplete ? "/dashboard" : "/onboarding" })
        }
      >
        <HardDrive /> Continue with a local account <ArrowRight />
      </Button>
      <p className="text-center text-xs leading-5 text-muted-foreground">
        No email or password needed. Your library stays on this device. You can set up login later
        from Account &amp; sync.
      </p>
      <AstryxButton
        label={demoBusy ? "Loading demo…" : "Try the demo account"}
        variant="secondary"
        size="lg"
        width="100%"
        isLoading={demoBusy}
        isDisabled={busy || demoBusy}
        icon={<Play className="size-4" aria-hidden="true" />}
        onClick={() => void openDemoProfile()}
      />
      <p className="text-center text-xs leading-5 text-muted-foreground">
        Explore Alex Rivera’s sample workspace — decks, friends and chats included. It runs fully
        offline on this device and isn’t a real account. If you already have a local workspace,
        Knowly asks before replacing it.
      </p>
    </div>
  );

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="relative min-h-dvh overflow-hidden bg-background"
    >
      {/* Animated paper texture behind everything; the form itself sits
          on a solid sheet, so fields and errors never fight it. */}
      <PaperTexture calm={state.settings.potatoMode || state.settings.reducedMotion} fixed />
      <div className="relative mx-auto grid min-h-dvh w-full max-w-6xl items-center gap-12 pb-[max(2rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-[max(2rem,env(safe-area-inset-top))] sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))] lg:grid-cols-[0.98fr_1.02fr] lg:gap-16 lg:pb-[max(3.5rem,env(safe-area-inset-bottom))] lg:pt-[max(3.5rem,env(safe-area-inset-top))]">
        {/* Account side: first in the DOM, so the form leads on phones and sits left on desktop. */}
        <section className="mx-auto w-full max-w-md">
          <div className="mb-6 flex items-center justify-between gap-3">
            <Link
              to="/"
              aria-label="Knowly home"
              className="flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span className="icon-tile size-11 border-[1.5px] border-foreground bg-foreground shadow-[3px_3px_0_var(--primary)] dark:shadow-none">
                <Logo className="size-7 rounded-lg" />
              </span>
              <div>
                <p className="font-display text-[22px] font-bold leading-none tracking-[-0.04em]">
                  Knowly
                </p>
                <p className="eyebrow mt-1.5">Free study workspace</p>
              </div>
            </Link>
            <ThemeToggle />
          </div>

          <div className="anim-fade-up panel overflow-hidden">
            <div className="border-b-2 border-foreground bg-foreground px-6 py-7 text-background dark:border-border dark:bg-background dark:text-foreground sm:px-7">
              <div className="eyebrow flex items-center gap-2 text-block-lemon dark:text-muted-foreground">
                <Lock className="size-3" />
                Account
              </div>
              <h1 className="mt-2.5 font-display text-4xl font-bold leading-[0.98] tracking-[-0.04em] text-background dark:text-foreground">
                {copy.title}
              </h1>
              <p className="mt-2 text-sm leading-6 text-background/70 dark:text-muted-foreground">
                {copy.subtitle}
              </p>
            </div>

            <div className="space-y-5 p-6 sm:p-7">
              {!configured ? (
                <>
                  <Banner
                    status="warning"
                    title="Online sign-in isn’t set up in this build"
                    description="This copy of Knowly has no Supabase connection configured, so account sync is unavailable here. You can still study — use a local account on this device, or explore the offline demo."
                  />
                  {(sessionError || error) && (
                    <p
                      ref={errorSummaryRef}
                      tabIndex={-1}
                      role="alert"
                      className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                      {error || sessionError}
                    </p>
                  )}
                  {localAndDemoOptions}
                </>
              ) : loading ? (
                <div
                  className="grid min-h-40 place-items-center"
                  role="status"
                  aria-label="Checking sign-in"
                >
                  <div className="flex flex-col items-center gap-3 text-sm font-semibold text-muted-foreground">
                    <div
                      aria-hidden="true"
                      className="size-7 animate-spin rounded-full border-2 border-border border-t-primary"
                    />
                    Checking sign-in…
                  </div>
                </div>
              ) : user ? (
                <div className="space-y-4">
                  {cloudStatus === "error" && !continueOffline ? (
                    <CloudLoadErrorPanel
                      error={cloudError}
                      onRetry={retryCloudLoad}
                      onContinueOffline={() => setContinueOffline(true)}
                    />
                  ) : (
                    <>
                      <div className="panel-quiet flex items-center gap-3 p-4">
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt=""
                            className="size-11 shrink-0 rounded-2xl border border-border object-cover"
                          />
                        ) : (
                          <span className="icon-tile size-11 shrink-0 bg-primary/10 text-xl">
                            {state.settings.avatarEmoji ||
                              (state.settings.displayName || "K").trim().charAt(0).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {state.settings.displayName || "Signed in"}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {user.email ?? "Email account"}
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-2">
                        <Button asChild size="lg" className="w-full">
                          <Link to={postSignInDestination ?? "/login"}>
                            Continue to Knowly <ArrowRight />
                          </Link>
                        </Button>
                        <div className="grid grid-cols-2 gap-2">
                          <Button asChild variant="outline" className="w-full">
                            <Link to="/account">Account & sync</Link>
                          </Button>
                          <Button
                            variant="ghost"
                            className="w-full"
                            onClick={() => void signOutHere()}
                            disabled={busy}
                          >
                            Sign out
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                  {cloudStatus === "error" && !continueOffline ? (
                    <div className="grid gap-2">
                      <Button
                        variant="ghost"
                        className="w-full"
                        onClick={() => void signOutHere()}
                        disabled={busy}
                      >
                        Sign out
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  {(sessionError || error) && (
                    <p
                      ref={errorSummaryRef}
                      tabIndex={-1}
                      role="alert"
                      className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3.5 text-sm leading-6 text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                      {error || sessionError}
                    </p>
                  )}
                  {message && (
                    <div
                      ref={messageRef}
                      tabIndex={-1}
                      role="status"
                      className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-2xl"
                    >
                      <Banner status="success" title={message} />
                    </div>
                  )}
                  {confirmationEmail && (
                    <div className="panel-quiet p-4 text-sm">
                      <p className="font-semibold">Didn't get the confirmation email?</p>
                      <p className="mt-1 break-all text-xs leading-5 text-muted-foreground">
                        It was sent to {confirmationEmail}. Resend it, or use a different email if
                        that address was wrong.
                      </p>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void resendConfirmation()}
                          disabled={resendingConfirmation}
                          aria-busy={resendingConfirmation || undefined}
                          className="w-full"
                        >
                          {resendingConfirmation ? "Sending…" : "Resend email"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={useDifferentEmail}
                          className="w-full"
                        >
                          Different email
                        </Button>
                      </div>
                    </div>
                  )}

                  <div
                    aria-label="Account action"
                    className="grid grid-cols-2 gap-1 rounded-full border border-border bg-surface-2 p-1"
                  >
                    {(["signin", "signup"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={mode === value}
                        onClick={() => switchMode(value)}
                        className={cn(
                          "press min-h-11 rounded-full px-3 py-2 text-sm font-semibold transition-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          mode === value
                            ? "bg-surface text-foreground shadow-sheet"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {value === "signin" ? "Sign in" : "Create account"}
                      </button>
                    ))}
                  </div>

                  <form
                    id="auth-form"
                    noValidate
                    aria-busy={busy || undefined}
                    onSubmit={(event) => void submit(event)}
                    className="space-y-4"
                  >
                    <div className="space-y-2">
                      <Label htmlFor="auth-email">Email</Label>
                      <Input
                        ref={emailInputRef}
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@school.edu"
                        required
                        aria-invalid={fieldErrors.email ? true : undefined}
                        aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
                        className={fieldErrors.email ? "border-destructive" : undefined}
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          setFieldErrors((current) => ({ ...current, email: undefined }));
                          if (
                            confirmationEmail &&
                            event.target.value.trim() !== confirmationEmail
                          ) {
                            setConfirmationEmail("");
                          }
                        }}
                      />
                      {fieldErrors.email && (
                        <p
                          id="auth-email-error"
                          className="text-[13px] font-semibold text-destructive"
                        >
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>
                    {mode !== "reset" && (
                      <div className="space-y-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <Label htmlFor="auth-password">Password</Label>
                          {mode === "signin" && (
                            <button
                              type="button"
                              className="inline-flex min-h-11 items-center rounded-full px-2 text-[13px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => switchMode("reset")}
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Input
                            ref={passwordInputRef}
                            id="auth-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete={mode === "signup" ? "new-password" : "current-password"}
                            required
                            minLength={mode === "signup" ? PASSWORD_MIN_LENGTH : undefined}
                            aria-invalid={fieldErrors.password ? true : undefined}
                            aria-describedby={
                              [
                                mode === "signup" ? "auth-password-hint" : null,
                                fieldErrors.password ? "auth-password-error" : null,
                              ]
                                .filter(Boolean)
                                .join(" ") || undefined
                            }
                            value={password}
                            onChange={(event) => {
                              setPassword(event.target.value);
                              setFieldErrors((current) => ({
                                ...current,
                                password: undefined,
                              }));
                            }}
                            className={cn("pr-11", fieldErrors.password && "border-destructive")}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((shown) => !shown)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            aria-pressed={showPassword}
                            className="press absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {showPassword ? (
                              <EyeOff className="size-4" />
                            ) : (
                              <Eye className="size-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {mode === "signup" && (
                      <p
                        id="auth-password-hint"
                        className="text-xs leading-5 text-muted-foreground"
                      >
                        Use at least {PASSWORD_MIN_LENGTH} characters.
                      </p>
                    )}
                    {fieldErrors.password && mode !== "reset" && (
                      <p
                        id="auth-password-error"
                        className="text-[13px] font-semibold text-destructive"
                      >
                        {fieldErrors.password}
                      </p>
                    )}

                    {mode === "signup" && (
                      <div className="space-y-2">
                        <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-[13px] leading-5 text-muted-foreground">
                          <input
                            ref={agreementInputRef}
                            id="auth-agreement"
                            type="checkbox"
                            required
                            checked={agreed}
                            aria-invalid={fieldErrors.agreement ? true : undefined}
                            aria-describedby={
                              fieldErrors.agreement ? "auth-agreement-error" : undefined
                            }
                            onChange={(event) => {
                              setAgreed(event.target.checked);
                              setFieldErrors((current) => ({
                                ...current,
                                agreement: undefined,
                              }));
                            }}
                            className="mt-0.5 size-5 shrink-0 accent-primary"
                          />
                          <span>
                            I agree to the{" "}
                            <Link
                              to="/terms"
                              className="font-semibold underline underline-offset-2"
                            >
                              Terms
                            </Link>{" "}
                            and{" "}
                            <Link
                              to="/privacy"
                              className="font-semibold underline underline-offset-2"
                            >
                              Privacy Policy
                            </Link>
                            , and I am at least 13 years old or have a parent or guardian's
                            permission to use Knowly.
                          </span>
                        </label>
                        {fieldErrors.agreement && (
                          <p
                            id="auth-agreement-error"
                            className="text-[13px] font-semibold text-destructive"
                          >
                            {fieldErrors.agreement}
                          </p>
                        )}
                      </div>
                    )}

                    <Button
                      type="submit"
                      size="lg"
                      className="w-full"
                      disabled={busy}
                      aria-busy={busy || undefined}
                    >
                      {mode === "reset" ? <Mail /> : <Lock />}
                      {busy ? "Please wait…" : copy.submit}
                      {!busy && mode !== "reset" && <ArrowRight />}
                    </Button>
                  </form>

                  {mode === "reset" && (
                    <button
                      type="button"
                      className="inline-flex min-h-11 w-full items-center justify-center rounded-full text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => switchMode("signin")}
                    >
                      Back to sign in
                    </button>
                  )}

                  {localAndDemoOptions}

                  <div className="flex items-start gap-2 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">
                    <NotebookPen className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      Your account keeps a private copy of your library so your next device picks up
                      where this one stopped. You can manage or remove it anytime from Account &
                      sync.
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          <p className="mt-5 text-center text-[11px] text-muted-foreground">
            <Link
              to="/privacy"
              className="inline-flex min-h-11 items-center rounded-full px-1 font-semibold hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Privacy
            </Link>
            <span className="px-2 opacity-50">·</span>
            <Link
              to="/terms"
              className="inline-flex min-h-11 items-center rounded-full px-1 font-semibold hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Terms
            </Link>
            <span className="px-2 opacity-50">·</span>
            <a
              href={CONTACT_ISSUES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center rounded-full px-1 font-semibold hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Contact
            </a>
          </p>
          <CopyrightNotice className="mt-4 text-center" />
        </section>

        {/* Showcase side: below the form on phones, right column on desktop. */}
        <section className="mx-auto w-full max-w-xl lg:max-w-none">
          <div className="mx-auto mb-6 w-full max-w-[520px]">
            <p className="eyebrow">Inside Knowly</p>
            <h2 className="mt-3 font-display text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-[1.08] tracking-[-0.02em]">
              Pick up exactly where you left off.
            </h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
              Click through the parts of Knowly students use every day, from Daily Review to printed
              reviewers.
            </p>
          </div>
          <LoginFeatureShowcase />
        </section>
      </div>
      <ConfirmDialog
        open={demoConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setDemoConfirm(null);
        }}
        title="Load Alex's demo profile?"
        description={
          demoConfirm?.quarantined
            ? "Your saved library couldn't be read and a recovery copy is preserved. Loading the demo replaces the current workspace and, once the demo is ready, discards that preserved copy. Cancel to keep it and recover from Snapshots instead."
            : "This replaces the current local workspace. Export a backup first if you need it."
        }
        confirmLabel="Replace workspace"
        cancelLabel="Keep my workspace"
        destructive
        busy={demoBusy}
        onConfirm={() => openDemoProfile(true)}
      />
    </main>
  );
}
