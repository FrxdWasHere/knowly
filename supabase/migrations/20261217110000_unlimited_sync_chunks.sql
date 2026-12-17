-- Unlimited sync (17 Dec 2026): chunked cloud library storage.
-- Fred: run once in the Supabase SQL editor. Guarded/idempotent.
--
-- The library snapshot used to live in one user_app_state jsonb row capped
-- at 10 MB, so a 12.1 MB library (23 decks, 9 courses, 13 modules) could
-- not sync at all. Now oversized snapshots are gzip-compressed client-side
-- and split into ~512 KiB chunks stored here, one row per chunk, under a
-- random generation id. The user_app_state row keeps only a small manifest
-- pointing at the live generation; the manifest flip is the atomic commit.
-- Chunk count is unbounded, so deck/course/module count is unbounded too
-- (the only ceiling left is the project's storage quota).
--
-- Until this runs, the client falls back to an inline compressed envelope
-- in the legacy row whenever the compressed library fits 10 MB.

create table if not exists public.user_app_state_chunks (
  user_id uuid not null references auth.users (id) on delete cascade,
  generation uuid not null,
  chunk_index integer not null check (chunk_index >= 0),
  -- Base64 of at most 512 KiB raw; the check caps abuse per row.
  data text not null check (length(data) <= 699052),
  created_at timestamptz not null default now(),
  primary key (user_id, generation, chunk_index)
);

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

create or replace function public.user_app_state_format_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_marker text := new.payload ->> '__knowly_sync';
  v_storage text := new.payload ->> 'storage';
  v_generation uuid;
  v_chunk_count integer;
  v_compressed bigint;
  v_actual_count integer;
  v_actual_bytes bigint;
begin
  if new.format_version = 1 then
    if v_marker is not null then
      raise exception 'sync manifest payload requires format_version 2 or 3';
    end if;
    return new;
  end if;
  if v_marker is distinct from '2' then
    raise exception 'format_version % requires a sync manifest payload', new.format_version;
  end if;
  if new.format_version = 3 then
    if v_storage is distinct from 'inline' then
      raise exception 'format_version 3 requires inline storage';
    end if;
    return new;
  end if;
  if new.format_version <> 2 or v_storage is distinct from 'chunks' then
    raise exception 'unsupported sync format_version %', new.format_version;
  end if;
  -- Flip verification: a manifest may only point at a complete generation.
  v_generation := (new.payload ->> 'generation')::uuid;
  v_chunk_count := (new.payload ->> 'chunkCount')::integer;
  v_compressed := (new.payload ->> 'compressedBytes')::bigint;
  select count(*), coalesce(sum(length(data)), 0)
    into v_actual_count, v_actual_bytes
    from public.user_app_state_chunks
   where user_id = new.user_id and generation = v_generation;
  if v_actual_count <> v_chunk_count then
    raise exception 'sync generation incomplete: % of % chunks', v_actual_count, v_chunk_count;
  end if;
  -- Base64 length is between compressedBytes and 4/3 of it (per chunk).
  if v_actual_bytes < v_compressed or v_actual_bytes > v_compressed * 4 / 3 + v_chunk_count * 4 then
    raise exception 'sync generation size mismatch';
  end if;
  return new;
end;
$$;

drop trigger if exists user_app_state_format_guard on public.user_app_state;
create trigger user_app_state_format_guard
  before insert or update on public.user_app_state
  for each row execute function public.user_app_state_format_guard();

-- Per-user storage quota: RLS stops cross-user access, not self-abuse
-- against the project. 256 MiB of base64 per account is far beyond any
-- real library (Fred's is ~12 MB raw) while bounding a runaway client.
create or replace function public.user_app_state_chunks_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint;
begin
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));
  select coalesce(sum(length(data)), 0) into v_total
    from public.user_app_state_chunks
   where user_id = new.user_id;
  if v_total + length(new.data) > 268435456 then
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
