import { createFileRoute, Link, Outlet, useMatches, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Star,
  Trash2,
  Download,
  Play,
  BrainCircuit,
  Bookmark,
  Swords,
  Plus,
  Brain,
  Sigma,
  Tag,
  Check,
  Globe,
  Layers,
  Wrench,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SrsRing } from "@/components/srs/srs-ring";
import { PauseCardButton } from "@/components/srs/pause-card-button";
import { MathText } from "@/components/math/math-text";
import { QuestionRationales } from "@/components/questions/question-rationales";
import { displayAnswer } from "@/lib/interactive";
import { LabelChips, LabelPickerDialog } from "@/components/binder/label-picker";
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { PopoutButton } from "@/components/popout-button";
import { TYPE_LABELS } from "@/lib/answers";
import { buildDeckShareSnapshot } from "@/lib/share-content";
import { cardStage, deckSrs, formatDue, formatInterval, STAGE_META } from "@/lib/srs";
import { fragmentDeck, partCleared } from "@/lib/rounds";
import { activityLabel, auditLearningPath, isStageUnlocked, pathStats, purposeLabel, repairLearningPath } from "@/lib/learning-paths";
import { openImportPanel } from "@/lib/import-panel";
import { deckExportFilename } from "@/lib/deck-export";
import { downloadOrShare } from "@/lib/download-or-share";
import { useKnowly } from "@/store/knowly";
import { useAuth } from "@/store/auth-context";
import {
  getPublishedBySourceDeck,
  isSocialConfigured,
  publishDeck,
  unpublishDeck,
  type PublishedDeck,
} from "@/lib/social";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/decks/$deckId")({
  head: () => ({
    meta: [
      { title: "Deck Details — Knowly" },
      {
        name: "description",
        content:
          "Inspect every question in a Knowly deck, review bookmarks and notes, export the deck as JSON, or jump straight into study mode.",
      },
      { property: "og:title", content: "Deck Details — Knowly" },
      {
        property: "og:description",
        content: "Review a deck's questions, mastery progress and notes offline.",
      },
    ],
  }),
  component: DeckDetailRoute,
});

function DeckDetailRoute() {
  const matches = useMatches();
  // The flashcards studio is a child route of this page (see
  // decks.$deckId.flashcards.tsx). A matched child only mounts inside the
  // parent's <Outlet /> — without one the router matches the child but this
  // page keeps rendering its own detail view, so the Flashcards button
  // looked dead: it navigated, and nothing changed. When a child is active,
  // hand the page over to it; otherwise render the detail view as before.
  const childActive = matches.some((match) =>
    match.routeId.startsWith("/_authenticated/decks/$deckId/"),
  );
  if (childActive) return <Outlet />;
  return (
    <AppPage>
      <DeckDetail />
    </AppPage>
  );
}

function DeckDetail() {
  const { deckId } = Route.useParams();
  const { state, updateDeck, deleteDeck } = useKnowly();
  const navigate = useNavigate();
  const { user } = useAuth();
  const deck = state.decks.find((d) => d.id === deckId);
  const [labelPickerOpen, setLabelPickerOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Public library (5.2): null = not published, undefined = not checked yet.
  const [published, setPublished] = useState<PublishedDeck | null | undefined>(undefined);
  const [publishBusy, setPublishBusy] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);

  useEffect(() => {
    if (!isSocialConfigured() || !user) {
      setPublished(null);
      return;
    }
    let cancelled = false;
    void getPublishedBySourceDeck(deckId).then((result) => {
      if (!cancelled) setPublished(result.ok ? result.data : null);
    });
    return () => {
      cancelled = true;
    };
  }, [deckId, user]);

  if (!deck) {
    return (
      <div className="panel grid place-items-center p-16 text-center">
        <p className="font-medium">Deck not found</p>
        <Button className="mt-4" asChild>
          <Link to="/decks">Back to library</Link>
        </Button>
      </div>
    );
  }

  const pct = Math.round((deck.masteredIds.length / Math.max(1, deck.questions.length)) * 100);
  const srs = deckSrs(deck);
  const parts = fragmentDeck(deck);
  const learningPath = deck.learningPath;
  const learningPathStats = learningPath ? pathStats(learningPath) : undefined;
  // Feature 123 — path health: a stale path (uncovered questions, dangling
  // or duplicate refs, wrong time estimates) gets a badge and a one-tap
  // repair that rebuilds the plan without losing progress.
  const pathAudit = learningPath ? auditLearningPath(learningPath, deck) : undefined;
  const repairPath = () => {
    if (!learningPath || !pathAudit || pathAudit.healthy) return;
    const { path: repaired, fixed } = repairLearningPath(learningPath, deck);
    updateDeck(deck.id, { learningPath: repaired });
    toast.success("Learning path repaired", {
      description:
        fixed.length > 0
          ? `Fixed ${fixed.length} issue${fixed.length === 1 ? "" : "s"} — your progress is untouched.`
          : "Your progress is untouched.",
    });
  };

  const exportDeck = async () => {
    const payload = {
      title: deck.title,
      subject: deck.subject,
      description: deck.description,
      tags: deck.tags,
      lengthPreset: deck.learningPath?.lengthPreset,
      learningPath: deck.learningPath,
      isSTEM: deck.isSTEM,
      needsEquations: deck.needsEquations,
      needsGraphs: deck.needsGraphs,
      questions: deck.questions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const result = await downloadOrShare(blob, deckExportFilename(deck.title));
    if (result === "cancelled") return;
    toast.success(
      result === "shared" ? `Shared “${deck.title}”` : `Exported “${deck.title}”`,
      {
        description:
          result === "shared"
            ? `${deck.questions.length} questions shared as JSON.`
            : `${deck.questions.length} questions saved as JSON.`,
      },
    );
  };

  const handlePublish = async () => {
    setPublishBusy(true);
    const result = await publishDeck(deck);
    setPublishBusy(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setPublished(result.data);
    toast.success(`Published “${deck.title}” to the Public Library`, {
      description: "Every signed-in Knowly student can browse it and remix a copy.",
    });
  };

  const handleUnpublish = async () => {
    if (!published) return;
    setPublishBusy(true);
    const result = await unpublishDeck(published.id);
    setPublishBusy(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setPublished(null);
    toast.success(`Unpublished “${deck.title}”`, {
      description: "It's out of the public library. Copies others remixed are theirs to keep.",
    });
  };

  return (
    <div className="max-w-5xl">
      <Link
        to="/decks"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Deck library
      </Link>
      <PageHeader
        title={deck.title}
        description={`${deck.subject} · ${deck.questions.length} questions · ${pct}% mastered`}
        action={
          <div className="flex flex-wrap gap-2">
            <ShareButton
              resourceType="deck"
              resourceId={deck.id}
              title={deck.title}
              payload={buildDeckShareSnapshot(deck, state.settings.documentTheme)}
            />
            <SendToChatButton
              resourceType="deck"
              resourceId={deck.id}
              title={deck.title}
              payload={buildDeckShareSnapshot(deck, state.settings.documentTheme)}
            />
            <PopoutButton />
            {isSocialConfigured() && user ? (
              published ? (
                <Button
                  variant="outline"
                  onClick={() => setUnpublishOpen(true)}
                  disabled={publishBusy}
                >
                  <Globe /> Published — unpublish
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => void handlePublish()}
                  disabled={publishBusy}
                >
                  <Globe /> {publishBusy ? "Publishing…" : "Publish to library"}
                </Button>
              )
            ) : null}
            <Button
              variant="outline"
              onClick={() => updateDeck(deck.id, { favorite: !deck.favorite })}
            >
              <Star className={cn(deck.favorite && "fill-primary text-primary")} />
              {deck.favorite ? "Favorited" : "Favorite"}
            </Button>
            <Button variant="outline" onClick={exportDeck}>
              <Download /> Export
            </Button>
            <Button variant="outline" onClick={() => setDeleteOpen(true)}>
              <Trash2 /> Delete
            </Button>
            {srs.due > 0 && (
              <Button className="press" asChild>
                <Link to="/review" search={{ deck: deck.id }}>
                  <Brain /> Review {srs.due} due
                </Link>
              </Button>
            )}
            <Button variant={srs.due > 0 ? "secondary" : "default"} asChild>
              <Link
                to="/study/$deckId"
                params={{ deckId: deck.id }}
                search={{
                  part: undefined,
                  stageId: learningPathStats?.currentStage?.id,
                  activityId: undefined,
                }}
              >
                <Play /> {learningPathStats?.currentStage ? "Continue path" : "Study"}
              </Link>
            </Button>
            <Button className="press anim-glow" asChild>
              <Link to="/arena/$deckId" params={{ deckId: deck.id }}>
                <Swords /> Arena mode
              </Link>
            </Button>
            <Button variant="outline" onClick={() => openImportPanel({ deckId: deck.id })}>
              <Plus /> Add questions
            </Button>
            <Button variant="secondary" asChild>
              <Link to="/quiz" search={{ deckId: deck.id }}>
                <BrainCircuit /> Quiz
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/decks/$deckId/flashcards" params={{ deckId: deck.id }}>
                <Layers /> Flashcards
              </Link>
            </Button>
          </div>
        }
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete “${deck.title}”?`}
        description={`This permanently deletes the deck and its ${deck.questions.length} question${deck.questions.length === 1 ? "" : "s"}, along with its review progress and notes. This can't be undone — export it first if you want a copy.`}
        confirmLabel="Delete deck"
        destructive
        onConfirm={() => {
          deleteDeck(deck.id);
          toast.success("Deck deleted");
          navigate({ to: "/decks" });
        }}
      />

      <ConfirmDialog
        open={unpublishOpen}
        onOpenChange={setUnpublishOpen}
        title={`Unpublish “${deck.title}”?`}
        description="It leaves the public library, so nobody new can find or remix it. Copies other students already remixed stay in their libraries."
        confirmLabel="Unpublish"
        onConfirm={() => {
          setUnpublishOpen(false);
          void handleUnpublish();
        }}
      />

      {deck.description && <p className="mb-6 text-sm text-muted-foreground">{deck.description}</p>}

      <div className="mb-6 flex flex-wrap items-center gap-2">
        {deck.tags.map((t) => (
          <Badge key={t} variant="secondary">
            #{t}
          </Badge>
        ))}
        {state.labels.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setLabelPickerOpen(true)}
          >
            <Tag className="size-3.5" /> Labels
            {deck.labelIds?.length ? ` (${deck.labelIds.length})` : ""}
          </Button>
        )}
      </div>

      {(deck.labelIds?.length ?? 0) > 0 && (
        <div className="mb-6">
          <LabelChips labels={state.labels} labelIds={deck.labelIds} />
        </div>
      )}

      <LabelPickerDialog
        open={labelPickerOpen}
        onOpenChange={setLabelPickerOpen}
        labels={state.labels}
        labelIds={deck.labelIds ?? []}
        onChange={(labelIds) => updateDeck(deck.id, { labelIds })}
      />

      {learningPath && learningPathStats && (
        <section className="panel mb-6 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold">{learningPath.title}</h2>
                <Badge variant="secondary">
                  {learningPathStats.completedStages}/{learningPathStats.totalStages} stages
                </Badge>
                {pathAudit &&
                  (pathAudit.healthy ? (
                    <Badge variant="outline" className="gap-1 text-success">
                      <ShieldCheck className="size-3" /> Path healthy
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="gap-1 border-warning/50 text-warning">
                      <ShieldAlert className="size-3" /> Path needs repair ·{" "}
                      {pathAudit.issues.length} issue{pathAudit.issues.length === 1 ? "" : "s"}
                    </Badge>
                  ))}
              </div>
              {learningPath.description && (
                <p className="mt-1 text-sm text-muted-foreground">{learningPath.description}</p>
              )}
            </div>
            {learningPathStats.currentStage && (
              <Button asChild>
                <Link
                  to="/study/$deckId"
                  params={{ deckId: deck.id }}
                  search={{
                    part: undefined,
                    stageId: learningPathStats.currentStage.id,
                    activityId: undefined,
                  }}
                >
                  <Play /> Continue learning
                </Link>
              </Button>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>{learningPath.conceptsCovered.length} concepts</span>
            <span>{learningPath.estimatedMinutes} min estimated</span>
            <span>{learningPathStats.masteryPct}% questions mastered</span>
          </div>

          {pathAudit && !pathAudit.healthy && (
            <div className="mt-4 rounded-xl border border-warning/40 bg-warning/8 p-4">
              <p className="text-sm font-medium">This path has gone stale</p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {pathAudit.uncovered > 0 && (
                  <li>
                    · {pathAudit.uncovered} question{pathAudit.uncovered === 1 ? "" : "s"} not
                    on the path
                  </li>
                )}
                {pathAudit.dangling > 0 && (
                  <li>
                    · {pathAudit.dangling} reference{pathAudit.dangling === 1 ? "" : "s"} to
                    missing or paused cards
                  </li>
                )}
                {pathAudit.duplicates > 0 && (
                  <li>
                    · {pathAudit.duplicates} duplicate reference
                    {pathAudit.duplicates === 1 ? "" : "s"}
                  </li>
                )}
                {pathAudit.staleMinutes > 0 && (
                  <li>· {pathAudit.staleMinutes} wrong time estimate(s)</li>
                )}
              </ul>
              <Button variant="outline" size="sm" className="mt-3" onClick={repairPath}>
                <Wrench className="size-4" /> Repair path — keep my progress
              </Button>
            </div>
          )}
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${learningPathStats.masteryPct}%` }}
            />
          </div>

          <ol className="mt-5 space-y-3">
            {learningPath.stages.map((stage, index) => {
              const unlocked = isStageUnlocked(learningPath, stage.id);
              const body = (
                <>
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                    {stage.progress.status === "completed" ? (
                      <Check className="size-4" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {stage.title}
                      <Badge variant="outline">{purposeLabel(stage.purpose)}</Badge>
                      <Badge
                        variant={stage.progress.status === "completed" ? "default" : "secondary"}
                        className="capitalize"
                      >
                        {stage.progress.status.replace("-", " ")}
                      </Badge>
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {stage.description} · {stage.concepts.join(", ")}
                    </span>
                    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-secondary">
                      <span
                        className="block h-full rounded-full bg-primary transition-all"
                        style={{ width: `${stage.masteryPct}%` }}
                      />
                    </span>
                    <span className="mt-1 block text-[11px] text-muted-foreground">
                      {stage.activities.filter((activity) => activity.completed).length}/
                      {stage.activities.length} activities complete · {stage.masteryPct}% mastery ·{" "}
                      {stage.estimatedMinutes} min
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {stage.activities.map((activity) => (
                        <Badge key={activity.id} variant="outline" className="text-[10px]">
                          {activityLabel(activity.type)}
                          {activity.completed ? " · done" : ""}
                        </Badge>
                      ))}
                    </span>
                  </span>
                </>
              );
              return (
                <li key={stage.id}>
                  {unlocked ? (
                    <Link
                      to="/study/$deckId"
                      params={{ deckId: deck.id }}
                      search={{ part: undefined, stageId: stage.id, activityId: undefined }}
                      className="flex items-start gap-3 rounded-xl border border-border p-3 transition-colors hover:border-primary/50"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 p-3 opacity-60">
                      {body}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <details className="panel mb-6 p-5">
        <summary className="cursor-pointer text-sm font-medium">
          <span className="inline-flex items-center gap-2">
            <Sigma className="size-4 text-primary" />
            Math &amp; science
            {(deck.isSTEM || deck.needsEquations || deck.needsGraphs) && (
              <Badge variant="secondary" className="text-[10px]">
                on
              </Badge>
            )}
          </span>
        </summary>
        <div className="mt-4 grid gap-2">
          <label className="flex items-center gap-3 rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
            <input
              type="checkbox"
              checked={deck.isSTEM ?? false}
              onChange={(e) => updateDeck(deck.id, { isSTEM: e.target.checked })}
              className="size-4 accent-[var(--primary)]"
            />
            <span>
              This is a math or science subject
              <span className="block text-xs text-muted-foreground">
                Adds a symbol keypad when typing answers.
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
            <input
              type="checkbox"
              checked={deck.needsEquations ?? false}
              onChange={(e) => updateDeck(deck.id, { needsEquations: e.target.checked })}
              className="size-4 accent-[var(--primary)]"
            />
            <span>
              Uses equations (LaTeX)
              <span className="block text-xs text-muted-foreground">
                Ask for LaTeX when adding questions with Prompt Forge. Equations like $x^2$ typeset
                automatically either way.
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
            <input
              type="checkbox"
              checked={deck.needsGraphs ?? false}
              onChange={(e) => updateDeck(deck.id, { needsGraphs: e.target.checked })}
              className="size-4 accent-[var(--primary)]"
            />
            <span>
              References graphs &amp; diagrams
              <span className="block text-xs text-muted-foreground">
                Your AI will describe graphs in words instead of pointing at pictures.
              </span>
            </span>
          </label>
        </div>
      </details>

      <section className="panel mb-6 flex flex-wrap items-center gap-6 p-5">
        <SrsRing
          value={srs.due ? Math.min(100, (srs.due / Math.max(1, srs.total)) * 100) : 100}
          size={72}
          stroke={6}
          color={srs.due ? "var(--primary)" : "var(--success)"}
        >
          <span className="text-center">
            <span className="block font-display text-lg font-bold leading-none">{srs.due}</span>
            <span className="block text-[9px] text-muted-foreground">due</span>
          </span>
        </SrsRing>
        <div className="min-w-48 flex-1">
          <p className="text-sm font-semibold">
            {srs.due
              ? `${srs.due} card${srs.due === 1 ? "" : "s"} ready to review`
              : `Caught up — next card ${formatDue(srs.nextDue)}`}
          </p>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-secondary">
            {(["new", "learning", "young", "mature"] as const).map((stage) => {
              const count =
                stage === "new"
                  ? srs.fresh
                  : stage === "learning"
                    ? srs.learning
                    : stage === "young"
                      ? srs.young
                      : srs.mature;
              if (!count) return null;
              return (
                <span
                  key={stage}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                  style={{
                    width: `${(count / Math.max(1, srs.total)) * 100}%`,
                    background: STAGE_META[stage].color,
                  }}
                  title={`${count} ${STAGE_META[stage].label}`}
                />
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {srs.fresh} new · {srs.learning} learning · {srs.young} getting there · {srs.mature}{" "}
            solid · difficulty {srs.ease} · you remember {srs.retention}% of your reviews
          </p>
        </div>
      </section>

      <section className="panel mb-6 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Parts</h2>
          <p className="text-xs text-muted-foreground">
            {parts.length} sub-topic{parts.length === 1 ? "" : "s"} · studied in short rounds
          </p>
        </div>
        <ul className="mt-4 grid gap-2">
          {parts.map((part) => (
            <li key={part.id}>
              <Link
                to="/study/$deckId"
                params={{ deckId: deck.id }}
                search={{ part: part.id, stageId: undefined, activityId: undefined }}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3 transition-colors hover:border-primary/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {part.title}
                    {partCleared(part) && (
                      <Badge className="bg-success text-success-foreground">Cleared</Badge>
                    )}
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {part.questions.length} cards · {part.roundCount} round
                    {part.roundCount === 1 ? "" : "s"} · {part.due} due · {part.masteryPct}%
                    mastered
                  </span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-secondary">
                    <span
                      className="block h-full rounded-full bg-primary"
                      style={{ width: `${part.masteryPct}%` }}
                    />
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-primary">
                  Study <Play className="size-3.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="space-y-3">
        {deck.questions.map((q, i) => {
          const mastered = deck.masteredIds.includes(q.id);
          const bookmarked = deck.bookmarks.includes(q.id);
          const card = deck.srs?.[q.id];
          const stage = cardStage(card);
          return (
            <article key={q.id} className="panel p-5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="font-mono">#{i + 1}</span>
                <Badge variant="outline">{TYPE_LABELS[q.type]}</Badge>
                <Badge variant="outline" className="capitalize">
                  {q.difficulty}
                </Badge>
                {q.concept && (
                  <Badge variant="secondary">
                    <MathText text={q.concept} />
                  </Badge>
                )}
                {mastered && <Badge className="bg-success text-success-foreground">Mastered</Badge>}
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5"
                  title={
                    card ? `Shows up again in ${formatInterval(card.interval)}` : "Not reviewed yet"
                  }
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: STAGE_META[stage].color }}
                  />
                  {STAGE_META[stage].label}
                  {card ? ` · ${formatDue(card.due)}` : ""}
                </span>
                <PauseCardButton
                  deckId={deck.id}
                  questionId={q.id}
                  className="ml-auto"
                />
                <button
                  className="grid min-h-[44px] min-w-[44px] place-items-center"
                  aria-label="Toggle bookmark"
                  onClick={() =>
                    updateDeck(deck.id, {
                      bookmarks: bookmarked
                        ? deck.bookmarks.filter((b) => b !== q.id)
                        : [...deck.bookmarks, q.id],
                    })
                  }
                >
                  <Bookmark
                    className={cn("size-4", bookmarked ? "fill-primary text-primary" : "")}
                  />
                </button>
              </div>
              <p className="mt-3 break-words font-medium">
                <MathText text={q.question} />
              </p>
              <p className="mt-3 text-sm">
                <span className="text-muted-foreground">Answer: </span>
                <span className="text-success">
                  <MathText text={displayAnswer(q)} />
                </span>
              </p>
              <QuestionRationales question={q} />
              {deck.notes[q.id] && (
                <p className="mt-2 rounded-md bg-surface-2/60 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Your note: </span>
                  {deck.notes[q.id]}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
