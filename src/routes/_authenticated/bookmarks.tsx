import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Bookmark, ChevronDown, NotebookPen, Star, X } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { MathText } from "@/components/math/math-text";
import { QuestionRationales } from "@/components/questions/question-rationales";
import { Textarea } from "@/components/ui/textarea";
import { useKnowly } from "@/store/knowly";
import { TYPE_LABELS } from "@/lib/answers";
import { displayAnswer } from "@/lib/interactive";
import { cn } from "@/lib/utils";
import type { Deck } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/bookmarks")({
  head: () => ({
    meta: [
      { title: "Bookmarks & Notes — Knowly" },
      {
        name: "description",
        content:
          "One hub for every starred card and personal note across all decks — review, edit and jump straight back into practice.",
      },
      { property: "og:title", content: "Bookmarks & Notes — Knowly" },
      {
        property: "og:description",
        content: "Every starred card and personal note in one offline hub.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <BookmarksPage />
    </AppPage>
  ),
});

type Entry = {
  deckId: string;
  deckTitle: string;
  deckColor: string;
  q: Deck["questions"][number];
  note: string;
  bookmarked: boolean;
};

function BookmarksPage() {
  const { state, updateDeck } = useKnowly();
  const [tab, setTab] = useState<"starred" | "notes">("starred");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    for (const deck of state.decks) {
      for (const q of deck.questions) {
        const bookmarked = deck.bookmarks.includes(q.id);
        const note = deck.notes[q.id] ?? "";
        if (bookmarked || note.trim()) {
          out.push({
            deckId: deck.id,
            deckTitle: deck.title,
            deckColor: deck.color,
            q,
            note,
            bookmarked,
          });
        }
      }
    }
    return out;
  }, [state.decks]);

  const starred = entries.filter((e) => e.bookmarked);
  const noted = entries.filter((e) => e.note.trim());
  const list = tab === "starred" ? starred : noted;

  const toggleBookmark = (deckId: string, questionId: string) => {
    const deck = state.decks.find((d: Deck) => d.id === deckId);
    if (!deck) return;
    const previous = deck.bookmarks;
    updateDeck(deckId, {
      bookmarks: previous.filter((id) => id !== questionId),
    });
    // One tap on the star used to silently unstar — offer the way back.
    toast.success("Bookmark removed", {
      action: {
        label: "Undo",
        onClick: () => updateDeck(deckId, { bookmarks: previous }),
      },
    });
  };

  const saveNote = (deckId: string, questionId: string) => {
    const deck = state.decks.find((d: Deck) => d.id === deckId);
    if (!deck) return;
    const key = `${deckId}:${questionId}`;
    const text = (drafts[key] ?? "").trim();
    const notes = { ...deck.notes };
    if (text) notes[questionId] = text;
    else delete notes[questionId];
    setDrafts((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });
    updateDeck(deckId, { notes });
    toast.success(text ? "Note saved" : "Note cleared");
  };

  const deleteNote = (deckId: string, questionId: string) => {
    const deck = state.decks.find((d: Deck) => d.id === deckId);
    if (!deck) return;
    const key = `${deckId}:${questionId}`;
    const previousNotes = deck.notes;
    const notes = { ...deck.notes };
    delete notes[questionId];
    setDrafts((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });
    updateDeck(deckId, { notes });
    toast.success("Note deleted", {
      action: {
        label: "Undo",
        onClick: () => updateDeck(deckId, { notes: previousNotes }),
      },
    });
  };

  const chip = (active: boolean) =>
    cn(
      "press min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors",
      active
        ? "border-primary/40 bg-primary/10 text-primary"
        : "border-border bg-surface text-muted-foreground shadow-sheet hover:border-primary/40 hover:text-foreground",
    );

  return (
    <div>
      <PageHeader
        eyebrow="Library"
        title="Bookmarks & Notes"
        description="Everything you've starred or written about, across every deck — reread it, reword it, or clear it out."
        action={
          <span className="chip px-3.5 py-2">
            <Star className="size-3.5" aria-hidden /> {starred.length} starred ·{" "}
            <NotebookPen className="size-3.5" aria-hidden /> {noted.length} noted
          </span>
        }
      />

      <div
        className="panel-quiet mb-6 flex flex-wrap items-center gap-2 p-3 sm:px-4"
        role="group"
        aria-label="Bookmarks and notes"
      >
        <button
          type="button"
          aria-pressed={tab === "starred"}
          onClick={() => setTab("starred")}
          className={chip(tab === "starred")}
        >
          <Bookmark className="mr-1.5 inline size-3.5" aria-hidden /> Starred cards (
          {starred.length})
        </button>
        <button
          type="button"
          aria-pressed={tab === "notes"}
          onClick={() => setTab("notes")}
          className={chip(tab === "notes")}
        >
          <NotebookPen className="mr-1.5 inline size-3.5" aria-hidden /> Notes ({noted.length})
        </button>
        {starred.length > 0 && (
          <Link
            to="/quiz"
            search={{ bookmarkedOnly: true }}
            className="press ml-auto inline-flex min-h-11 items-center rounded-full border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
          >
            Quiz my starred cards
          </Link>
        )}
      </div>

      <div key={tab} className="anim-fade-in">
        {list.length === 0 ? (
          <div className="empty-state">
            <span className="icon-tile size-14 bg-primary/10 text-primary">
              <Bookmark className="size-6" aria-hidden />
            </span>
            <p className="font-display text-xl font-semibold text-foreground">
              {tab === "starred" ? "No starred cards yet" : "No notes yet"}
            </p>
            <p className="max-w-md text-sm leading-6">
              {tab === "starred"
                ? "Star a card while studying or in the Card Browser and it will wait for you here."
                : "Write a note on any card — from its deck page or the Card Browser — and it lands here."}
            </p>
          </div>
        ) : (
          <section className="panel divide-y divide-border overflow-hidden p-0">
            {list.map(({ deckId, deckTitle, deckColor, q, note }) => {
              const key = `${deckId}:${q.id}`;
              const isOpen = expanded === key;
              const draft = drafts[key];
              return (
                <div
                  key={key}
                  className={cn(
                    "transition-colors",
                    isOpen ? "bg-primary/5" : "hover:bg-surface-2",
                  )}
                >
                  <div className="flex items-start gap-2 px-3 py-2 sm:px-4">
                    {tab === "starred" ? (
                      <button
                        type="button"
                        onClick={() => toggleBookmark(deckId, q.id)}
                        aria-pressed={true}
                        aria-label="Remove bookmark"
                        title="Remove bookmark"
                        className="press grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-hover"
                      >
                        <Bookmark className="size-4 fill-primary text-primary" aria-hidden />
                      </button>
                    ) : (
                      <span className="icon-tile size-11 shrink-0 bg-primary/10 text-primary">
                        <NotebookPen className="size-4" aria-hidden />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : key)}
                      aria-expanded={isOpen}
                      aria-controls={`bookmark-answer-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                      className="press min-h-11 min-w-0 flex-1 rounded-2xl px-2 py-2 text-left"
                    >
                      <p className="truncate text-[15px] font-medium leading-6" title={q.question}>
                        <MathText text={q.question} />
                      </p>
                      {note.trim() && (
                        <p className="mt-1 truncate text-sm italic text-muted-foreground">
                          “{note.trim()}”
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full" style={{ background: deckColor }} />
                          {deckTitle}
                        </span>
                        <span>·</span>
                        <span>{TYPE_LABELS[q.type]}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : key)}
                      aria-expanded={isOpen}
                      aria-controls={`bookmark-answer-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                      aria-label={isOpen ? "Collapse" : "Expand"}
                      className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover"
                    >
                      <ChevronDown
                        className={cn(
                          "size-4 transition-transform motion-reduce:transition-none",
                          isOpen && "rotate-180",
                        )}
                        aria-hidden
                      />
                    </button>
                  </div>
                  {isOpen && (
                    <div
                      id={`bookmark-answer-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                      className="border-t border-border bg-surface-2/60 px-5 py-5 sm:px-6"
                    >
                      <p className="eyebrow">Answer</p>
                      <p className="mt-2 text-[15px] leading-7">
                        <MathText text={displayAnswer(q)} />
                      </p>
                      <QuestionRationales question={q} />
                      <div className="mt-4">
                        <p className="eyebrow">Your note</p>
                        <Textarea
                          value={draft ?? note}
                          onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
                          placeholder="Write anything you want to remember about this card…"
                          className="mt-3 min-h-24"
                          aria-label={`Note for ${q.question}`}
                        />
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => saveNote(deckId, q.id)}
                            disabled={(draft ?? note).trim() === note.trim()}
                            className="press inline-flex min-h-11 items-center rounded-full border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15 disabled:opacity-40"
                          >
                            Save note
                          </button>
                          {(note.trim() || (draft ?? "").trim()) && (
                            <button
                              type="button"
                              onClick={() => deleteNote(deckId, q.id)}
                              className="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2 text-sm text-muted-foreground shadow-sheet transition-colors hover:border-destructive/40 hover:text-destructive"
                            >
                              <X className="size-3" aria-hidden /> Delete note
                            </button>
                          )}
                          <Link
                            to="/decks/$deckId"
                            params={{ deckId }}
                            className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium shadow-sheet transition-colors hover:border-primary/40"
                          >
                            Open deck
                          </Link>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
