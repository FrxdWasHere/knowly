import { createFileRoute, Link, Outlet, useMatches, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  FileText,
  Layers,
  Wrench,
  ShieldCheck,
  ShieldAlert,
  MoreHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeckExamDialog } from "@/components/exam/deck-exam-dialog";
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
import {
  activityLabel,
  activityRoundEligibility,
  auditLearningPath,
  isStageUnlocked,
  pathStats,
  purposeLabel,
  repairLearningPath,
  roundEligibleQuestionIds,
  stageRoundEligibility,
} from "@/lib/learning-paths";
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
import { FancyEmpty, MasteryRing, ScaleProgress } from "./library-study-ui";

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
  const { deckId } = Route.useParams();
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
      <DeckDetail key={deckId} />
    </AppPage>
  );
}

/**
 * Overflow menu for the deck header's secondary actions (share, publish,
 * favourite, export, delete). The header used to show all eleven actions
 * at once in four rows with two red primaries, squeezing the title; now
 * one primary (Review due / Study) leads, study modes stay visible as
 * secondaries, and everything else lives here. Escape closes and returns
 * focus to the trigger; choosing an item closes the menu.
 */
function DeckActionsMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        ref={triggerRef}
        variant="outline"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More deck actions"
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal /> More
      </Button>
      {open && (
        <div
          role="menu"
          aria-label="More deck actions"
          className="anim-fade-in absolute right-0 z-40 mt-2 flex w-60 flex-col gap-1 rounded-2xl border border-border bg-surface p-2 shadow-float [&_button]:w-full [&_button]:justify-start"
          onClick={(event) => {
            if ((event.target as Element).closest("button, a")) setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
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
  const [examOpen, setExamOpen] = useState(false);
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
      <FancyEmpty
        className="mx-auto max-w-lg"
        icon={<Layers className="size-6" aria-hidden />}
        title="Deck not found"
        action={
          <Button className="mt-2 press" asChild>
            <Link to="/decks">Back to library</Link>
          </Button>
        }
      >
        It may have been deleted, or the link is stale. Your other decks are safe in the library.
      </FancyEmpty>
    );
  }

  const pct = Math.round((deck.masteredIds.length / Math.max(1, deck.questions.length)) * 100);
  const srs = deckSrs(deck);
  const parts = fragmentDeck(deck);
  const learningPath = deck.learningPath;
  const eligibleQuestionIds = roundEligibleQuestionIds(deck);
  const learningPathStats = learningPath ? pathStats(learningPath, eligibleQuestionIds) : undefined;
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
    // An anchor download ("downloaded" / "download-requested") only proves
    // the click happened, not that the browser saved the file — so only a
    // completed share gets past-tense wording.
    toast.success(
      result === "shared" ? `Shared “${deck.title}”` : `Download requested for “${deck.title}”`,
      {
        description:
          result === "shared"
            ? `${deck.questions.length} questions shared as JSON.`
            : `${deck.questions.length} questions as JSON — check your files; if no file saved, export again.`,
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
        className="press mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Deck library
      </Link>
      <PageHeader
        eyebrow={deck.subject}
        title={deck.title}
        description={`${deck.questions.length} questions · ${pct}% mastered`}
        action={
          <div className="flex flex-wrap gap-2">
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
            <Button variant="secondary" asChild>
              <Link to="/arena/$deckId" params={{ deckId: deck.id }}>
                <Swords /> Arena mode
              </Link>
            </Button>
            <Button variant="outline" onClick={() => openImportPanel({ deckId: deck.id })}>
              <Plus /> Add questions
            </Button>
            <Button variant="outline" asChild>
              <Link to="/quiz" search={{ deckId: deck.id }}>
                <BrainCircuit /> Quiz
              </Link>
            </Button>
            <Button variant="outline" onClick={() => setExamOpen(true)}>
              <FileText /> Exam
            </Button>
            <Button variant="outline" asChild>
              <Link to="/decks/$deckId/flashcards" params={{ deckId: deck.id }}>
                <Layers /> Flashcards
              </Link>
            </Button>
            <DeckActionsMenu>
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
                    variant="ghost"
                    onClick={() => setUnpublishOpen(true)}
                    disabled={publishBusy}
                  >
                    <Globe /> Published — unpublish
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => void handlePublish()}
                    disabled={publishBusy}
                  >
                    <Globe /> {publishBusy ? "Publishing…" : "Publish to library"}
                  </Button>
                )
              ) : null}
              <Button
                variant="ghost"
                onClick={() => updateDeck(deck.id, { favorite: !deck.favorite })}
              >
                <Star className={cn(deck.favorite && "fill-primary text-primary")} />
                {deck.favorite ? "Favorited" : "Favorite"}
              </Button>
              <Button variant="ghost" onClick={exportDeck}>
                <Download /> Export
              </Button>
              <Button
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 /> Delete
              </Button>
            </DeckActionsMenu>
          </div>
        }
      />

      <DeckExamDialog deck={deck} open={examOpen} onOpenChange={setExamOpen} />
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

      {deck.description && (
        <p className="mb-6 max-w-[65ch] text-[15px] leading-7 text-muted-foreground">
          {deck.description}
        </p>
      )}

      <section
        className="desk-grid relative mb-6 overflow-hidden rounded-[1.5rem] border-[1.5px] border-border bg-surface p-5 shadow-sheet sm:p-6"
        aria-label="Deck at a glance"
      >
        <span
          aria-hidden
          className="sticker-chip absolute right-5 top-4 rotate-[3deg] bg-surface-2 text-foreground"
        >
          {deck.subject}
        </span>
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 h-2"
          style={{ background: deck.color }}
        />
        <div className="flex flex-wrap items-center gap-6 pt-2">
          <MasteryRing value={pct} label="Mastered" sublabel="mastered" color={deck.color} />
          <dl className="grid min-w-56 flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="kpi-tile panel-quiet p-4">
              <dt className="kpi-label">Questions</dt>
              <dd className="kpi-value mt-1.5">{deck.questions.length}</dd>
            </div>
            <div className="kpi-tile panel-quiet p-4">
              <dt className="kpi-label">Mastered</dt>
              <dd className="kpi-value mt-1.5">
                {deck.masteredIds.length}
                <span className="text-base text-muted-foreground">/{deck.questions.length}</span>
              </dd>
            </div>
            <div className="kpi-tile panel-quiet p-4">
              <dt className="kpi-label">Due now</dt>
              <dd className="kpi-value mt-1.5 text-primary">{srs.due}</dd>
            </div>
            <div className="kpi-tile panel-quiet p-4">
              <dt className="kpi-label">Solid</dt>
              <dd className="kpi-value mt-1.5 text-success">{srs.mature}</dd>
            </div>
          </dl>
        </div>
        <ScaleProgress
          value={pct}
          label="Deck mastery"
          className="mt-5"
          barStyle={{ background: deck.color }}
        />
      </section>

      <div className="mb-8 flex flex-wrap items-center gap-2">
        {deck.tags.map((t) => (
          <span key={t} className="sticker-chip bg-surface text-foreground">
            #{t}
          </span>
        ))}
        {state.labels.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="press min-h-11 rounded-full px-3 text-sm"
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
        <section className="panel mb-6 p-5 sm:p-6">
          <p className="eyebrow mb-3">Learning path</p>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-semibold tracking-tight">
                  {learningPath.title}
                </h2>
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
                <p className="mt-2 max-w-[65ch] text-sm leading-6 text-muted-foreground">
                  {learningPath.description}
                </p>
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

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="chip">{learningPath.conceptsCovered.length} concepts</span>
            <span className="chip">{learningPath.estimatedMinutes} min estimated</span>
            <span className="chip">
              {learningPathStats.totalQuestions === 0 && learningPathStats.vacuousStages > 0
                ? "No round-eligible cards"
                : `${learningPathStats.masteryPct}% questions mastered`}
            </span>
          </div>

          {pathAudit && !pathAudit.healthy && (
            <div className="panel-quiet mt-5 border-warning/40 bg-warning/10 p-5" role="alert">
              <p className="text-sm font-medium">This path has gone stale</p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {pathAudit.uncovered > 0 && (
                  <li>
                    · {pathAudit.uncovered} question{pathAudit.uncovered === 1 ? "" : "s"} not on
                    the path
                  </li>
                )}
                {pathAudit.dangling > 0 && (
                  <li>
                    · {pathAudit.dangling} reference{pathAudit.dangling === 1 ? "" : "s"} to missing
                    or paused cards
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
          <ScaleProgress
            value={learningPathStats.masteryPct}
            label="Learning path mastery"
            className="mt-5"
          />

          <ol className="mt-6 space-y-3 stagger">
            {learningPath.stages.map((stage, index) => {
              const unlocked = isStageUnlocked(learningPath, stage.id);
              // Vacuous completion unlocks progression but earns no
              // mastery: no check, no "completed" badge, no done
              // activities — say what is actually true instead.
              const stageEligibility = stageRoundEligibility(stage, eligibleQuestionIds);
              const earnedComplete =
                stage.progress.status === "completed" && !stageEligibility.vacuous;
              const earnedActivities = stage.activities.filter(
                (activity) =>
                  activity.completed &&
                  !activityRoundEligibility(activity, eligibleQuestionIds).vacuous,
              ).length;
              const body = (
                <>
                  <span className="lesson-node grid size-11 shrink-0 place-items-center bg-primary/10 text-sm font-semibold text-primary">
                    {earnedComplete ? <Check className="size-4" /> : index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {stage.title}
                      <Badge variant="outline">{purposeLabel(stage.purpose)}</Badge>
                      <Badge
                        variant={earnedComplete ? "default" : "secondary"}
                        className={stageEligibility.vacuous ? undefined : "capitalize"}
                      >
                        {stageEligibility.vacuous
                          ? "No round-eligible cards"
                          : stage.progress.status.replace("-", " ")}
                      </Badge>
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {stage.description} · {stage.concepts.join(", ")}
                    </span>
                    <ScaleProgress
                      value={stage.masteryPct}
                      label={`${stage.title} mastery`}
                      className="mt-3"
                    />
                    <span className="mt-1 block text-[11px] text-muted-foreground">
                      {earnedActivities}/{stage.activities.length} activities complete ·{" "}
                      {stageEligibility.vacuous
                        ? "nothing here a round can serve"
                        : `${stage.masteryPct}% mastery`}{" "}
                      · {stage.estimatedMinutes} min
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {stage.activities.map((activity) => {
                        const activityEligibility = activityRoundEligibility(
                          activity,
                          eligibleQuestionIds,
                        );
                        return (
                          <Badge key={activity.id} variant="outline" className="text-[10px]">
                            {activityLabel(activity.type)}
                            {activityEligibility.vacuous
                              ? " · no round-eligible cards"
                              : activity.completed
                                ? " · done"
                                : ""}
                          </Badge>
                        );
                      })}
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
                      className="panel-quiet block-hover press flex items-start gap-3.5 p-4 sm:p-5"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div
                      className="panel-outline flex items-start gap-3.5 p-4 opacity-60 sm:p-5"
                      aria-disabled="true"
                    >
                      {body}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <details className="panel group mb-6 p-5 sm:p-6">
        <summary className="press flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold [&::-webkit-details-marker]:hidden">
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
        <div className="mt-4 grid gap-3">
          <label className="panel-quiet flex min-h-11 cursor-pointer items-center gap-3 p-4 text-sm transition-colors hover:bg-surface-hover">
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
          <label className="panel-quiet flex min-h-11 cursor-pointer items-center gap-3 p-4 text-sm transition-colors hover:bg-surface-hover">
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
          <label className="panel-quiet flex min-h-11 cursor-pointer items-center gap-3 p-4 text-sm transition-colors hover:bg-surface-hover">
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

      <section className="mb-6 flex flex-wrap items-center gap-6 rounded-[1.5rem] border-[1.5px] border-border bg-surface p-5 shadow-sheet sm:p-6">
        <SrsRing
          value={srs.due ? Math.min(100, (srs.due / Math.max(1, srs.total)) * 100) : 100}
          size={72}
          stroke={6}
          color={srs.due ? "var(--primary)" : "var(--success)"}
        >
          <span className="text-center">
            <span className="kpi-value block text-lg leading-none">{srs.due}</span>
            <span className="block text-[10px] text-muted-foreground">due</span>
          </span>
        </SrsRing>
        <div className="min-w-48 flex-1">
          <p className="font-display text-lg font-semibold tracking-tight">
            {srs.due
              ? `${srs.due} card${srs.due === 1 ? "" : "s"} ready to review`
              : `Caught up — next card ${formatDue(srs.nextDue)}`}
          </p>
          <div
            className="mt-4 flex h-3 overflow-hidden rounded-full border border-border bg-surface-2 p-[2px]"
            role="img"
            aria-label={`${srs.fresh} new, ${srs.learning} learning, ${srs.young} getting there, ${srs.mature} solid`}
          >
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
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            {srs.fresh} new · {srs.learning} learning · {srs.young} getting there · {srs.mature}{" "}
            solid · difficulty {srs.ease} · you remember {srs.retention}% of your reviews
          </p>
        </div>
      </section>

      <section className="panel mb-8 p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="eyebrow mb-2">Study in rounds</p>
            <h2 className="font-display text-xl font-semibold tracking-tight">Parts</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            {parts.length} sub-topic{parts.length === 1 ? "" : "s"} · studied in short rounds
          </p>
        </div>
        <ul className="mt-5 grid gap-3">
          {parts.map((part) => (
            <li key={part.id}>
              <Link
                to="/study/$deckId"
                params={{ deckId: deck.id }}
                search={{ part: part.id, stageId: undefined, activityId: undefined }}
                className="sticker-card press flex flex-wrap items-center gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {part.title}
                    {partCleared(part) && (
                      <Badge className="bg-success text-success-foreground">Cleared</Badge>
                    )}
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {part.eligibleCount} round-eligible cards · {part.roundCount} round
                    {part.roundCount === 1 ? "" : "s"} · {part.due} due · {part.masteryPct}%
                    mastered
                  </span>
                  <ScaleProgress
                    value={part.masteryPct}
                    label={`${part.title} mastery`}
                    className="mt-3"
                  />
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
                  Study <Play className="size-3.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <p className="eyebrow mb-4">Questions</p>
      <div className="space-y-4">
        {deck.questions.map((q, i) => {
          const mastered = deck.masteredIds.includes(q.id);
          const bookmarked = deck.bookmarks.includes(q.id);
          const card = deck.srs?.[q.id];
          const stage = cardStage(card);
          return (
            <article
              key={q.id}
              className="rounded-[1.25rem] border-[1.5px] border-border bg-surface p-5 shadow-sheet sm:p-6"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="sticker-chip rotate-[-2deg] bg-surface-2 font-mono tabular-nums text-foreground">
                  #{i + 1}
                </span>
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
                  className="chip"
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
                <PauseCardButton deckId={deck.id} questionId={q.id} className="ml-auto" />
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
              <p className="mt-4 break-words text-[15px] font-medium leading-7">
                <MathText text={q.question} />
              </p>
              <div className="panel-quiet mt-4 p-4">
                <p className="text-sm leading-6">
                  <span className="eyebrow mr-2">Answer</span>
                  <span className="text-success">
                    <MathText text={displayAnswer(q)} />
                  </span>
                </p>
              </div>
              <QuestionRationales question={q} />
              {deck.notes[q.id] && (
                <p className="panel-quiet mt-3 px-4 py-3 text-sm leading-6">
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
