import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Eye,
  Flame,
  Heart,
  RotateCcw,
  Swords,
  Timer,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  checkAnswer,
  formatDuration,
  questionFeedbackExplanation,
  shuffleArray,
  TYPE_LABELS,
} from "@/lib/answers";
import { displayAnswer, isInteractive } from "@/lib/interactive";
import { shuffleQuestionChoices } from "@/lib/question-display";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { useKnowly } from "@/store/knowly";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import { gradeFromOutcome, isCardActive } from "@/lib/srs";
import { MathText, MathKeypad } from "@/components/math/math-text";
import { useCoarsePointer } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { Question } from "@/lib/types";

const BASE_XP: Record<string, number> = { easy: 8, medium: 12, hard: 18 };
const PENALTY: Record<string, number> = { easy: 6, medium: 8, hard: 10 };
const ROUND_SECONDS = 30;
const START_LIVES = 3;

type Phase = "intro" | "playing" | "over";

interface Floater {
  id: number;
  text: string;
  good: boolean;
}

export function DeckArena({ deckId }: { deckId: string }) {
  const { state, recordSession, reviewQuestion } = useKnowly();
  const navigate = useNavigate();
  const coarsePointer = useCoarsePointer();
  const deck = state.decks.find((d) => d.id === deckId);

  const [phase, setPhase] = useState<Phase>("intro");
  const [queue, setQueue] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [input, setInput] = useState("");
  const answerInput = useRef<HTMLInputElement>(null);
  const [revealed, setRevealed] = useState(false);
  // Flashcards are self-graded, so the answer must be shown before the
  // grade buttons appear (#24): grading "I knew it" without ever seeing
  // the answer is meaningless. Separate from `revealed` so the grade
  // buttons can still call resolve() after the reveal.
  const [flashRevealed, setFlashRevealed] = useState(false);
  const [wasCorrect, setWasCorrect] = useState<boolean | null>(null);
  const [roundXp, setRoundXp] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [lives, setLives] = useState(START_LIVES);
  const [correct, setCorrect] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [mastered, setMastered] = useState<string[]>([]);
  const [concepts, setConcepts] = useState<Record<string, { correct: number; total: number }>>({});
  const [seconds, setSeconds] = useState(ROUND_SECONDS);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const startedAt = useRef(Date.now());
  const questionStart = useRef(Date.now());
  const banked = useRef(false);
  // Synchronous double-fire guard: `revealed` is state, so two resolve()
  // calls in the same tick both passed it and graded/paid twice.
  const resolvedQuestionRef = useRef<string | null>(null);
  const floatId = useRef(0);

  const question = queue[index];
  const feedbackExplanation = question
    ? questionFeedbackExplanation(question, input, Boolean(wasCorrect))
    : undefined;
  // One shuffled display copy per question: multiple-choice renders from
  // its options, and multiple-select gets the same order via
  // InteractiveQuestion below. Keyed on the question object, which only
  // changes when the queue advances (the per-second timer re-renders do
  // not reshuffle). Non-MC/MS types come back as the same reference, so
  // ordering/matching/word-bank keep their own internal shuffles.
  const displayQuestion = useMemo(
    () => (question ? shuffleQuestionChoices(question) : question),
    [question],
  );
  const shuffledOptions = displayQuestion?.options ?? [];

  const pushFloater = (text: string, good: boolean) => {
    const id = ++floatId.current;
    setFloaters((f) => [...f, { id, text, good }]);
    window.setTimeout(() => setFloaters((f) => f.filter((x) => x.id !== id)), 1100);
  };

  const start = () => {
    if (!deck) return;
    // Paused cards never enter the arena, and neither do self-marked
    // rubric types: Arena is binary XP/lives/SRS, and an essay routed
    // through checkAnswer is a guaranteed penalty + lapse. An
    // all-paused (or all-rubric) deck stays on the intro screen
    // instead of starting a round with an empty queue.
    const active = deck.questions.filter(
      (q) => isCardActive(deck, q.id) && !isSelfMarkedQuestionType(q.type),
    );
    if (!active.length) return;
    setQueue(shuffleArray(active));
    setPhase("playing");
    setIndex(0);
    setInput("");
    setRevealed(false);
    setFlashRevealed(false);
    setWasCorrect(null);
    setRoundXp(0);
    setCombo(0);
    setBestCombo(0);
    setLives(START_LIVES);
    setCorrect(0);
    setAnswered(0);
    setMastered([]);
    setConcepts({});
    setSeconds(ROUND_SECONDS);
    banked.current = false;
    resolvedQuestionRef.current = null;
    startedAt.current = Date.now();
    questionStart.current = Date.now();
  };

  const resolve = useCallback(
    (isCorrect: boolean, timedOut = false) => {
      if (!question || revealed || resolvedQuestionRef.current === question.id) return;
      resolvedQuestionRef.current = question.id;
      const multiplier = 1 + Math.min(combo, 5) * 0.25;
      const delta = isCorrect
        ? Math.round((BASE_XP[question.difficulty] ?? 10) * multiplier)
        : -(PENALTY[question.difficulty] ?? 8);

      // Grade the answer into SRS, as the quiz engine does, so a card
      // answered correctly in Arena stops being due — and a miss lapses
      // it. The `revealed` guard above means each card is graded once.
      const grade = gradeFromOutcome(
        isCorrect ? "correct" : "incorrect",
        Date.now() - questionStart.current,
      );
      if (grade) reviewQuestion(deckId, question.id, grade);

      setRoundXp((x) => x + delta);
      pushFloater(`${delta > 0 ? "+" : ""}${delta} XP`, isCorrect);
      setRevealed(true);
      setWasCorrect(isCorrect);
      setAnswered((a) => a + 1);

      if (isCorrect) {
        setCorrect((c) => c + 1);
        setCombo((c) => {
          const next = c + 1;
          setBestCombo((b) => Math.max(b, next));
          return next;
        });
        setMastered((m) => [...m, question.id]);
      } else {
        setCombo(0);
        setLives((l) => l - 1);
        if (timedOut) pushFloater("Time", false);
      }

      const key = question.concept ?? "General";
      setConcepts((c) => ({
        ...c,
        [key]: {
          correct: (c[key]?.correct ?? 0) + (isCorrect ? 1 : 0),
          total: (c[key]?.total ?? 0) + 1,
        },
      }));
    },
    [combo, deckId, question, revealed, reviewQuestion],
  );

  const next = () => {
    if (lives <= 0 || index + 1 >= queue.length) {
      setPhase("over");
      return;
    }
    setIndex((i) => i + 1);
    resolvedQuestionRef.current = null;
    setInput("");
    setRevealed(false);
    setFlashRevealed(false);
    setWasCorrect(null);
    setSeconds(ROUND_SECONDS);
    questionStart.current = Date.now();
  };

  // Countdown per round.
  useEffect(() => {
    if (phase !== "playing" || revealed) return;
    const t = window.setInterval(() => {
      setSeconds((s) => {
        if (s <= 1) {
          window.clearInterval(t);
          resolve(false, true);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [phase, revealed, resolve]);

  // Bank the surviving XP into the profile once the round ends.
  useEffect(() => {
    if (phase !== "over" || banked.current || !deck) return;
    banked.current = true;
    recordSession({
      mode: "quiz",
      deckIds: [deck.id],
      deckTitles: [deck.title],
      answered,
      correct,
      skipped: 0,
      durationMs: Date.now() - startedAt.current,
      xpEarned: Math.max(0, roundXp),
      bestCombo,
      masteredIds: { [deck.id]: mastered },
      conceptStats: concepts,
    });
  }, [phase, deck, recordSession, answered, correct, roundXp, bestCombo, mastered, concepts]);

  if (!deck) {
    return (
      <div className="empty-state anim-pop mx-auto max-w-xl p-12!">
        <p className="font-medium">Deck not found</p>
        <Button className="mt-4" asChild>
          <Link to="/decks">Back to library</Link>
        </Button>
      </div>
    );
  }

  if (phase === "intro") {
    return (
      <div className="panel anim-fade-up mx-auto max-w-2xl overflow-hidden p-0">
        <div className="dot-grid-soft relative grid place-items-center bg-primary/5 px-8 py-14 text-center">
          <span className="icon-tile size-16 rounded-full! bg-primary/10 text-primary">
            <Swords className="size-8" />
          </span>
          <p className="eyebrow mt-6">Deck arena</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">
            {deck.title}
          </h1>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            A fast XP duel against your own deck. Answer correctly to bank XP and build a combo
            multiplier — miss and you lose XP and a life.
          </p>
        </div>
        <div className="stagger grid gap-3 p-6 sm:grid-cols-3 sm:p-8">
          <Stat icon={Zap} label="Correct" value="+8 to +18 XP" />
          <Stat icon={X} label="Wrong" value="−6 to −10 XP" />
          <Stat icon={Flame} label="Combo" value="up to ×2.25" />
          <Stat icon={Heart} label="Lives" value={`${START_LIVES}`} />
          <Stat icon={Timer} label="Per question" value={`${ROUND_SECONDS}s`} />
          <Stat
            icon={Trophy}
            label="Questions"
            value={`${deck.questions.filter((q) => isCardActive(deck, q.id) && !isSelfMarkedQuestionType(q.type)).length}`}
          />
        </div>
        <div className="flex flex-wrap gap-2 border-t border-border p-6 sm:px-8">
          <Button
            size="lg"
            className="press"
            onClick={start}
            disabled={
              !deck.questions.some(
                (q) => isCardActive(deck, q.id) && !isSelfMarkedQuestionType(q.type),
              )
            }
          >
            <Swords /> Enter the arena
          </Button>
          <Button size="lg" variant="ghost" asChild>
            <Link to="/decks/$deckId" params={{ deckId: deck.id }}>
              Back to deck
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  if (phase === "over") {
    const accuracy = answered ? Math.round((correct / answered) * 100) : 0;
    const survived = Math.max(0, roundXp);
    return (
      <div className="panel anim-pop mx-auto max-w-2xl p-8 text-center sm:p-10">
        <span className="icon-tile mx-auto size-14 rounded-full! bg-primary/10 text-primary">
          <Trophy className="size-7" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight">
          {lives > 0 ? "Round complete" : "Out of lives"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {survived.toLocaleString()} XP banked into your profile.
        </p>
        <div className="stagger mt-8 grid gap-3 sm:grid-cols-4">
          <Stat icon={Zap} label="XP banked" value={`${survived}`} />
          <Stat icon={Check} label="Accuracy" value={`${accuracy}%`} />
          <Stat icon={Flame} label="Best combo" value={`${bestCombo}`} />
          <Stat
            icon={Timer}
            label="Duration"
            value={formatDuration(Date.now() - startedAt.current)}
          />
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Button className="press" onClick={start}>
            <RotateCcw /> Play again
          </Button>
          <Button
            variant="outline"
            className="press"
            onClick={() => navigate({ to: "/decks/$deckId", params: { deckId: deck.id } })}
          >
            Back to deck
          </Button>
        </div>
      </div>
    );
  }

  const progress = ((index + (revealed ? 1 : 0)) / queue.length) * 100;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="panel anim-fade-in flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          {Array.from({ length: START_LIVES }).map((_, i) => (
            <Heart
              key={i}
              className={cn(
                "size-5 transition-paper duration-(--motion-emphasized)",
                i < lives ? "fill-destructive text-destructive" : "scale-90 text-muted-foreground",
              )}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="secondary" className="gap-1 tabular-nums">
            <Zap className="size-3 text-primary" /> {roundXp} XP
          </Badge>
          <Badge variant="secondary" className={cn("gap-1", combo >= 2 && "anim-pop text-primary")}>
            <Flame className="size-3" /> ×{(1 + Math.min(combo, 5) * 0.25).toFixed(2)}
          </Badge>
          <Badge
            variant="secondary"
            className={cn("gap-1", seconds <= 5 && !revealed && "anim-shake text-destructive")}
          >
            <Timer className="size-3" /> {seconds}s
          </Badge>
          <Badge variant="secondary">
            {index + 1}/{queue.length}
          </Badge>
        </div>
      </div>

      <div
        className="mx-1 mt-4 h-1.5 overflow-hidden rounded-full bg-surface-hover"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={queue.length}
        aria-valuenow={index + (revealed ? 1 : 0)}
        aria-label="Arena progress"
      >
        <div
          className="h-full w-full origin-left rounded-full transition-transform duration-(--motion-entrance) ease-(--ease-out-paper) bg-primary"
          style={{ transform: `scaleX(${progress / 100})` }}
        />
      </div>

      <div
        key={question.id}
        className={cn(
          "panel anim-fade-up relative mt-5 overflow-hidden p-6 sm:p-10",
          revealed && wasCorrect === true && "border-success/60",
          revealed && wasCorrect === false && "anim-shake border-destructive/60",
          !revealed && "anim-slide-left",
        )}
      >
        <div className="pointer-events-none absolute right-6 top-6 flex flex-col items-end gap-1">
          {floaters.map((f) => (
            <span
              key={f.id}
              className={cn(
                "anim-rise text-sm font-bold",
                f.good ? "text-success" : "text-destructive",
              )}
            >
              {f.text}
            </span>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{TYPE_LABELS[question.type]}</Badge>
          <Badge variant="outline">{question.difficulty}</Badge>
          {question.concept && (
            <Badge variant="outline">
              <MathText text={question.concept} />
            </Badge>
          )}
        </div>

        <h2 className="mt-5 break-words font-display text-2xl font-semibold leading-snug tracking-tight sm:text-[1.75rem]">
          <MathText text={question.question} />
        </h2>

        {question.type === "multiple-choice" || question.type === "true-false" ? (
          <div className="stagger mt-7 grid gap-2.5">
            {(question.type === "true-false" ? ["True", "False"] : shuffledOptions).map(
              (opt, optionIndex) => {
                const isAnswer = opt.trim().toLowerCase() === question.answer.trim().toLowerCase();
                const chosen = input === opt;
                return (
                  <button
                    key={`${opt}-${optionIndex}`}
                    disabled={revealed}
                    onClick={() => {
                      setInput(opt);
                      resolve(checkAnswer(question, opt));
                    }}
                    className={cn(
                      "press min-h-[52px] break-words rounded-2xl border border-border bg-surface-2/40 px-4 py-3.5 text-left text-sm leading-6 transition-paper duration-(--motion-standard) hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      revealed &&
                        isAnswer &&
                        "border-success/60 bg-success/10 font-medium text-success",
                      revealed &&
                        chosen &&
                        !isAnswer &&
                        "border-destructive/60 bg-destructive/10 font-medium text-destructive",
                    )}
                  >
                    <MathText text={opt} />
                  </button>
                );
              },
            )}
          </div>
        ) : question.type === "flashcard" ? (
          <div className="mt-6">
            {flashRevealed ? (
              <>
                <p className="panel-quiet anim-fade-up p-5 text-sm leading-6">
                  <MathText text={question.answer} />
                </p>
                {!revealed && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button className="press min-h-[44px]" onClick={() => resolve(true)}>
                      <Check /> I knew it
                    </Button>
                    <Button
                      variant="outline"
                      className="press min-h-[44px]"
                      onClick={() => resolve(false)}
                    >
                      <X /> I missed it
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <Button className="press min-h-[44px]" onClick={() => setFlashRevealed(true)}>
                <Eye /> Reveal answer
              </Button>
            )}
          </div>
        ) : isInteractive(question.type) ? (
          <div className="space-y-3">
            <InteractiveQuestion
              question={displayQuestion ?? question}
              value={input}
              onChange={setInput}
              disabled={revealed}
              revealed={revealed}
            />
            <Button
              className="press"
              disabled={revealed || !isInteractiveComplete(question, input)}
              onClick={() => resolve(checkAnswer(question, input))}
            >
              Lock in
            </Button>
          </div>
        ) : (
          <form
            className="mt-6 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!revealed && input.trim()) resolve(checkAnswer(question, input));
            }}
          >
            <Input
              aria-label="Your answer"
              ref={answerInput}
              autoFocus={!coarsePointer}
              enterKeyHint="go"
              value={input}
              disabled={revealed}
              placeholder="Type your answer…"
              onChange={(e) => setInput(e.target.value)}
              className="min-w-0 flex-1 basis-48"
            />
            <Button
              type="submit"
              className="press min-h-[44px]"
              disabled={revealed || !input.trim()}
            >
              Lock in
            </Button>
            {(deck?.isSTEM || deck?.needsEquations) && !revealed && (
              <MathKeypad className="w-full" target={answerInput} onValue={setInput} />
            )}
          </form>
        )}

        {revealed && (
          <div className="anim-fade-up mt-6 border-t border-border pt-5">
            <p
              className={cn(
                "text-sm font-semibold",
                wasCorrect ? "text-success" : "text-destructive",
              )}
            >
              {wasCorrect ? "Correct" : `Answer: ${displayAnswer(question)}`}
            </p>
            {feedbackExplanation && (
              <p className="mt-2 text-sm text-muted-foreground">
                <MathText text={feedbackExplanation} />
              </p>
            )}
            <Button className="press anim-pop mt-5" onClick={next}>
              {lives <= 0 || index + 1 >= queue.length ? "See results" : "Next"} <ArrowRight />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
}) {
  return (
    <div className="panel-quiet hover-lift p-5 text-center">
      <span className="icon-tile mx-auto size-9 bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <p className="mt-3 font-display text-base font-bold tabular-nums tracking-tight">{value}</p>
      <p className="kpi-label mt-1">{label}</p>
    </div>
  );
}
