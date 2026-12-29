import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  ClipboardList,
  Gauge,
  GraduationCap,
  Hammer,
  Layers,
  LockKeyhole,
  Menu,
  MessageCircle,
  MonitorSmartphone,
  NotebookPen,
  Printer,
  RotateCw,
  ShieldCheck,
  Target,
  Trophy,
  Users,
  WifiOff,
  Scissors,
  Swords,
  X,
  ZoomIn,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { InstallAppButton } from "@/components/app-install";
import { CopyrightNotice } from "@/components/copyright-notice";
import { LandingDeveloperHatch } from "@/components/landing-developer-hatch";
import { PaperTexture } from "@/components/paper-texture";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { Card as AstryxCard } from "@astryxdesign/core/Card";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { useKnowly } from "@/store/knowly";
import {
  hasStoredAuthHint,
  isCloudOnboardingStateSettled,
  resolveLandingRedirect,
  resolveOnboardingRoute,
} from "@/lib/post-signin-redirect";
import { isDemoSessionStored } from "@/lib/demo-session";
import { isDevHatchEnabled } from "@/lib/developer-mode";
import { CONTACT_ISSUES_URL, SITE_NAME, canonicalUrl, socialImageMeta } from "@/lib/site-metadata";

/**
 * Landing (Bound Edition): premium SaaS structure — floating sheet header,
 * hero with a framed product screenshot, subject marquee, workspace
 * overview, feature bento, honest proof band, audience, privacy, Prompt
 * Forge, FAQ, footer. Structure reimplemented from free sources (21st.dev
 * hero/bento shortlist and Magic UI marquee/bento, MIT/inspiration-only;
 * MiniDev UI / Kairo Blocks Lite spacing, MIT) — no code vendored, no
 * stock photography, no invented metrics, testimonials, logos or pricing.
 *
 * Imagery is real in-app screenshots captured after the redo lands. Until
 * then each slot renders a styled placeholder; dropping the .webp files
 * into src/assets/landing/ (dashboard, daily-review, print-studio, decks,
 * chat) makes them appear on the next build with no code change, and a
 * missing file never breaks the build (glob simply finds nothing).
 */
const LANDING_SHOTS = import.meta.glob<string>("../assets/landing/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

function landingShot(file: string): string | undefined {
  const key = Object.keys(LANDING_SHOTS).find((path) => path.endsWith(`/${file}`));
  return key ? LANDING_SHOTS[key] : undefined;
}

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Knowly — A study app that gets you. Free, with no subscription." },
      {
        name: "description",
        content:
          "A free study workspace for your notes, flashcards, and reviews. Create an online account to sync across devices, or keep your study space local. Free, with no subscription.",
      },
      {
        property: "og:title",
        content: "Knowly — A study app that gets you. Free, with no subscription.",
      },
      {
        property: "og:description",
        content:
          "Sync your study library across devices with a free Knowly account, or keep it local. Free, with no subscription.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:url", content: canonicalUrl("/") },
      { name: "twitter:card", content: "summary_large_image" },
      ...socialImageMeta(),
    ],
    links: [{ rel: "canonical", href: canonicalUrl("/") }],
  }),
  component: Landing,
});

const NAV_LINKS = [
  ["#explore", "Explore"],
  ["#what-you-get", "What you get"],
  ["#how-it-works", "How it works"],
  ["#privacy", "Privacy"],
  ["#compatibility", "Compatibility"],
  ["#faq", "FAQ"],
] as const;

const SUBJECTS = [
  "Mathematics",
  "Science",
  "English",
  "Filipino",
  "History",
  "Biology",
  "Chemistry",
  "Literature",
  "Geography",
  "Computer studies",
  "Values education",
  "Social studies",
] as const;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Landing() {
  const navigate = useNavigate();
  const { state, hydrated, updateSettings } = useKnowly();
  const { configured, loading: authLoading, user, isDemoSession } = useAuth();
  const { status: cloudStatus } = useCloudSync();
  // Probably-signed-in hint, read once synchronously so a returning
  // signed-in (or demo) visitor gets the opening splash instead of a
  // flash of marketing while auth restoration resolves. Hint only —
  // routing still waits for the real session.
  const [storedAuthHint] = useState(() => {
    try {
      return hasStoredAuthHint(Object.keys(window.localStorage)) || isDemoSessionStored();
    } catch {
      return false;
    }
  });
  const [hatchTaps, setHatchTaps] = useState(0);
  const [hatchOpen, setHatchOpen] = useState(false);
  const potatoMode = state.settings.potatoMode;
  const calmTexture = potatoMode || state.settings.reducedMotion;
  const [activeSection, setActiveSection] = useState<string>("");
  const [showTop, setShowTop] = useState(false);
  // Sticky section indicator + back-to-top visibility + scroll reveals.
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 900);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const sections = NAV_LINKS.map(([href]) => document.querySelector(href)).filter(
      (el): el is Element => Boolean(el),
    );
    const spy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActiveSection(`#${e.target.id}`);
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    sections.forEach((el) => spy.observe(el));
    const reveals = document.querySelectorAll("[data-reveal]");
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let revealObs: IntersectionObserver | undefined;
    // Keep reveal state in sync with both the app settings and the OS
    // preference: when observation stops (Potato Mode, app reduced motion
    // or OS reduced motion) the hiding class comes off so no section can
    // be stranded transparent, and when motion is allowed again
    // observation resumes for sections not yet revealed.
    const syncReveals = () => {
      revealObs?.disconnect();
      revealObs = undefined;
      if (calmTexture || motionQuery.matches) {
        reveals.forEach((el) => el.classList.remove("kx-reveal"));
        return;
      }
      revealObs = new IntersectionObserver(
        (entries) => {
          for (const e of entries)
            if (e.isIntersecting) {
              e.target.classList.add("kx-in");
              revealObs?.unobserve(e.target);
            }
        },
        { threshold: 0.08 },
      );
      reveals.forEach((el) => {
        el.classList.add("kx-reveal");
        if (!el.classList.contains("kx-in")) revealObs?.observe(el);
      });
    };
    syncReveals();
    motionQuery.addEventListener("change", syncReveals);
    return () => {
      window.removeEventListener("scroll", onScroll);
      spy.disconnect();
      motionQuery.removeEventListener("change", syncReveals);
      revealObs?.disconnect();
    };
  }, [calmTexture]);

  const tapPreviewControl = () => {
    if (hatchTaps >= 6) {
      setHatchTaps(0);
      setHatchOpen(true);
    } else {
      setHatchTaps((count) => count + 1);
    }
  };

  const openApp = () => {
    if (authLoading) return;
    if (!hydrated || (!user && !isDemoSession && !state.onboardingComplete)) {
      void navigate({ to: "/login" });
      return;
    }
    const destination = resolveOnboardingRoute({
      hydrated,
      authenticated: Boolean(user) || isDemoSession,
      cloudConfigured: configured,
      cloudSettled: isCloudOnboardingStateSettled({
        configured,
        userId: user?.id,
        status: cloudStatus,
      }),
      onboardingComplete: state.onboardingComplete,
    });
    // A signed-in account whose cloud state is still loading goes through
    // /login, which holds until the account's own state is known instead of
    // routing on the previous account's (or the default) local flag.
    void navigate({ to: destination ?? "/login" });
  };

  // Already signed in? Skip the landing page and go straight to the app —
  // no click needed. A demo session counts as signed in here, so loading
  // Alex's demo bounces straight into the dashboard instead of leaving
  // the landing page's sign-in buttons staring back. Logged-out visitors
  // stay here, including a user who just signed out (their local workspace
  // is still complete, and bouncing them back into the dashboard would
  // make sign-out look broken).
  const signedIn = Boolean(user) || isDemoSession;
  const landingRedirect = resolveLandingRedirect({
    authLoading,
    hydrated,
    authenticated: signedIn,
    cloudConfigured: configured,
    cloudSettled: isCloudOnboardingStateSettled({
      configured,
      userId: user?.id,
      status: cloudStatus,
    }),
    cloudFailed: cloudStatus === "error",
    onboardingComplete: state.onboardingComplete,
  });
  useEffect(() => {
    if (landingRedirect) {
      void navigate({ to: landingRedirect, replace: true });
    }
  }, [landingRedirect, navigate]);

  // Signed in but the destination is not decided yet (local state still
  // hydrating, or onboarding incomplete locally while the account's cloud
  // state loads): show an opening splash, never the marketing page with
  // its "Sign in" buttons. The redirect effect above fires the moment the
  // decision lands; the sign-in link is the escape hatch if sync hangs,
  // since /login owns the retry / continue-offline panel.
  if (signedIn || (authLoading && storedAuthHint)) {
    return (
      <div
        className={`grid min-h-dvh place-items-center bg-background px-5 text-foreground ${calmTexture ? "kx-calm" : ""}`}
      >
        <div className="panel flex w-full max-w-sm flex-col items-center gap-5 p-8 text-center">
          <div role="status" className="flex flex-col items-center gap-5">
            <span className="icon-tile size-12 bg-primary/10">
              <Logo className="size-7" alt="" />
            </span>
            <div
              aria-hidden="true"
              className="size-8 rounded-full border-2 border-surface-hover border-t-primary motion-safe:animate-spin"
            />
            <p className="font-display text-lg font-semibold">Opening your workspace…</p>
            <p className="text-sm leading-6 text-muted-foreground">
              You are signed in, so we are skipping the homepage.
            </p>
          </div>
          <Link
            to="/login"
            className={`inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-hover ${FOCUS_RING}`}
          >
            Taking a while? Go to sign-in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`kx-landing min-h-dvh overflow-x-clip bg-background text-foreground ${calmTexture ? "kx-calm" : ""}`}
    >
      <style>{KX_CSS}</style>
      {/* Floating sheet header, inset like the app shell's header bar. */}
      <header className="sticky top-0 z-40 border-b-2 border-foreground bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-1 px-3 py-1.5 sm:gap-2 sm:px-5">
          <Link
            to="/"
            className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full pr-1 ${FOCUS_RING}`}
            aria-label="Knowly home"
          >
            <span className="icon-tile size-8 shrink-0 bg-primary/10">
              <Logo className="size-5" alt="" />
            </span>
            <span className="hidden font-display text-base font-bold tracking-tight min-[420px]:inline">
              Knowly
            </span>
          </Link>

          <nav
            aria-label="Sections"
            className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 min-[900px]:flex lg:gap-1"
          >
            {NAV_LINKS.map(([href, label]) => (
              <a
                key={href}
                href={href}
                aria-current={activeSection === href ? "true" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-[calc(var(--radius)*0.45)] px-2 text-xs font-semibold transition-paper hover:bg-surface-2 hover:text-foreground lg:px-3 lg:text-[13px] ${FOCUS_RING} ${activeSection === href ? "bg-foreground text-background" : "text-muted-foreground"}`}
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            <InstallAppButton className="hidden xl:inline-flex" />
            <ThemeToggle className="min-h-11 min-w-11 justify-center px-2.5 text-[13px]" />
            {/* Potato Mode, reachable signed-out (Fred): toggles the same
                app-wide setting Settings uses, so the homepage calms the
                moment it is pressed and the choice persists. */}
            <button
              type="button"
              aria-pressed={potatoMode}
              aria-label={`Potato Mode ${potatoMode ? "on" : "off"}. Turn it ${potatoMode ? "off" : "on"} to ${potatoMode ? "restore motion and decoration" : "calm motion and decoration for slower devices"}.`}
              title="Potato Mode: calm motion and decoration for slower devices"
              onClick={() => updateSettings({ potatoMode: !potatoMode })}
              className={`press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-semibold transition-paper ${FOCUS_RING} ${
                potatoMode
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-surface text-muted-foreground shadow-sheet hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              <Gauge className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Potato</span>
              <span aria-hidden="true">{potatoMode ? "On" : "Off"}</span>
            </button>
            {isDemoSession ? (
              <Link
                to="/dashboard"
                className={`hidden min-h-11 items-center rounded-full px-3 text-[13px] font-semibold text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground md:inline-flex ${FOCUS_RING}`}
              >
                Open workspace
              </Link>
            ) : (
              <Link
                to="/login"
                className={`hidden min-h-11 items-center rounded-full px-3.5 text-sm font-semibold text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground md:inline-flex ${FOCUS_RING}`}
              >
                Sign in
              </Link>
            )}
            <Button
              type="button"
              size="sm"
              onClick={openApp}
              disabled={authLoading}
              className="press"
            >
              {authLoading ? "Loading…" : "Try Knowly"}
              <ArrowUpRight aria-hidden="true" />
            </Button>
            <details
              className="relative min-[900px]:hidden"
              onClick={(event) => {
                if (event.target instanceof Element && event.target.closest("a")) {
                  event.currentTarget.open = false;
                }
              }}
            >
              <summary
                aria-label="Open site navigation"
                className={`grid size-11 cursor-pointer list-none place-items-center rounded-full border border-border bg-surface shadow-sheet transition-paper hover:bg-surface-2 [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}
              >
                <Menu className="size-4.5" aria-hidden="true" />
              </summary>
              <nav
                aria-label="Mobile sections"
                className="panel absolute right-0 top-full z-50 mt-2 w-60 p-2 shadow-float"
              >
                {NAV_LINKS.map(([href, label]) => (
                  <a
                    key={href}
                    href={href}
                    className={`flex min-h-11 items-center rounded-2xl px-3.5 text-sm font-semibold transition-paper hover:bg-surface-2 ${FOCUS_RING}`}
                  >
                    {label}
                  </a>
                ))}
                {isDemoSession ? (
                  <Link
                    to="/dashboard"
                    className={`mt-1 flex min-h-11 items-center rounded-2xl border-t border-border px-3.5 text-sm font-semibold transition-paper hover:bg-surface-2 ${FOCUS_RING}`}
                  >
                    Open workspace
                  </Link>
                ) : (
                  <Link
                    to="/login"
                    className={`mt-1 flex min-h-11 items-center rounded-2xl border-t border-border px-3.5 text-sm font-semibold transition-paper hover:bg-surface-2 ${FOCUS_RING}`}
                  >
                    Sign in
                  </Link>
                )}
              </nav>
            </details>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {/* Hero */}
        <section className="relative isolate overflow-hidden px-5 pb-24 pt-12 sm:px-8 sm:pb-32 sm:pt-16">
          <PaperTexture calm={calmTexture} />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[0.92fr_1.08fr] lg:gap-14">
            <div className="anim-fade-up max-w-xl">
              <p className="chip">
                <GraduationCap className="size-3.5 text-primary" aria-hidden="true" />
                Made by a student. For students.
              </p>
              <h1 className="mt-6 font-display text-[clamp(2.75rem,6vw,4.75rem)] font-bold leading-[1.02] tracking-[-0.03em]">
                A study app
                <br />
                that{" "}
                <span className="relative inline-block text-primary">
                  gets you.
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 220 14"
                    preserveAspectRatio="none"
                    className="landing-pen-underline absolute -bottom-2 left-0 h-3 w-full text-primary"
                  >
                    <path
                      d="M3 10 C 60 3, 150 3, 217 8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </h1>
              <RotatingLine calm={calmTexture} />
              <p className="mt-4 max-w-lg text-lg leading-8 text-muted-foreground">
                No lectures about “unlocking your potential.” Just the notes, flashcards, and
                reviews you need, in one place, built by someone who’s in this with you. Create a
                free account to sync across devices, or keep your study space local. Knowly is free
                forever either way.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <AstryxButton
                  label={authLoading ? "Loading…" : "Start studying"}
                  variant="primary"
                  size="lg"
                  isLoading={authLoading}
                  onClick={openApp}
                  endContent={<ArrowRight className="size-4" aria-hidden="true" />}
                />
                <AstryxButton
                  label="Take a look around"
                  variant="secondary"
                  size="lg"
                  href="#what-you-get"
                />
              </div>
              <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-muted-foreground">
                {["Free, with no subscription.", "Free account sync.", "Works offline."].map(
                  (item) => (
                    <li key={item} className="inline-flex items-center gap-1.5">
                      <Check className="size-4 text-success" aria-hidden="true" />
                      {item}
                    </li>
                  ),
                )}
              </ul>
            </div>

            <div className="relative">
              {/* Unslop: one static chip, no float loop. */}
              <span
                aria-hidden="true"
                className="chip absolute -bottom-4 right-16 z-10 hidden rotate-[-1deg] bg-block-lemon px-3.5 py-2 text-[13px] font-semibold text-ink shadow-lift lg:inline-flex"
              >
                <Check className="size-3.5" /> Free forever · 0 trackers
              </span>
              <div className="absolute -bottom-12 -left-6 z-20 hidden rotate-[-4deg] lg:block">
                <LiveCard />
              </div>
              <ScreenshotSlot
                file="dashboard.webp"
                label="Knowly dashboard"
                alt="The Knowly dashboard, showing today's review queue, study progress, and recent decks."
                caption="Your home screen: what’s due, what’s next, and where you left off."
                eager
                onSecretTap={tapPreviewControl}
                className="anim-fade-up shadow-float"
              />
            </div>
          </div>
        </section>

        <SubjectMarquee calm={potatoMode || state.settings.reducedMotion} />

        <TryReview />

        <FeatureTabs openApp={openApp} authLoading={authLoading} />

        {/* Workspace overview */}
        <section className="px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2 lg:gap-16">
            <div>
              <p className="eyebrow">One workspace</p>
              <h2 className="mt-3 max-w-md font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                Less app juggling. More actual studying.
              </h2>
              <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                You already have enough tabs open. Knowly brings the parts of studying that work
                together, without making you learn a whole new productivity religion.
              </p>
              <ul className="mt-8 space-y-5">
                {[
                  {
                    icon: Hammer,
                    title: "Make the materials, not busywork.",
                    description:
                      "Turn notes and PDFs into flashcards, or bring in the decks you already have. Spend your time learning, not formatting.",
                  },
                  {
                    icon: Target,
                    title: "Know what to study next.",
                    description:
                      "Smart reviews help you revisit the tricky stuff before it disappears from your memory. No guessing, no guilt trip.",
                  },
                  {
                    icon: NotebookPen,
                    title: "Keep your study life in one place.",
                    description:
                      "Notes, decks, courses, and progress belong together. Your study setup should make sense to you — not another app company.",
                  },
                ].map((tool) => (
                  <li key={tool.title} className="flex gap-4">
                    <span className="icon-tile size-11 bg-primary/10 text-primary">
                      <tool.icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-semibold leading-snug">
                        {tool.title}
                      </h3>
                      <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                        {tool.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <ScreenshotSlot
              file="decks.webp"
              label="Deck library"
              alt="The Knowly deck library, showing study decks with subjects and card counts."
              caption="Every deck, course and notebook in one library — yours, on your device."
              visual={<DeckVisual />}
            />
          </div>
        </section>

        {/* Workflows / features bento */}
        <section id="what-you-get" className="scroll-mt-28 px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="grid gap-6 md:grid-cols-[0.8fr_1.2fr] md:items-end">
              <div>
                <p className="eyebrow">The useful stuff</p>
                <h2 className="mt-3 max-w-md font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                  Built around how studying actually happens.
                </h2>
              </div>
              <p className="max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                Review a little every day, print the reviewer the night before, then duel a
                classmate after class. One app, the whole routine.
              </p>
            </div>

            <div className="bento-grid mt-10 md:grid-cols-3">
              <AstryxCard padding={0} className="bento-cell group md:col-span-2">
                <div className="grid items-center gap-6 sm:grid-cols-2">
                  <div>
                    <span className="icon-tile size-11 bg-primary/10 text-primary">
                      <RotateCw className="size-5" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 font-display text-xl font-semibold">Daily Review</h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                      Spaced repetition brings cards back right before you forget them, so a short
                      session keeps a whole subject alive.
                    </p>
                  </div>
                  <ScreenshotSlot
                    file="daily-review.webp"
                    label="Daily Review"
                    alt="A Daily Review multiple-choice question in Knowly, with four answer options and a Reveal answer button."
                    caption="Cards return right before you forget them."
                    visual={<CurveVisual />}
                    compact
                  />
                </div>
              </AstryxCard>

              <AstryxCard padding={0} className="bento-cell group">
                <span className="icon-tile size-11 bg-accent/10 text-accent">
                  <Layers className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Decks your way</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  Flashcards, multiple choice, matching, ordering and more — make them by hand,
                  import what you have, or generate a set and check it.
                </p>
              </AstryxCard>

              <AstryxCard padding={0} className="bento-cell group">
                <span className="icon-tile size-11 bg-accent/10 text-accent">
                  <BookOpen className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Courses and modules</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  Whole subjects broken into lessons with checkpoints, so “study Science” becomes a
                  list you can actually finish.
                </p>
              </AstryxCard>

              <AstryxCard padding={0} className="bento-cell group md:col-span-2">
                <div className="grid items-center gap-6 sm:grid-cols-2">
                  <ScreenshotSlot
                    file="print-studio.webp"
                    label="Print studio"
                    alt="Knowly's print studio previewing a printable practice exam beside its deck picker."
                    caption="Reviewers and flashcard sheets that line up after cutting."
                    visual={<SheetVisual />}
                    compact
                  />
                  <div>
                    <span className="icon-tile size-11 bg-primary/10 text-primary">
                      <Printer className="size-5" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 font-display text-xl font-semibold">
                      Print it, hold it, learn it
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                      Cheat sheets, exam papers and multi-card flashcard sheets with backs that line
                      up after cutting — made for the printer you actually have.
                    </p>
                  </div>
                </div>
              </AstryxCard>

              <AstryxCard padding={0} className="bento-cell group md:col-span-2">
                <div className="grid items-center gap-6 sm:grid-cols-2">
                  <div>
                    <span className="icon-tile size-11 bg-primary/10 text-primary">
                      <MessageCircle className="size-5" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 font-display text-xl font-semibold">
                      Study with your class
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                      Friends, group chat, duels and weekly leagues. Share a reviewer with the
                      class, then settle who actually read it.
                    </p>
                    <p className="mt-4 flex flex-wrap gap-2">
                      <span className="chip">
                        <Trophy className="size-3.5" aria-hidden="true" /> Weekly leagues
                      </span>
                      <span className="chip">
                        <Users className="size-3.5" aria-hidden="true" /> Friends only
                      </span>
                    </p>
                  </div>
                  <ScreenshotSlot
                    file="chat.webp"
                    label="Class chat"
                    alt="Knowly chat showing direct messages and class group conversations."
                    caption="Reviewers, duels and leagues with the people you study with."
                    visual={<ChatVisual />}
                    compact
                  />
                </div>
              </AstryxCard>

              <AstryxCard padding={0} className="bento-cell group">
                <span className="icon-tile size-11 bg-accent/10 text-accent">
                  <NotebookPen className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Notebooks too</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  Handwritten pages and notes live beside your decks, not in a separate app you
                  forget to open.
                </p>
              </AstryxCard>
            </div>
          </div>
        </section>

        {/* Honest proof band: only claims that are true by construction. */}
        <section aria-label="What Knowly promises" className="px-5 sm:px-8">
          <div className="panel relative mx-auto max-w-6xl overflow-hidden px-6 py-8 sm:px-10">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 flex h-1.5">
              <span className="flex-1 bg-primary" />
              <span className="flex-1 bg-accent" />
              <span className="flex-1 bg-block-lemon" />
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4">
              {[
                { value: "Free", label: "No subscription, no paid tier" },
                { value: "Offline", label: "Your library works without a connection" },
                { value: "0", label: "Trackers, ads or analytics" },
                { value: "A4", label: "Print-ready reviewers and flashcards" },
              ].map((proof) => (
                <div key={proof.label}>
                  <dt className="kpi-label">{proof.label}</dt>
                  <dd className="kpi-value mt-2 text-primary">{proof.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <WeekStrip />

        <BeforeAfter openApp={openApp} />

        <FeatureDirectory />

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-28 px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[0.8fr_1.2fr]">
            <div>
              <p className="eyebrow">No big setup</p>
              <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                Start where you are.
              </h2>
              <p className="mt-4 max-w-md leading-7 text-muted-foreground">
                Use the notes you already have. Pick the tools that help. You don’t need a perfect
                system before you can get started.
              </p>
            </div>
            <ol className="panel divide-y divide-border px-6 sm:px-8">
              {[
                {
                  title: "Bring your study stuff.",
                  description: "Add notes, PDFs, or flashcards you’ve already made.",
                },
                {
                  title: "Pick what helps today.",
                  description: "Make cards, review a deck, write notes, or work through a course.",
                },
                {
                  title: "Keep moving at your pace.",
                  description: "See what’s clicking and what could use another look.",
                },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-5 py-6">
                  <span className="icon-tile size-9 shrink-0 bg-primary/10 font-mono text-sm font-semibold text-primary">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-lg font-semibold">{step.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground sm:text-base">
                      {step.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Who it's for */}
        <section className="px-5 pb-16 sm:px-8 sm:pb-24">
          <div className="mx-auto max-w-6xl">
            <p className="eyebrow">Who it’s for</p>
            <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
              If you have an exam coming, you’re in the right place.
            </h2>
            <div className="bento-grid mt-10 md:grid-cols-3">
              {[
                {
                  icon: GraduationCap,
                  title: "Students cramming honestly",
                  description:
                    "Pointers in, reviewer out. Daily Review keeps last week’s lesson from evaporating before the quiz.",
                },
                {
                  icon: Users,
                  title: "Classes that share",
                  description:
                    "One person makes the reviewer, everyone studies from it — then duels and leagues keep it friendly.",
                },
                {
                  icon: MonitorSmartphone,
                  title: "Old laptops welcome",
                  description:
                    "Knowly runs in the browser, works offline, and Potato Mode calms the decoration down for slower devices.",
                },
              ].map((audience) => (
                <AstryxCard key={audience.title} padding={0} className="bento-cell group">
                  <span className="icon-tile size-11 bg-primary/10 text-primary">
                    <audience.icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-display text-xl font-semibold">{audience.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                    {audience.description}
                  </p>
                </AstryxCard>
              ))}
            </div>
          </div>
        </section>

        {/* Privacy / local-first */}
        <section id="privacy" className="scroll-mt-28 px-5 pb-16 sm:px-8 sm:pb-24">
          <div className="panel mx-auto grid max-w-6xl gap-8 px-6 py-10 sm:px-10 lg:grid-cols-[auto_1fr_auto] lg:items-center">
            <span className="icon-tile size-14 bg-primary/10 text-primary">
              <LockKeyhole className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="eyebrow">Privacy, plainly</p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Your study life is yours.
              </h2>
              <p className="mt-3 max-w-2xl leading-7 text-muted-foreground">
                Knowly is local-first: your library can live entirely on your device. Sign in or
                create a free account only if you want it in sync across devices. Your study habits
                are never used for ads, and there is no subscription.
              </p>
              <p className="mt-5 flex flex-wrap gap-2">
                <span className="chip">
                  <ShieldCheck className="size-3.5" aria-hidden="true" /> No ads, no analytics
                </span>
                <span className="chip">
                  <WifiOff className="size-3.5" aria-hidden="true" /> Works offline
                </span>
                <span className="chip">
                  <Check className="size-3.5" aria-hidden="true" /> Export your library anytime
                </span>
              </p>
            </div>
            <Button asChild variant="outline" size="lg" className="press w-fit">
              <Link to="/privacy">Read the privacy policy</Link>
            </Button>
          </div>
        </section>

        <PrivacyExplainer />

        {/* Prompt Forge */}
        <section id="prompt-forge" className="scroll-mt-28 px-5 pb-16 sm:px-8 sm:pb-24">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <p className="eyebrow">Prompt Forge</p>
              <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                Bring your own AI. Knowly checks the homework.
              </h2>
              <p className="mt-4 max-w-xl leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                Knowly never sends your materials to an AI provider. Prompt Forge writes the prompt,
                you paste it into the AI you already use, and Knowly validates what comes back
                before it becomes a deck, course or reviewer.
              </p>
              <ol className="mt-8 grid gap-3 sm:grid-cols-3">
                {[
                  { step: "Forge", detail: "Pick a subject and pointers." },
                  { step: "Paste", detail: "Run it in your AI of choice." },
                  { step: "Check", detail: "Knowly validates the result." },
                ].map((item, index) => (
                  <li key={item.step} className="panel-quiet p-4">
                    <p className="font-mono text-xs font-semibold text-primary">0{index + 1}</p>
                    <p className="mt-1.5 font-display text-base font-semibold">{item.step}</p>
                    <p className="mt-1 text-sm leading-5 text-muted-foreground">{item.detail}</p>
                  </li>
                ))}
              </ol>
            </div>
            <div className="panel p-6 sm:p-8">
              <div className="flex items-center justify-between gap-3">
                <p className="eyebrow">Prompt Forge · Science</p>
                <span className="chip">
                  <ClipboardList className="size-3.5" aria-hidden="true" /> Copy prompt
                </span>
              </div>
              <div className="panel-quiet mt-5 p-5 font-mono text-[13px] leading-6">
                <p>Make a reviewer from these pointers.</p>
                <p>Return Knowly JSON only.</p>
                <p>Every answer needs an explanation.</p>
              </div>
              <p className="mt-5 flex items-center gap-2 text-sm font-semibold">
                <Check className="size-4 text-success" aria-hidden="true" />
                Import-ready when it comes back — no account with an AI required by Knowly.
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                <ClipboardList className="size-4 shrink-0" aria-hidden="true" />
                Decks, courses, modules and reviewers all forge the same way.
              </p>
            </div>
          </div>
        </section>

        <Compatibility openApp={openApp} />

        {/* FAQ */}
        <section id="faq" className="scroll-mt-28 px-5 pb-16 sm:px-8 sm:pb-24">
          <div className="mx-auto max-w-3xl">
            <p className="eyebrow text-center">Questions</p>
            <h2 className="mt-3 text-center font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Asked by students, answered plainly.
            </h2>
            <div className="panel mt-10 divide-y divide-border px-6 sm:px-8">
              {[
                {
                  group: "Getting started",
                  q: "Is Knowly really free?",
                  a: "Yes. There is no subscription, paid tier or trial, and accounts and sync are free too. The core study service stays free for as long as Knowly is offered.",
                },
                {
                  group: "Accounts and privacy",
                  q: "Do I need an account?",
                  a: "No. You can study locally on this device with no email or password. An account only adds sync across devices and the social features — friends, chat, duels and leagues.",
                },
                {
                  group: "Offline and devices",
                  q: "Does it work offline?",
                  a: "Yes. Your library lives on your device first, so decks, reviews and notebooks keep working without a connection. Sync catches up when you are back online.",
                },
                {
                  group: "Accounts and privacy",
                  q: "Does Knowly send my notes to an AI?",
                  a: "No. Prompt Forge creates text for you to copy into an AI you choose; Knowly itself does not send your study materials to any AI provider.",
                },
                {
                  group: "Features",
                  q: "Can I print my flashcards and reviewers?",
                  a: "Yes — that is a headline feature. Multi-card flashcard sheets with aligned backs, cheat sheets and exam papers are laid out for ordinary A4 printing.",
                },
                {
                  group: "Offline and devices",
                  q: "My laptop is old. Will it cope?",
                  a: "That is who Potato Mode is for: it calms motion and decoration across the app. You can switch it on right from the top of this page.",
                },
              ].map((item, index, all) => (
                <div key={item.q}>
                  {(index === 0 || all[index - 1].group !== item.group) && (
                    <h3 className="eyebrow px-2 pb-1 pt-5">{item.group}</h3>
                  )}
                  <details className="group py-2">
                    <summary
                      className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-2 py-2 font-display text-base font-semibold sm:text-lg [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}
                    >
                      {item.q}
                      <span
                        aria-hidden="true"
                        className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground transition-paper group-open:rotate-45"
                      >
                        +
                      </span>
                    </summary>
                    <p className="px-2 pb-4 pt-1 leading-7 text-muted-foreground">{item.a}</p>
                  </details>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="px-5 pb-20 sm:px-8">
          <div className="panel relative mx-auto max-w-6xl overflow-hidden px-6 py-12 sm:px-10 sm:py-14">
            <PaperTexture calm={calmTexture} />
            <div className="relative flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="eyebrow">You’ve got this</p>
                <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
                  Let’s make studying a little less painful.
                </h2>
                <p className="mt-3 max-w-xl leading-7 text-muted-foreground">
                  Already have an account?{" "}
                  <Link
                    to="/login"
                    className={`font-semibold text-primary underline underline-offset-4 hover:text-primary-hover ${FOCUS_RING}`}
                  >
                    Sign in
                  </Link>{" "}
                  and pick up where you left off. New here? Create one for free — or just start
                  locally. Knowly is free forever, with no subscription.
                </p>
              </div>
              <Button
                type="button"
                size="lg"
                onClick={openApp}
                disabled={authLoading}
                className="press w-fit shrink-0"
              >
                {authLoading ? "Loading…" : "Try Knowly"}
                <ArrowUpRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="icon-tile size-10 bg-primary/10">
              <Logo className="size-6" alt="" />
            </span>
            <div>
              <p className="font-display font-bold leading-tight">Knowly</p>
              <p className="text-sm text-muted-foreground">Made with students in mind.</p>
            </div>
          </div>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-2 gap-y-1 text-sm font-semibold">
            {(
              [
                ["/privacy", "Privacy policy"],
                ["/terms", "Terms of use"],
                ["/login", "Sign in"],
              ] as const
            ).map(([to, label]) => (
              <Link
                key={to}
                to={to}
                className={`inline-flex min-h-11 items-center rounded-full px-3 text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground ${FOCUS_RING}`}
              >
                {label}
              </Link>
            ))}
            <a
              href={CONTACT_ISSUES_URL}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex min-h-11 items-center rounded-full px-3 text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground ${FOCUS_RING}`}
            >
              Contact / report an issue
            </a>
          </nav>
          <CopyrightNotice className="text-sm text-muted-foreground" />
        </div>
      </footer>
      {showTop && (
        <button
          type="button"
          aria-label="Back to top"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior:
                calmTexture || window.matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "auto"
                  : "smooth",
            })
          }
          className={`press fixed bottom-5 right-5 z-40 grid size-11 place-items-center rounded-full border border-border bg-surface shadow-float transition-paper hover:bg-surface-2 ${FOCUS_RING}`}
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      )}
      <LandingDeveloperHatch open={hatchOpen} onOpenChange={setHatchOpen} />
    </div>
  );
}

/**
 * Subject marquee (Magic UI pattern, reimplemented): the track content is
 * duplicated once for the loop, the copy is aria-hidden, and under Potato
 * Mode / reduced motion it renders as a static wrapped list instead.
 */
function SubjectMarquee({ calm }: { calm: boolean }) {
  const [prefersReduced, setPrefersReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const still = calm || prefersReduced;
  const row = (hidden: boolean, stillRow = false, reverse = false) => (
    <ul
      aria-hidden={hidden || undefined}
      className={
        stillRow
          ? "flex flex-wrap items-center justify-center gap-3"
          : "flex shrink-0 items-center gap-3 pr-3"
      }
    >
      {(reverse ? [...SUBJECTS].reverse() : [...SUBJECTS]).map((subject, i) => (
        <li
          key={subject}
          className={`chip whitespace-nowrap px-3.5 py-1.5 text-[13px] ${MARQUEE_TINTS[i % 4]}`}
        >
          {subject}
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-label="Subjects you can study with Knowly" className="px-5 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow text-center">Whatever subject is next</p>
        {still ? (
          <div className="mt-5">{row(false, true)}</div>
        ) : (
          <>
            <div className="marquee mt-5">
              <div className="marquee-track">
                {row(false)}
                {row(true)}
              </div>
            </div>
            <div className="marquee mt-3">
              <div className="kx-rev-track">
                {row(false, false, true)}
                {row(true, false, true)}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Framed screenshot slot. The real capture (the landing assets folder)
 * slots in when present; until then — or if the image fails to load — a
 * styled placeholder panel sits behind it, so the layout never shifts and
 * the build never breaks on a missing asset.
 */
function ScreenshotSlot({
  file,
  label,
  alt,
  caption,
  compact = false,
  eager = false,
  onSecretTap,
  className = "",
  visual,
}: {
  file: string;
  label: string;
  alt: string;
  caption: string;
  compact?: boolean;
  eager?: boolean;
  onSecretTap?: () => void;
  className?: string;
  visual?: ReactNode;
}) {
  const dark = useDarkMode();
  const src =
    (dark ? landingShot(file.replace(/\.webp$/, "-dark.webp")) : undefined) ?? landingShot(file);
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  return (
    <figure className={`panel min-w-0 overflow-hidden ${className}`}>
      <div className="flex h-11 items-center gap-1 border-b border-border px-3">
        {onSecretTap && isDevHatchEnabled() ? (
          <button
            type="button"
            aria-label="Preview window control"
            title=""
            onClick={onSecretTap}
            className={`grid size-8 place-items-center rounded-full ${FOCUS_RING}`}
          >
            <span className="size-2.5 rounded-full bg-primary/70" aria-hidden="true" />
          </button>
        ) : (
          <span className="grid size-8 place-items-center" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-primary/70" />
          </span>
        )}
        <span className="size-2.5 rounded-full bg-surface-hover" aria-hidden="true" />
        <span className="size-2.5 rounded-full bg-surface-hover" aria-hidden="true" />
        <span className="ml-2 truncate font-mono text-xs text-muted-foreground">{label}</span>
      </div>
      <div className="relative aspect-[16/10]">
        {/* Placeholder behind the image: visible until the capture lands. */}
        <div
          aria-hidden={showImage || undefined}
          className="dot-grid-soft absolute inset-0 grid place-items-center bg-surface-2/60 p-6 text-center"
        >
          {visual && !showImage ? <div className="size-full">{visual}</div> : null}
          <div className={visual && !showImage ? "hidden" : undefined}>
            <span className="icon-tile mx-auto size-12 bg-surface shadow-sheet">
              <Logo className="size-7" alt="" />
            </span>
            <p className="mt-4 font-display text-base font-semibold">{label}</p>
            <p className="mx-auto mt-1 max-w-[34ch] text-sm leading-6 text-muted-foreground">
              {caption}
            </p>
          </div>
        </div>
        {showImage && (
          <img
            src={src}
            alt={alt}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            fetchPriority={eager ? "high" : "auto"}
            onError={() => setFailed(true)}
            className="absolute inset-0 size-full object-cover object-top"
          />
        )}
      </div>
      <figcaption className="border-t border-border px-4 py-3 text-center text-[13px] text-muted-foreground">
        {caption}
      </figcaption>
    </figure>
  );
}

const MARQUEE_TINTS = [
  "bg-primary/10",
  "bg-accent/10",
  "bg-block-lemon text-ink",
  "bg-surface",
] as const;

const KX_CSS = `
@keyframes kx-marq-rev{from{transform:translateX(-50%)}to{transform:translateX(0)}}
@keyframes kx-draw{to{stroke-dashoffset:0}}
@keyframes kx-word{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.kx-rev-track{display:flex;width:max-content;animation:kx-marq-rev 40s linear infinite}
.kx-flip{transform-style:preserve-3d;transition:transform .7s cubic-bezier(.2,.8,.2,1)}
.kx-flip[data-flipped=true]{transform:rotateY(180deg)}
.kx-face{backface-visibility:hidden;-webkit-backface-visibility:hidden}
.kx-back{transform:rotateY(180deg)}
.kx-line{stroke-dasharray:640;stroke-dashoffset:640;animation:kx-draw 2.2s .3s ease forwards}
.kx-word{animation:kx-word .45s ease both}
.kx-reveal{opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s ease}
.kx-reveal.kx-in{opacity:1;transform:none}
.kx-tilt{transition:transform .35s ease}
.kx-tilt:hover{transform:perspective(900px) rotateX(2deg) rotateY(-2deg) translateY(-2px)}
.kx-calm .kx-calm .kx-rev-track,.kx-calm .kx-word{animation:none}
.kx-calm .kx-line{animation:none;stroke-dashoffset:0}
.kx-calm .kx-flip,.kx-calm .kx-reveal,.kx-calm .kx-tilt{transition:none}
.kx-calm .kx-reveal{opacity:1;transform:none}
@media (prefers-reduced-motion:reduce){.kx-rev-track,.kx-word{animation:none}.kx-line{animation:none;stroke-dashoffset:0}.kx-flip,.kx-reveal,.kx-tilt{transition:none}.kx-reveal{opacity:1;transform:none}}
/* Fred, 23 Dec 2026: bring back the old font on the landing. The
   Index Edition mono-uppercase eyebrow/chip treatment stays in the
   app; the landing keeps its pre-PR-#120 typography (sentence-case
   12px mono eyebrows, quiet sans pill chips). */
.kx-landing .eyebrow{display:block;font-size:.75rem;font-weight:500;letter-spacing:.01em;text-transform:none}
.kx-landing .eyebrow::before{display:none}
.kx-landing .chip{border:1px solid var(--color-border);border-radius:999px;font-family:inherit;font-size:.75rem;letter-spacing:normal;text-transform:none}
`;

/** True while the app is in dark mode; follows live theme switches. */
function useDarkMode(): boolean {
  const [dark, setDark] = useState(
    () => typeof document !== "undefined" && document.documentElement.classList.contains("dark"),
  );
  useEffect(() => {
    const read = () => setDark(document.documentElement.classList.contains("dark"));
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

const ROTATING = [
  "For the quiz on Friday.",
  "For the reviewer you share with the class.",
  "For the old laptop in the corner.",
  "For studying a little every day.",
] as const;

/** Rotating student-focused line under the headline; still when calm. */
function RotatingLine({ calm }: { calm: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    // Follow live OS preference changes, not just the value at mount:
    // enabling reduced motion stops the rotation, and disabling it
    // resumes rotation only while the app itself is not calm.
    const syncRotation = () => {
      window.clearInterval(timer);
      timer = undefined;
      if (calm || query.matches) return;
      timer = window.setInterval(() => setI((v) => (v + 1) % ROTATING.length), 3200);
    };
    syncRotation();
    query.addEventListener("change", syncRotation);
    return () => {
      query.removeEventListener("change", syncRotation);
      window.clearInterval(timer);
    };
  }, [calm]);
  return (
    <p aria-hidden="true" className="mt-5 font-display text-xl font-semibold text-primary">
      <span key={i} className="kx-word inline-block">
        {ROTATING[i]}
      </span>
    </p>
  );
}

/** Hero flashcard: flips on press. Purely illustrative, nothing is saved. */
function LiveCard() {
  const [flipped, setFlipped] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setFlipped((value) => !value)}
      aria-label={
        flipped
          ? "Flashcard answer: the mitochondrion. Press to flip back."
          : "Flashcard: which organelle makes most of a cell’s ATP? Press to flip."
      }
      className={`relative block h-44 w-64 rounded-3xl [perspective:1000px] ${FOCUS_RING}`}
    >
      <span data-flipped={flipped} className="kx-flip absolute inset-0 block">
        <span
          aria-hidden={flipped}
          className="kx-face panel absolute inset-0 flex flex-col justify-between p-5 text-left shadow-float"
        >
          <span className="chip w-fit text-[11px]">Biology</span>
          <span className="font-display text-xl font-bold leading-tight">
            Which organelle makes most of a cell’s ATP?
          </span>
          <span className="text-xs font-semibold text-muted-foreground">Press to flip</span>
        </span>
        {/* aria-hidden until flipped: the answer must not reach a screen
            reader before the press that reveals it (spoiler). */}
        <span
          aria-hidden={!flipped}
          className="kx-face kx-back absolute inset-0 flex flex-col justify-between rounded-3xl bg-primary p-5 text-left text-primary-foreground shadow-float"
        >
          <span className="text-xs font-semibold opacity-80">Answer</span>
          <span className="font-display text-2xl font-bold leading-tight">The mitochondrion</span>
          <span className="flex gap-1.5 text-xs font-semibold">
            {["Again", "Good", "Easy"].map((label) => (
              <span key={label} className="rounded-full bg-white/20 px-2.5 py-1">
                {label}
              </span>
            ))}
          </span>
        </span>
      </span>
    </button>
  );
}

const TRY_OPTIONS = ["Nucleus", "Mitochondrion", "Ribosome", "Golgi body"] as const;
const TRY_ANSWER = "Mitochondrion";
const TRY_RATINGS = ["Again", "Good", "Easy"] as const;

/** Fisher–Yates copy; local so the landing bundle stays lean. */
function shuffledTryOptions(): string[] {
  const copy = [...TRY_OPTIONS];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/** Working mini Daily Review. A demo only: nothing is stored or sent. */
function TryReview() {
  // Answers shuffled everywhere, landing demo included: a fresh order per
  // mount and per try-again, graded by option text, never by position.
  const [options, setOptions] = useState<string[]>(() => [...TRY_OPTIONS]);
  // Shuffle after mount (not in the initializer) so server-rendered markup
  // and the first client render agree; try-again reshuffles in reset().
  useEffect(() => {
    setOptions(shuffledTryOptions());
  }, []);
  const [picked, setPicked] = useState<string | null>(null);
  const [rated, setRated] = useState<number | null>(null);
  const answered = picked !== null;
  const correct = picked === TRY_ANSWER;
  const reset = () => {
    setPicked(null);
    setRated(null);
    setOptions(shuffledTryOptions());
  };
  return (
    <section aria-labelledby="try-heading" data-reveal className="px-5 py-16 sm:px-8 sm:py-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
        <div>
          <p className="eyebrow">Try a card</p>
          <h2
            id="try-heading"
            className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl"
          >
            A Daily Review card, right here.
          </h2>
          <p className="mt-4 max-w-md leading-7 text-muted-foreground sm:text-lg sm:leading-8">
            Answer the question, then tell Knowly how it felt. That rating is what decides how soon
            a card comes back. This one is a demo, so nothing is saved.
          </p>
          <p className="mt-6 flex flex-wrap gap-2">
            <span className="chip">
              <RotateCw className="size-3.5" aria-hidden="true" /> Spaced repetition
            </span>
            <span className="chip">
              <Check className="size-3.5" aria-hidden="true" /> Explanations on every answer
            </span>
          </p>
        </div>
        <div className="relative">
          <div className="panel p-6 shadow-float sm:p-8">
            <span className="chip">Biology, cells</span>
            <h3 className="mt-5 font-display text-2xl font-bold leading-snug">
              Which organelle makes most of a cell’s ATP?
            </h3>
            <div
              role="group"
              aria-label="Answer options"
              className="mt-5 grid gap-2.5 sm:grid-cols-2"
            >
              {options.map((option) => {
                const isRight = answered && option === TRY_ANSWER;
                const isWrong = answered && option === picked && !correct;
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={answered}
                    onClick={() => setPicked(option)}
                    className={`press flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-4 text-left font-semibold transition-paper ${FOCUS_RING} ${
                      isRight
                        ? "border-success bg-success/10"
                        : isWrong
                          ? "border-destructive bg-destructive/10"
                          : "border-border bg-surface hover:bg-surface-2"
                    }`}
                  >
                    {option}
                    {isRight && <Check className="size-4 text-success" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <div aria-live="polite" className="mt-5 min-h-[7.5rem]">
              {!answered && (
                <p className="text-sm text-muted-foreground">
                  Pick an answer to see the explanation.
                </p>
              )}
              {answered && rated === null && (
                <>
                  <p className="leading-7">
                    <span className="font-semibold">{correct ? "Right." : "Not quite."}</span>{" "}
                    Mitochondria turn glucose and oxygen into most of the cell’s usable energy
                    (ATP).
                  </p>
                  <p className="mt-4 text-sm font-semibold">How did that feel?</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {TRY_RATINGS.map((label, i) => (
                      <Button
                        key={label}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="press"
                        onClick={() => setRated(i)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </>
              )}
              {rated !== null && (
                <p className="leading-7">
                  Marked <span className="font-semibold">{TRY_RATINGS[rated]}</span>. In the app,
                  Knowly would space this card out based on that.{" "}
                  <button
                    type="button"
                    onClick={reset}
                    className={`font-semibold text-primary underline underline-offset-4 ${FOCUS_RING}`}
                  >
                    Try again
                  </button>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const FEATURE_TABS = [
  {
    id: "review",
    label: "Daily Review",
    file: "daily-review.webp",
    alt: "A Daily Review question in Knowly with answer options.",
    title: "Cards come back before you forget them",
    text: "Spaced repetition schedules each card by how well you knew it, so a short session keeps a whole subject alive.",
    points: ["Again / Good / Easy ratings", "Explanations on every answer", "Works offline"],
  },
  {
    id: "decks",
    label: "Decks and courses",
    file: "decks.webp",
    alt: "The Knowly deck library with subjects and card counts.",
    title: "Every subject, one library",
    text: "Flashcards, multiple choice, matching, ordering, courses with lessons and checkpoints, notebooks beside them.",
    points: ["Make, import or generate", "Courses broken into lessons", "Notebooks included"],
  },
  {
    id: "print",
    label: "Print studio",
    file: "print-studio.webp",
    alt: "Knowly print studio previewing a printable practice exam.",
    title: "Print it, hold it, learn it",
    text: "Cheat sheets, exam papers and multi-card flashcard sheets with backs that line up after cutting, on ordinary A4.",
    points: ["Aligned flashcard backs", "Cheat sheets and exams", "Made for real printers"],
  },
  {
    id: "class",
    label: "Study with your class",
    file: "chat.webp",
    alt: "Knowly chat with direct messages and class groups.",
    title: "Share the reviewer, then duel",
    text: "Friends, group chat, duels and weekly leagues. One person makes the reviewer, everyone studies from it.",
    points: [
      "Friends only, no public directory",
      "Duels and weekly leagues",
      "Share decks to chat",
    ],
  },
] as const;

/** Interactive feature tabs with real screenshots and a close-up zoom. */
function FeatureTabs({ openApp, authLoading }: { openApp: () => void; authLoading: boolean }) {
  const [tab, setTab] = useState<(typeof FEATURE_TABS)[number]["id"]>("review");
  const [zoom, setZoom] = useState(false);
  const active = FEATURE_TABS.find((t) => t.id === tab) ?? FEATURE_TABS[0];
  const dark = useDarkMode();
  const src =
    (dark ? landingShot(active.file.replace(/\.webp$/, "-dark.webp")) : undefined) ??
    landingShot(active.file);
  return (
    <section id="explore" data-reveal className="scroll-mt-28 px-5 pb-16 sm:px-8 sm:pb-24">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">Explore Knowly</p>
        <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          Look inside before you sign up for anything.
        </h2>
        <TabList
          role="tablist"
          aria-label="Knowly features"
          value={tab}
          onChange={(next) => {
            setTab(next as (typeof FEATURE_TABS)[number]["id"]);
            setZoom(false);
          }}
          size="lg"
          className="mt-8 flex-wrap"
        >
          {FEATURE_TABS.map((t) => (
            <Tab
              key={t.id}
              id={`feature-tab-${t.id}`}
              value={t.id}
              label={t.label}
              panelId="feature-panel"
            />
          ))}
        </TabList>
        <div
          role="tabpanel"
          id="feature-panel"
          aria-labelledby={`feature-tab-${active.id}`}
          className="mt-8 grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr]"
        >
          <div>
            <h3 className="font-display text-2xl font-bold leading-snug">{active.title}</h3>
            <p className="mt-3 leading-7 text-muted-foreground">{active.text}</p>
            <ul className="mt-5 space-y-2">
              {active.points.map((point) => (
                <li key={point} className="flex items-center gap-2 text-sm font-semibold">
                  <Check className="size-4 text-success" aria-hidden="true" /> {point}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              size="lg"
              onClick={openApp}
              disabled={authLoading}
              className="press mt-7"
            >
              {authLoading ? "Loading…" : `Try ${active.label.toLowerCase()} free`}
              <ArrowRight aria-hidden="true" />
            </Button>
          </div>
          <div className="relative">
            <figure className="panel kx-tilt min-w-0 overflow-hidden shadow-float">
              <div className="relative aspect-[16/10] overflow-hidden">
                {src ? (
                  <img
                    key={src}
                    src={src}
                    alt={active.alt}
                    loading="lazy"
                    decoding="async"
                    className={`absolute inset-0 size-full object-cover object-top transition-transform duration-500 ${
                      zoom ? "scale-[1.9] object-left-top" : ""
                    }`}
                  />
                ) : (
                  <div className="dot-grid-soft grid size-full place-items-center bg-surface-2/60 p-6 text-center">
                    <p className="font-display font-semibold">{active.label}</p>
                  </div>
                )}
              </div>
              <figcaption className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-[13px] text-muted-foreground">
                <span>Real Knowly, demo data. {zoom ? "Close-up view." : "Full view."}</span>
                <button
                  type="button"
                  onClick={() => setZoom((v) => !v)}
                  aria-pressed={zoom}
                  className={`press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-foreground transition-paper hover:bg-surface-2 ${FOCUS_RING}`}
                >
                  <ZoomIn className="size-3.5" aria-hidden="true" />
                  {zoom ? "Zoom out" : "Close-up"}
                </button>
              </figcaption>
            </figure>
            {/* Phone-width composition of the same real screenshot. */}
            {src && (
              <div
                aria-hidden="true"
                className="absolute -bottom-4 -left-6 hidden w-28 rotate-[-3deg] overflow-hidden rounded-[1.4rem] border-4 border-ink/80 shadow-float md:block"
              >
                <img
                  src={src}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="aspect-[9/16] w-full object-cover object-left-top"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const WEEK = [
  {
    day: "Monday",
    icon: Hammer,
    title: "Make the deck",
    text: "Turn the lesson’s notes into cards.",
    tint: "bg-primary/10 text-primary",
  },
  {
    day: "Tuesday",
    icon: RotateCw,
    title: "Review a little",
    text: "A short Daily Review keeps it from fading.",
    tint: "bg-accent/10 text-accent",
  },
  {
    day: "Thursday",
    icon: Scissors,
    title: "Print the reviewer",
    text: "A4 sheets that line up after cutting.",
    tint: "bg-block-lemon text-ink",
  },
  {
    day: "Friday",
    icon: Swords,
    title: "Duel the class",
    text: "Find out who actually read it.",
    tint: "bg-primary/10 text-primary",
  },
] as const;

function WeekStrip() {
  return (
    <section aria-labelledby="week-heading" data-reveal className="px-5 py-16 sm:px-8 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">An example week</p>
        <h2
          id="week-heading"
          className="mt-3 max-w-2xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl"
        >
          From “quiz on Friday” to “bring it on.”
        </h2>
        <ol className="relative mt-12 grid gap-8 md:grid-cols-4">
          <span
            aria-hidden="true"
            className="absolute left-[12.5%] right-[12.5%] top-7 hidden h-0.5 bg-border md:block"
          />
          {WEEK.map((item) => (
            <li
              key={item.day}
              className="relative flex gap-4 md:flex-col md:items-center md:text-center"
            >
              <span className={`icon-tile relative size-14 shrink-0 shadow-lift ${item.tint}`}>
                <item.icon className="size-6" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-muted-foreground">{item.day}</p>
                <h3 className="font-display text-lg font-semibold">{item.title}</h3>
                <p className="mt-1 max-w-[26ch] text-sm leading-6 text-muted-foreground md:mx-auto">
                  {item.text}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Scattered materials versus one workspace, honestly labelled as illustrative. */
function BeforeAfter({ openApp }: { openApp: () => void }) {
  const before = [
    "Reviewer in a chat thread from three weeks ago",
    "Flashcards in one app, notes in another",
    "Screenshots of slides you will never re-open",
    "“I’ll just re-read everything the night before”",
  ];
  const after = [
    "Decks, courses and notebooks in one library",
    "Daily Review says what to study next",
    "Print-ready reviewer for the night before",
    "The class shares one reviewer, then duels on it",
  ];
  return (
    <section data-reveal className="px-5 pb-16 sm:px-8 sm:pb-24">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">Before and after</p>
        <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          Same notes. Less hunting.
        </h2>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <div className="panel-quiet p-6 sm:p-8">
            <h3 className="font-display text-lg font-semibold text-muted-foreground">
              Studying scattered
            </h3>
            <ul className="mt-5 space-y-3">
              {before.map((item) => (
                <li key={item} className="flex gap-2.5 leading-6 text-muted-foreground">
                  <X className="mt-1 size-4 shrink-0 text-destructive" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="panel p-6 shadow-lift sm:p-8">
            <h3 className="font-display text-lg font-semibold">Studying in Knowly</h3>
            <ul className="mt-5 space-y-3">
              {after.map((item) => (
                <li key={item} className="flex gap-2.5 leading-6">
                  <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <Button type="button" onClick={openApp} className="press mt-6">
              Put it in one place <ArrowRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

const DIRECTORY = [
  ["Daily Review", "Spaced repetition that schedules itself.", "#explore"],
  ["Decks", "Flashcards, matching, ordering and more.", "#what-you-get"],
  ["Courses and modules", "Lessons with checkpoints you can finish.", "#what-you-get"],
  ["Notebooks", "Handwritten pages beside your decks.", "#what-you-get"],
  ["Print studio", "Cheat sheets, exams, aligned flashcard sheets.", "#explore"],
  ["Prompt Forge", "Bring your own AI; Knowly checks the result.", "#prompt-forge"],
  ["Friends and chat", "Share reviewers with your class.", "#explore"],
  ["Duels and leagues", "Settle who actually read it.", "#explore"],
  ["Offline and Potato Mode", "Old laptops welcome, decoration calms down.", "#compatibility"],
] as const;

/** Feature directory: every area, one line each, linked to its section. */
function FeatureDirectory() {
  return (
    <section data-reveal className="px-5 pb-16 sm:px-8 sm:pb-24">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">Feature directory</p>
        <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          Everything in the box.
        </h2>
        <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DIRECTORY.map(([title, text, href]) => (
            <li key={title}>
              <a
                href={href}
                className={`group flex min-h-11 items-start justify-between gap-3 rounded-3xl border border-border bg-surface p-5 transition-paper hover:-translate-y-0.5 hover:bg-surface-2 hover:shadow-lift ${FOCUS_RING}`}
              >
                <span>
                  <span className="font-display font-semibold">{title}</span>
                  <span className="mt-1 block text-sm leading-6 text-muted-foreground">{text}</span>
                </span>
                <ArrowUpRight
                  className="mt-1 size-4 shrink-0 text-muted-foreground transition-paper group-hover:text-primary"
                  aria-hidden="true"
                />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** What stays on the device versus what an account adds. */
function PrivacyExplainer() {
  const onDevice = [
    "Your decks, courses, notebooks and progress",
    "Daily Review and printing, fully offline",
    "Potato Mode and appearance, per device",
  ];
  const withAccount = [
    "Sync of that same library across your devices",
    "Friends, chat, duels and weekly leagues",
    "Sharing decks and reviewers with your class",
  ];
  return (
    <section data-reveal className="px-5 pb-16 sm:px-8 sm:pb-24">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">Privacy, drawn out</p>
        <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          On your device by default. Online only if you ask.
        </h2>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <div className="panel p-6 sm:p-8">
            <span className="icon-tile size-11 bg-primary/10 text-primary">
              <WifiOff className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-4 font-display text-xl font-semibold">Stays on this device</h3>
            <ul className="mt-4 space-y-2.5">
              {onDevice.map((item) => (
                <li key={item} className="flex gap-2.5 leading-6 text-muted-foreground">
                  <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="panel p-6 sm:p-8">
            <span className="icon-tile size-11 bg-accent/10 text-accent">
              <Users className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-4 font-display text-xl font-semibold">Only with a free account</h3>
            <ul className="mt-4 space-y-2.5">
              {withAccount.map((item) => (
                <li key={item} className="flex gap-2.5 leading-6 text-muted-foreground">
                  <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-6 flex flex-wrap items-center gap-2 text-sm font-semibold text-muted-foreground">
          <ShieldCheck className="size-4 text-success" aria-hidden="true" />
          No ads, no analytics, no trackers either way. Knowly never sends your materials to an AI
          provider.
        </p>
      </div>
    </section>
  );
}

/** Honest platform floors, matching the app's documented support. */
function Compatibility({ openApp }: { openApp: () => void }) {
  const rows = [
    ["In the browser", "Any modern browser; works offline once loaded."],
    ["Windows", "Windows 10 or newer for the desktop app."],
    ["macOS", "macOS 11 Big Sur or newer."],
    ["Linux", "Ubuntu 24.04 / Debian 13 or newer."],
    ["Android", "Android 7.0 or newer, installed from GitHub Releases."],
    ["Old or slow device", "Potato Mode calms motion and decoration app-wide."],
  ] as const;
  return (
    <section id="compatibility" data-reveal className="scroll-mt-28 px-5 pb-16 sm:px-8 sm:pb-24">
      <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
        <div>
          <p className="eyebrow">Compatibility</p>
          <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
            Runs where students actually are.
          </h2>
          <p className="mt-4 max-w-md leading-7 text-muted-foreground">
            Start in the browser with nothing to install. Desktop and Android builds come from
            GitHub Releases, not app stores.
          </p>
          <Button type="button" size="lg" onClick={openApp} className="press mt-7">
            Start in this browser <ArrowRight aria-hidden="true" />
          </Button>
        </div>
        <dl className="panel divide-y divide-border px-6 sm:px-8">
          {rows.map(([name, detail]) => (
            <div key={name} className="grid gap-1 py-4 sm:grid-cols-[11rem_1fr] sm:gap-4">
              <dt className="font-display font-semibold">{name}</dt>
              <dd className="leading-6 text-muted-foreground">{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* Placeholder art for screenshot slots; real captures cover these when they land. */
function CurveVisual() {
  return (
    <svg
      viewBox="0 0 320 180"
      className="h-full w-full text-primary"
      role="img"
      aria-label="Memory fades, then resets each time you review."
    >
      <path d="M10 164H310" stroke="currentColor" strokeOpacity=".2" />
      <path
        className="kx-line"
        d="M16 24 C 50 24, 70 110, 96 120 L 96 40 C 130 40, 150 100, 190 108 L 190 56 C 225 56, 250 90, 304 96"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="96" cy="40" r="6" className="fill-accent" />
      <circle cx="190" cy="56" r="6" className="fill-accent" />
    </svg>
  );
}

function SheetVisual() {
  return (
    <div className="grid aspect-[3/4] h-5/6 grid-cols-2 gap-px rounded-md border border-border bg-border shadow-lift">
      {["Q1", "A1", "Q2", "A2", "Q3", "A3", "Q4", "A4"].map((cell) => (
        <span
          key={cell}
          className="grid place-items-center border border-dashed border-primary/40 bg-surface text-[10px] font-semibold text-muted-foreground"
        >
          {cell}
        </span>
      ))}
    </div>
  );
}

function ChatVisual() {
  return (
    <div className="mx-auto flex h-full w-full max-w-[16rem] flex-col justify-center gap-2 text-left text-xs font-semibold">
      <span className="w-fit rounded-2xl rounded-bl-sm bg-surface px-3 py-2 shadow-sheet">
        Who has the Science reviewer?
      </span>
      <span className="ml-auto w-fit rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground">
        Shared it to the class
      </span>
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-block-lemon px-3 py-1.5 text-ink">
        <Swords className="size-3.5" aria-hidden="true" /> Duel: your turn
      </span>
    </div>
  );
}

function DeckVisual() {
  const decks = [
    ["Mathematics", "-rotate-6 -translate-x-10 bg-surface"],
    ["Science", "rotate-0 z-10 bg-block-lemon text-ink"],
    ["Filipino", "rotate-6 translate-x-10 bg-surface"],
  ] as const;
  return (
    <div className="relative mx-auto grid h-full w-full max-w-sm place-items-center">
      {decks.map(([name, cls]) => (
        <span
          key={name}
          className={`absolute grid h-3/5 w-36 place-items-center rounded-2xl border border-border font-display text-lg font-bold shadow-lift ${cls}`}
        >
          {name}
        </span>
      ))}
    </div>
  );
}
