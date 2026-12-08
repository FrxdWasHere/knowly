/**
 * Knowly 5.1 social types.
 *
 * These mirror `~/workspace/knowly-5.1-migration.sql` EXACTLY — same table
 * names, same column names, same value unions. If the migration changes,
 * change this file in the same commit. The generated
 * `src/integrations/supabase/types.ts` Database type is extended by hand
 * with the same tables (see the "5.1 — hand-added" block there) so
 * `supabase.from("duels")` etc. are typed; this file is the UI-facing
 * contract the other 5.1 workers build against.
 */

/** Public showcase columns of a profile (what friends / lookups may see). */
export interface SocialProfile {
  id: string;
  username: string | null;
  display_name: string;
  avatar_emoji: string;
  /** data URL of a user-uploaded avatar image, or null. Same shape as local Settings.avatarImage. */
  avatar_image: string | null;
  /** Set only by Fred in the Supabase dashboard; shown as a check mark. */
  is_verified: boolean;
  total_xp: number;
  current_streak: number;
  longest_streak: number;
  grade_level: string;
  school: string;
  created_at: string;
  updated_at: string;
  /**
   * 5.2.1 — Discord-style customization, free for everyone. Nullable text
   * columns on `profiles` (bio, banner, theme_color, avatar_frame,
   * nameplate, profile_effect). Optional here so rows read before the
   * 5.2.1 migration still typecheck — `normalizeProfileCustomization`
   * supplies defaults for anything absent. See profile-customization.ts.
   */
  bio?: string | null;
  /** Banner preset id (see BANNER_PRESETS) or an http(s) image URL. */
  banner?: string | null;
  /** Accent / theme colour, a #rrggbb hex string. */
  theme_color?: string | null;
  avatar_frame?: string | null;
  nameplate?: string | null;
  profile_effect?: string | null;
}

/** What the exact-match lookup RPCs return (subset of SocialProfile). */
export interface PublicProfileSummary {
  id: string;
  username: string | null;
  display_name: string;
  avatar_emoji: string;
  avatar_image: string | null;
  /** Set only by Fred in the Supabase dashboard; shown as a check mark. */
  is_verified: boolean;
  total_xp: number;
  current_streak: number;
  longest_streak: number;
  grade_level: string;
  school: string;
  /**
   * True when this is the stand-in for a missing profile row (Item 80):
   * the stats are unknown, not zero — the Friends page hides the XP /
   * streak line instead of smearing a real friend with fake zeroes.
   */
  statsUnknown?: boolean;
  /** 5.2.1 customization — same columns as SocialProfile; the lookup RPCs only return these once the 5.2.1 migration updates them. */
  bio?: string | null;
  banner?: string | null;
  theme_color?: string | null;
  avatar_frame?: string | null;
  nameplate?: string | null;
  profile_effect?: string | null;
}

export type FriendshipStatus = "pending" | "accepted" | "declined" | "blocked";

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  updated_at: string;
}

export type DuelStatus = "pending" | "active" | "completed" | "declined" | "expired";

/** One side's posted result for a duel. */
export interface DuelResult {
  score: number;
  /** Total questions played; normally equals the duel's question_count. */
  total: number;
  /** Total time for the attempt, milliseconds. Tie-break: lower wins. */
  time_ms: number;
  /** Hints used. Final tie-break: fewer wins. */
  hints_used: number;
}

export interface Duel {
  id: string;
  challenger_id: string;
  challenged_id: string;
  /** Share-link resource id (or local deck id) of the deck snapshot both sides play. */
  deck_snapshot_id: string;
  deck_title: string;
  question_count: number;
  /** Seed both sides use so they face the same questions (choices still shuffle per player). */
  seed: string;
  status: DuelStatus;
  challenger_score: number | null;
  challenger_time_ms: number | null;
  challenger_hints_used: number;
  challenger_completed_at: string | null;
  challenged_score: number | null;
  challenged_time_ms: number | null;
  challenged_hints_used: number;
  challenged_completed_at: string | null;
  /** Winner's user id; null on a dead tie (same score, time and hints). */
  winner_id: string | null;
  /** Duels expire 7 days after creation (default in the migration). */
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export type LiveRoomStatus = "lobby" | "active" | "finished";

export interface LiveRoom {
  id: string;
  /** 6-char join code, unambiguous alphabet (no 0/O, 1/I/L). */
  code: string;
  host_id: string;
  deck_snapshot_id: string;
  deck_title: string;
  question_count: number;
  seed: string;
  status: LiveRoomStatus;
  current_question_index: number;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

/** One answer inside LiveRoomPlayer.answers (JSONB array). */
export interface LiveRoomAnswer {
  questionIndex: number;
  correct: boolean;
  /** Milliseconds this player took on this question. */
  timeMs: number;
}

export interface LiveRoomPlayer {
  id: string;
  room_id: string;
  user_id: string;
  display_name: string;
  score: number;
  correct_count: number;
  answers: LiveRoomAnswer[];
  joined_at: string;
  last_seen_at: string;
  left_at: string | null;
}

/** One weekly XP tally. week_start is the Monday (YYYY-MM-DD) the week begins. */
export interface LeagueEntry {
  id: string;
  user_id: string;
  week_start: string;
  xp: number;
  created_at: string;
  updated_at: string;
}

/** A ranked league row: the entry plus its computed rank (ties share a rank). */
export interface LeagueStanding {
  user_id: string;
  xp: number;
  /** 1-based rank; equal XP shares the same rank (competition ranking). */
  rank: number;
}

export type ActivityActionType =
  | "quiz_completed"
  | "deck_finished"
  | "streak_milestone"
  | "duel_completed"
  | "duel_won"
  | "level_up"
  | "deck_published"
  | "live_room"
  /** Feature 138: a rivalry season ended (result_ref = "YYYY-MM" season key). */
  | "rivalry_season_ended"
  /** Feature 140: a study room closed with a recap (deck_title = room title, score = focus minutes). */
  | "study_room_recap";

export interface ActivityEvent {
  id: string;
  user_id: string;
  action_type: ActivityActionType;
  deck_title: string | null;
  deck_snapshot_id: string | null;
  duel_id: string | null;
  /** Local quiz result id, when the event came from a quiz. */
  result_ref: string | null;
  score: number | null;
  percentage: number | null;
  xp_earned: number | null;
  created_at: string;
}

export type StreakRaceStatus = "pending" | "active" | "completed" | "cancelled";

export interface StreakRace {
  id: string;
  player_a_id: string;
  player_b_id: string;
  /** 7 | 14 | 30 days. */
  duration_days: 7 | 14 | 30;
  status: StreakRaceStatus;
  started_at: string | null;
  ends_at: string | null;
  winner_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface StreakRaceDay {
  id: string;
  race_id: string;
  user_id: string;
  /** YYYY-MM-DD (local calendar day). */
  day: string;
  completed: boolean;
  completed_at: string | null;
}

/** One row of `published_decks` (Knowly 5.2 public library). */
export interface PublishedDeck {
  id: string;
  owner_id: string;
  title: string;
  subject: string;
  description: string;
  tags: string[];
  question_count: number;
  /**
   * Full deck snapshot, same shape as `share_links.payload` (a
   * `ShareSnapshot` once parsed — see `parsePublishedDeckPayload` in
   * library-logic.ts). Typed as Json here because rows arrive unvalidated
   * from Supabase; never trust it without parsing.
   */
  payload: import("@/integrations/supabase/types").Json;
  /** Local deck id it was published from, or null. */
  source_deck_id: string | null;
  /** Published deck this one was remixed from, or null (attribution chain). */
  remixed_from: string | null;
  remix_count: number;
  created_at: string;
  updated_at: string;
}

/* ------------------------------------------------------------------ */
/* Knowly 5.2 — chat + study rooms (migration: knowly-5.2-migration.sql, */
/* shapes per ~/workspace/knowly-5.2-schema-contract.md).               */
/* ------------------------------------------------------------------ */

export type ChatThreadKind = "dm" | "group";

export interface ChatThread {
  id: string;
  kind: ChatThreadKind;
  /** Group name; null for DMs. */
  title: string | null;
  /** Group icon image URL (5.2.3 migration column); null = initial tile. */
  icon_image?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type LibrarySort = "recent" | "most-remixed";

export interface ListPublishedDecksOptions {
  sort?: LibrarySort;
  /** Exact subject match; omit for all subjects. */
  subject?: string;
  /** Text search over published deck titles and descriptions; omit for no search. */
  q?: string;
  /** 0-based page. Defaults to 0. */
  page?: number;
  /** Defaults to LIBRARY_PAGE_SIZE (20). */
  pageSize?: number;
}

/** One page of the public library, with totals for pagination. */
export interface PublishedDeckPage {
  decks: PublishedDeck[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ChatThreadMember {
  thread_id: string;
  user_id: string;
  role: "member" | "admin";
  joined_at: string;
  /** Server-side read marker (chat features); null = never read. */
  last_read_at?: string | null;
  /** True when the member muted this thread (chat features). */
  muted?: boolean;
}

/** Message kind (chat features); "text" when absent (pre-migration rows). */
export type ChatMessageKind = "text" | "image" | "video" | "file" | "voice" | "sticker" | "gif";

export interface ChatMessageAttachmentMeta {
  name?: string;
  size_bytes?: number;
  mime?: string;
  /** Voice-note length, milliseconds. */
  duration_ms?: number;
  width?: number;
  height?: number;
}

export interface ChatMessageForwardedFrom {
  sender_id: string;
  thread_id: string;
  message_id: string;
}

export interface ChatMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  /** Text only in v1, 1–2000 chars. */
  body: string;
  created_at: string;
  /** Quoted reply: the message this one answers (chat features). */
  reply_to_message_id?: string | null;
  /** Set when the sender edits the message (chat features). */
  edited_at?: string | null;
  /** User ids who hid this message for themselves only (delete-for-me). */
  deleted_for?: string[];
  /** Message kind (chat features); "text" when absent. */
  kind?: ChatMessageKind;
  /** Attachment URL for image/video/file/voice/sticker/gif messages. */
  attachment_url?: string | null;
  /** Attachment details (name, size, mime, duration, dimensions). */
  attachment_meta?: ChatMessageAttachmentMeta;
  /** Set when this message was forwarded from another thread. */
  forwarded_from?: ChatMessageForwardedFrom | null;
  /** Set when the message is pinned in its thread. */
  pinned_at?: string | null;
  /** Who pinned it. */
  pinned_by?: string | null;
}

/** One emoji reaction on a message (chat features). */
export interface ChatMessageReaction {
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

/** A spam/abuse report (chat features). */
export interface ChatReport {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  message_id: string | null;
  thread_id: string | null;
  reason: string;
  created_at: string;
}

/**
 * A thread as the chat list shows it: the thread row, the ids of its
 * members (for display names), and its latest message, if any.
 * `last_message_at` drives ordering (newest first; threads with no
 * messages sort last).
 */
export interface ChatThreadSummary {
  thread: ChatThread;
  member_ids: string[];
  latest_message: ChatMessage | null;
  last_message_at: string | null;
}

export interface BulletinPost {
  id: string;
  author_id: string;
  /** Text only in v1, 1–1000 chars. */
  body: string;
  created_at: string;
  updated_at: string;
}

export type StudyRoomStatus = "open" | "closed";

export interface StudyRoom {
  id: string;
  /** 6-char join code, same unambiguous alphabet as invite codes. */
  code: string;
  host_id: string;
  title: string;
  /** Shared focus block length, 5–120 minutes. */
  focus_minutes: number;
  /** Set when the host starts a focus block; null until then. */
  focus_started_at: string | null;
  status: StudyRoomStatus;
  created_at: string;
  updated_at: string;
}

export interface StudyRoomMember {
  room_id: string;
  user_id: string;
  display_name: string;
  /** What the person is studying (presence text), ≤ 200 chars. */
  studying: string;
  joined_at: string;
  /** Heartbeat while the room page is open; older than 3 min = away. */
  last_seen: string;
}
