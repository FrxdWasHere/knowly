# Supabase schema snapshot & reconciliation

Snapshot date: 22 Dec 2026, against `main` at `0260213`.
Scope: what this repository proves about the Supabase schema, what it
does not, and how to reconcile the two safely. **This document contains
no project reference, keys, connection strings, or dump content, and
none of those may ever be committed** — a raw `pg_dump` / `supabase db
dump` output stays private, outside the repo, always.

## The headline problem

The live database **cannot be rebuilt from this repository alone**.
`supabase/migrations/` holds nine migrations, but several of them alter
or guard tables that no repo migration creates (`friendships`, `duels`,
`chat_messages`, `profiles`, …). Those objects came from earlier
migrations that were applied manually (SQL editor) during the 5.1/5.2
social waves and the chat-features wave, and were never committed.
`supabase/config.toml` is likewise only a project link stub — there is
no local-dev config (auth, storage, realtime, seed) to run
`supabase start` against.

Until a reviewed baseline migration lands (see "Reconciliation" below),
treat the repo migrations as a **partial changelog**, not a schema.

## What the repo migrations actually create

| Migration | Creates / changes |
| --- | --- |
| `20261124090000_create_user_app_state.sql` | `public.user_app_state` + owner RLS (read/create/update) |
| `20261124135100_create_share_links.sql` | `public.share_links` + owner RLS, `read_shared_resource(text)` RPC |
| `20261127223000_add_custom_share_urls.sql` | `share_links` custom slug column + unique index, `read_shared_resource` replaced |
| `20261208120000_add_lesson_and_cheat_sheet_share_types.sql` | Widens the `share_links.resource_type` check (`lesson`, `cheat_sheet`) |
| `20261213180000_delete_my_account.sql` | `delete_my_account()` RPC (later replaced by the pack-pass migration) |
| `20261213190000_security_fixes.sql` | Guard triggers/functions on `friendships`, `duels`, `streak_races`, `streak_race_days`; insert policies on `live_room_players`, `study_room_members`; `increment_remix_count(uuid)`; rate-limit triggers on `friendships`, `chat_messages`; `share_links` hardening; `read_shared_resource` replaced. Header says it was run manually in the SQL editor |
| `20261213200000_chat_attachments_private_bucket.sql` | Private `chat-attachments` storage bucket + member policies on `storage.objects`; `knowly-images` bucket policies tightened (the bucket itself predates the repo) |
| `20261217090000_pack_pass_audit_fixes.sql` | `friendships_guard` and `delete_my_account` replaced; `profiles_guard` trigger; `user_app_state` payload cap + delete policy; `share_links` slug length; indexes on chat/friendship/duel/activity/published/room tables. Guarded/idempotent, run manually |
| `20261217110000_unlimited_sync_chunks.sql` | `public.user_app_state_chunks` + owner RLS; `user_app_state` format columns; `user_app_state_format_guard`, `prune_user_app_state_chunks(...)`, chunk delete-guard and quota triggers |

Edge functions in repo: `supabase/functions/chat-push`,
`supabase/functions/link-preview`. Their secrets (VAPID keys, service
role) live in Supabase function secrets, never in the repo.

## Objects the client uses that no repo migration creates

Derived from the client code (`from(...)`, `rpc(...)`, realtime
`postgres_changes` subscriptions) cross-checked against the private
manual-migration files. "Private source" means the DDL exists only in
uncommitted manual migrations applied outside this repo; the live
definition has **not** been re-verified against the database for this
snapshot.

Tables (all `public`): `profiles`, `friendships`, `duels`,
`league_entries`, `streak_races`, `streak_race_days`, `study_rooms`,
`study_room_members`, `live_rooms`, `live_room_players`,
`published_decks`, `bulletin_posts`, `activity_events`,
`chat_threads`, `chat_thread_members`, `chat_messages`,
`chat_message_reactions`, `chat_reports`, `push_subscriptions`,
`link_previews`.

RPCs / helper functions: `lookup_profile_by_username`,
`lookup_profile_by_invite_code`, `are_friends`,
`has_pending_friendship`, `join_study_room_by_code`,
`join_live_room_by_code`, `is_study_room_member`,
`is_live_room_participant`, `create_dm_thread`, `create_group_thread`,
`add_group_member`, `remove_group_member`, `leave_group_thread`,
`rename_group_thread`, `set_group_icon`, `delete_group_thread`,
`edit_message`, `delete_message_for_me`, `set_message_pin`,
`mark_thread_read`, `set_thread_muted`, `is_thread_member`,
`is_thread_admin`, `shares_group_thread_with`, `set_updated_at`.

Storage: the public `knowly-images` bucket (avatars, banners, group
icons) predates the repo migrations; only its policies are in repo.

Realtime: the client subscribes to `postgres_changes` on
`chat_messages`, `chat_message_reactions`, `chat_threads`,
`friendships`, `live_rooms`, `live_room_players`, `study_rooms`,
`study_room_members`. Publication membership for those tables is not
recorded in the repo.

## Reconciliation summary (private side, sanitized)

- The uncommitted manual migrations cover three waves: 5.1 social
  (profiles/friendships/duels/leagues/rooms/published decks), 5.2
  follow-ups (streak races, bulletin, activity, push), and chat
  features (threads/messages/reactions/reports/link previews plus the
  group/DM RPC set above). Object names above are the full extent of
  what was taken from them for this snapshot — no SQL was copied.
- Several repo migrations were also applied manually via the SQL
  editor (their headers say so), so `supabase_migrations.schema_migrations`
  on the live project may not reflect them. Migration history in the
  database and migration files in the repo are therefore **both**
  incomplete records; neither alone is authoritative today.
- Known-unverified: exact column types/defaults, RLS policy text,
  trigger bodies, index list, realtime publication membership, and
  storage bucket settings on the live project. The two-account live
  test has also never been run, so RLS/RPC behaviour is verified only
  by reading code, not against the real database.

## How to close the gap (owner-run, in order)

1. Take a **private** schema-only dump of the live project
   (`supabase db dump --schema-only`, or `pg_dump --schema-only`).
   Keep it outside the repo; it can contain policy text and comments
   that should be reviewed before any of it is committed.
2. Diff it against a scratch database built from the repo migrations
   plus the private manual migrations. Every object in the dump that
   the scratch build lacks is part of the missing baseline.
3. Author one reviewed baseline migration (or a small ordered set)
   that creates the missing objects with their RLS policies, triggers,
   indexes, bucket definitions, and realtime publication entries.
   Review it like code: no secrets, no data rows, no project-specific
   identifiers.
4. Verify the full set applies cleanly to an empty scratch database
   and that the client test suite still passes; only then commit.
5. From that point, schema changes land as repo migrations first and
   are applied with the Supabase CLI (`supabase db push`) so the
   database migration history and the repo stay in step. Manual SQL
   editor changes without a matching repo migration re-open this gap.

## Rules that do not change

- Never commit a raw dump, service-role/anon keys, VAPID private keys,
  connection strings, or the project reference in new files.
- Client code must keep working when Supabase is unconfigured
  (local-first); the schema is an optional sync/social layer, never a
  requirement for the library on this device.
- Potato Mode and other device-local choices never enter the schema
  or the synced payload.
