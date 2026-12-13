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
    tone: "bg-block-lemon",
    icon: RotateCw,
  },
  {
    id: "print-flashcards",
    title: "Print your flashcards",
    copy: "Multi-card sheets with backs that line up after cutting.",
    tone: "bg-block-coral",
    icon: Printer,
  },
  {
    id: "reviewers",
    title: "Reviewers that print beautifully",
    copy: "Cheat sheets and exam papers in 35 print themes.",
    tone: "bg-block-mint",
    icon: ClipboardList,
  },
  {
    id: "courses-modules",
    title: "Courses and modules",
    copy: "Whole subjects broken into lessons with checkpoints.",
    tone: "bg-block-sky",
    icon: BookOpen,
  },
  {
    id: "study-with-class",
    title: "Study with your class",
    copy: "Friends, group chat, duels and weekly leagues.",
    tone: "bg-block-pink",
    icon: MessageCircle,
  },
  {
    id: "prompt-forge",
    title: "Prompt Forge",
    copy: "Knowly writes the prompt, your AI writes the reviewer, Knowly checks it.",
    tone: "bg-block-grape",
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
    <div
      className={cn(
        "min-h-[248px] rounded-xl border-[3px] border-black bg-white p-4 text-black shadow-[4px_4px_0_0_var(--shadow-ink)] sm:min-h-[264px] sm:p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

function DailyReviewArtifact() {
  return (
    <ArtifactShell>
      <div className="flex items-center justify-between gap-3 text-[11px] font-bold">
        <span>Science 10 · Cell biology</span>
        <span className="rounded-md border-2 border-black bg-block-lemon px-2 py-1 font-mono">
          12 due today
        </span>
      </div>
      <p className="mt-7 font-display text-[22px] font-bold leading-tight sm:text-2xl">
        Which organelle releases energy from glucose?
      </p>
      <p className="mt-4 text-[13px] font-semibold text-black/60">Tap to reveal the answer</p>
      <div className="mt-8 grid grid-cols-3 gap-2 text-center text-[12px] font-bold">
        <span className="rounded-lg border-2 border-black bg-block-pink px-2 py-2.5">Again</span>
        <span className="rounded-lg border-2 border-black bg-block-mint px-2 py-2.5">Good</span>
        <span className="rounded-lg border-2 border-black bg-block-sky px-2 py-2.5">Easy</span>
      </div>
    </ArtifactShell>
  );
}

function PrintFlashcardsArtifact() {
  return (
    <ArtifactShell>
      <div className="flex items-center justify-between text-[11px] font-bold">
        <span>A4 sheet · 4 × A6 landscape</span>
        <span className="font-mono">duplex</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-0 rounded-lg border-2 border-dashed border-black/70 p-1.5">
        {["Front", "Front", "Front", "Front"].map((label, index) => (
          <div
            key={index}
            className={cn(
              "min-h-[72px] border border-dashed border-black/50 p-2.5",
              index % 2 === 0 ? "bg-block-lemon" : "bg-block-sky",
            )}
          >
            <p className="text-[11px] font-bold">{label}</p>
            <div className="mt-2 h-1.5 w-4/5 rounded-full bg-black/25" />
            <div className="mt-1.5 h-1.5 w-3/5 rounded-full bg-black/20" />
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-[11px] font-bold">
        <span className="rounded-lg border-2 border-black bg-white px-3 py-2">Fronts</span>
        <span className="rounded-lg border-2 border-black bg-block-mint px-3 py-2">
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
          <p className="text-[11px] font-bold">Filipino 10 · Cheat sheet</p>
          <p className="mt-1 font-display text-xl font-bold leading-tight">Mga tayutay</p>
        </div>
        <span className="rounded-md border-2 border-black bg-block-mint px-2 py-1 font-mono text-[11px] font-bold">
          35 themes
        </span>
      </div>
      <div className="mt-5 space-y-2.5" aria-hidden="true">
        <div className="h-2 w-full rounded-full bg-black/20" />
        <div className="h-2 w-11/12 rounded-full bg-black/15" />
        <div className="h-2 w-4/5 rounded-full bg-black/20" />
        <div className="h-2 w-full rounded-full bg-black/15" />
        <div className="h-2 w-3/5 rounded-full bg-black/20" />
      </div>
      <div className="mt-6 flex items-center gap-2" aria-hidden="true">
        {[
          "bg-block-coral",
          "bg-block-lemon",
          "bg-block-mint",
          "bg-block-sky",
          "bg-block-pink",
          "bg-block-grape",
        ].map((tone) => (
          <span key={tone} className={cn("size-7 rounded-md border-2 border-black", tone)} />
        ))}
        <span className="ml-1 text-[11px] font-bold">Pick a paper style</span>
      </div>
    </ArtifactShell>
  );
}

function CoursesArtifact() {
  const lessons = [
    { title: "Cells and organelles", state: "Done", width: "w-full", tone: "bg-block-mint" },
    { title: "Cell division", state: "In progress", width: "w-2/3", tone: "bg-block-lemon" },
    { title: "Checkpoint quiz", state: "Next", width: "w-1/5", tone: "bg-block-sky" },
  ];
  return (
    <ArtifactShell>
      <p className="text-[11px] font-bold">Science 10 · Module 2</p>
      <p className="mt-1 font-display text-xl font-bold">The cell</p>
      <div className="mt-5 space-y-3">
        {lessons.map((lesson) => (
          <div key={lesson.title} className="rounded-lg border-2 border-black p-3">
            <div className="flex items-center justify-between gap-3 text-[12px] font-bold">
              <span>{lesson.title}</span>
              <span className="shrink-0 text-black/60">{lesson.state}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full border border-black bg-white">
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
      <p className="text-[11px] font-bold">Grade 10 reviewers</p>
      <div className="mt-4 space-y-3 text-[13px] font-semibold leading-5">
        <p className="max-w-[85%] rounded-xl rounded-bl-sm border-2 border-black bg-block-sky px-3 py-2">
          Science reviewer is up. Cell division pointers included.
        </p>
        <p className="ml-auto max-w-[78%] rounded-xl rounded-br-sm border-2 border-black bg-block-lemon px-3 py-2">
          Duel after class? Loser prints the flashcards.
        </p>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 text-[12px] font-bold">
        <span className="flex items-center gap-2 rounded-lg border-2 border-black bg-block-pink px-3 py-2.5">
          <Layers className="size-4 shrink-0" /> Async duel
        </span>
        <span className="flex items-center gap-2 rounded-lg border-2 border-black bg-block-mint px-3 py-2.5">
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
        <p className="text-[11px] font-bold">Prompt Forge · Science 10</p>
        <span className="flex items-center gap-1.5 rounded-md border-2 border-black bg-block-grape px-2 py-1 text-[11px] font-bold">
          <Copy className="size-3.5" /> Copy prompt
        </span>
      </div>
      <div className="mt-4 rounded-lg border-2 border-black bg-black p-3.5 font-mono text-[11px] leading-5 text-white">
        <p>Make a reviewer from these pointers.</p>
        <p>Return Knowly JSON only.</p>
        <p>Every answer needs an explanation.</p>
      </div>
      <ol className="mt-5 grid grid-cols-3 gap-2 text-center text-[11px] font-bold">
        {["Forge", "Paste", "Check"].map((step, index) => (
          <li key={step} className="rounded-lg border-2 border-black bg-white px-2 py-2.5">
            <span className="mr-1 font-mono">{index + 1}</span> {step}
          </li>
        ))}
      </ol>
      <p className="mt-4 flex items-center gap-2 text-[12px] font-bold">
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
  if (offset === 0) return "translate(0, 0) rotate(-0.5deg) scale(1)";
  if (offset === 1) return "translate(14px, 12px) rotate(2deg) scale(0.97)";
  if (offset === 2) return "translate(26px, 24px) rotate(4deg) scale(0.94)";
  if (offset === -1) return "translate(-14px, 12px) rotate(-2deg) scale(0.97)";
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
      className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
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
                "absolute left-0 top-0 w-[calc(100%-28px)] rounded-2xl border-[3px] border-black p-4 text-black shadow-[6px_6px_0_0_var(--shadow-ink)] transition-[transform,opacity] duration-(--motion-emphasized) ease-out sm:p-5",
                card.tone,
                isActive ? "pointer-events-auto" : "pointer-events-none",
                isVisible ? "opacity-100" : "opacity-0",
              )}
              style={{
                transform: stackTransform(offset),
                zIndex: 30 - Math.abs(offset) * 10,
              }}
            >
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border-2 border-black bg-white">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="font-display text-xl font-bold leading-tight tracking-tight sm:text-2xl">
                  {card.title}
                </h3>
              </div>
              <div className="mt-4">
                <Artifact />
              </div>
              <p className="mt-4 text-sm font-semibold leading-6">{card.copy}</p>
            </article>
          );
        })}
      </div>

      <div className="mx-auto mt-2 flex w-full max-w-[520px] items-center gap-3">
        <button
          type="button"
          onClick={() => move(-1)}
          aria-label="Show previous feature"
          className="press grid size-11 shrink-0 place-items-center rounded-xl border-[3px] border-border bg-surface text-foreground shadow-[3px_3px_0_0_var(--shadow-ink)] transition-colors hover:bg-block-lemon hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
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
                  "h-2.5 w-full rounded-full border-2 border-border transition-colors",
                  index === activeIndex ? "bg-primary" : "bg-surface group-hover:bg-block-lemon",
                )}
              />
            </button>
          ))}
        </div>

        <span className="shrink-0 font-mono text-xs font-bold tabular-nums" aria-hidden="true">
          {activeIndex + 1} / {LOGIN_FEATURE_CARDS.length}
        </span>

        <button
          type="button"
          onClick={() => move(1)}
          aria-label="Show next feature"
          className="press grid size-11 shrink-0 place-items-center rounded-xl border-[3px] border-border bg-surface text-foreground shadow-[3px_3px_0_0_var(--shadow-ink)] transition-colors hover:bg-block-lemon hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <ArrowRight className="size-5" aria-hidden="true" />
        </button>
      </div>

      <p className="sr-only" aria-live="polite">
        Card {activeIndex + 1} of {LOGIN_FEATURE_CARDS.length}: {activeCard.title}.{" "}
        {activeCard.copy}
      </p>

      <p className="mx-auto mt-3 w-full max-w-[520px] text-center text-xs font-bold leading-5 text-muted-foreground">
        Free forever · Works offline · Your library stays yours
      </p>
    </div>
  );
}
