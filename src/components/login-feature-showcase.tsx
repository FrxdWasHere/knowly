import { useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ClipboardList,
  Copy,
  Layers,
  MessageCircle,
  Printer,
  RotateCw,
  Sparkles,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Login feature showcase: six real-looking Knowly artifacts in a manual
 * click-through stack. Adapted from the split sign-in component Fred
 * supplied, keeping only its structure and interaction quality bar — no
 * SSO, magic link, testimonial, uptime claim, or framer-motion. Motion is
 * transform/opacity only and is neutralised by the global reduced-motion,
 * in-app reduce-motion, and Potato Mode rules in styles.css.
 */

export const LOGIN_FEATURE_CARDS = [
  {
    id: "daily-review",
    title: "Daily Review",
    copy: "Spaced repetition brings cards back right before you forget them.",
    tone: "bg-block-lemon/25",
    icon: RotateCw,
  },
  {
    id: "print-flashcards",
    title: "Print your flashcards",
    copy: "Multi-card sheets with backs that line up after cutting.",
    tone: "bg-block-coral/25",
    icon: Printer,
  },
  {
    id: "reviewers",
    title: "Reviewers that print beautifully",
    copy: "Cheat sheets and exam papers in 35 print themes.",
    tone: "bg-block-mint/25",
    icon: ClipboardList,
  },
  {
    id: "courses-modules",
    title: "Courses and modules",
    copy: "Whole subjects broken into lessons with checkpoints.",
    tone: "bg-block-sky/25",
    icon: BookOpen,
  },
  {
    id: "study-with-class",
    title: "Study with your class",
    copy: "Friends, group chat, duels and weekly leagues.",
    tone: "bg-block-pink/25",
    icon: MessageCircle,
  },
  {
    id: "prompt-forge",
    title: "Prompt Forge",
    copy: "Knowly writes the prompt, your AI writes the reviewer, Knowly checks it.",
    tone: "bg-block-grape/25",
    icon: Sparkles,
  },
] as const;

export type LoginFeatureCardId = (typeof LOGIN_FEATURE_CARDS)[number]["id"];

/** Wrap-around index math for prev/next and arrow-key navigation. */
export function getShowcaseIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((current + delta) % count) + count) % count;
}

function ArtifactShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("panel-quiet min-h-[248px] p-5 sm:min-h-[264px] sm:p-6", className)}>
      {children}
    </div>
  );
}

function DailyReviewArtifact() {
  return (
    <ArtifactShell>
      <div className="flex items-center justify-between gap-3 text-[11px] font-semibold">
        <span>Science 10 · Cell biology</span>
        <span className="rounded-full border border-border bg-block-lemon/25 px-2 py-1 font-mono">
          12 due today
        </span>
      </div>
      <p className="mt-7 font-display text-[22px] font-semibold leading-tight sm:text-2xl">
        Which organelle releases energy from glucose?
      </p>
      <p className="mt-4 text-[13px] font-semibold text-muted-foreground">
        Tap to reveal the answer
      </p>
      <div className="mt-8 grid grid-cols-3 gap-2 text-center text-[12px] font-semibold">
        <span className="rounded-2xl border border-border bg-block-pink/25 px-2 py-2.5">Again</span>
        <span className="rounded-2xl border border-border bg-block-mint/25 px-2 py-2.5">Good</span>
        <span className="rounded-2xl border border-border bg-block-sky/25 px-2 py-2.5">Easy</span>
      </div>
    </ArtifactShell>
  );
}

function PrintFlashcardsArtifact() {
  return (
    <ArtifactShell>
      <div className="flex items-center justify-between text-[11px] font-semibold">
        <span>A4 sheet · 4 × A6 landscape</span>
        <span className="font-mono">duplex</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-0 rounded-2xl border border-dashed border-border p-1.5">
        {["Front", "Front", "Front", "Front"].map((label, index) => (
          <div
            key={index}
            className={cn(
              "min-h-[72px] border border-dashed border-border p-2.5",
              index % 2 === 0 ? "bg-block-lemon/25" : "bg-block-sky/25",
            )}
          >
            <p className="text-[11px] font-semibold">{label}</p>
            <div className="mt-2 h-1.5 w-4/5 rounded-full bg-foreground/20" />
            <div className="mt-1.5 h-1.5 w-3/5 rounded-full bg-foreground/15" />
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-[11px] font-semibold">
        <span className="rounded-2xl border border-border bg-surface px-3 py-2">Fronts</span>
        <span className="rounded-2xl border border-border bg-block-mint/25 px-3 py-2">
          Mirrored backs
        </span>
      </div>
    </ArtifactShell>
  );
}

function ReviewersArtifact() {
  return (
    <ArtifactShell>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold">Filipino 10 · Cheat sheet</p>
          <p className="mt-1 font-display text-xl font-semibold leading-tight">Mga tayutay</p>
        </div>
        <span className="rounded-full border border-border bg-block-mint/25 px-2 py-1 font-mono text-[11px] font-semibold">
          35 themes
        </span>
      </div>
      <div className="mt-5 space-y-2.5" aria-hidden="true">
        <div className="h-2 w-full rounded-full bg-foreground/15" />
        <div className="h-2 w-11/12 rounded-full bg-foreground/10" />
        <div className="h-2 w-4/5 rounded-full bg-foreground/15" />
        <div className="h-2 w-full rounded-full bg-foreground/10" />
        <div className="h-2 w-3/5 rounded-full bg-foreground/15" />
      </div>
      <div className="mt-6 flex items-center gap-2" aria-hidden="true">
        {[
          "bg-block-coral/25",
          "bg-block-lemon/25",
          "bg-block-mint/25",
          "bg-block-sky/25",
          "bg-block-pink/25",
          "bg-block-grape/25",
        ].map((tone) => (
          <span key={tone} className={cn("size-7 rounded-full border border-border", tone)} />
        ))}
        <span className="ml-1 text-[11px] font-semibold">Pick a paper style</span>
      </div>
    </ArtifactShell>
  );
}

function CoursesArtifact() {
  const lessons = [
    { title: "Cells and organelles", state: "Done", width: "w-full", tone: "bg-block-mint/25" },
    { title: "Cell division", state: "In progress", width: "w-2/3", tone: "bg-block-lemon/25" },
    { title: "Checkpoint quiz", state: "Next", width: "w-1/5", tone: "bg-block-sky/25" },
  ];
  return (
    <ArtifactShell>
      <p className="text-[11px] font-semibold">Science 10 · Module 2</p>
      <p className="mt-1 font-display text-xl font-semibold">The cell</p>
      <div className="mt-5 space-y-3">
        {lessons.map((lesson) => (
          <div key={lesson.title} className="rounded-2xl border border-border p-3">
            <div className="flex items-center justify-between gap-3 text-[12px] font-semibold">
              <span>{lesson.title}</span>
              <span className="shrink-0 text-muted-foreground">{lesson.state}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-hover">
              <div className={cn("h-full", lesson.width, lesson.tone)} />
            </div>
          </div>
        ))}
      </div>
    </ArtifactShell>
  );
}

function StudyWithClassArtifact() {
  return (
    <ArtifactShell>
      <p className="text-[11px] font-semibold">Grade 10 reviewers</p>
      <div className="mt-4 space-y-3 text-[13px] font-semibold leading-5">
        <p className="max-w-[85%] rounded-3xl rounded-bl-md border border-border bg-block-sky/25 px-3 py-2">
          Science reviewer is up. Cell division pointers included.
        </p>
        <p className="ml-auto max-w-[78%] rounded-3xl rounded-br-md border border-border bg-block-lemon/25 px-3 py-2">
          Duel after class? Loser prints the flashcards.
        </p>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 text-[12px] font-semibold">
        <span className="flex items-center gap-2 rounded-2xl border border-border bg-block-pink/25 px-3 py-2.5">
          <Layers className="size-4 shrink-0" /> Async duel
        </span>
        <span className="flex items-center gap-2 rounded-2xl border border-border bg-block-mint/25 px-3 py-2.5">
          <Trophy className="size-4 shrink-0" /> Weekly league
        </span>
      </div>
    </ArtifactShell>
  );
}

function PromptForgeArtifact() {
  return (
    <ArtifactShell>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold">Prompt Forge · Science 10</p>
        <span className="flex items-center gap-1.5 rounded-full border border-border bg-block-grape/25 px-2 py-1 text-[11px] font-semibold">
          <Copy className="size-3.5" /> Copy prompt
        </span>
      </div>
      <div className="mt-4 rounded-2xl border border-border bg-foreground p-4 font-mono text-[11px] leading-5 text-background">
        <p>Make a reviewer from these pointers.</p>
        <p>Return Knowly JSON only.</p>
        <p>Every answer needs an explanation.</p>
      </div>
      <ol className="mt-5 grid grid-cols-3 gap-2 text-center text-[11px] font-semibold">
        {["Forge", "Paste", "Check"].map((step, index) => (
          <li key={step} className="rounded-2xl border border-border bg-surface px-2 py-2.5">
            <span className="mr-1 font-mono">{index + 1}</span> {step}
          </li>
        ))}
      </ol>
      <p className="mt-4 flex items-center gap-2 text-[12px] font-semibold">
        <Check className="size-4" /> Import-ready when it comes back
      </p>
    </ArtifactShell>
  );
}

const ARTIFACTS: Record<LoginFeatureCardId, () => ReactNode> = {
  "daily-review": DailyReviewArtifact,
  "print-flashcards": PrintFlashcardsArtifact,
  reviewers: ReviewersArtifact,
  "courses-modules": CoursesArtifact,
  "study-with-class": StudyWithClassArtifact,
  "prompt-forge": PromptForgeArtifact,
};

function stackTransform(offset: number): string {
  if (offset === 0) return "translate(0, 0) rotate(0deg) scale(1)";
  if (offset === 1) return "translate(12px, 10px) rotate(1deg) scale(0.98)";
  if (offset === 2) return "translate(24px, 20px) rotate(2deg) scale(0.96)";
  if (offset === -1) return "translate(-12px, 10px) rotate(-1deg) scale(0.98)";
  return "translate(0, 28px) rotate(0deg) scale(0.92)";
}

export function LoginFeatureShowcase() {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeCard = LOGIN_FEATURE_CARDS[activeIndex] ?? LOGIN_FEATURE_CARDS[0];

  const move = (delta: number) => {
    setActiveIndex((current) => getShowcaseIndex(current, delta, LOGIN_FEATURE_CARDS.length));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      move(1);
    }
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Knowly features"
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="rounded-[28px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <div className="relative mx-auto h-[486px] w-full max-w-[520px] sm:h-[512px] lg:h-[540px]">
        {LOGIN_FEATURE_CARDS.map((card, index) => {
          const rawOffset = index - activeIndex;
          const offset =
            rawOffset > LOGIN_FEATURE_CARDS.length / 2
              ? rawOffset - LOGIN_FEATURE_CARDS.length
              : rawOffset < -LOGIN_FEATURE_CARDS.length / 2
                ? rawOffset + LOGIN_FEATURE_CARDS.length
                : rawOffset;
          const isActive = offset === 0;
          const isVisible = Math.abs(offset) <= 2;
          const Artifact = ARTIFACTS[card.id];
          const Icon = card.icon;
          return (
            <article
              key={card.id}
              role="group"
              aria-label={`${index + 1} of ${LOGIN_FEATURE_CARDS.length}: ${card.title}`}
              aria-hidden={!isActive}
              className={cn(
                "panel absolute left-0 top-0 w-[calc(100%-28px)] p-5 shadow-float transition-[transform,opacity] duration-(--motion-emphasized) ease-out sm:p-6",
                isActive ? "pointer-events-auto" : "pointer-events-none",
                isVisible ? "opacity-100" : "opacity-0",
              )}
              style={{
                transform: stackTransform(offset),
                zIndex: 30 - Math.abs(offset) * 10,
              }}
            >
              <div className="flex items-center gap-3">
                <span className={cn("icon-tile size-11 shrink-0", card.tone)}>
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="font-display text-xl font-semibold leading-tight tracking-[-0.02em] sm:text-2xl">
                  {card.title}
                </h3>
              </div>
              <div className="mt-4">
                <Artifact />
              </div>
              <p className="mt-4 text-sm leading-6 text-muted-foreground">{card.copy}</p>
            </article>
          );
        })}
      </div>

      <div className="mx-auto mt-2 flex w-full max-w-[520px] items-center gap-3">
        <button
          type="button"
          onClick={() => move(-1)}
          aria-label="Show previous feature"
          className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-foreground shadow-sheet transition-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-1" aria-label="Choose a feature">
          {LOGIN_FEATURE_CARDS.map((card, index) => (
            <button
              key={card.id}
              type="button"
              onClick={() => setActiveIndex(index)}
              aria-label={`Show card ${index + 1} of ${LOGIN_FEATURE_CARDS.length}: ${card.title}`}
              aria-current={index === activeIndex ? "true" : undefined}
              className="group grid h-11 min-w-0 flex-1 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-full rounded-full transition-paper",
                  index === activeIndex
                    ? "bg-primary"
                    : "bg-surface-hover group-hover:bg-muted-foreground/50",
                )}
              />
            </button>
          ))}
        </div>

        <span
          className="shrink-0 font-mono text-xs font-medium tabular-nums text-muted-foreground"
          aria-hidden="true"
        >
          {activeIndex + 1} / {LOGIN_FEATURE_CARDS.length}
        </span>

        <button
          type="button"
          onClick={() => move(1)}
          aria-label="Show next feature"
          className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-foreground shadow-sheet transition-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <ArrowRight className="size-5" aria-hidden="true" />
        </button>
      </div>

      <p className="sr-only" aria-live="polite">
        Card {activeIndex + 1} of {LOGIN_FEATURE_CARDS.length}: {activeCard.title}.{" "}
        {activeCard.copy}
      </p>

      <p className="eyebrow mx-auto mt-4 w-full max-w-[520px] text-center leading-5">
        Free forever · Works offline · Your library stays yours
      </p>
    </div>
  );
}
