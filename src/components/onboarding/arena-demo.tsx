import { useMemo, useState } from "react";
import {
  Check,
  Flame,
  Heart,
  RotateCcw,
  Swords,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { shuffleArray } from "@/lib/answers";
import {
  answerArena,
  ARENA_BOSS_MAX_HP,
  ARENA_START_LIVES,
  createArenaState,
  DEMO_ARENA_QUESTIONS,
  resetArena,
} from "@/lib/onboarding-demos";

/**
 * ArenaDemo — a Deck Arena mini-game. Three lives, a combo multiplier that
 * climbs ×1 → ×1.5 → ×2 on consecutive correct answers, and XP per hit.
 * Each correct answer also knocks a notch off the Forgetting Curve boss HP
 * bar. A wrong answer loses a life and resets the combo. Beat the boss
 * (5 correct) or run out of lives, then reset and play again.
 *
 * The boss bar width animates via `transition` only; Potato Mode makes
 * it jump instantly instead.
 */
export function ArenaDemo() {
  const [state, setState] = useState(createArenaState);
  const question =
    DEMO_ARENA_QUESTIONS[state.questionIndex % DEMO_ARENA_QUESTIONS.length];
  // The demo fixtures grade by option INDEX, so a fixed stored order makes
  // the correct slot predictable every run. Shuffle the option indices once
  // per question and translate the tap back to the stored index before the
  // reducer grades it, so the demo plays like the real arena.
  const optionOrder = useMemo(
    () => shuffleArray(question.options.map((_, index) => index)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.questionIndex],
  );
  const bossPct = (state.bossHp / ARENA_BOSS_MAX_HP) * 100;

  if (state.phase !== "playing") {
    const won = state.phase === "won";
    return (
      <div className="rounded-2xl border border-border bg-surface p-4 text-center">
        {won ? (
          <Trophy className="mx-auto mb-2 size-8 text-primary" aria-hidden />
        ) : (
          <Swords className="mx-auto mb-2 size-8 text-destructive" aria-hidden />
        )}
        <p className="font-display text-lg font-bold text-foreground">
          {won ? "Boss beaten!" : "Out of lives!"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {won
            ? "The Forgetting Curve goes down. Your French Basics deck remembers what you beat."
            : "The Forgetting Curve wins this round — but the deck is still here."}
        </p>
        <div className="mx-auto mt-3 grid max-w-xs grid-cols-2 gap-2 text-center">
          <div className="rounded-xl border border-border bg-surface-2 px-2 py-2">
            <p className="text-lg font-bold text-foreground">{state.xp} XP</p>
            <p className="text-xs text-muted-foreground">Banked</p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 px-2 py-2">
            <p className="text-lg font-bold text-foreground">×{state.bestCombo}</p>
            <p className="text-xs text-muted-foreground">Best combo</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setState(resetArena())}
          className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl border-2 border-border bg-primary px-4 py-2 text-sm font-bold text-primary-foreground transition-paper hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw className="size-4" aria-hidden />
          Play again
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1" aria-label={`${state.lives} lives left`}>
          {Array.from({ length: ARENA_START_LIVES }).map((_, i) => (
            <Heart
              key={i}
              className={cn(
                "size-4 transition-colors",
                i < state.lives
                  ? "fill-destructive text-destructive"
                  : "fill-muted text-muted",
              )}
              aria-hidden
            />
          ))}
        </span>
        <span className="flex items-center gap-1 rounded-full bg-block-coral px-2 py-0.5 text-xs font-bold text-ink">
          <Flame className="size-3" aria-hidden />
          Combo ×{state.combo}
        </span>
        <span className="ml-auto flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">
          <Zap className="size-3 text-primary" aria-hidden />
          {state.xp} XP
        </span>
      </div>

      {/* Forgetting Curve boss HP */}
      <div className="mb-3">
        <div className="mb-1 flex items-center justify-between text-xs font-bold">
          <span className="flex items-center gap-1 text-foreground">
            <Swords className="size-3.5 text-primary" aria-hidden />
            Boss: The Forgetting Curve
          </span>
          <span className="text-muted-foreground">
            {state.bossHp} / {ARENA_BOSS_MAX_HP} HP
          </span>
        </div>
        <div
          className="h-3 w-full overflow-hidden rounded-full border border-border bg-muted"
          role="progressbar"
          aria-valuenow={state.bossHp}
          aria-valuemin={0}
          aria-valuemax={ARENA_BOSS_MAX_HP}
          aria-label="Forgetting Curve boss health"
        >
          <div
            className="h-full w-full origin-left rounded-full transition-transform duration-(--motion-entrance) ease-(--ease-out-paper) bg-destructive"
            style={{ transform: `scaleX(${bossPct / 100})` }}
          />
        </div>
      </div>

      <p className="font-display text-base font-bold text-foreground">
        {question.question}
      </p>

      <div className="mt-3 grid gap-2">
        {optionOrder.map((storedIndex) => (
          <button
            key={question.options[storedIndex]}
            type="button"
            onClick={() => setState((s) => answerArena(s, question, storedIndex))}
            className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-border bg-surface-2 px-3 py-2.5 text-left text-sm font-semibold text-foreground transition-colors hover:border-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {question.options[storedIndex]}
          </button>
        ))}
      </div>

      {state.lastResult && (
        <p
          className={cn(
            "mt-3 rounded-xl px-3 py-2 text-sm font-semibold motion-safe:anim-fade-in",
            state.lastResult === "correct"
              ? "bg-success text-success-foreground"
              : "bg-destructive text-destructive-foreground",
          )}
        >
          {state.lastResult === "correct" ? (
            <>
              <Check className="mr-1 inline size-4" aria-hidden />
              Hit! +{Math.round(10 * state.combo)} XP at ×{state.combo} — the
              boss loses a notch.
            </>
          ) : (
            <>
              <X className="mr-1 inline size-4" aria-hidden />
              Miss — a life down, combo back to ×1.
            </>
          )}
        </p>
      )}
    </div>
  );
}
