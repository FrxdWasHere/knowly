import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2, Swords } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useKnowly } from "@/store/knowly";
import { isSocialConfigured, getCurrentUserId } from "@/lib/social/social-client";
import { getDuel, submitDuelResult } from "@/lib/social/duels";
import { logActivityEvent } from "@/lib/social/activity";
import { DUEL_WIN_BONUS_XP, isDuelExpired } from "@/lib/social/duel-scoring";
import type { Duel } from "@/lib/social/types";
import type { Deck, Question } from "@/lib/types";
import { ensureDuelDeck } from "@/lib/duel-snapshot";
import { hasPlayedDuel, isMyTurnToPlay, selectDuelQuestions } from "@/lib/social-helpers";
import { maybeAwardDuelWinBonus } from "@/lib/social-sync";
import { QuizEngine, type DuelAttemptResult } from "@/components/quiz/quiz-engine";

export const Route = createFileRoute("/_authenticated/duels/$duelId/play")({
  head: () => ({
    meta: [
      { title: "Play duel — Knowly" },
      { name: "description", content: "Play your duel turn — same questions, same seed." },
      { property: "og:title", content: "Play duel — Knowly" },
    ],
  }),
  component: DuelPlayRoute,
});

// Keyed by duel id so the previous duel never renders under the next.
function DuelPlayRoute() {
  const { duelId } = Route.useParams();
  return (
    <AppPage>
      <DuelPlayPage key={duelId} />
    </AppPage>
  );
}

type LoadState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "signed-out" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      myId: string;
      duel: Duel;
      deck: Deck;
      questions: Question[];
    };

function DuelPlayPage() {
  const { duelId } = Route.useParams();
  const navigate = useNavigate();
  const { state, addDeck, recordSession } = useKnowly();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!isSocialConfigured()) {
        setLoad({ status: "unavailable" });
        return;
      }
      const myId = await getCurrentUserId();
      if (!myId) {
        setLoad({ status: "signed-out" });
        return;
      }
      const fetched = await getDuel(duelId);
      if (!fetched.ok) {
        if (!cancelled) setLoad({ status: "error", message: fetched.message });
        return;
      }
      const duel = fetched.data;
      // Item 63: never let a player start a duel that has already
      // expired — the submit path rejects it, so starting would waste
      // a full attempt on a dead duel. Point at a rematch instead.
      if (isDuelExpired(duel.expires_at)) {
        if (!cancelled) {
          setLoad({
            status: "error",
            message: "This duel expired — start a rematch instead.",
          });
        }
        return;
      }
      if (!isMyTurnToPlay(duel, myId)) {
        if (!cancelled) {
          setLoad({
            status: "error",
            message: hasPlayedDuel(duel, myId)
              ? "You've already played this duel — your result is in."
              : `This duel is ${duel.status}, so it can't be played right now.`,
          });
        }
        return;
      }
      const resolved = await ensureDuelDeck(duel.deck_snapshot_id, state.decks, addDeck);
      if (!resolved.ok) {
        if (!cancelled) setLoad({ status: "error", message: resolved.error });
        return;
      }
      const questions = selectDuelQuestions(resolved.deck, duel.seed, duel.question_count);
      if (!questions.length) {
        if (!cancelled) {
          setLoad({ status: "error", message: "The duel deck has no questions to play." });
        }
        return;
      }
      if (!cancelled) {
        setLoad({ status: "ready", myId, duel, deck: resolved.deck, questions });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // The deck list is read once at mount: the snapshot copy is added by
    // ensureDuelDeck itself, and re-running on every library change would
    // restart the quiz mid-attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duelId]);

  const onDuelFinish = async (attempt: DuelAttemptResult) => {
    if (load.status !== "ready" || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      const submitted = await submitDuelResult(load.duel.id, {
        score: attempt.score,
        total: attempt.total,
        time_ms: attempt.timeMs,
        hints_used: attempt.hintsUsed,
      });
      if (!submitted.ok) {
        submittedRef.current = false;
        // Item 63: the old advice ("open the duel and play again to
        // resubmit") is impossible once the duel is expired — and
        // wrong for any other failure too, since the result was never
        // recorded. Say what actually happened instead.
        const expired = /expired/i.test(submitted.message);
        toast.error("Could not submit your duel result.", {
          description: expired
            ? `${submitted.message} Your quiz XP is saved — start a rematch from the duel page to play again.`
            : `${submitted.message} Your quiz XP is saved — open the duel and play again to resubmit.`,
        });
        return;
      }
      const finished = submitted.data;
      try {
        await logActivityEvent({
          action_type: "duel_completed",
          deck_title: finished.deck_title,
          duel_id: finished.id,
          score: attempt.score,
          percentage: attempt.percentage,
          xp_earned: attempt.xpEarned,
        });
        if (finished.status === "completed" && finished.winner_id === load.myId) {
          await logActivityEvent({
            action_type: "duel_won",
            deck_title: finished.deck_title,
            duel_id: finished.id,
            score: attempt.score,
            percentage: attempt.percentage,
            // +25 win bonus is local-only: never report it in the feed.
            xp_earned: attempt.xpEarned,
          });
        }
      } catch {
        // Feed logging must never block the result.
      }
      if (finished.status === "completed" && finished.winner_id === load.myId) {
        if (maybeAwardDuelWinBonus({ duel: finished, myId: load.myId, recordSession })) {
          toast.success(`You won the duel! +${DUEL_WIN_BONUS_XP} XP bonus.`);
        } else {
          toast.success("You won the duel");
        }
      } else if (finished.status === "completed" && finished.winner_id === null) {
        toast.success("Dead tie — it's a draw");
      } else if (finished.status === "completed") {
        toast.success("Duel finished — your opponent won this one.");
      } else {
        toast.success("Result submitted — waiting on your opponent.");
      }
      void navigate({ to: "/duels/$duelId", params: { duelId: finished.id } });
    } finally {
      setSubmitting(false);
    }
  };

  if (load.status === "loading") {
    return (
      <div>
        <PageHeader eyebrow="Social · Duel" title="Duel" description="Loading your duel deck…" />
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Resolving the shared deck snapshot…
        </p>
      </div>
    );
  }
  if (load.status !== "ready") {
    return (
      <div>
        <PageHeader
          eyebrow="Social · Duel"
          title="Duel"
          description="This duel can't be played right now."
        />
        <p className="text-sm text-muted-foreground">
          {load.status === "unavailable"
            ? "Duels need Knowly's online features, which aren't configured in this install yet."
            : load.status === "signed-out"
              ? "Sign in to play duels."
              : load.message}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/duels/$duelId" params={{ duelId }}>
            <ArrowLeft /> Back to duel
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="relative">
      <PageHeader
        eyebrow="Social · Duel"
        title={`Duel: ${load.deck.title}`}
        description={`${load.questions.length} questions · same set, same order as your opponent · score, then time, then hints decides it`}
        action={
          <span className="chip px-3.5 py-2 text-foreground">
            <Swords className="size-3.5 text-primary" /> Duel mode
          </span>
        }
      />
      {submitting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <p className="panel anim-pop flex items-center gap-2.5 px-6 py-5 text-sm font-medium shadow-overlay">
            <Loader2 className="size-4 animate-spin" /> Submitting your duel result…
          </p>
        </div>
      )}
      <QuizEngine
        key={`${load.duel.id}-${load.deck.id}`}
        duel={{
          duelId: load.duel.id,
          deckId: load.deck.id,
          questions: load.questions.map((q) => ({ ...q, deckId: load.deck.id })),
          onDuelFinish: (attempt) => void onDuelFinish(attempt),
        }}
      />
    </div>
  );
}
