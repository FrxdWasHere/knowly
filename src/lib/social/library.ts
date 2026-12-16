/**
 * Public deck library data access (Knowly 5.2).
 *
 * The library is the one social surface that is public by design: any
 * signed-in user can browse published decks (RLS SELECT to `authenticated`),
 * but INSERT / UPDATE / DELETE are owner-only. Search is a substring
 * match over the published decks' own title and description (see
 * `buildLibrarySearchOr` in library-logic.ts for the escaping — raw
 * interpolation into PostgREST `.or()` breaks on reserved characters).
 * There is no author search: published_decks carries only an owner_id,
 * and profiles are RLS-hidden for strangers, so no client query can
 * match an author name without a server-side change.
 *
 * Every function returns a SocialResult and never throws for an expected
 * failure (see social-client.ts): `{ ok: false, error: "unavailable" }`
 * when Supabase is unconfigured, `"signed-out"` with no session.
 *
 * Remix flow (contract): read the row → build a local deck copy from the
 * `payload` snapshot with `createViewerDeckCopy` (fresh question ids) →
 * save it locally with attribution in its title/description and
 * `remixed_from` recorded on the local deck so a re-publish carries the
 * chain → bump `remix_count` via the `increment_remix_count` RPC. The
 * counter bump is best-effort: a failed bump never fails a remix that
 * already landed in the local library.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { createId } from "@/lib/id";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { buildDeckShareSnapshot, createViewerDeckCopy } from "@/lib/share-content";
import type { Deck } from "@/lib/types";
import { logActivityEvent } from "./activity";
import {
  buildLibrarySearchOr,
  buildRemixDescription,
  buildRemixTitle,
  distinctLibrarySubjects,
  LIBRARY_PAGE_SIZE,
  libraryPageCount,
  normalizeLibrarySubject,
  ownerLabelForRemix,
  parsePublishedDeckPayload,
  validatePublishInput,
} from "./library-logic";
import { getProfilesByIds } from "./profiles";
import type { ListPublishedDecksOptions, PublishedDeck, PublishedDeckPage } from "./types";

/**
 * Browse the library: newest first, or most-remixed first. Subject is an
 * exact match; `q` is a substring search over title and description;
 * page is 0-based; 20 decks per page. Signed-in users only —
 * the table's SELECT policy is `authenticated`.
 */
export async function listPublishedDecks(
  options: ListPublishedDecksOptions = {},
): Promise<SocialResult<PublishedDeckPage>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const sort = options.sort ?? "recent";
  const page = Math.max(0, options.page ?? 0);
  const pageSize = Math.max(1, options.pageSize ?? LIBRARY_PAGE_SIZE);
  const subject = normalizeLibrarySubject(options.subject ?? "");
  // Metadata columns only: the list view never reads the full deck
  // payload, and shipping 20 payloads per page is the library's
  // biggest download. Remix fetches the single row separately.
  let query = client
    .from("published_decks")
    .select(
      "id, owner_id, title, subject, description, tags, question_count, source_deck_id, remixed_from, remix_count, created_at, updated_at",
      { count: "exact" },
    );
  if (subject) query = query.eq("subject", subject);
  const searchOr = buildLibrarySearchOr(options.q ?? "");
  if (searchOr) query = query.or(searchOr);
  query =
    sort === "most-remixed"
      ? query.order("remix_count", { ascending: false }).order("created_at", { ascending: false })
      : query.order("created_at", { ascending: false });
  const result = await query.range(page * pageSize, (page + 1) * pageSize - 1);
  if (result.error) return wrapQuery(result) as SocialResult<PublishedDeckPage>;
  const decks = (result.data ?? []) as PublishedDeck[];
  const total = result.count ?? decks.length;
  return {
    ok: true,
    data: {
      decks,
      page,
      pageSize,
      total,
      totalPages: libraryPageCount(total, pageSize),
    },
  };
}

/**
 * Every subject with at least one published deck, sorted. PostgREST has
 * no DISTINCT select, so the subject column is fetched (up to 1000 rows
 * of a single short column) and deduped — the Subject dropdown must list
 * subjects from the whole library, not just the current page (item 94).
 */
export async function listPublishedSubjects(): Promise<SocialResult<string[]>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("published_decks")
    .select("subject")
    .not("subject", "is", null)
    .order("subject", { ascending: true })
    .limit(1000);
  if (result.error) return wrapQuery(result) as SocialResult<string[]>;
  const rows = (result.data ?? []) as { subject: string | null }[];
  return { ok: true, data: distinctLibrarySubjects(rows.map((row) => row.subject)) };
}

/** One published deck by id, or a not-found error. */
export async function getPublishedDeck(id: string): Promise<SocialResult<PublishedDeck>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("published_decks").select("*").eq("id", id).maybeSingle();
  if (result.error) return wrapQuery(result) as SocialResult<PublishedDeck>;
  if (!result.data) {
    return socialError("not-found", "That deck isn't in the public library anymore.");
  }
  return { ok: true, data: result.data as PublishedDeck };
}

/**
 * My published row for a local deck, if I published it (by source_deck_id).
 * Null when never published. Powers the Publish/Unpublish toggle on the
 * deck detail page.
 */
export async function getPublishedBySourceDeck(
  sourceDeckId: string,
): Promise<SocialResult<PublishedDeck | null>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("published_decks")
    .select("*")
    .eq("source_deck_id", sourceDeckId)
    .eq("owner_id", auth.userId)
    .maybeSingle();
  if (result.error) return wrapQuery(result) as SocialResult<PublishedDeck | null>;
  return { ok: true, data: (result.data ?? null) as PublishedDeck | null };
}

/**
 * Publish a local deck. Idempotent per deck: publishing a deck that is
 * already listed updates its row in place (same id, remix_count kept)
 * instead of creating a duplicate listing. A remix keeps its attribution
 * chain: pass `remixedFromPublishedId` (or set it on the deck — remixDeck
 * does) and the row records it. Only a fresh publish logs a
 * `deck_published` activity event, and only best-effort — a failed feed
 * write never fails the publish.
 */
export async function publishDeck(
  deck: Deck,
  opts: { remixedFromPublishedId?: string } = {},
): Promise<SocialResult<PublishedDeck>> {
  const validation = validatePublishInput({
    title: deck.title,
    description: deck.description,
    tags: deck.tags,
    questionCount: deck.questions.length,
  });
  if (!validation.ok) return socialError("unknown", validation.error);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const payload = buildDeckShareSnapshot(deck);
  const remixedFrom = opts.remixedFromPublishedId ?? deck.remixedFromPublishedId ?? null;

  const existing = await getPublishedBySourceDeck(deck.id);
  if (!existing.ok) return existing as SocialResult<PublishedDeck>;
  if (existing.data) {
    const update: TablesUpdate<"published_decks"> = {
      title: deck.title.trim(),
      subject: deck.subject,
      description: deck.description ?? "",
      tags: deck.tags.slice(0, 10),
      question_count: deck.questions.length,
      payload,
    };
    if (remixedFrom) update.remixed_from = remixedFrom;
    const updated = await client
      .from("published_decks")
      .update(update)
      .eq("id", existing.data.id)
      .eq("owner_id", auth.userId)
      .select("*")
      .single();
    return wrapQuery(
      updated,
      "Could not update the published deck.",
    ) as SocialResult<PublishedDeck>;
  }

  const inserted = await client
    .from("published_decks")
    // Upsert on the (owner_id, source_deck_id) unique index (migration
    // section 1): a concurrent publish racing this one resolves into the
    // same row instead of duplicating the listing. Only columns in this
    // payload are written on conflict, so remix_count is untouched.
    .upsert(
      {
        owner_id: auth.userId,
        title: deck.title.trim(),
        subject: deck.subject,
        description: deck.description ?? "",
        tags: deck.tags.slice(0, 10),
        question_count: deck.questions.length,
        payload,
        source_deck_id: deck.id,
        remixed_from: remixedFrom,
      },
      { onConflict: "owner_id,source_deck_id" },
    )
    .select("*")
    .single();
  const created = wrapQuery(inserted, "Could not publish the deck.") as SocialResult<PublishedDeck>;
  if (created.ok) {
    // Best-effort: the publish already succeeded; a feed failure is invisible.
    void logActivityEvent({
      action_type: "deck_published",
      deck_title: deck.title,
      deck_snapshot_id: created.data.id,
    }).catch(() => undefined);
  }
  return created;
}

/**
 * Take my deck out of the public library (owner-only delete). Remixes
 * other students already saved are untouched — they are their own decks
 * now. Returns not-found when the row is already gone.
 */
export async function unpublishDeck(publishedId: string): Promise<SocialResult<void>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("published_decks")
    .delete()
    .eq("id", publishedId)
    .eq("owner_id", auth.userId)
    .select("id")
    .maybeSingle();
  if (result.error) return wrapQuery(result) as SocialResult<void>;
  if (!result.data) {
    return socialError("not-found", "That deck isn't in the public library anymore.");
  }
  return { ok: true, data: undefined };
}

/**
 * Remix a published deck into my library: fresh question ids via
 * `createViewerDeckCopy`, attribution in the title (`"<title> (remix of
 * @owner)"`, or `"<title> (remix)"` when the owner is a stranger whose
 * profile RLS hides) and description, a `remix` tag, and
 * `remixedFromPublishedId` on the local deck so re-publishing records
 * `remixed_from`. The remix count bump is best-effort (see module doc).
 */
export async function remixDeck(
  publishedId: string,
  addDeck: (deck: Deck) => void,
): Promise<SocialResult<Deck>> {
  const row = await getPublishedDeck(publishedId);
  if (!row.ok) return row;
  const published = row.data;
  const snapshot = parsePublishedDeckPayload(published.payload);
  if (!snapshot) {
    return socialError(
      "unknown",
      "That published deck is damaged and can't be remixed — its saved copy doesn't parse.",
    );
  }
  // Best-effort owner lookup: strangers' profiles are hidden by RLS, so a
  // missing profile is normal, not an error — the title just drops the name.
  const owner = await getProfilesByIds([published.owner_id]);
  const ownerLabel = owner.ok ? ownerLabelForRemix(owner.data[0] ?? null) : null;

  const copy = createViewerDeckCopy(
    { title: published.title, resourceType: "deck", payload: snapshot },
    createId(),
  );
  if (!copy.ok) return socialError("unknown", copy.error);
  const deck = copy.deck;
  deck.title = buildRemixTitle(published.title, ownerLabel);
  deck.description = buildRemixDescription(published.title, published.description, ownerLabel);
  deck.tags = [...new Set([...deck.tags, "remix"])];
  deck.remixedFromPublishedId = published.id;
  addDeck(deck);

  const client = getSocialClient();
  if (client) {
    const bumped = await client.rpc("increment_remix_count", {
      p_published_id: published.id,
    });
    if (bumped.error) {
      // Best-effort only: the remix already landed locally.
      console.warn("[library] remix count bump failed:", bumped.error.message);
    }
  }
  return { ok: true, data: deck };
}
