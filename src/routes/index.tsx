import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  GraduationCap,
  Layers,
  LockKeyhole,
  Menu,
  NotebookPen,
  Printer,
  Sparkles,
  Target,
  Users,
  Zap,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { InstallAppButton } from "@/components/app-install";
import { CopyrightNotice } from "@/components/copyright-notice";
import { LandingDeveloperHatch } from "@/components/landing-developer-hatch";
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
import heroClassmates from "@/assets/landing/hero-classmates.webp";
import workflowNotebook from "@/assets/landing/workflow-notebook.webp";
import workflowLaptopNotes from "@/assets/landing/workflow-laptop-notes.webp";
import workflowHomework from "@/assets/landing/workflow-homework.webp";
import studyLibrary from "@/assets/landing/study-library.webp";
import resourceTextbook from "@/assets/landing/resource-textbook.webp";
import resourceDeskBooks from "@/assets/landing/resource-desk-books.webp";
import resourceBinder from "@/assets/landing/resource-binder.webp";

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
  ["#platform", "Workspace"],
  ["#workflows", "How it works"],
  ["#privacy", "Privacy"],
  ["#faq", "FAQ"],
] as const;

const SUBJECTS = [
  "Araling Panlipunan",
  "Filipino",
  "ValEd",
  "Science",
  "MAPEH",
  "English",
  "TLE",
  "Computer",
  "CLE",
  "Math",
] as const;

const WORKSPACE_CARDS = [
  {
    icon: NotebookPen,
    title: "Notes and notebooks",
    description: "Class notes, cheat sheets, and reviewer pages that stay organised by subject.",
    tone: "bg-block-lemon",
  },
  {
    icon: Layers,
    title: "Decks and flashcards",
    description: "Make cards from your notes, import decks you already have, and print them on A4.",
    tone: "bg-block-sky",
  },
  {
    icon: BookOpen,
    title: "Courses and modules",
    description:
      "Lessons with questions built in, so reading and checking yourself happen together.",
    tone: "bg-block-mint",
  },
  {
    icon: Target,
    title: "Daily Review",
    description: "Spaced review brings back the tricky cards before they disappear from memory.",
    tone: "bg-block-pink",
  },
] as const;

const WORKFLOWS = [
  {
    title: "Start with the reviewer, not a blank page",
    body: "Bring the notes and pointers you already have. Knowly turns them into cheat sheets and decks you can actually study from, instead of another formatting project.",
    link: "See the workspace",
    href: "#platform",
    image: workflowNotebook,
    alt: "A student writing geometry notes in a grid notebook on a wooden desk.",
    tone: "bg-block-coral",
  },
  {
    title: "Print flashcards that line up",
    body: "Tile cards on A4, cut along the guides, and flip the sheet for duplex backs that match. Paper still works when the battery does not.",
    link: "How printing works",
    href: "#faq",
    image: workflowHomework,
    alt: "A student writing in a notebook beside an open textbook and reviewer sheets.",
    tone: "bg-block-sky",
  },
  {
    title: "Mock tests before the real one",
    body: "Mixed question banks and timed practice, so exam day feels like a repeat instead of a surprise.",
    link: "Try the demo",
    href: "/login",
    image: workflowLaptopNotes,
    alt: "A student taking notes in an agenda beside a laptop and printed pages.",
    tone: "bg-block-lemon",
  },
  {
    title: "Review a little, often",
    body: "Daily Review queues what is due, streaks keep the habit honest, and progress shows what is clicking and what needs another look.",
    link: "Start studying",
    href: "/login",
    image: studyLibrary,
    alt: "A student writing notes at a library desk with bookshelves behind her.",
    tone: "bg-block-mint",
  },
  {
    title: "Share it with the class",
    body: "Reviewers are better shared. Send a deck or cheat sheet to classmates, study in rooms together, and keep the group chat in the same place.",
    link: "Who it is for",
    href: "#who",
    image: resourceTextbook,
    alt: "A hand annotating a textbook page with a pencil at a sunlit desk.",
    tone: "bg-block-grape",
  },
] as const;

const ROLES = [
  {
    icon: GraduationCap,
    title: "Students",
    description: "One place for notes, decks, and reviews, instead of twelve open tabs.",
    tone: "bg-block-coral",
  },
  {
    icon: Users,
    title: "Classmates sharing reviewers",
    description: "Make the reviewer once, share it with the class, and study the same material.",
    tone: "bg-block-sky",
  },
  {
    icon: NotebookPen,
    title: "Note-takers",
    description: "Cheat sheets and notebooks that print beautifully when you need paper.",
    tone: "bg-block-lemon",
  },
  {
    icon: Layers,
    title: "Flashcard people",
    description: "Decks with spaced review, mixed mocks, and true duplex printing.",
    tone: "bg-block-mint",
  },
  {
    icon: Printer,
    title: "Print-first studiers",
    description: "Exams, cheat sheets, and cards laid out for real paper sizes and real printers.",
    tone: "bg-block-pink",
  },
  {
    icon: Zap,
    title: "Last-minute reviewers",
    description: "Daily Review and mock tests that point at exactly what to look at next.",
    tone: "bg-block-grape",
  },
] as const;

const RESOURCES = [
  {
    tag: "Guide",
    title: "Getting started with Knowly",
    body: "Bring your notes, make your first deck, and set up Daily Review in a few minutes.",
    image: resourceDeskBooks,
    alt: "Open books and a notebook on a wooden study desk.",
    href: "/login",
    link: "Start now",
  },
  {
    tag: "Printing",
    title: "Flashcards on paper, properly",
    body: "Multi-card sheets, cut guides, and duplex backs that line up on a home printer.",
    image: resourceBinder,
    alt: "A student with an open textbook and a blue binder on a white desk.",
    href: "#faq",
    link: "Read the FAQ",
  },
  {
    tag: "Help",
    title: "Questions or a bug to report?",
    body: "Knowly is built in the open. File an issue on GitHub and it gets looked at.",
    image: resourceTextbook,
    alt: "A hand annotating a textbook page with a pencil at a sunlit desk.",
    href: CONTACT_ISSUES_URL,
    link: "Open GitHub issues",
  },
] as const;

const FAQS = [
  {
    question: "Is Knowly really free?",
    answer:
      "Yes. Knowly is free forever, with no subscription and no ads. It was built by a Grade 10 student for classmates, and the code is source-available under CC BY-NC-SA 4.0.",
  },
  {
    question: "Do I need an account?",
    answer:
      "No. You can keep your whole study space local on your device. A free account is only needed if you want sync across devices and the social features like friends, chat, and study rooms.",
  },
  {
    question: "Does it work offline?",
    answer:
      "Yes. Knowly is local-first: your notes, decks, and reviews live on your device and keep working without internet. Sync catches up when you are back online.",
  },
  {
    question: "Can I print my flashcards and reviewers?",
    answer:
      "Yes. Flashcards tile onto A4 with cut guides and duplex backs, and cheat sheets, exams, courses, and modules all have print layouts with themes.",
  },
  {
    question: "Does Knowly use AI?",
    answer:
      "Knowly itself calls no AI service. Prompt Forge writes a good prompt from your material so you can paste it into your own LLM, then bring the result back as a deck or course.",
  },
  {
    question: "Can I look around before signing up?",
    answer:
      "Yes. The demo profile, Alex, is fully offline sample data with decks, courses, and friends, so you can click through everything without an account.",
  },
] as const;

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

function Eyebrow({ children, dark = false }: { children: string; dark?: boolean }) {
  return (
    <p
      className={`inline-flex rounded-full border-2 px-3.5 py-1.5 text-xs font-bold ${
        dark
          ? "border-white/70 text-white"
          : "border-black bg-white text-black dark:border-border dark:bg-surface dark:text-foreground"
      }`}
    >
      {children}
    </p>
  );
}

function Landing() {
  // Dark-mode note: the proof band, privacy panel, Prompt Forge panel and
  // DashboardPreview are intentional brand bands / a keep-light product
  // mock — they stay bright in dark mode, like the --block-* fills. Only
  // the chrome around them adapts.
  const navigate = useNavigate();
  const { state, hydrated } = useKnowly();
  const { configured, loading: authLoading, user, isDemoSession } = useAuth();
  const { status: cloudStatus } = useCloudSync();
  const [hatchTaps, setHatchTaps] = useState(0);
  const [hatchOpen, setHatchOpen] = useState(false);
  const [workflow, setWorkflow] = useState(0);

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
    void navigate({ to: destination ?? "/login" });
  };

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

  const activeWorkflow = WORKFLOWS[workflow];

  return (
    <div className="min-h-screen overflow-hidden bg-[#FFFBF5] text-black dark:bg-background dark:text-foreground">
      <header className="sticky top-0 z-40 border-b-2 border-black bg-[#FFFBF5] dark:border-border dark:bg-surface">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-8 sm:py-3">
          <Link
            to="/"
            className="flex min-w-0 shrink-0 items-center gap-2"
            aria-label="Knowly home"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border-2 border-black bg-block-coral shadow-[3px_3px_0_0_var(--shadow-ink)] sm:size-10">
              <Logo className="size-6" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight sm:text-xl">Knowly</span>
          </Link>

          <nav
            aria-label="Sections"
            className="hidden min-w-0 flex-1 items-center justify-center gap-1 md:flex"
          >
            {NAV_LINKS.map(([href, label]) => (
              <a
                key={href}
                href={href}
                className={`shrink-0 rounded-md px-3 py-2 text-sm font-medium text-black/75 transition-colors hover:bg-block-lemon hover:text-black dark:text-foreground/75 dark:hover:text-black ${focusRing}`}
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
            <InstallAppButton className="hidden lg:inline-flex" />
            {isDemoSession ? (
              <Link
                to="/dashboard"
                className={`hidden rounded-lg px-3 py-2 text-sm font-semibold transition-colors hover:bg-block-lemon hover:text-black md:inline-flex ${focusRing}`}
              >
                Open workspace
              </Link>
            ) : (
              <Link
                to="/login"
                className={`hidden rounded-lg px-3 py-2 text-sm font-semibold transition-colors hover:bg-block-lemon hover:text-black md:inline-flex ${focusRing}`}
              >
                Sign in
              </Link>
            )}
            <button
              type="button"
              onClick={openApp}
              disabled={authLoading}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border-2 border-black bg-primary px-3 py-2 text-sm font-bold text-white shadow-[3px_3px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-[4px_4px_0_0_var(--shadow-ink)] disabled:cursor-wait disabled:opacity-60 sm:gap-2 sm:px-4 ${focusRing}`}
            >
              {authLoading ? "Loading…" : "Try Knowly"}
              <ArrowUpRight className="size-4" />
            </button>
            <details
              className="relative md:hidden"
              onClick={(event) => {
                if (event.target instanceof Element && event.target.closest("a")) {
                  event.currentTarget.open = false;
                }
              }}
            >
              <summary
                aria-label="Open site navigation"
                className="grid size-9 cursor-pointer list-none place-items-center rounded-lg border-2 border-black bg-white shadow-[2px_2px_0_0_var(--shadow-ink)] [&::-webkit-details-marker]:hidden dark:border-border dark:bg-surface"
              >
                <Menu className="size-4" />
              </summary>
              <nav
                aria-label="Mobile sections"
                className="absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border-2 border-black bg-[#FFFBF5] p-2 text-black shadow-[4px_4px_0_0_var(--shadow-ink)] dark:border-border dark:bg-surface dark:text-foreground"
              >
                {NAV_LINKS.map(([href, label]) => (
                  <a
                    key={href}
                    href={href}
                    className="block rounded-lg px-3 py-2.5 text-sm font-semibold hover:bg-block-lemon hover:text-black"
                  >
                    {label}
                  </a>
                ))}
                {isDemoSession ? (
                  <Link
                    to="/dashboard"
                    className="mt-1 block rounded-lg border-t border-black/15 px-3 py-2.5 text-sm font-semibold hover:bg-block-lemon hover:text-black dark:border-border"
                  >
                    Open workspace
                  </Link>
                ) : (
                  <Link
                    to="/login"
                    className="mt-1 block rounded-lg border-t border-black/15 px-3 py-2.5 text-sm font-semibold hover:bg-block-lemon hover:text-black dark:border-border"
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
        {/* 1 — Hero */}
        <section className="border-b-2 border-black bg-block-sky/25 px-5 pb-14 pt-12 sm:px-8 sm:pt-16 dark:border-border dark:bg-surface">
          <div className="mx-auto max-w-7xl text-center">
            <p className="inline-flex items-center gap-2 rounded-md border-2 border-black bg-white px-3 py-1.5 text-xs font-bold text-black">
              <span className="rounded-sm bg-block-coral px-1.5 py-0.5 text-[11px] font-bold text-black">
                New
              </span>
              Made by a student. For students.
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </p>
            <h1 className="mx-auto mt-6 max-w-3xl font-display text-[clamp(2.75rem,6vw,5rem)] font-bold leading-[0.98] tracking-[-0.04em]">
              A study app
              <br />
              that <span className="bg-block-coral px-2 text-black">gets you.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-lg leading-8 text-black/75 dark:text-foreground/75">
              Notes, flashcards, reviewers, and reviews in one place — built by someone who is in
              this with you.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={openApp}
                disabled={authLoading}
                className={`inline-flex items-center gap-2 rounded-lg border-2 border-black bg-primary px-5 py-3 font-bold text-white shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-[5px_5px_0_0_var(--shadow-ink)] disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
              >
                {authLoading ? "Loading…" : "Start studying"}
                <ArrowRight className="size-4" />
              </button>
              <a
                href="#platform"
                className={`rounded-lg border-2 border-black bg-white px-5 py-3 font-bold text-black shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-block-lemon ${focusRing}`}
              >
                Take a look around.
              </a>
            </div>
            <ul className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-medium text-black/70 dark:text-foreground/70">
              {["Free, with no subscription.", "Free account sync.", "Works offline."].map(
                (item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check className="size-4 text-success" />
                    {item}
                  </li>
                ),
              )}
            </ul>

            <div className="dot-grid relative isolate mx-auto mt-12 max-w-6xl overflow-hidden rounded-2xl border-2 border-black bg-white text-left shadow-[8px_8px_0_0_var(--shadow-ink)]">
              <img
                src={heroClassmates}
                alt="Three classmates studying together outdoors with a notebook and a laptop."
                className="h-64 w-full object-cover sm:h-96"
                loading="eager"
              />
              <div aria-hidden="true" className="absolute right-6 top-6 hidden gap-0 sm:flex">
                <span className="size-14 rounded-full border-2 border-black bg-block-grape" />
                <span className="-ml-3 size-14 rounded-full border-2 border-black bg-block-sky" />
                <span className="-ml-3 size-14 rounded-full border-2 border-black bg-block-lemon" />
              </div>
              <div className="absolute bottom-5 left-5 max-w-xs rounded-xl border-2 border-black bg-white p-4 text-black shadow-[4px_4px_0_0_var(--shadow-ink)]">
                <p className="flex items-center gap-2 font-display font-bold">
                  <span className="grid size-8 place-items-center rounded-md border-2 border-black bg-block-coral">
                    <Target className="size-4" />
                  </span>
                  Daily Review
                </p>
                <p className="mt-2 text-sm leading-6 text-black/70">
                  12 cards are due. A little progress still counts.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 2 — Subjects strip */}
        <section
          aria-label="Subjects"
          className="overflow-hidden border-b-2 border-black py-10 dark:border-border"
        >
          <h2 className="px-5 text-center font-display text-2xl font-bold tracking-tight sm:text-3xl">
            Reviewers for the subjects you actually take
          </h2>
          <div className="relative mt-8">
            <div className="landing-marquee flex w-max items-center gap-4 pr-4">
              {[...SUBJECTS, ...SUBJECTS].map((subject, index) => (
                <span
                  key={`${subject}-${index}`}
                  aria-hidden={index >= SUBJECTS.length}
                  className={`whitespace-nowrap rounded-lg border-2 border-black bg-white px-5 py-3 font-display text-lg font-bold text-black shadow-[3px_3px_0_0_var(--shadow-ink)] dark:border-border dark:bg-surface dark:text-foreground ${
                    index >= SUBJECTS.length ? "landing-marquee-duplicate" : ""
                  }`}
                >
                  {subject}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* 3 — Workspace overview */}
        <section id="platform" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-7xl text-center">
            <Eyebrow>The Knowly workspace</Eyebrow>
            <h2 className="mx-auto mt-5 max-w-2xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Put your whole study life in one place
            </h2>
            <p className="mx-auto mt-5 max-w-xl leading-7 text-black/70 dark:text-foreground/70">
              Notes, decks, courses, and reviews belong together. Knowly keeps them in one workspace
              that makes sense to you — not to another app company.
            </p>
            <button
              type="button"
              onClick={openApp}
              disabled={authLoading}
              className={`mt-7 inline-flex items-center gap-2 rounded-lg border-2 border-black bg-primary px-5 py-3 font-bold text-white shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
            >
              {authLoading ? "Loading…" : "Explore the workspace"}
            </button>

            <div className="mt-12 grid gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
              {WORKSPACE_CARDS.map((card) => (
                <article
                  key={card.title}
                  className="flex flex-col rounded-xl border-2 border-black bg-white p-5 text-black shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-1 dark:border-border dark:bg-surface dark:text-foreground"
                >
                  <h3 className="font-display text-xl font-bold">{card.title}</h3>
                  <div
                    aria-hidden="true"
                    className={`dot-grid-soft mt-5 grid h-32 place-items-center rounded-lg border-2 border-black ${card.tone}`}
                  >
                    <card.icon className="size-12 text-black" />
                  </div>
                  <p className="mt-5 flex-1 text-sm leading-6 text-black/70 dark:text-foreground/70">
                    {card.description}
                  </p>
                  <ArrowRight className="mt-4 size-4 self-end" aria-hidden="true" />
                </article>
              ))}
            </div>

            <div className="relative mx-auto mt-14 max-w-4xl text-left">
              <div
                aria-hidden="true"
                className="absolute -inset-2 rotate-1 rounded-2xl border-2 border-black bg-block-grape"
              />
              <div className="relative z-10">
                <DashboardPreview onSecretTap={tapPreviewControl} />
              </div>
            </div>
          </div>
        </section>

        {/* 4 — Study workflows */}
        <section
          id="workflows"
          className="scroll-mt-24 border-y-2 border-black bg-white px-5 py-16 sm:px-8 sm:py-24 dark:border-border dark:bg-surface"
        >
          <div className="mx-auto max-w-7xl">
            <h2 className="max-w-xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              You are studying, but the needle is not moving
            </h2>
            <p className="mt-5 max-w-xl leading-7 text-black/70 dark:text-foreground/70">
              Rereading notes only gets you so far. Knowly turns the material you already have into
              reviewers, cards, mocks, and reviews that actually stick.
            </p>

            <div className="mt-12 grid items-start gap-10 lg:grid-cols-2">
              <div className="divide-y-2 divide-black/15 border-y-2 border-black dark:divide-border dark:border-border">
                {WORKFLOWS.map((item, index) => {
                  const open = workflow === index;
                  return (
                    <div key={item.title}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setWorkflow(index)}
                        className={`flex w-full items-center justify-between gap-4 py-5 text-left ${focusRing}`}
                      >
                        <span className="font-display text-xl font-bold leading-snug sm:text-2xl">
                          {item.title}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`size-5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
                        />
                      </button>
                      {open && (
                        <div className="pb-6">
                          <p className="max-w-lg leading-7 text-black/70 dark:text-foreground/70">
                            {item.body}
                          </p>
                          {item.href.startsWith("/") ? (
                            <Link
                              to="/login"
                              className={`mt-3 inline-flex items-center gap-1.5 font-bold underline decoration-2 underline-offset-4 hover:text-primary ${focusRing}`}
                            >
                              {item.link}
                              <ArrowRight className="size-4" aria-hidden="true" />
                            </Link>
                          ) : (
                            <a
                              href={item.href}
                              className={`mt-3 inline-flex items-center gap-1.5 font-bold underline decoration-2 underline-offset-4 hover:text-primary ${focusRing}`}
                            >
                              {item.link}
                              <ArrowRight className="size-4" aria-hidden="true" />
                            </a>
                          )}
                          <img
                            src={item.image}
                            alt={item.alt}
                            loading="lazy"
                            className="mt-5 aspect-[3/2] w-full rounded-xl border-2 border-black object-cover lg:hidden"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={`relative isolate hidden p-6 lg:block ${activeWorkflow.tone}`}>
                <img
                  key={activeWorkflow.image}
                  src={activeWorkflow.image}
                  alt={activeWorkflow.alt}
                  loading="lazy"
                  className="aspect-[4/3] w-full border-2 border-black object-cover shadow-[8px_8px_0_0_var(--shadow-ink)]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 5 — Honest proof band */}
        <section className="relative isolate overflow-hidden bg-[#1d1430] px-5 py-16 text-white sm:px-8 sm:py-24">
          <div
            aria-hidden="true"
            className="absolute -right-24 -top-24 flex rotate-12 gap-0 opacity-90"
          >
            <span className="size-40 rounded-full bg-block-coral" />
            <span className="-ml-10 size-40 rounded-full bg-block-pink" />
            <span className="-ml-10 size-40 rounded-full bg-block-grape" />
          </div>
          <div className="relative z-10 mx-auto max-w-7xl">
            <div className="text-center">
              <Eyebrow dark>Built for real classwork</Eyebrow>
              <h2 className="mx-auto mt-5 max-w-2xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
                Made for term reviewers, not demos
              </h2>
              <p className="mx-auto mt-5 max-w-xl leading-7 text-white/80">
                Knowly grew out of Grade 10 second-term reviewers shared with classmates. No fake
                testimonials, no invented numbers — just what it does.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <article className="rounded-xl border-2 border-black bg-white p-5 text-black">
                <p className="font-display text-4xl font-bold">Free</p>
                <p className="mt-2 text-sm leading-6 text-black/70">
                  Forever, with no subscription and no ads.
                </p>
                <p className="mt-6 border-t border-black/15 pt-3 text-sm font-bold">Knowly</p>
              </article>
              <article className="rounded-xl border-2 border-black bg-white p-5 text-black">
                <p className="font-display text-4xl font-bold">Offline</p>
                <p className="mt-2 text-sm leading-6 text-black/70">
                  Local-first, so studying works with or without internet.
                </p>
                <p className="mt-6 border-t border-black/15 pt-3 text-sm font-bold">Your device</p>
              </article>
              <article className="overflow-hidden rounded-xl border-2 border-black bg-white text-black sm:col-span-2">
                <img
                  src={studyLibrary}
                  alt="A student writing notes at a library desk with bookshelves behind her."
                  loading="lazy"
                  className="h-44 w-full object-cover"
                />
                <div className="p-5">
                  <p className="leading-7">
                    Reviewers, decks, and mock tests for the subjects on your schedule — AP,
                    Filipino, Science, Math, and the rest.
                  </p>
                  <p className="mt-4 border-t border-black/15 pt-3 text-sm font-bold">
                    Grade 10 subjects
                  </p>
                </div>
              </article>
              <article className="overflow-hidden rounded-xl border-2 border-black bg-white text-black sm:col-span-2">
                <img
                  src={workflowHomework}
                  alt="A student writing in a notebook beside an open textbook and reviewer sheets."
                  loading="lazy"
                  className="h-44 w-full object-cover"
                />
                <div className="p-5">
                  <p className="leading-7">
                    Print flashcards and cheat sheets on real paper, with cut guides and duplex
                    backs that line up.
                  </p>
                  <p className="mt-4 border-t border-black/15 pt-3 text-sm font-bold">
                    Print studio
                  </p>
                </div>
              </article>
              <article className="rounded-xl border-2 border-black bg-white p-5 text-black">
                <p className="font-display text-4xl font-bold">0</p>
                <p className="mt-2 text-sm leading-6 text-black/70">
                  Trackers, analytics, or ads. Your study habits stay yours.
                </p>
                <p className="mt-6 border-t border-black/15 pt-3 text-sm font-bold">Privacy</p>
              </article>
              <article className="rounded-xl border-2 border-black bg-white p-5 text-black">
                <p className="font-display text-4xl font-bold">A4</p>
                <p className="mt-2 text-sm leading-6 text-black/70">
                  Multi-card sheets with true duplex alignment for home printers.
                </p>
                <p className="mt-6 border-t border-black/15 pt-3 text-sm font-bold">Flashcards</p>
              </article>
            </div>
          </div>
        </section>

        {/* 6 — Who it is for */}
        <section id="who" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-7xl text-center">
            <Eyebrow>For every kind of studier</Eyebrow>
            <h2 className="mx-auto mt-5 max-w-2xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              From scattered notes to a system that sticks
            </h2>
            <p className="mx-auto mt-5 max-w-xl leading-7 text-black/70 dark:text-foreground/70">
              However you study, Knowly meets you there — no perfect system required before you can
              start.
            </p>
            <div className="mt-12 grid gap-4 text-left sm:grid-cols-2 lg:grid-cols-3">
              {ROLES.map((role) => (
                <article
                  key={role.title}
                  className="rounded-xl border-2 border-black bg-white p-6 text-black shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-1 dark:border-border dark:bg-surface dark:text-foreground"
                >
                  <span
                    className={`grid size-12 place-items-center rounded-lg border-2 border-black ${role.tone}`}
                  >
                    <role.icon className="size-6 text-black" />
                  </span>
                  <h3 className="mt-14 font-display text-xl font-bold">{role.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-black/70 dark:text-foreground/70">
                    {role.description}
                  </p>
                  <ArrowRight className="mt-4 size-4" aria-hidden="true" />
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 7 — Privacy / local-first */}
        <section
          id="privacy"
          className="dot-grid-soft scroll-mt-24 border-y-2 border-black px-5 py-16 sm:px-8 sm:py-24 dark:border-border"
        >
          <div className="mx-auto max-w-4xl border-2 border-black bg-block-sky/30 px-6 py-14 text-center text-black shadow-[10px_10px_0_0_var(--shadow-ink)] sm:px-12 dark:border-border dark:text-foreground">
            <Eyebrow>Privacy first</Eyebrow>
            <h2 className="mx-auto mt-5 max-w-xl font-display text-4xl font-bold leading-tight tracking-tight">
              Your study life stays yours
            </h2>
            <p className="mx-auto mt-5 max-w-xl leading-7 text-black/75 dark:text-foreground/75">
              Knowly is local-first: your library lives on your device, sync is optional, and there
              is no tracking or advertising. New chat attachments are private to your thread; older
              uploads may still be reachable by their original link until deleted, as the privacy
              policy explains. You can delete your account in the app, and if deletion is
              unavailable for any reason, the operator can do it on request.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/privacy"
                className={`inline-flex items-center gap-2 rounded-lg border-2 border-black bg-primary px-5 py-3 font-bold text-white shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-primary-hover ${focusRing}`}
              >
                <LockKeyhole className="size-4" aria-hidden="true" />
                Read the privacy policy
              </Link>
              <span className="rounded-md border-2 border-black bg-white px-3 py-2 text-sm font-bold text-black">
                No ads, no analytics. No subscription.
              </span>
            </div>
          </div>
        </section>

        {/* 8 — Resources */}
        <section className="px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-7xl">
            <h2 className="max-w-xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Learn more about studying with Knowly
            </h2>
            <div className="mt-12 flex snap-x gap-4 overflow-x-auto pb-4">
              {RESOURCES.map((resource) => (
                <article
                  key={resource.title}
                  className="flex w-[85vw] max-w-md shrink-0 snap-start flex-col overflow-hidden rounded-xl border-2 border-black bg-[#1d1430] text-white shadow-[6px_6px_0_0_var(--shadow-ink)] sm:w-[26rem]"
                >
                  <img
                    src={resource.image}
                    alt={resource.alt}
                    loading="lazy"
                    className="h-48 w-full object-cover"
                  />
                  <div className="flex flex-1 flex-col p-6">
                    <span className="w-fit rounded-full bg-block-coral px-3 py-1 text-xs font-bold text-black">
                      {resource.tag}
                    </span>
                    <h3 className="mt-4 font-display text-2xl font-bold leading-tight">
                      {resource.title}
                    </h3>
                    <p className="mt-3 flex-1 text-sm leading-6 text-white/80">{resource.body}</p>
                    {resource.href.startsWith("http") ? (
                      <a
                        href={resource.href}
                        target="_blank"
                        rel="noreferrer"
                        className={`mt-5 inline-flex items-center gap-1.5 font-bold underline decoration-2 underline-offset-4 hover:text-block-lemon ${focusRing}`}
                      >
                        {resource.link}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </a>
                    ) : resource.href.startsWith("/") ? (
                      <Link
                        to="/login"
                        className={`mt-5 inline-flex items-center gap-1.5 font-bold underline decoration-2 underline-offset-4 hover:text-block-lemon ${focusRing}`}
                      >
                        {resource.link}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Link>
                    ) : (
                      <a
                        href={resource.href}
                        className={`mt-5 inline-flex items-center gap-1.5 font-bold underline decoration-2 underline-offset-4 hover:text-block-lemon ${focusRing}`}
                      >
                        {resource.link}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 9 — Prompt Forge */}
        <section className="px-5 pb-16 sm:px-8 sm:pb-24">
          <div className="relative isolate mx-auto max-w-7xl overflow-hidden rounded-2xl border-2 border-black bg-block-pink/40 px-6 py-16 text-center text-black sm:px-12 sm:py-20 dark:border-border dark:text-foreground">
            <div aria-hidden="true" className="absolute inset-0">
              <span className="absolute left-[6%] top-8 size-10 bg-block-coral" />
              <span className="absolute left-[14%] top-24 size-10 bg-white" />
              <span className="absolute bottom-10 left-[10%] size-12 bg-[#1d1430]" />
              <span className="absolute right-[8%] top-10 size-12 bg-[#1d1430]" />
              <span className="absolute bottom-16 right-[14%] size-10 bg-block-coral" />
              <span className="absolute bottom-8 right-[26%] size-8 bg-white" />
            </div>
            <div className="relative z-10">
              <Eyebrow>Prompt Forge</Eyebrow>
              <h2 className="mx-auto mt-5 max-w-2xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
                Bring your own AI, keep your material
              </h2>
              <p className="mx-auto mt-5 max-w-xl leading-7 text-black/75 dark:text-foreground/75">
                Knowly calls no AI service. Prompt Forge turns your notes into a sharp prompt for
                the LLM you already use, then imports the result as a deck or course.
              </p>
              <button
                type="button"
                onClick={openApp}
                disabled={authLoading}
                className={`mt-8 inline-flex items-center gap-2 rounded-lg border-2 border-black bg-primary px-5 py-3 font-bold text-white shadow-[4px_4px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
              >
                <Sparkles className="size-4" aria-hidden="true" />
                {authLoading ? "Loading…" : "Try Prompt Forge"}
              </button>
            </div>
          </div>
        </section>

        {/* 10 — FAQ */}
        <section
          id="faq"
          className="scroll-mt-24 border-t-2 border-black px-5 py-16 sm:px-8 sm:py-24 dark:border-border"
        >
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.8fr_1.2fr]">
            <h2 className="max-w-sm font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Frequently asked questions about Knowly
            </h2>
            <div className="divide-y-2 divide-black/15 border-2 border-black bg-white text-black dark:divide-border dark:border-border dark:bg-surface dark:text-foreground">
              {FAQS.map((faq, index) => (
                <details key={faq.question} open={index === 0} className="group">
                  <summary
                    className={`flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 font-display text-lg font-bold [&::-webkit-details-marker]:hidden ${focusRing}`}
                  >
                    {faq.question}
                    <span className="grid size-8 shrink-0 place-items-center rounded-md border-2 border-black bg-block-sky/40">
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 transition-transform group-open:rotate-180"
                      />
                    </span>
                  </summary>
                  <p className="max-w-2xl px-5 pb-6 leading-7 text-black/70 dark:text-foreground/70">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 11 — Footer */}
      <footer className="bg-[#1d1430] px-5 pb-10 pt-16 text-white sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <nav aria-label="Workspace">
              <h2 className="flex items-center gap-2 border-b border-white/25 pb-3 font-display font-bold">
                Workspace <ArrowRight className="size-4" aria-hidden="true" />
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-white/80">
                <li>
                  <a className="hover:text-block-lemon" href="#platform">
                    Notes and notebooks
                  </a>
                </li>
                <li>
                  <a className="hover:text-block-lemon" href="#platform">
                    Decks and flashcards
                  </a>
                </li>
                <li>
                  <a className="hover:text-block-lemon" href="#platform">
                    Courses and modules
                  </a>
                </li>
                <li>
                  <a className="hover:text-block-lemon" href="#platform">
                    Daily Review
                  </a>
                </li>
              </ul>
            </nav>
            <nav aria-label="Study tools">
              <h2 className="flex items-center gap-2 border-b border-white/25 pb-3 font-display font-bold">
                Study tools <ArrowRight className="size-4" aria-hidden="true" />
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-white/80">
                <li>
                  <a className="hover:text-block-lemon" href="#workflows">
                    Reviewers
                  </a>
                </li>
                <li>
                  <a className="hover:text-block-lemon" href="#workflows">
                    Flashcard printing
                  </a>
                </li>
                <li>
                  <a className="hover:text-block-lemon" href="#workflows">
                    Mock tests
                  </a>
                </li>
                <li>
                  <a className="hover:text-block-lemon" href="#who">
                    Who it is for
                  </a>
                </li>
              </ul>
            </nav>
            <nav aria-label="Resources">
              <h2 className="flex items-center gap-2 border-b border-white/25 pb-3 font-display font-bold">
                Resources <ArrowRight className="size-4" aria-hidden="true" />
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-white/80">
                <li>
                  <a className="hover:text-block-lemon" href="#faq">
                    FAQ
                  </a>
                </li>
                <li>
                  <a
                    className="hover:text-block-lemon"
                    href={CONTACT_ISSUES_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Contact / report an issue
                  </a>
                </li>
                <li>
                  <Link className="hover:text-block-lemon" to="/login">
                    Demo profile
                  </Link>
                </li>
                <li>
                  <Link className="hover:text-block-lemon" to="/login">
                    Sign in
                  </Link>
                </li>
              </ul>
            </nav>
            <nav aria-label="Knowly">
              <h2 className="flex items-center gap-2 border-b border-white/25 pb-3 font-display font-bold">
                Knowly <ArrowRight className="size-4" aria-hidden="true" />
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-white/80">
                <li>
                  <a className="hover:text-block-lemon" href="#privacy">
                    Privacy first
                  </a>
                </li>
                <li>
                  <Link className="hover:text-block-lemon" to="/privacy">
                    Privacy policy
                  </Link>
                </li>
                <li>
                  <Link className="hover:text-block-lemon" to="/terms">
                    Terms of use
                  </Link>
                </li>
              </ul>
              <button
                type="button"
                onClick={openApp}
                disabled={authLoading}
                className={`mt-6 inline-flex items-center gap-2 rounded-lg border-2 border-black bg-white px-4 py-2.5 font-bold text-black shadow-[3px_3px_0_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 hover:bg-block-lemon disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
              >
                {authLoading ? "Loading…" : "Start studying"}
              </button>
              <div className="mt-3">
                <InstallAppButton />
              </div>
            </nav>
          </div>

          <div className="mt-14 flex flex-col gap-5 border-t border-white/25 pt-7 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-lg border-2 border-black bg-block-coral">
                <Logo className="size-6" />
              </span>
              <div>
                <p className="font-display text-xl font-bold">Knowly</p>
                <p className="text-sm text-white/70">Made with students in mind.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/75">
              <CopyrightNotice />
              <Link to="/privacy" className="underline underline-offset-4 hover:text-block-lemon">
                Privacy policy
              </Link>
              <Link to="/terms" className="underline underline-offset-4 hover:text-block-lemon">
                Terms of use
              </Link>
              <a
                href={CONTACT_ISSUES_URL}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4 hover:text-block-lemon"
              >
                GitHub
              </a>
            </div>
          </div>
        </div>
      </footer>
      <LandingDeveloperHatch open={hatchOpen} onOpenChange={setHatchOpen} />
    </div>
  );
}

function DashboardPreview({ onSecretTap }: { onSecretTap: () => void }) {
  return (
    <div
      role="img"
      aria-label="Preview of the Knowly home screen, showing a study dashboard, review progress, and recent decks."
      className="min-w-0 overflow-hidden rounded-xl border-2 border-black bg-white text-black shadow-[8px_8px_0_0_var(--shadow-ink)] sm:rounded-2xl"
    >
      <div className="flex h-10 items-center gap-2 border-b-2 border-black px-4">
        {isDevHatchEnabled() ? (
          <button
            type="button"
            aria-label="Preview window control"
            title=""
            onClick={onSecretTap}
            className="size-2.5 rounded-full border border-black bg-block-coral focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        ) : (
          <span className="size-2.5 rounded-full border border-black bg-block-coral" />
        )}
        <span className="size-2.5 rounded-full border border-black bg-block-lemon" />
        <span className="size-2.5 rounded-full border border-black bg-block-mint" />
        <span className="ml-2 truncate text-xs font-medium text-black/70">
          knowly.app / dashboard
        </span>
      </div>
      <div className="grid min-h-[360px] sm:grid-cols-[140px_1fr]">
        <aside className="hidden border-r border-black/15 bg-[#FFFBF5] p-3 sm:block">
          <div className="mb-6 flex items-center gap-2 px-1">
            <span className="grid size-7 place-items-center rounded-md border border-black bg-block-coral">
              <Logo className="size-4" />
            </span>
            <span className="font-display text-sm font-bold">Knowly</span>
          </div>
          <p className="px-2 text-xs font-semibold text-black/70">Workspace</p>
          <div className="mt-2 space-y-1 text-[11px] font-medium">
            <p className="rounded-md border border-black/10 bg-block-lemon px-2 py-1.5">Home</p>
            <p className="px-2 py-1.5 text-black/80">My decks</p>
            <p className="px-2 py-1.5 text-black/80">Courses</p>
            <p className="px-2 py-1.5 text-black/80">Notebooks</p>
            <p className="px-2 py-1.5 text-black/80">Review</p>
          </div>
          <div className="mt-7 rounded-md border border-black/15 bg-white p-2">
            <p className="text-[11px] font-bold text-black/70">Today’s goal</p>
            <p className="mt-1 text-xs font-bold">25 of 40 min</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/10">
              <div className="h-full w-3/5 bg-block-mint" />
            </div>
          </div>
        </aside>

        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold tracking-tight sm:text-xl">
                Saturday, 13 December
              </h3>
              <p className="mt-1 text-[11px] text-black/70 sm:text-xs">
                Good afternoon, Alex. A little progress still counts.
              </p>
            </div>
            <span className="hidden rounded-md border border-black bg-block-lemon px-2 py-1 text-[11px] font-bold sm:inline-block">
              Study session
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: "Review due", value: "12 cards", tone: "bg-block-lemon" },
              { label: "This week", value: "3.5 hrs", tone: "bg-block-mint" },
              { label: "Streak", value: "4 days", tone: "bg-block-sky" },
            ].map((stat) => (
              <div
                key={stat.label}
                className={`min-w-0 rounded-md border border-black p-2 ${stat.tone}`}
              >
                <p className="truncate text-[11px] font-semibold text-black/80">{stat.label}</p>
                <p className="mt-1 truncate text-[11px] font-bold sm:text-xs">{stat.value}</p>
              </div>
            ))}
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold">Pick up where you left off.</h4>
              <span className="text-[11px] text-black/70">View all</span>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {[
                {
                  icon: BookOpen,
                  subject: "Biology",
                  deck: "Cell structure",
                  progress: "8 of 20 cards",
                  width: "w-2/5",
                },
                {
                  icon: NotebookPen,
                  subject: "History",
                  deck: "Industrial Revolution",
                  progress: "12 of 18 cards",
                  width: "w-2/3",
                },
              ].map((deck) => (
                <div key={deck.deck} className="min-w-0 rounded-md border border-black/20 p-2.5">
                  <div className="flex items-center gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded bg-[#FFFBF5]">
                      <deck.icon className="size-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-black/70">{deck.subject}</p>
                      <p className="truncate text-[11px] font-bold">{deck.deck}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-black/70">
                    <span>{deck.progress}</span>
                    <span>Keep going</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-black/10">
                    <div className={`h-full bg-block-grape ${deck.width}`} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-md border border-black/15 bg-[#FFFBF5] p-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded bg-block-coral">
              <Target className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold">A quick review is ready.</p>
              <p className="text-[11px] text-black/70">12 cards are waiting when you are.</p>
            </div>
            <ArrowRight className="size-3.5 shrink-0" />
          </div>
        </div>
      </div>
      <p className="border-t border-black/15 px-4 py-2 text-center text-[11px] text-black/70">
        A peek at your Knowly home screen.
      </p>
    </div>
  );
}
