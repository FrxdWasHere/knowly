# Supabase baseline migration — prep (no dump needed yet)

Companion to `docs/supabase-schema-snapshot.md`. Everything below was derived
from this repository alone (client code, hand-maintained generated types,
repo migrations) by `node scripts/supabase-inventory.mjs`. No database was
contacted and no dump was used. The baseline migration itself **cannot** be
authored safely until the owner-run dump in "What Fred must run" is diffed —
column types, defaults, RLS policy text, trigger bodies and publication
membership are not provable from the repo.

## Inventory (repo-provable, 22 Dec 2026, main `c2afba2`)

- Client tables (22): activity_events, bulletin_posts,
  chat_message_reactions, chat_messages, chat_reports, chat_thread_members,
  chat_threads, duels, friendships, league_entries, live_room_players,
  live_rooms, profiles, published_decks, push_subscriptions, share_links,
  streak_race_days, streak_races, study_room_members, study_rooms,
  user_app_state, user_app_state_chunks.
- Client RPCs (22): add_group_member, create_dm_thread, create_group_thread,
  delete_group_thread, delete_message_for_me, delete_my_account,
  edit_message, increment_remix_count, join_live_room_by_code,
  join_study_room_by_code, latest_chat_messages_for_threads,
  leave_group_thread, lookup_profile_by_invite_code,
  lookup_profile_by_username, mark_thread_read, prune_user_app_state_chunks,
  read_shared_resource, remove_group_member, rename_group_thread,
  set_group_icon, set_message_pin, set_thread_muted.
- Realtime `postgres_changes` tables (8): chat_message_reactions,
  chat_messages, chat_threads, friendships, live_room_players, live_rooms,
  study_room_members, study_rooms.
- Storage buckets referenced in code: `knowly-images` (public, predates repo
  migrations), `chat-attachments` (private, created by
  `20261213200000_chat_attachments_private_bucket.sql`).
- Repo migrations (9) create only 3 tables (share_links, user_app_state,
  user_app_state_chunks) and 14 functions (guards/rate-limiters plus
  delete_my_account, increment_remix_count, prune_user_app_state_chunks,
  read_shared_resource).
- Typed tables (29) in `src/integrations/supabase/types.ts` include 8 the
  client never queries directly: decks, link_previews (edge function),
  question_state, questions, quiz_results, sessions, user_progress,
  user_settings. Whether the first seven still exist live, and whether
  anything else writes them, is a dump question — do not drop or recreate
  them on guesswork.

## Gap list (the baseline must create these)

- 19 tables: activity_events, bulletin_posts, chat_message_reactions,
  chat_messages, chat_reports, chat_thread_members, chat_threads, duels,
  friendships, league_entries, live_room_players, live_rooms, profiles,
  published_decks, push_subscriptions, streak_race_days, streak_races,
  study_room_members, study_rooms — with columns (names are in types.ts;
  types/defaults/constraints are not), PKs/FKs, indexes, RLS enabled +
  policies, and realtime publication entries for the 8 realtime tables.
- 18 RPCs: add_group_member, create_dm_thread, create_group_thread,
  delete_group_thread, delete_message_for_me, edit_message,
  join_live_room_by_code, join_study_room_by_code,
  latest_chat_messages_for_threads, leave_group_thread,
  lookup_profile_by_invite_code, lookup_profile_by_username,
  mark_thread_read, remove_group_member, rename_group_thread, set_group_icon,
  set_message_pin, set_thread_muted — plus RLS helper functions the policies
  call (are_friends, has_pending_friendship, is_study_room_member,
  is_live_room_participant, is_thread_member, is_thread_admin,
  shares_group_thread_with, set_updated_at) whose exact set is only
  visible in the dump.
- The `knowly-images` bucket definition (only its policies are in repo).
- Types drift to resolve against the dump: `user_app_state_chunks` is used
  but untyped; `user_app_state` format columns and later chat/profile
  columns postdate the hand-maintained types. Regenerate types after the
  baseline lands; do not hand-edit them to match a guess.

## Scaffold

`supabase/baseline/00000000000000_baseline.SCAFFOLD.sql.txt` is an ordered
checklist skeleton (extensions → tables → indexes → RLS → helpers → RPCs →
triggers → buckets → publication). It deliberately lives **outside**
`supabase/migrations/` and is not runnable SQL: moving it into migrations
before the dump diff would either fail on the live project (objects exist)
or, worse, create a divergent schema on a fresh one. When the dump arrives,
fill each section from the reviewed dump, rename to a real timestamped
migration, and verify against an empty scratch database (the local
PostgreSQL stub approach used for the 5.1 migration: `auth.users` stub,
`auth.uid()`, `supabase_realtime` publication, `authenticated` role).

## What Fred must run (owner-only, private)

Keep every output outside the repo. Any one of these routes suffices;
route 1 is preferred because it is the least manual.

1. Schema-only dump with the Supabase CLI from a linked checkout:
   `supabase db dump --schema-only -f ~/knowly-schema-private.sql`
   (add `--schema public,storage` if the default omits storage policies).
   Do not commit, paste into chat, or attach the file anywhere public.
2. Or, in the Supabase SQL editor, these read-only catalog queries, saving
   each result privately:
   - Tables/columns: `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema='public' order by 1, ordinal_position;`
   - Constraints: `select conrelid::regclass, conname, pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace order by 1,2;`
   - RLS: `select schemaname, tablename, policyname, cmd, roles, qual, with_check from pg_policies where schemaname in ('public','storage') order by 1,2,3;`
     plus `select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r';`
   - Functions: `select proname, pg_get_functiondef(oid) from pg_proc where pronamespace='public'::regnamespace order by 1;`
   - Triggers/indexes: `select tgrelid::regclass, tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal;`
     and `select indexname, indexdef from pg_indexes where schemaname='public';`
   - Realtime: `select schemaname, tablename from pg_publication_tables where pubname='supabase_realtime';`
   - Buckets: `select id, name, public, file_size_limit, allowed_mime_types from storage.buckets;`
   - Migration history: `select version, name from supabase_migrations.schema_migrations order by version;`
     (may error if the history table was never created — that itself is a
     finding worth reporting back.)

Then hand the private file/results to Muse in a private channel, or keep
them and paste only the diff summary. The baseline PR is authored from the
reviewed dump, verified on a scratch database, and only then committed.

## Rules that do not change

- Never commit a raw dump, keys, connection strings, or new copies of the
  project reference. (Note: `supabase/config.toml` already contains a
  project id from the original link; removing it would break the CLI link
  and is Fred's call — flagged, not changed here.)
- Live two-account RLS/RPC behaviour stays **unverified** until run against
  the real project; this prep does not change that.

## Loose SQL warning (added 30 Dec 2026)

The loose `knowly-*.sql` files outside the repo are the de facto schema
definition until the baseline lands, and their applied state is partly
contradictory (see `supabase/baseline/README.md`). Do **not** re-run them
against the live project to "make sure" — several are not idempotent, at
least one is a stale duplicate subset of another, and the combined file
duplicates earlier waves with amendments. Do not commit them as-is as
migrations, and do not delete them yet: they are evidence for the dump-diff.
The full dump-diff procedure (owner-run private dump → diff against the
scaffold → empty-scratch verification → timestamped migration +
`migration repair` → regenerate types → archive the loose files read-only)
lives in `supabase/baseline/README.md`. No baseline DDL may be authored
before the dump: object lists are repo-provable, definitions are not.
