import { useMemo, useRef, useState } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { GitMerge, Split, ArrowRight, Trash2 } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useKnowly } from "@/store/knowly";
import { oceanDeckColor, DECK_COLORS } from "@/lib/defaults";
import { buildLearningPath } from "@/lib/learning-paths";
import { mergeDecks, mergeImpact } from "@/lib/merge-decks";
import { buildSplitDeckPiece, splitDeckGroups, splitImpact } from "@/lib/split-decks";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { Deck, LearningPath } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/deck-tools")({
  head: () => ({
    meta: [
      { title: "Merge & Split Decks — Reorganise Your Library | Knowly" },
      {
        name: "description",
        content:
          "Combine decks into one or break a deck into smaller decks by tag or card count — without re-importing anything. Fully offline.",
      },
      { property: "og:title", content: "Merge & Split Decks — Knowly" },
      {
        property: "og:description",
        content: "Merge or split decks without re-importing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <AppPage>
      <DeckToolsPage />
    </AppPage>
  ),
});

/** Structural equality for plain deck data (objects/arrays/primitives). */
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

/**
 * An Undo is only safe while every output deck still exists exactly
 * as the operation left it and no original has reappeared. Otherwise
 * restoring the pre-operation snapshots would silently discard work
 * saved since (e.g. notes edited on an output deck), or duplicate
 * content another operation already consumed/restored.
 */
export function canUndoDeckOperation(
  currentDecks: readonly Deck[],
  outputs: readonly Deck[],
  originals: readonly Deck[],
): boolean {
  if (originals.some((original) => currentDecks.some((deck) => deck.id === original.id))) {
    return false;
  }
  return outputs.every((output) => {
    const current = currentDecks.find((deck) => deck.id === output.id);
    return current !== undefined && deepEqual(current, output);
  });
}

function DeckToolsPage() {
  const { state, setState } = useKnowly();
  const router = useRouter();
  // Latest decks for Undo callbacks, whose toast closure captures the
  // decks from operation time — staleness must be judged against now.
  const decksRef = useRef(state.decks);
  decksRef.current = state.decks;

  // Merge state
  const [mergeIds, setMergeIds] = useState<string[]>([]);
  const [mergeTitle, setMergeTitle] = useState("");
  const [mergeSubject, setMergeSubject] = useState("");

  // Split state
  const [splitId, setSplitId] = useState<string>("");
  const [splitMode, setSplitMode] = useState<"tags" | "size">("tags");
  const [splitSize, setSplitSize] = useState(20);

  const splitDeck = useMemo(
    () => state.decks.find((d) => d.id === splitId) ?? null,
    [state.decks, splitId],
  );
  const splitTags = useMemo(() => {
    if (!splitDeck) return [];
    const tags = new Set<string>();
    splitDeck.questions.forEach((q) => (q.tags ?? []).forEach((t) => tags.add(t)));
    return [...tags].sort();
  }, [splitDeck]);
  const [splitTagsPicked, setSplitTagsPicked] = useState<string[]>([]);
  const [confirmMerge, setConfirmMerge] = useState(false);
  const [confirmSplit, setConfirmSplit] = useState(false);

  const mergeDecksPicked = useMemo(
    () => state.decks.filter((d) => mergeIds.includes(d.id)),
    [state.decks, mergeIds],
  );
  const mergePreview = useMemo(() => mergeImpact(mergeDecksPicked), [mergeDecksPicked]);
  const splitGroups = useMemo(() => {
    if (!splitDeck) return [];
    const picked = splitTagsPicked.length ? splitTagsPicked : splitTags;
    return splitDeckGroups(splitDeck, splitMode, splitSize, picked).filter(
      (g) => g.questions.length > 0,
    );
  }, [splitDeck, splitMode, splitSize, splitTags, splitTagsPicked]);
  const splitPreview = useMemo(
    () => (splitDeck ? splitImpact(splitDeck, splitGroups) : null),
    [splitDeck, splitGroups],
  );

  const toggleMerge = (id: string) =>
    setMergeIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const nextColor = () => DECK_COLORS[state.decks.length % DECK_COLORS.length];

  const doMerge = () => {
    const decks = state.decks.filter((d) => mergeIds.includes(d.id));
    if (decks.length < 2) return;
    // mergeDecks dedupes questions by id (first wins), merges the SRS maps
    // keeping the more advanced card per question, and dedupes mastered,
    // bookmarks and suspended — so months of review history survive the
    // merge instead of restarting every card as brand new.
    const base = mergeDecks(decks, {
      title: mergeTitle.trim() || "Merged deck",
      subject: mergeSubject.trim() || decks[0].subject,
      color: nextColor(),
    });
    // A merged deck gets a learning path immediately (planned over its
    // active cards), instead of showing none until reload.
    let learningPath: LearningPath | undefined;
    try {
      learningPath = buildLearningPath(base, {
        source: "auto",
        lengthPreset: "regular",
      });
    } catch (err) {
      console.warn("[DeckTools] Could not build a learning path for the merged deck", err);
    }
    const merged: Deck = learningPath ? { ...base, learningPath } : base;
    const originals = decks;
    setState((s) => ({
      ...s,
      decks: [...s.decks.filter((d) => !mergeIds.includes(d.id)), merged],
    }));
    toast.success(`Merged ${originals.length} decks into “${merged.title}”.`, {
      action: {
        label: "Undo",
        onClick: () => {
          if (!canUndoDeckOperation(decksRef.current, [merged], originals)) {
            toast.error("Can't undo — the merged deck has changed since. Your newer work is kept.");
            return;
          }
          setState((s) =>
            // Re-check at apply time: state may have moved again
            // between the click and this updater running.
            canUndoDeckOperation(s.decks, [merged], originals)
              ? {
                  ...s,
                  // Remove only the merged deck and restore the originals, so
                  // unrelated deck changes made since are not clobbered.
                  decks: [...s.decks.filter((d) => d.id !== merged.id), ...originals],
                }
              : s,
          );
        },
      },
    });
    setMergeIds([]);
    setMergeTitle("");
    setMergeSubject("");
    void router.invalidate();
  };

  const doSplit = () => {
    if (!splitDeck) return;
    const groups = splitGroups;
    if (groups.length < 2) return;
    const original = splitDeck;

    const colorSeq = DECK_COLORS.indexOf(splitDeck.color);
    const newDecks: Deck[] = groups.map((g, i) =>
      buildSplitDeckPiece(splitDeck, g, DECK_COLORS[(colorSeq + i + 1) % DECK_COLORS.length]),
    );

    setState((s) => ({
      ...s,
      decks: [...s.decks.filter((d) => d.id !== splitId), ...newDecks],
    }));
    toast.success(`Split “${original.title}” into ${newDecks.length} decks.`, {
      action: {
        label: "Undo",
        onClick: () => {
          if (!canUndoDeckOperation(decksRef.current, newDecks, [original])) {
            toast.error("Can't undo — a split deck has changed since. Your newer work is kept.");
            return;
          }
          setState((s) =>
            canUndoDeckOperation(s.decks, newDecks, [original])
              ? {
                  ...s,
                  decks: [...s.decks.filter((d) => !newDecks.some((n) => n.id === d.id)), original],
                }
              : s,
          );
        },
      },
    });
    setSplitId("");
    setSplitTagsPicked([]);
    void router.invalidate();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Deck tools"
        title="Merge & Split"
        description="Reorganise your library without re-importing: fuse decks into one, or break a big deck into smaller ones by tag or size."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            <GitMerge className="size-4 text-primary" /> Merge decks
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick two or more decks. All cards move into one new deck, keeping mastered progress.
          </p>

          <div className="mt-4 grid max-h-72 gap-1.5 overflow-y-auto pr-1">
            {state.decks.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => toggleMerge(d.id)}
                className={cn(
                  "press flex min-h-14 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm transition-paper",
                  mergeIds.includes(d.id)
                    ? "border-primary/50 bg-primary/10"
                    : "border-border hover:bg-surface-hover",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: oceanDeckColor(d.color) }}
                  />
                  <span className="truncate">{d.title}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{d.questions.length}</span>
              </button>
            ))}
            {state.decks.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No decks yet — create or import one first.
              </p>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="merge-title">New deck name</Label>
              <Input
                id="merge-title"
                value={mergeTitle}
                onChange={(e) => setMergeTitle(e.target.value)}
                placeholder="Semester 1 combined"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="merge-subject">Subject (optional)</Label>
              <Input
                id="merge-subject"
                value={mergeSubject}
                onChange={(e) => setMergeSubject(e.target.value)}
                placeholder="Biology"
              />
            </div>
          </div>

          {mergeIds.length >= 2 && (
            <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
              {mergePreview.sourceCards} cards become {mergePreview.mergedCards}
              {mergePreview.duplicatesRemoved > 0 &&
                ` (${mergePreview.duplicatesRemoved} duplicate${mergePreview.duplicatesRemoved === 1 ? "" : "s"} removed)`}
              . Mastered, bookmarks, pauses and notes carry over. The {mergePreview.deckCount}{" "}
              original decks are replaced — you can undo right after.
            </p>
          )}
          <Button
            className="mt-4"
            onClick={() => setConfirmMerge(true)}
            disabled={mergeIds.length < 2}
          >
            Merge {mergeIds.length > 1 ? `${mergeIds.length} decks` : "decks"}
            <ArrowRight className="ml-2 size-4" />
          </Button>
        </section>

        <section className="panel p-6">
          <h2 className="flex items-center gap-2 font-semibold font-display text-lg">
            <Split className="size-4 text-primary" /> Split a deck
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Break one deck into several smaller decks, grouped by tag or in fixed-size chunks.
          </p>

          <div className="mt-4 grid gap-2">
            <Label htmlFor="split-deck">Deck</Label>
            <select
              id="split-deck"
              value={splitId}
              onChange={(e) => {
                setSplitId(e.target.value);
                setSplitTagsPicked([]);
              }}
              className="min-h-11 rounded-xl border border-input bg-surface px-3.5 text-sm"
            >
              <option value="">Choose a deck…</option>
              {state.decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.questions.length} cards)
                </option>
              ))}
            </select>
          </div>

          {splitDeck && (
            <>
              <div className="mt-4 flex gap-2">
                <Button
                  size="sm"
                  variant={splitMode === "tags" ? "default" : "outline"}
                  onClick={() => setSplitMode("tags")}
                >
                  By tag
                </Button>
                <Button
                  size="sm"
                  variant={splitMode === "size" ? "default" : "outline"}
                  onClick={() => setSplitMode("size")}
                >
                  By size
                </Button>
              </div>

              {splitMode === "tags" ? (
                splitTags.length === 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">
                    This deck has no card tags. Add tags to its cards, or split by size instead.
                  </p>
                ) : (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {splitTags.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() =>
                          setSplitTagsPicked((p) =>
                            p.includes(t) ? p.filter((x) => x !== t) : [...p, t],
                          )
                        }
                      >
                        <Badge
                          variant={splitTagsPicked.includes(t) ? "default" : "secondary"}
                          className="cursor-pointer"
                        >
                          {t}
                        </Badge>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div className="mt-4 grid gap-2">
                  <Label htmlFor="split-size">Cards per deck</Label>
                  <Input
                    id="split-size"
                    type="number"
                    min={1}
                    max={200}
                    value={splitSize}
                    onChange={(e) => setSplitSize(Number(e.target.value) || 20)}
                  />
                </div>
              )}

              {splitPreview &&
                (splitPreview.pieceCount >= 2 ? (
                  <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
                    Creates {splitPreview.pieceCount} decks of {splitPreview.pieceSizes.join(", ")}{" "}
                    cards
                    {splitPreview.cardsLeftOut > 0 &&
                      ` — ${splitPreview.cardsLeftOut} cards would be left out`}
                    . The original deck is replaced — you can undo right after.
                  </p>
                ) : (
                  <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
                    This only makes one deck, so there is nothing to split. Pick more tags or a
                    smaller size.
                  </p>
                ))}
              <Button
                className="mt-4"
                onClick={() => setConfirmSplit(true)}
                disabled={!splitPreview || splitPreview.pieceCount < 2}
              >
                Split deck
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="ml-2"
                onClick={() => {
                  setSplitId("");
                  setSplitTagsPicked([]);
                }}
              >
                <Trash2 className="mr-1.5 size-3.5" /> Clear
              </Button>
            </>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirmMerge}
        onOpenChange={setConfirmMerge}
        title={`Merge ${mergePreview.deckCount} decks?`}
        description={`${mergePreview.sourceCards} cards become ${mergePreview.mergedCards} in “${mergeTitle.trim() || "Merged deck"}”${mergePreview.duplicatesRemoved ? `, removing ${mergePreview.duplicatesRemoved} duplicate copies` : ""}. ${mergePreview.masteredKept} mastered, ${mergePreview.bookmarksKept} bookmarked, ${mergePreview.suspendedKept} paused and ${mergePreview.notesKept} noted cards keep their state. The original decks are replaced; Undo is offered right after.`}
        confirmLabel="Merge decks"
        onConfirm={doMerge}
      />
      <ConfirmDialog
        open={confirmSplit}
        onOpenChange={setConfirmSplit}
        title={splitDeck ? `Split “${splitDeck.title}”?` : "Split deck?"}
        description={
          splitPreview
            ? `This creates ${splitPreview.pieceCount} decks (${splitPreview.pieceSizes.join(", ")} cards) and replaces the original. Review progress, bookmarks, pauses and notes stay with their cards; Undo is offered right after.`
            : undefined
        }
        confirmLabel="Split deck"
        onConfirm={doSplit}
      />
    </div>
  );
}
