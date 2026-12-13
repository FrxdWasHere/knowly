import { useEffect, useRef } from "react";
import {
  BookOpen,
  ClipboardList,
  Flame,
  Layers,
  NotebookPen,
  RotateCw,
  ScrollText,
  Target,
} from "lucide-react";

/**
 * Landing orbit hero, adapted from the orbit-cards hero Fred supplied.
 *
 * What changed in adaptation (see the 13 Dec 2026 redesign plan): no person
 * photo, no CDN or data-URI images, no inlined fonts, no fake social proof.
 * The ring carries study artifacts with plausible Grade 10 content around a
 * calm reviewer-sheet centre, in the Paper & Ink language — flat block
 * colours, 2px ink borders, hard offset shadows. The panels are brand
 * bands, so they stay bright in dark mode like the DashboardPreview mock.
 *
 * Motion: one rAF rotating a single ring transform (8 panels, backfaces
 * hidden), paused offscreen or when the tab is hidden. Reduced motion —
 * OS preference, the in-app reduce-motion setting, or Potato Mode — leaves
 * a static composed ring. No blur, no oklch/color-mix added (Chromium 109
 * floor), fluid sizing instead of the source's fixed-stage scale-down.
 */

const PANELS = [
  {
    icon: RotateCw,
    kicker: "Science · Flashcard",
    title: "Which organelle makes most of the cell's ATP?",
    lines: ["Answer on the back."],
    footer: "12 due today",
    tone: "bg-block-lemon",
  },
  {
    icon: Layers,
    kicker: "AP 10 · Deck",
    title: "Kasaysayan ng Pilipinas",
    lines: ["42 cards · 28 mastered"],
    footer: "Keep going",
    tone: "bg-block-mint",
  },
  {
    icon: ScrollText,
    kicker: "Filipino · Cheat sheet",
    title: "Mga tayutay",
    lines: ["Pagtutulad, pagwawangis,", "pagmamalabis, personipikasyon"],
    footer: "One page, print-ready",
    tone: "bg-block-sky",
  },
  {
    icon: Target,
    kicker: "Math · Quiz",
    title: "Factor x² − 5x + 6",
    lines: ["(x − 2)(x − 3)", "(x + 2)(x + 3)"],
    footer: "Question 4 of 10",
    tone: "bg-block-pink",
  },
  {
    icon: BookOpen,
    kicker: "English · Reviewer",
    title: "Subject–verb agreement",
    lines: ["The list of names is", "on the table."],
    footer: "2nd term pointers",
    tone: "bg-block-lemon",
  },
  {
    icon: Flame,
    kicker: "Daily review",
    title: "4-day streak",
    lines: ["120 XP this week"],
    footer: "A little still counts",
    tone: "bg-block-coral",
  },
  {
    icon: Layers,
    kicker: "MAPEH · Deck",
    title: "Music terms",
    lines: ["18 cards · tempo and dynamics"],
    footer: "6 left to master",
    tone: "bg-block-mint",
  },
  {
    icon: NotebookPen,
    kicker: "ValEd · Notebook",
    title: "Values in action",
    lines: ["Respect, responsibility,", "and care for others."],
    footer: "Edited yesterday",
    tone: "bg-block-sky",
  },
] as const;

const STATIC_ANGLE = -16;
const TURN_MS = 46_000;

export function LandingOrbitHero() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    const ring = ringRef.current;
    if (!scene || !ring) return;

    const speed =
      Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--speed"),
      ) || 1;
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let angle = STATIC_ANGLE;
    let last = performance.now();
    let frame = 0;

    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        last = performance.now();
      },
      { threshold: 0.05 },
    );
    observer.observe(scene);

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = now - last;
      last = now;
      const root = document.documentElement;
      const reduced =
        reducedQuery.matches ||
        root.classList.contains("reduce-motion") ||
        root.classList.contains("potato-mode");
      if (reduced || !visible || document.hidden) return;
      angle = (angle + (dt * 360 * speed) / TURN_MS) % 360;
      ring.style.transform = `rotateY(${angle}deg)`;
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={sceneRef}
      role="img"
      aria-label="Study cards orbiting a reviewer sheet: flashcards, decks, a cheat sheet, a quiz question, and a daily review streak."
      className="landing-orbit relative mx-auto h-[340px] w-full max-w-4xl select-none sm:h-[430px]"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{ perspective: "1200px" }}
      >
        <div
          className="absolute inset-0"
          style={{ transform: "rotateX(-9deg)", transformStyle: "preserve-3d" }}
        >
          {/* Calm centre: an open reviewer sheet the cards orbit. */}
          <div
            className="absolute left-1/2 top-1/2 w-[148px] -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 border-black bg-white p-3 text-black shadow-[5px_5px_0_0_var(--shadow-ink)] sm:w-[196px] sm:p-4"
            style={{ transform: "translate(-50%, -50%) translateZ(0px)" }}
          >
            <p className="flex items-center gap-1.5 text-[11px] font-bold">
              <ClipboardList className="size-3.5" />
              Science 10 reviewer
            </p>
            <p className="mt-2 font-display text-sm font-bold leading-snug sm:text-base">
              Cells and cell
              <br />
              <span className="bg-block-coral px-1">division</span>
            </p>
            <div className="mt-3 space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-black/15" />
              <div className="h-1.5 w-5/6 rounded-full bg-black/15" />
              <div className="h-1.5 w-4/6 rounded-full bg-black/15" />
              <div className="h-1.5 w-3/6 rounded-full bg-black/15" />
            </div>
            <p className="mt-3 font-mono text-[11px] font-bold">2nd term · pointers</p>
          </div>

          <div
            ref={ringRef}
            className="absolute inset-0"
            style={{
              transform: `rotateY(${STATIC_ANGLE}deg)`,
              transformStyle: "preserve-3d",
            }}
          >
            {PANELS.map((panel, index) => (
              <article
                key={panel.kicker + panel.title}
                className={`absolute left-1/2 top-1/2 flex h-[168px] w-[132px] flex-col rounded-lg border-2 border-black p-3 text-black shadow-[4px_4px_0_0_var(--shadow-ink)] sm:h-[200px] sm:w-[172px] sm:p-3.5 ${panel.tone}`}
                style={{
                  transform: `translate(-50%, -50%) rotateY(${(360 / PANELS.length) * index}deg) translateZ(var(--orbit-r))`,
                  backfaceVisibility: "hidden",
                }}
              >
                <p className="flex items-center gap-1.5 text-[11px] font-bold">
                  <panel.icon className="size-3.5 shrink-0" />
                  <span className="truncate">{panel.kicker}</span>
                </p>
                <h3 className="mt-2 font-display text-[13px] font-bold leading-snug sm:text-sm">
                  {panel.title}
                </h3>
                <div className="mt-1.5 space-y-0.5 text-[11px] leading-4 text-black/75">
                  {panel.lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
                <p className="mt-auto font-mono text-[11px] font-bold">{panel.footer}</p>
              </article>
            ))}
          </div>
        </div>
      </div>

      {/* Corner truths, replacing the source hero's fake social proof. */}
      <p className="absolute bottom-1 left-1 rounded-md border-2 border-black bg-white px-2.5 py-1.5 font-mono text-[11px] font-bold text-black shadow-[3px_3px_0_0_var(--shadow-ink)] sm:left-4 dark:border-border dark:bg-surface dark:text-foreground">
        Free forever
      </p>
      <p className="absolute bottom-1 right-1 rounded-md border-2 border-black bg-white px-2.5 py-1.5 font-mono text-[11px] font-bold text-black shadow-[3px_3px_0_0_var(--shadow-ink)] sm:right-4 dark:border-border dark:bg-surface dark:text-foreground">
        Works offline
      </p>

      {/* Slowly turning stamp, a nod to the source's rotating badge. */}
      <div
        aria-hidden="true"
        className="absolute right-2 top-0 hidden size-24 place-items-center sm:grid"
      >
        <svg
          viewBox="0 0 100 100"
          className="anim-spin-slow absolute inset-0 size-full text-black/70 dark:text-foreground/70"
          style={{ animationDuration: "28s" }}
        >
          <defs>
            <path
              id="landing-orbit-stamp"
              d="M 50,50 m -38,0 a 38,38 0 1,1 76,0 a 38,38 0 1,1 -76,0"
            />
          </defs>
          <text className="fill-current font-mono text-[10.5px] font-bold uppercase">
            <textPath href="#landing-orbit-stamp">
              Free forever · No ads · No subscription ·
            </textPath>
          </text>
        </svg>
        <span className="grid size-10 place-items-center rounded-full border-2 border-black bg-block-lemon font-display text-base font-bold text-black">
          K
        </span>
      </div>
    </div>
  );
}
