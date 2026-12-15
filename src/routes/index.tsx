import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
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
  Sparkles,
  Target,
  Trophy,
  Users,
  WifiOff,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { InstallAppButton } from "@/components/app-install";
import { CopyrightNotice } from "@/components/copyright-notice";
import { LandingDeveloperHatch } from "@/components/landing-developer-hatch";
import { PaperTexture } from "@/components/paper-texture";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAppliedDark } from "@/hooks/use-applied-dark";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { useKnowly } from "@/store/knowly";
import {
  isCloudOnboardingStateSettled,
  resolveLandingRedirect,
  resolveOnboardingRoute,
} from "@/lib/post-signin-redirect";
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

function landingShot(file: string, dark = false): string | undefined {
  // Prefer a dark capture in dark mode (dashboard-dark.webp beside
  // dashboard.webp) when one has been dropped in; until then the light
  // capture gets a frame treatment below instead of glaring.
  if (dark) {
    const darkFile = file.replace(/\.webp$/, "-dark.webp");
    const darkKey = Object.keys(LANDING_SHOTS).find((path) => path.endsWith(`/${darkFile}`));
    if (darkKey) return LANDING_SHOTS[darkKey];
  }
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
  ["#how-it-works", "How it works"],
  ["#what-you-get", "What you get"],
  ["#privacy", "Privacy"],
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
  const [hatchTaps, setHatchTaps] = useState(0);
  const [hatchOpen, setHatchOpen] = useState(false);
  const potatoMode = state.settings.potatoMode;
  const calmTexture = potatoMode || state.settings.reducedMotion;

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
  const landingRedirect = resolveLandingRedirect({
    authLoading,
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
  useEffect(() => {
    if (landingRedirect) {
      void navigate({ to: landingRedirect, replace: true });
    }
  }, [landingRedirect, navigate]);

  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground">
      {/* Floating sheet header, inset like the app shell's header bar. */}
      <header className="sticky top-3 z-40 px-3 sm:px-5">
        <div className="panel mx-auto flex max-w-6xl items-center gap-1.5 px-3 py-2 sm:gap-3 sm:px-4">
          <Link
            to="/"
            className={`flex min-h-11 min-w-0 shrink-0 items-center gap-2.5 rounded-full pr-1 ${FOCUS_RING}`}
            aria-label="Knowly home"
          >
            <span className="icon-tile size-10 shrink-0 bg-primary/10">
              <Logo className="size-6" alt="" />
            </span>
            <span className="hidden font-display text-lg font-bold tracking-tight min-[420px]:inline">
              Knowly
            </span>
          </Link>

          <nav
            aria-label="Sections"
            className="hidden min-w-0 flex-1 items-center justify-center gap-1 lg:flex"
          >
            {NAV_LINKS.map(([href, label]) => (
              <a
                key={href}
                href={href}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 text-sm font-semibold text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground ${FOCUS_RING}`}
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <InstallAppButton className="hidden xl:inline-flex" />
            <ThemeToggle />
            {/* Potato Mode, reachable signed-out (Fred): toggles the same
                app-wide setting Settings uses, so the homepage calms the
                moment it is pressed and the choice persists. */}
            <button
              type="button"
              aria-pressed={potatoMode}
              aria-label={`Potato Mode ${potatoMode ? "on" : "off"}. Turn it ${potatoMode ? "off" : "on"} to ${potatoMode ? "restore motion and decoration" : "calm motion and decoration for slower devices"}.`}
              title="Potato Mode: calm motion and decoration for slower devices"
              onClick={() => updateSettings({ potatoMode: !potatoMode })}
              className={`press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-paper ${FOCUS_RING} ${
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
                className={`hidden min-h-11 items-center rounded-full px-3.5 text-sm font-semibold text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground md:inline-flex ${FOCUS_RING}`}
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
            <Button type="button" onClick={openApp} disabled={authLoading} className="press">
              {authLoading ? "Loading…" : "Try Knowly"}
              <ArrowUpRight aria-hidden="true" />
            </Button>
            <details
              className="relative lg:hidden"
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
                <Menu className="size-5" aria-hidden="true" />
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

      <main>
        {/* Hero */}
        <section className="relative isolate overflow-hidden px-5 pb-16 pt-12 sm:px-8 sm:pb-20 sm:pt-16">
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
              <p className="mt-6 max-w-lg text-lg leading-8 text-muted-foreground">
                No lectures about “unlocking your potential.” Just the notes, flashcards, and
                reviews you need, in one place, built by someone who’s in this with you. Create a
                free account to sync across devices, or keep your study space local. Knowly is free
                forever either way.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  size="lg"
                  onClick={openApp}
                  disabled={authLoading}
                  className="press"
                >
                  {authLoading ? "Loading…" : "Start studying"}
                  <ArrowRight aria-hidden="true" />
                </Button>
                <Button asChild variant="outline" size="lg" className="press">
                  <a href="#what-you-get">Take a look around</a>
                </Button>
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
              <span
                aria-hidden="true"
                className="landing-float-chip chip absolute -left-3 top-10 z-10 hidden rotate-[-2deg] bg-surface px-3.5 py-2 text-[13px] shadow-lift lg:inline-flex"
              >
                <RotateCw className="size-3.5 text-primary" /> Daily Review is ready
              </span>
              <span
                aria-hidden="true"
                className="landing-float-chip landing-float-chip--late chip absolute -right-2 bottom-14 z-10 hidden rotate-[1.5deg] bg-surface px-3.5 py-2 text-[13px] shadow-lift lg:inline-flex"
              >
                <Printer className="size-3.5 text-primary" /> A4 reviewer, print-ready
              </span>
              <span
                aria-hidden="true"
                className="landing-float-chip chip absolute -bottom-4 left-10 z-10 hidden rotate-[-1deg] bg-block-lemon px-3.5 py-2 text-[13px] font-semibold text-ink shadow-lift lg:inline-flex"
              >
                <Sparkles className="size-3.5" /> Free forever · 0 trackers
              </span>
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
                    <span className="icon-tile size-11 bg-primary/10 text-primary transition-paper group-hover:-rotate-6 group-hover:scale-110">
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
              <article className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift md:col-span-2">
                <div className="grid items-center gap-6 sm:grid-cols-2">
                  <div>
                    <span className="icon-tile size-11 bg-primary/10 text-primary transition-paper group-hover:-rotate-6 group-hover:scale-110">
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
                    compact
                  />
                </div>
              </article>

              <article className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift">
                <span className="icon-tile size-11 bg-accent/10 text-accent transition-paper group-hover:rotate-6 group-hover:scale-110">
                  <Layers className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Decks your way</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  Flashcards, multiple choice, matching, ordering and more — make them by hand,
                  import what you have, or generate a set and check it.
                </p>
              </article>

              <article className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift">
                <span className="icon-tile size-11 bg-accent/10 text-accent transition-paper group-hover:rotate-6 group-hover:scale-110">
                  <BookOpen className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Courses and modules</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  Whole subjects broken into lessons with checkpoints, so “study Science” becomes a
                  list you can actually finish.
                </p>
              </article>

              <article className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift md:col-span-2">
                <div className="grid items-center gap-6 sm:grid-cols-2">
                  <ScreenshotSlot
                    file="print-studio.webp"
                    label="Print studio"
                    alt="Knowly's print studio previewing a printable practice exam beside its deck picker."
                    caption="Reviewers and flashcard sheets that line up after cutting."
                    compact
                  />
                  <div>
                    <span className="icon-tile size-11 bg-primary/10 text-primary transition-paper group-hover:-rotate-6 group-hover:scale-110">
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
              </article>

              <article className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift md:col-span-2">
                <div className="grid items-center gap-6 sm:grid-cols-2">
                  <div>
                    <span className="icon-tile size-11 bg-primary/10 text-primary transition-paper group-hover:-rotate-6 group-hover:scale-110">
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
                    compact
                  />
                </div>
              </article>

              <article className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift">
                <span className="icon-tile size-11 bg-accent/10 text-accent transition-paper group-hover:rotate-6 group-hover:scale-110">
                  <NotebookPen className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Notebooks too</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  Handwritten pages and notes live beside your decks, not in a separate app you
                  forget to open.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Honest proof band: only claims that are true by construction. */}
        <section aria-label="What Knowly promises" className="px-5 sm:px-8">
          <div className="panel mx-auto max-w-6xl border-t-4 border-t-primary/70 px-6 py-8 sm:px-10">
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
                <article
                  key={audience.title}
                  className="bento-cell group transition-paper hover:-translate-y-1 hover:shadow-lift"
                >
                  <span className="icon-tile size-11 bg-primary/10 text-primary transition-paper group-hover:-rotate-6 group-hover:scale-110">
                    <audience.icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-display text-xl font-semibold">{audience.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                    {audience.description}
                  </p>
                </article>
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

        {/* Prompt Forge */}
        <section className="px-5 pb-16 sm:px-8 sm:pb-24">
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
                  <Sparkles className="size-3.5" aria-hidden="true" /> Copy prompt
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
                  q: "Is Knowly really free?",
                  a: "Yes. There is no subscription, paid tier or trial, and accounts and sync are free too. The core study service stays free for as long as Knowly is offered.",
                },
                {
                  q: "Do I need an account?",
                  a: "No. You can study locally on this device with no email or password. An account only adds sync across devices and the social features — friends, chat, duels and leagues.",
                },
                {
                  q: "Does it work offline?",
                  a: "Yes. Your library lives on your device first, so decks, reviews and notebooks keep working without a connection. Sync catches up when you are back online.",
                },
                {
                  q: "Does Knowly send my notes to an AI?",
                  a: "No. Prompt Forge creates text for you to copy into an AI you choose; Knowly itself does not send your study materials to any AI provider.",
                },
                {
                  q: "Can I print my flashcards and reviewers?",
                  a: "Yes — that is a headline feature. Multi-card flashcard sheets with aligned backs, cheat sheets and exam papers are laid out for ordinary A4 printing.",
                },
                {
                  q: "My laptop is old. Will it cope?",
                  a: "That is who Potato Mode is for: it calms motion and decoration across the app. You can switch it on right from the top of this page.",
                },
              ].map((item) => (
                <details key={item.q} className="group py-2">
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
  const row = (hidden: boolean, stillRow = false) => (
    <ul
      aria-hidden={hidden || undefined}
      className={
        stillRow
          ? "flex flex-wrap items-center justify-center gap-3"
          : "flex shrink-0 items-center gap-3 pr-3"
      }
    >
      {SUBJECTS.map((subject) => (
        <li key={subject} className="chip whitespace-nowrap px-3.5 py-1.5 text-[13px]">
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
          <div className="marquee mt-5">
            <div className="marquee-track">
              {row(false)}
              {row(true)}
            </div>
          </div>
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
}: {
  file: string;
  label: string;
  alt: string;
  caption: string;
  compact?: boolean;
  eager?: boolean;
  onSecretTap?: () => void;
  className?: string;
}) {
  const appDark = useAppliedDark();
  const src = landingShot(file, appDark);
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
          <div>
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
            className="absolute inset-0 size-full object-cover object-top dark:brightness-[0.92] dark:saturate-[0.95]"
          />
        )}
      </div>
      <figcaption className="border-t border-border px-4 py-3 text-center text-[13px] text-muted-foreground">
        {caption}
      </figcaption>
    </figure>
  );
}
