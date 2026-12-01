/**
 * Public Library presentational components (Knowly 5.2).
 *
 * Pure render over props — no effects, no data fetching — so they render
 * with react-dom/server in node tests (the repo has no jsdom / Testing
 * Library). The route page in `src/routes/_authenticated/library.tsx`
 * owns all loading state and calls the data-access layer.
 *
 * Token-driven classes only (`bg-card`, `text-foreground`,
 * `border-border`, …) — no hardcoded colours, so the dark-mode worker can
 * sweep these surfaces at combination.
 */
import { BookOpen, Globe, Repeat, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { ownerDisplayLabel, samplePublishedQuestions } from "@/lib/social/library-logic";
import type { PublishedDeck, PublicProfileSummary } from "@/lib/social/types";

export function PublishedDeckCard({
  deck,
  ownerProfile,
  isMine,
  selected,
  onSelect,
  onRemix,
  remixBusy,
}: {
  deck: PublishedDeck;
  ownerProfile: PublicProfileSummary | null;
  isMine: boolean;
  selected: boolean;
  onSelect: () => void;
  onRemix: () => void;
  remixBusy: boolean;
}) {
  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-card/80 ${
        selected ? "border-primary" : "border-border"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="block w-full px-4 py-3 text-left"
      >
        <h3 className="font-display text-base font-bold leading-snug">{deck.title}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <BookOpen className="size-3.5" aria-hidden />
            {deck.subject || "General"} · {deck.question_count} questions
          </span>
          <span className="inline-flex items-center gap-1">
            <Repeat className="size-3.5" aria-hidden />
            {deck.remix_count} {deck.remix_count === 1 ? "remix" : "remixes"}
          </span>
          <span className="inline-flex items-center gap-1">
            <User className="size-3.5" aria-hidden />
            {isMine ? "You" : ownerDisplayLabel(ownerProfile)}
            {!isMine && ownerProfile?.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
          </span>
        </p>
        {deck.description ? (
          <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
            {deck.description}
          </p>
        ) : null}
        {deck.tags.length > 0 ? (
          <p className="mt-2 flex flex-wrap gap-1.5">
            {deck.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </p>
        ) : null}
      </button>
      <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
        <Button size="sm" variant="outline" onClick={onSelect}>
          {selected ? "Previewing" : "Preview"}
        </Button>
        <Button size="sm" onClick={onRemix} disabled={remixBusy}>
          <Repeat /> {remixBusy ? "Remixing…" : "Remix into my library"}
        </Button>
        {isMine ? (
          <span className="inline-flex items-center gap-1 self-center text-xs text-muted-foreground">
            <Globe className="size-3.5" aria-hidden /> Your published deck
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function PublishedDeckPreview({
  deck,
  ownerProfile,
  isMine,
  onRemix,
  remixBusy,
  onUnpublish,
  unpublishBusy,
  onClose,
}: {
  deck: PublishedDeck;
  ownerProfile: PublicProfileSummary | null;
  isMine: boolean;
  onRemix: () => void;
  remixBusy: boolean;
  onUnpublish: () => void;
  unpublishBusy: boolean;
  onClose: () => void;
}) {
  const samples = samplePublishedQuestions(deck, 3);
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/80">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-display text-lg font-bold leading-snug">{deck.title}</h2>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          {deck.subject || "General"} · {deck.question_count} questions · {deck.remix_count}{" "}
          {deck.remix_count === 1 ? "remix" : "remixes"} · Published by{" "}
          {isMine ? "you" : ownerDisplayLabel(ownerProfile)}
          {!isMine && ownerProfile?.is_verified ? (
            <VerifiedBadge className="ml-1 size-3.5" />
          ) : null}
        </p>
      </div>
      <div className="space-y-4 px-4 py-4">
        {deck.description ? (
          <p className="text-sm leading-6">{deck.description}</p>
        ) : (
          <p className="text-sm leading-6 text-muted-foreground">
            No description — the questions speak for themselves.
          </p>
        )}
        {deck.tags.length > 0 ? (
          <p className="flex flex-wrap gap-1.5">
            {deck.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </p>
        ) : null}
        {samples.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">A taste of what&apos;s inside</h3>
            <ul className="mt-2 space-y-2">
              {samples.map((sample, index) => (
                <li
                  key={`${sample.type}-${index}`}
                  className="rounded-xl border border-border bg-surface px-3 py-2 text-sm leading-6"
                >
                  {sample.question}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              Showing {samples.length} of {deck.question_count} questions — remix the deck to see
              them all.
            </p>
          </div>
        ) : (
          <p className="text-sm leading-6 text-muted-foreground">
            This deck&apos;s saved copy couldn&apos;t be previewed. Remixing may still work — if it
            doesn&apos;t, the deck is damaged on the publisher&apos;s side.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={onRemix} disabled={remixBusy}>
            <Repeat /> {remixBusy ? "Remixing…" : "Remix into my library"}
          </Button>
          {isMine ? (
            <Button variant="outline" onClick={onUnpublish} disabled={unpublishBusy}>
              {unpublishBusy ? "Unpublishing…" : "Unpublish"}
            </Button>
          ) : null}
          <Button variant="outline" onClick={onClose}>
            Close preview
          </Button>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          Remixing copies the deck into your library with fresh question ids — your edits never
          touch the original. The original author is credited in your copy&apos;s title.
        </p>
      </div>
    </section>
  );
}
