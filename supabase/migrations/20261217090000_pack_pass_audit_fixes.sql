-- Pack pass (17 Dec 2026): Supabase + Trail of Bits audit fixes.
-- Fred: run once in the Supabase SQL editor, after the AIO migration.
-- Everything is guarded/idempotent so a partial re-run is safe.
--
-- 1. Account deletion no longer aborts when someone else blocked you.
-- 2. profiles.is_verified cannot be self-granted via PostgREST.
-- 3. knowly-images bucket gets a raster MIME allowlist + 5 MB cap
--    (was: any signed-in user could host text/html on the storage
--    origin). Confirm no legacy non-image chat files live there first;
--    the cap applies to new uploads only.
-- 4. user_app_state payload cap + owner delete policy.
-- 5. Custom share slugs: minimum 8 chars for new slugs (NOT VALID
--    keeps existing short slugs working).
-- 6. Indexes for FK/RLS/rate-limit query paths (if-not-exists).
-- 7. link_previews: revoke direct authenticated access (edge function
--    writes with the service key; direct writes are cache poisoning).

create or replace function public.friendships_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  -- Service role / dashboard (no auth.uid()) bypasses: Fred administering
  -- rows from the SQL editor must keep working.
  if v_me is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.requester_id <> v_me then
      raise exception 'friendship requester must be the caller';
    end if;
    if new.status not in ('pending', 'blocked') then
      raise exception 'friendship must start pending or blocked';
    end if;
    new.blocked_by := case when new.status = 'blocked' then v_me else null end;
    return new;
  end if;

  if tg_op = 'DELETE' then
    -- Account deletion (delete_my_account sets this GUC; PostgREST
    -- callers cannot set GUCs) may remove rows where someone else
    -- blocked the deleting user, otherwise deletion aborts entirely.
    if current_setting('knowly.account_deletion', true) = v_me::text
       and v_me in (old.requester_id, old.addressee_id) then
      return old;
    end if;
    -- A block can only be lifted by whoever set it. Legacy blocked rows
    -- (blocked_by null, predating this migration) keep the old either-side
    -- behaviour so nobody is bricked by a block of unknown origin.
    if old.status = 'blocked'
       and old.blocked_by is not null
       and old.blocked_by <> v_me then
      raise exception 'only the user who blocked can unblock';
    end if;
    return old;
  end if;

  -- UPDATE
  if v_me not in (old.requester_id, old.addressee_id) then
    raise exception 'not a participant';
  end if;

  -- Party columns are immutable, except the declined-revive direction
  -- swap handled below.
  if (new.requester_id, new.addressee_id) is distinct from
     (old.requester_id, old.addressee_id)
     and not (old.status = 'declined' and new.status = 'pending') then
    raise exception 'friendship parties are immutable';
  end if;

  if old.status = 'blocked' then
    -- Only the blocker may move a blocked row anywhere (client unblocks
    -- by deleting; this covers direct API updates too).
    if old.blocked_by is not null and old.blocked_by <> v_me then
      raise exception 'only the user who blocked can change a blocked friendship';
    end if;
  elsif new.status = 'blocked' then
    -- Either side may block from any non-blocked state.
    new.blocked_by := v_me;
    return new;
  end if;

  if new.status is distinct from old.status then
    if old.status = 'pending' and new.status in ('accepted', 'declined') then
      if v_me <> old.addressee_id then
        raise exception 'only the addressee can accept or decline a request';
      end if;
    elsif old.status = 'declined' and new.status = 'pending' then
      -- Revive: either side may re-request. If the reviver was the
      -- addressee, flip direction so the new requester is the reviver
      -- and accept-by-addressee stays coherent.
      if v_me = old.addressee_id then
        new.requester_id := old.addressee_id;
        new.addressee_id := old.requester_id;
      end if;
    elsif old.status = 'blocked' and new.status in ('pending', 'declined') then
      -- Blocker lifting via update instead of delete; allowed above.
      null;
    else
      raise exception 'invalid friendship transition % -> %', old.status, new.status;
    end if;
  end if;

  if new.status <> 'blocked' then
    new.blocked_by := null;
  end if;
  return new;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  uid uuid := auth.uid();
  target record;
begin
  if uid is null then
    raise exception 'delete_my_account requires a signed-in user';
  end if;

  -- Lets friendships_guard allow removing rows where another user
  -- blocked this account (see pack-pass migration).
  perform set_config('knowly.account_deletion', uid::text, true);

  -- (table, condition) pairs, children before parents where it matters.
  -- The condition is evaluated with $1 = uid.
  for target in
    select * from (values
      ('chat_message_reactions', 'user_id = $1'),
      ('chat_messages',          'sender_id = $1'),
      ('chat_thread_members',    'user_id = $1'),
      ('chat_threads',           'created_by = $1'),
      ('chat_reports',           'reporter_id = $1'),
      ('push_subscriptions',     'user_id = $1'),
      ('activity_events',        'user_id = $1'),
      ('league_entries',         'user_id = $1'),
      ('friendships',            'requester_id = $1 or addressee_id = $1'),
      ('duels',                  'challenger_id = $1 or challenged_id = $1'),
      ('streak_race_days',       'user_id = $1'),
      ('streak_races',           'player_a_id = $1 or player_b_id = $1'),
      ('live_room_players',      'user_id = $1'),
      ('live_rooms',             'host_id = $1'),
      ('study_room_members',     'user_id = $1'),
      ('study_rooms',            'host_id = $1'),
      ('bulletin_posts',         'author_id = $1'),
      ('published_decks',        'owner_id = $1'),
      ('share_links',            'owner_id = $1'),
      ('user_app_state',         'user_id = $1'),
      ('user_progress',          'user_id = $1'),
      ('user_settings',          'user_id = $1'),
      ('quiz_results',           'user_id = $1'),
      ('sessions',               'user_id = $1'),
      ('question_state',         'user_id = $1'),
      ('questions',              'user_id = $1'),
      ('decks',                  'user_id = $1'),
      ('profiles',               'id = $1')
    ) as t(table_name, condition)
  loop
    if to_regclass('public.' || target.table_name) is not null then
      execute format(
        'delete from public.%I where %s',
        target.table_name,
        target.condition
      ) using uid;
    end if;
  end loop;

  -- Uploaded files: banners in the public bucket, chat attachments
  -- in the private bucket (bucket split, 13 Dec 2026). Both layouts
  -- carry the uploader id as the second path segment.
  if to_regclass('storage.objects') is not null then
    delete from storage.objects
    where (bucket_id = 'knowly-images'
           and (storage.foldername(name))[1] = 'banners'
           and (storage.foldername(name))[2] = uid::text)
       or (bucket_id = 'chat-attachments'
           and (storage.foldername(name))[2] = uid::text);
  end if;

  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

-- 2. is_verified guard -------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is not null
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles'
                   and column_name = 'is_verified') then
    execute $fn$
      create or replace function public.profiles_guard()
      returns trigger language plpgsql security definer
      set search_path = public as $body$
      begin
        if auth.uid() is not null then
          if tg_op = 'INSERT' then new.is_verified := false;
          else new.is_verified := old.is_verified; end if;
        end if;
        return new;
      end $body$;
    $fn$;
    execute 'drop trigger if exists profiles_guard on public.profiles';
    execute 'create trigger profiles_guard before insert or update on public.profiles
             for each row execute function public.profiles_guard()';
  end if;
end $$;

-- 3. knowly-images MIME allowlist --------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets
       set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'],
           file_size_limit = 5242880
     where id = 'knowly-images';
  end if;
end $$;

-- 4. user_app_state cap + delete ---------------------------------------
do $$
begin
  if to_regclass('public.user_app_state') is not null then
    if not exists (select 1 from pg_constraint where conname = 'user_app_state_payload_cap') then
      execute 'alter table public.user_app_state add constraint user_app_state_payload_cap
               check (pg_column_size(payload) <= 10485760) not valid';
    end if;
    execute 'drop policy if exists "Users can delete their own app state" on public.user_app_state';
    execute 'create policy "Users can delete their own app state" on public.user_app_state
             for delete to authenticated using ((select auth.uid()) = user_id)';
    execute 'grant delete on public.user_app_state to authenticated';
  end if;
end $$;

-- 5. Share slug minimum length -----------------------------------------
do $$
begin
  if to_regclass('public.share_links') is not null
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'share_links'
                   and column_name = 'custom_slug')
     and not exists (select 1 from pg_constraint where conname = 'share_links_slug_min_length') then
    execute 'alter table public.share_links add constraint share_links_slug_min_length
             check (custom_slug is null or length(custom_slug) >= 8) not valid';
  end if;
end $$;

-- 6. Indexes ------------------------------------------------------------
do $$
declare stmt text;
begin
  foreach stmt in array array[
    'create index if not exists chat_messages_thread_created_idx on public.chat_messages (thread_id, created_at desc)',
    'create index if not exists chat_messages_sender_created_idx on public.chat_messages (sender_id, created_at desc)',
    'create index if not exists chat_thread_members_user_idx on public.chat_thread_members (user_id, thread_id)',
    'create index if not exists chat_thread_members_thread_idx on public.chat_thread_members (thread_id, user_id)',
    'create index if not exists friendships_requester_idx on public.friendships (requester_id, status)',
    'create index if not exists friendships_addressee_idx on public.friendships (addressee_id, status)',
    'create index if not exists duels_challenger_idx on public.duels (challenger_id, created_at desc)',
    'create index if not exists duels_challenged_idx on public.duels (challenged_id, created_at desc)',
    'create index if not exists activity_events_user_created_idx on public.activity_events (user_id, created_at desc)',
    'create index if not exists chat_reactions_message_idx on public.chat_message_reactions (message_id)',
    'create index if not exists published_decks_subject_idx on public.published_decks (subject, created_at desc)',
    'create index if not exists published_decks_remix_idx on public.published_decks (remix_count desc, created_at desc)',
    'create index if not exists study_rooms_open_idx on public.study_rooms (status, created_at desc)',
    'create index if not exists live_room_players_room_idx on public.live_room_players (room_id)',
    'create index if not exists study_room_members_room_idx on public.study_room_members (room_id)'
  ] loop
    begin
      execute stmt;
    exception when undefined_table or undefined_column then
      raise notice 'skipping index (table/column absent): %', stmt;
    end;
  end loop;
end $$;

-- 7. link_previews lockdown ---------------------------------------------
do $$
begin
  if to_regclass('public.link_previews') is not null then
    execute 'revoke all on public.link_previews from public, anon, authenticated';
  end if;
  if to_regclass('public.chat_reports') is not null then
    execute 'revoke update, delete on public.chat_reports from authenticated';
  end if;
end $$;
