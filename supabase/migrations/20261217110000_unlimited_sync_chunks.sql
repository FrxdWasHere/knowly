-- Unlimited sync (17 Dec 2026): chunked cloud library storage.
-- Fred: run once in the Supabase SQL editor. Guarded/idempotent, and safe
-- to re-run if an earlier version of this file already ran (the guard,
-- quota and prune function are replaced; existing manifests are
-- backfilled to their real format_version).
--
-- The library snapshot used to live in one user_app_state jsonb row capped
-- at 10 MB, so a 12.1 MB library (23 decks, 9 courses, 13 modules) could
-- not sync at all. Now oversized snapshots are gzip-compressed client-side
-- and split into ~512 KiB chunks stored here, one row per chunk, under a
-- random generation id. The user_app_state row keeps only a small manifest
-- pointing at the live generation; the manifest flip is the atomic commit.
-- Chunk count is unbounded, so deck/course/module count is unbounded too
-- (the only ceilings left are the project's storage quota, the per-account
-- chunk quota below, and the client's 256 MiB raw-snapshot ceiling, which
-- the writer and reader both enforce).
--
-- Manifests travel array-wrapped (["__knowly_sync", manifest]) so a legacy
-- client, which accepts any plain object as a library, refuses them
-- instead of mistaking one for a mostly empty library. The bare-object
-- form written by the first unlimited-sync build is still recognised here
-- and by the client, and backfilled below.
--
-- Until this runs, a library too large for the legacy row cannot sync:
-- the wrapped manifest is an array and the legacy payload CHECK accepts
-- objects only, and the bare-object form is never written (a legacy
-- client would mistake it for an empty library). The client detects
-- the missing format_version column and stops before writing, naming
-- this migration; local and cloud copies stay untouched. (On a
-- migrated database whose API schema cache is merely stale, the inline
-- compressed envelope still rides out the cache miss.)
--
-- Rollout / rollback: re-run this file BEFORE clients send wrapped
-- manifests against an already-migrated database (the payload CHECK
-- replacement below is what lets them in). Once a wrapped snapshot has
-- committed, the previous unlimited-sync build cannot read it back —
-- it rejects array payloads — so keep a wrapped-capable build
-- available for rollback, or replace the cloud copy with a plain
-- snapshot from a current build before downgrading. Reverting the app
-- alone does not make a wrapped copy readable.

create table if not exists public.user_app_state_chunks (
  user_id uuid not null references auth.users (id) on delete cascade,
  generation uuid not null,
  chunk_index integer not null check (chunk_index >= 0 and chunk_index <= 100000),
  -- Base64 of at most 512 KiB raw, never empty; the check caps abuse
  -- per row and stops empty rows growing the table for free.
  data text not null check (length(data) between 1 and 699052),
  created_at timestamptz not null default now(),
  primary key (user_id, generation, chunk_index)
);

-- Same bounds when the table already exists from an earlier run of this
-- file. NOT VALID: new rows are enforced without failing on any rows
-- already stored.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'user_app_state_chunks_data_nonempty'
       and conrelid = 'public.user_app_state_chunks'::regclass
  ) then
    alter table public.user_app_state_chunks
      add constraint user_app_state_chunks_data_nonempty
      check (length(data) between 1 and 699052) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'user_app_state_chunks_index_bounded'
       and conrelid = 'public.user_app_state_chunks'::regclass
  ) then
    alter table public.user_app_state_chunks
      add constraint user_app_state_chunks_index_bounded
      check (chunk_index >= 0 and chunk_index <= 100000) not valid;
  end if;
end $$;

alter table public.user_app_state_chunks enable row level security;
revoke all on public.user_app_state_chunks from anon, authenticated;

drop policy if exists "Users can read their own sync chunks" on public.user_app_state_chunks;
create policy "Users can read their own sync chunks"
  on public.user_app_state_chunks
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own sync chunks" on public.user_app_state_chunks;
create policy "Users can create their own sync chunks"
  on public.user_app_state_chunks
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own sync chunks" on public.user_app_state_chunks;
create policy "Users can delete their own sync chunks"
  on public.user_app_state_chunks
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, delete on public.user_app_state_chunks to authenticated;

-- Format guard: old clients must never overwrite a chunk manifest.
alter table public.user_app_state
  add column if not exists format_version integer not null default 1;

-- The original table definition requires an object payload
-- (user_app_state_payload_check). Wrapped manifests are arrays, and
-- CHECK constraints run after BEFORE triggers, so without replacing
-- it every wrapped write fails even with the guard trigger in place.
-- Accept plain objects and array-wrapped sync manifests; the separate
-- user_app_state_payload_cap size constraint is untouched. Runs
-- before the backfill so updating a row that already holds a wrapped
-- payload is not rejected by the old check.
alter table public.user_app_state
  drop constraint if exists user_app_state_payload_check;
alter table public.user_app_state
  add constraint user_app_state_payload_check
  check (
    jsonb_typeof(payload) = 'object'
    or (jsonb_typeof(payload) = 'array' and payload ->> 0 = '__knowly_sync')
  );

-- Drop any guard trigger from an earlier run before the backfill: an
-- older guard can reject the backfill's format_version change on a
-- wrapped row. It is recreated below with the current function.
drop trigger if exists user_app_state_format_guard on public.user_app_state;

-- Backfill manifests written before this column existed (or by the first
-- build, whose inline envelopes defaulted to format 1): without this, a
-- legacy client's plain update would leave format_version at 1 and the
-- guard would wave it through over a compressed copy. Runs before the
-- trigger is (re)created so the backfill itself is not guard-checked.
update public.user_app_state
   set format_version = case
         when coalesce(payload -> 1 ->> 'storage', payload ->> 'storage') = 'inline' then 3
         else 2
       end
 where format_version = 1
   and (
     (jsonb_typeof(payload) = 'array' and payload ->> 0 = '__knowly_sync')
     or payload ->> '__knowly_sync' = '2'
   );

create or replace function public.user_app_state_format_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_manifest jsonb;
  v_marker text;
  v_storage text;
  v_generation uuid;
  v_chunk_count integer;
  v_compressed bigint;
  v_raw bigint;
  v_actual_count integer;
  v_min_index integer;
  v_max_index integer;
  v_actual_bytes bigint;
  v_expected_bytes bigint;
begin
  -- Serialize manifest flips with prune_user_app_state_chunks (same lock
  -- key): a prune can never read the old live generation, then delete
  -- the generation a flip has just made live.
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));

  if jsonb_typeof(new.payload) = 'array' and new.payload ->> 0 = '__knowly_sync' then
    v_manifest := new.payload -> 1;
  elsif jsonb_typeof(new.payload) = 'object' then
    v_manifest := new.payload;
  end if;
  v_marker := v_manifest ->> '__knowly_sync';
  v_storage := v_manifest ->> 'storage';

  if new.format_version = 1 then
    if v_marker is not null then
      raise exception 'sync manifest payload requires format_version 2 or 3';
    end if;
    return new;
  end if;
  if v_marker is distinct from '2' then
    raise exception 'format_version % requires a sync manifest payload', new.format_version;
  end if;

  -- Every manifest field must be present and sane; a NULL comparison
  -- must never wave an incomplete manifest through. rawBytes is capped
  -- at the same 256 MiB ceiling the client reader enforces.
  v_raw := (v_manifest ->> 'rawBytes')::bigint;
  v_compressed := (v_manifest ->> 'compressedBytes')::bigint;
  v_chunk_count := (v_manifest ->> 'chunkCount')::integer;
  if v_raw is null or v_raw < 1 or v_raw > 268435456
     or v_compressed is null or v_compressed < 1
     or v_chunk_count is null or v_chunk_count < 1
     or (v_manifest ->> 'sha256') is null
     or (v_manifest ->> 'sha256') !~ '^[0-9a-f]{64}$'
     or v_compressed <= (v_chunk_count - 1)::bigint * 524288
     or v_compressed > v_chunk_count::bigint * 524288 then
    raise exception 'sync manifest fields are missing or implausible';
  end if;

  if new.format_version = 3 then
    if v_storage is distinct from 'inline'
       or jsonb_typeof(v_manifest -> 'data') is distinct from 'array' then
      raise exception 'format_version 3 requires a complete inline envelope';
    end if;
    if jsonb_array_length(v_manifest -> 'data') <> v_chunk_count then
      raise exception 'format_version 3 requires a complete inline envelope';
    end if;
    return new;
  end if;
  if new.format_version <> 2 or v_storage is distinct from 'chunks' then
    raise exception 'unsupported sync format_version %', new.format_version;
  end if;

  -- Flip verification: a manifest may only point at a complete
  -- generation — exact count, positions exactly 0..n-1 (the primary
  -- key makes them distinct), and the exact base64 length the
  -- declared compressed size implies.
  v_generation := (v_manifest ->> 'generation')::uuid;
  if v_generation is null then
    raise exception 'sync manifest has no generation';
  end if;
  select count(*), min(chunk_index), max(chunk_index),
         coalesce(sum(length(data)), 0)
    into v_actual_count, v_min_index, v_max_index, v_actual_bytes
    from public.user_app_state_chunks
   where user_id = new.user_id and generation = v_generation;
  if v_actual_count <> v_chunk_count
     or v_min_index is distinct from 0
     or v_max_index is distinct from v_chunk_count - 1 then
    raise exception 'sync generation incomplete: % of % chunks', v_actual_count, v_chunk_count;
  end if;
  v_expected_bytes := (v_chunk_count - 1)::bigint * 699052
    + ((v_compressed - (v_chunk_count - 1)::bigint * 524288 + 2) / 3) * 4;
  if v_actual_bytes <> v_expected_bytes then
    raise exception 'sync generation size mismatch';
  end if;
  return new;
end;
$$;

drop trigger if exists user_app_state_format_guard on public.user_app_state;
create trigger user_app_state_format_guard
  before insert or update on public.user_app_state
  for each row execute function public.user_app_state_format_guard();

-- Safe reclaim of obsolete generations. With a grace window, deletes
-- every generation except the live one whose newest chunk is older
-- than the grace window, so a generation another device is staging or
-- has just committed is never deleted from under it. With grace 0
-- (erase everywhere) row age plays no part at all: every non-live
-- generation is deleted however recent — or future-dated — its rows
-- are (created_at can be supplied by the account's own inserts, so an
-- age filter would let a future-dated generation survive a confirmed
-- erasure), and the function raises if any non-live generation
-- somehow remains, so a successful return proves every generation
-- present at sweep time is gone. A
-- generation another device is still staging is deleted too; its
-- manifest flip then fails the completeness check instead of
-- resurrecting erased data. The advisory lock (same key as the format
-- guard) serializes this against manifest flips, and the live
-- generation is re-read inside the lock. Called by the client before
-- an upload (freeing quota held by obsolete/abandoned generations so
-- they cannot deadlock sync) and after a flip; erase passes grace 0.
-- The expected account binds the sweep to the account that started
-- it: if the session changed mid-erase, the call fails instead of
-- pruning the new account's chunks while the caller credits the old
-- account's erasure. (auth.uid() already scopes the delete; this is
-- an intent check, not an authorization grant.)
drop function if exists public.prune_user_app_state_chunks(integer);
drop function if exists public.prune_user_app_state_chunks(integer, uuid);
create or replace function public.prune_user_app_state_chunks(
  p_grace_seconds integer,
  p_expected_user uuid,
  p_expected_updated_at timestamptz default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_payload jsonb;
  v_updated_at timestamptz;
  v_manifest jsonb;
  v_live uuid;
  v_deleted integer;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if p_expected_user is distinct from v_user then
    raise exception 'sync cleanup account mismatch';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));
  select payload, updated_at into v_payload, v_updated_at
    from public.user_app_state
   where user_id = v_user;
  -- Erase confirmation binds to the exact empty revision the caller
  -- committed. The advisory lock serializes this check against
  -- manifest flips (the format guard takes the same lock), so a
  -- replacement another device published between the erase write and
  -- this sweep is detected here instead of being swept around while
  -- the caller reports the cloud copy erased. Routine reclaim passes
  -- null and is unaffected.
  if p_expected_updated_at is not null
     and v_updated_at is distinct from p_expected_updated_at then
    raise exception 'sync erase superseded by a newer cloud copy';
  end if;
  if jsonb_typeof(v_payload) = 'array' and v_payload ->> 0 = '__knowly_sync' then
    v_manifest := v_payload -> 1;
  elsif jsonb_typeof(v_payload) = 'object' then
    v_manifest := v_payload;
  end if;
  if v_manifest ->> '__knowly_sync' = '2' and v_manifest ->> 'storage' = 'chunks' then
    v_live := (v_manifest ->> 'generation')::uuid;
  end if;
  delete from public.user_app_state_chunks c
   where c.user_id = v_user
     and (v_live is null or c.generation <> v_live)
     and (
       p_grace_seconds <= 0
       or c.generation in (
         select generation
           from public.user_app_state_chunks
          where user_id = v_user
          group by generation
         having max(created_at) < now() - make_interval(secs => p_grace_seconds)
       )
     );
  get diagnostics v_deleted = row_count;
  if p_grace_seconds <= 0 and exists (
    select 1
      from public.user_app_state_chunks
     where user_id = v_user
       and (v_live is null or generation <> v_live)
  ) then
    raise exception 'sync chunk cleanup incomplete: non-live generations remain';
  end if;
  return v_deleted;
end;
$$;

revoke all on function public.prune_user_app_state_chunks(integer, uuid, timestamptz) from public, anon;
grant execute on function public.prune_user_app_state_chunks(integer, uuid, timestamptz) to authenticated;

-- Delete guard: the live generation can never be deleted directly,
-- by any client path. Takes the same advisory lock as the format
-- guard and the prune function, then re-reads the live pointer, so
-- the check holds at deletion time even against a manifest flip
-- racing the delete. This covers a client discarding a staged
-- generation whose manifest write actually committed (lost
-- response) and any unlocked cleanup. Account deletion is
-- unaffected: delete_my_account removes the user_app_state row
-- before the auth cascade reaches the chunks, so no live generation
-- is found. The prune function's own deletes pass because it only
-- targets non-live generations.
--
-- The lock is taken with pg_try_advisory_xact_lock, never waited on:
-- a direct DELETE already holds its row lock when this row trigger
-- fires, while the prune function takes the advisory lock before its
-- row locks, so waiting here would close a lock-order cycle and
-- Postgres would abort one side as a deadlock. Failing fast instead
-- leaves the prune (which may be an erase's required cleanup) to
-- finish; the direct delete is a best-effort staging discard that
-- the grace-window reclaim collects later, and re-entrant calls from
-- the prune function's own deletes already hold the lock, so the
-- try always succeeds for them.
create or replace function public.user_app_state_chunks_delete_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payload jsonb;
  v_manifest jsonb;
  v_live uuid;
begin
  if not pg_try_advisory_xact_lock(hashtext(old.user_id::text)) then
    raise exception 'sync chunk cleanup in progress; retry the delete';
  end if;
  select payload into v_payload
    from public.user_app_state
   where user_id = old.user_id;
  if jsonb_typeof(v_payload) = 'array' and v_payload ->> 0 = '__knowly_sync' then
    v_manifest := v_payload -> 1;
  elsif jsonb_typeof(v_payload) = 'object' then
    v_manifest := v_payload;
  end if;
  if v_manifest ->> '__knowly_sync' = '2' and v_manifest ->> 'storage' = 'chunks' then
    v_live := (v_manifest ->> 'generation')::uuid;
  end if;
  if v_live is not null and old.generation = v_live then
    raise exception 'cannot delete the live sync generation';
  end if;
  return old;
end;
$$;

drop trigger if exists user_app_state_chunks_delete_guard on public.user_app_state_chunks;
create trigger user_app_state_chunks_delete_guard
  before delete on public.user_app_state_chunks
  for each row execute function public.user_app_state_chunks_delete_guard();

-- Per-user storage quota: RLS stops cross-user access, not self-abuse
-- against the project. 256 MiB of base64 per account is far beyond any
-- real library (Fred's is ~12 MB raw) while bounding a runaway client.
-- Row overhead is charged per chunk and the row count itself is capped,
-- so many tiny rows cannot grow shared storage past the byte quota.
create or replace function public.user_app_state_chunks_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint;
  v_rows bigint;
begin
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));
  select coalesce(sum(length(data) + 256), 0), count(*)
    into v_total, v_rows
    from public.user_app_state_chunks
   where user_id = new.user_id;
  if v_rows >= 8192 then
    raise exception 'sync chunk row quota exceeded for this account';
  end if;
  if v_total + length(new.data) + 256 > 268435456 then
    raise exception 'sync chunk quota exceeded for this account';
  end if;
  return new;
end;
$$;

drop trigger if exists user_app_state_chunks_quota on public.user_app_state_chunks;
create trigger user_app_state_chunks_quota
  before insert on public.user_app_state_chunks
  for each row execute function public.user_app_state_chunks_quota();

notify pgrst, 'reload schema';
