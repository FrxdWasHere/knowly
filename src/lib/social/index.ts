/**
 * Knowly 5.1 social layer — public entry point.
 *
 * Backend design + data-access layer only (no UI, no routes, no quiz-engine
 * changes). The contract lives in `types.ts` (mirrors
 * `~/workspace/knowly-5.1-migration.sql` exactly) and the pure rules in the
 * `*-logic` / `usernames` / `invite-codes` / `duel-scoring` modules.
 *
 * Every data-access function returns a `SocialResult` and never throws for
 * an expected failure: `{ ok: false, error: "unavailable" }` when Supabase
 * is unconfigured, `{ ok: false, error: "signed-out" }` when there is no
 * session. Offline solo study keeps working untouched.
 */
export * from "./types";
export * from "./social-client";
export * from "./usernames";
export * from "./invite-codes";
export * from "./profile-customization";
export * from "./duel-scoring";
export * from "./league-logic";
export * from "./room-logic";
export * from "./streak-race-logic";
export * from "./profiles";
export * from "./friendships";
export * from "./duels";
export * from "./rooms";
export * from "./leagues";
export * from "./activity";
export * from "./streak-races";
export * from "./library-logic";
export * from "./library";
export * from "./chat-logic";
export * from "./chat";
export * from "./chat-actions";
export * from "./chat-express";
export * from "./chat-organize";
export * from "./chat-presence";
export * from "./chat-safety";
// NOTE: "./chat-receipts" is deliberately NOT re-exported here — its
// `markThreadRead` (server receipt) collides with `chat-logic`'s
// `markThreadRead` (localStorage marker). Import it by module path.
// (chat features: presence/typing/receipts/actions/media/drafts/search/mute/safety)
export * from "./demo-social";
export * from "./study-room-logic";
export * from "./study-rooms";
export * from "./image-uploads";
