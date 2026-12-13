-- ============================================================================
-- Knowly security fixes migration (13 Dec 2026)
-- Source: ~/workspace/knowly-security-audit-2026-12-13.md (doc 3 of Fred's
-- doc series; folded into PR #69).
--
-- STATUS: NOT RUN. Fred runs this in the Supabase SQL editor himself.
-- Idempotent: re-running is a no-op. Safe to run BEFORE or AFTER the
-- combined pending-migrations file (knowly-pending-migrations-combined.sql)
-- and the account-deletion migration
-- (20261213180000_delete_my_account.sql): sections touching tables that
-- only exist after the combined file (SEC-23 grants) are existence-guarded
-- and simply skip if those tables are not there yet — if this file runs
-- first, re-run it after the combined file to pick those up.
--
-- ORDERING NOTE (SEC-12): the chat-attachment bucket privacy decision is
-- still Fred's. This file does NOT make knowly-images private and does not
-- rewrite its policies, because the combined pending file (section 3)
-- redefines them and private-bucket signed URLs would break every
-- already-shared attachment URL. Decide bucket privacy before running the
-- combined file; a follow-up migration can then scope update/delete to the
-- uploader. S-DB9 only sets a bucket size ceiling if the bucket exists.
--
-- Fixes:
--   S-DB1 (High)    SEC-01 friendships self-acceptance / block bypass.
--   S-DB2 (Medium)  SEC-03 duels result falsification.
--   S-DB3 (Low)     SEC-20 friendship probe helpers PUBLIC execute.
--   S-DB4 (Med-Low) SEC-11 direct room-membership inserts host-only.
--   S-DB5 (Low)     SEC-10 remix counter auth + no owner self-remix.
--   S-DB6 (Medium)  SEC-03 streak races: identity/transition guard,
--                   winner recomputed from streak_race_days.
--   S-DB7 (Low)     SEC-14/SEC-32 share_links expiry column +
--                   read_shared_resource honours it; payload size cap.
--   S-DB8 (Medium)  SEC-05 generous DB rate limits (friend requests,
--                   chat sends) that direct PostgREST cannot bypass.
--   S-DB9 (Med-Low) SEC-12/SEC-23 bucket size ceiling + explicit grants
--                   on chat-feature tables when they exist.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- S-DB1: friendships transition enforcement
-- ----------------------------------------------------------------------------

alter table public.friendships
  add column if not exists blocked_by uuid references auth.users (id) on delete set null;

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

drop trigger if exists friendships_guard_insert on public.friendships;
create trigger friendships_guard_insert
  before insert on public.friendships
  for each row execute function public.friendships_guard();

drop trigger if exists friendships_guard_update on public.friendships;
create trigger friendships_guard_update
  before update on public.friendships
  for each row execute function public.friendships_guard();

drop trigger if exists friendships_guard_delete on public.friendships;
create trigger friendships_guard_delete
  before delete on public.friendships
  for each row execute function public.friendships_guard();

-- ----------------------------------------------------------------------------
-- S-DB2: duels result integrity
-- Winner rule mirrors client decideDuelWinner: score, then lower time,
-- then fewer hints; dead tie leaves winner null.
-- ----------------------------------------------------------------------------

create or replace function public.duels_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.challenger_id <> v_me then
      raise exception 'duel challenger must be the caller';
    end if;
    if new.status <> 'pending'
       or new.challenger_score is not null
       or new.challenged_score is not null
       or new.winner_id is not null then
      raise exception 'duel must start pending with no scores or winner';
    end if;
    return new;
  end if;

  -- UPDATE: identity/deck fields frozen.
  if (new.challenger_id, new.challenged_id, new.deck_snapshot_id,
      new.deck_title, new.question_count, new.seed, new.expires_at)
     is distinct from
     (old.challenger_id, old.challenged_id, old.deck_snapshot_id,
      old.deck_title, old.question_count, old.seed, old.expires_at) then
    raise exception 'duel identity fields are immutable';
  end if;

  -- Each side may write only its own result columns.
  if v_me = old.challenger_id then
    if (new.challenged_score, new.challenged_time_ms,
        new.challenged_hints_used, new.challenged_completed_at)
       is distinct from
       (old.challenged_score, old.challenged_time_ms,
        old.challenged_hints_used, old.challenged_completed_at) then
      raise exception 'cannot write the opponent''s duel result';
    end if;
  elsif v_me = old.challenged_id then
    if (new.challenger_score, new.challenger_time_ms,
        new.challenger_hints_used, new.challenger_completed_at)
       is distinct from
       (old.challenger_score, old.challenger_time_ms,
        old.challenger_hints_used, old.challenger_completed_at) then
      raise exception 'cannot write the opponent''s duel result';
    end if;
  else
    raise exception 'not a duel participant';
  end if;

  -- Status transitions.
  if new.status is distinct from old.status then
    if old.status in ('completed', 'declined', 'expired') then
      raise exception 'duel is already %', old.status;
    elsif new.status = 'declined' then
      if v_me <> old.challenged_id or old.status <> 'pending' then
        raise exception 'only the challenged player can decline a pending duel';
      end if;
    elsif new.status = 'expired' then
      if now() < old.expires_at then
        raise exception 'duel has not expired yet';
      end if;
    elsif new.status = 'active' then
      if old.status <> 'pending' then
        raise exception 'invalid duel transition % -> active', old.status;
      end if;
    elsif new.status = 'completed' then
      if new.challenger_completed_at is null
         or new.challenged_completed_at is null then
        raise exception 'duel cannot complete before both sides finish';
      end if;
    else
      raise exception 'invalid duel transition % -> %', old.status, new.status;
    end if;
  end if;

  -- Winner is computed here, never trusted from the client.
  if new.status = 'completed'
     and new.challenger_score is not null
     and new.challenged_score is not null then
    new.winner_id := case
      when new.challenger_score > new.challenged_score then new.challenger_id
      when new.challenged_score > new.challenger_score then new.challenged_id
      when coalesce(new.challenger_time_ms, 2147483647)
         < coalesce(new.challenged_time_ms, 2147483647) then new.challenger_id
      when coalesce(new.challenged_time_ms, 2147483647)
         < coalesce(new.challenger_time_ms, 2147483647) then new.challenged_id
      when new.challenger_hints_used < new.challenged_hints_used then new.challenger_id
      when new.challenged_hints_used < new.challenger_hints_used then new.challenged_id
      else null
    end;
  elsif new.status <> 'completed' then
    new.winner_id := null;
  end if;

  return new;
end;
$$;

drop trigger if exists duels_guard_insert on public.duels;
create trigger duels_guard_insert
  before insert on public.duels
  for each row execute function public.duels_guard();

drop trigger if exists duels_guard_update on public.duels;
create trigger duels_guard_update
  before update on public.duels
  for each row execute function public.duels_guard();

-- ----------------------------------------------------------------------------
-- S-DB3: revoke PUBLIC execute on friendship probe helpers
-- (RLS policies call these as the table owner via SECURITY DEFINER;
-- revoking PUBLIC does not affect policy evaluation.)
-- ----------------------------------------------------------------------------

revoke execute on function public.are_friends(uuid, uuid) from public;
revoke execute on function public.has_pending_friendship(uuid, uuid) from public;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.has_pending_friendship(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- S-DB4: direct room-membership inserts are host-only.
-- Joiners go through join_live_room_by_code / join_study_room_by_code
-- (SECURITY DEFINER, unaffected by these policies). Hosts insert their
-- own row directly at creation time (rooms.ts / study-rooms.ts).
-- ----------------------------------------------------------------------------

drop policy if exists "live_room_players_insert_self" on public.live_room_players;
create policy "live_room_players_insert_self" on public.live_room_players
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.live_rooms r
      where r.id = room_id and r.host_id = auth.uid()
    )
  );

drop policy if exists "study_room_members_insert_self" on public.study_room_members;
create policy "study_room_members_insert_self" on public.study_room_members
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.study_rooms r
      where r.id = room_id and r.host_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- S-DB5: increment_remix_count requires auth and refuses owner self-remix
-- ----------------------------------------------------------------------------

create or replace function public.increment_remix_count(p_published_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new integer;
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  select owner_id into v_owner
  from public.published_decks
  where id = p_published_id;

  if v_owner is null then
    raise exception 'published deck not found';
  end if;
  if v_owner = auth.uid() then
    -- Remixing your own deck does not move the counter.
    select remix_count into v_new
    from public.published_decks
    where id = p_published_id;
    return v_new;
  end if;

  update public.published_decks
  set remix_count = remix_count + 1
  where id = p_published_id
  returning remix_count into v_new;

  return v_new;
end;
$$;

revoke execute on function public.increment_remix_count(uuid) from public;
grant execute on function public.increment_remix_count(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- S-DB6: streak races guard (SEC-03 remainder)
-- Identity fields frozen; pending -> active is player B only and starts
-- the clock; cancel from pending/active; completion recomputes the winner
-- from streak_race_days with the client rule (first missed day loses,
-- both miss same day = draw, both finish = draw). Days are judged in UTC
-- on the server while the client judges in local time, so a completion
-- the server cannot yet decide (window not elapsed in UTC and no missed
-- day strictly before today UTC) is rejected rather than trusted; the
-- client re-evaluates on the next view, so this only delays edge-of-
-- midnight completions, never falsifies them.
-- ----------------------------------------------------------------------------

create or replace function public.streak_races_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_start date;
  v_day date;
  v_a boolean;
  v_b boolean;
  v_winner uuid := null;
  v_decided boolean := false;
  i integer;
begin
  if v_me is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.player_a_id <> v_me then
      raise exception 'streak race creator must be the caller';
    end if;
    if new.status <> 'pending' or new.winner_id is not null
       or new.started_at is not null or new.ends_at is not null then
      raise exception 'streak race must start pending with no winner or clock';
    end if;
    return new;
  end if;

  if v_me not in (old.player_a_id, old.player_b_id) then
    raise exception 'not a streak race participant';
  end if;
  if (new.player_a_id, new.player_b_id, new.duration_days)
     is distinct from (old.player_a_id, old.player_b_id, old.duration_days) then
    raise exception 'streak race identity fields are immutable';
  end if;

  if new.status is distinct from old.status then
    if old.status in ('completed', 'cancelled') then
      raise exception 'streak race is already %', old.status;
    elsif new.status = 'active' then
      if old.status <> 'pending' or v_me <> old.player_b_id then
        raise exception 'only player B can accept a pending streak race';
      end if;
      if new.started_at is null or new.ends_at is null
         or new.ends_at < new.started_at
         or new.ends_at > new.started_at + make_interval(days => old.duration_days) then
        raise exception 'streak race clock does not match its duration';
      end if;
    elsif new.status = 'cancelled' then
      if old.status not in ('pending', 'active') then
        raise exception 'invalid streak race transition % -> cancelled', old.status;
      end if;
    elsif new.status = 'completed' then
      if old.status <> 'active' or old.started_at is null then
        raise exception 'only an active streak race can complete';
      end if;
      v_start := (old.started_at at time zone 'utc')::date;
      for i in 0 .. old.duration_days - 1 loop
        v_day := v_start + i;
        -- Judge a day only once it is fully past in UTC, unless the
        -- whole window has elapsed.
        if v_day >= (now() at time zone 'utc')::date
           and (old.ends_at is null or old.ends_at > now()) then
          exit;
        end if;
        select exists (select 1 from public.streak_race_days d
                       where d.race_id = old.id and d.user_id = old.player_a_id
                         and d.day = v_day and d.completed),
               exists (select 1 from public.streak_race_days d
                       where d.race_id = old.id and d.user_id = old.player_b_id
                         and d.day = v_day and d.completed)
          into v_a, v_b;
        if v_a and v_b then
          continue;
        elsif not v_a and not v_b then
          v_winner := null; v_decided := true; exit;
        elsif not v_a then
          v_winner := old.player_b_id; v_decided := true; exit;
        else
          v_winner := old.player_a_id; v_decided := true; exit;
        end if;
      end loop;
      if not v_decided then
        -- Both completed every judged day: decided only if the final
        -- day has been judged (window elapsed).
        if old.ends_at is not null and old.ends_at <= now() then
          v_winner := null; v_decided := true;
        else
          raise exception 'streak race is not decided yet';
        end if;
      end if;
      new.winner_id := v_winner;
    else
      raise exception 'invalid streak race transition % -> %', old.status, new.status;
    end if;
  end if;

  if new.status <> 'completed' then
    new.winner_id := null;
  end if;
  -- The clock may only be set by the accept transition above.
  if old.status <> 'pending' and (new.started_at, new.ends_at)
     is distinct from (old.started_at, old.ends_at) then
    raise exception 'streak race clock is immutable once started';
  end if;
  return new;
end;
$$;

drop trigger if exists streak_races_guard_insert on public.streak_races;
create trigger streak_races_guard_insert
  before insert on public.streak_races
  for each row execute function public.streak_races_guard();

drop trigger if exists streak_races_guard_update on public.streak_races;
create trigger streak_races_guard_update
  before update on public.streak_races
  for each row execute function public.streak_races_guard();

-- Day rows: own rows only, participant of an active race, inside the
-- race window (with a one-day timezone grace each side), never future
-- beyond grace. Identity frozen on update; completed only false->true.
create or replace function public.streak_race_days_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_race public.streak_races%rowtype;
begin
  if v_me is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' then
    if (new.race_id, new.user_id, new.day)
       is distinct from (old.race_id, old.user_id, old.day) then
      raise exception 'streak race day identity is immutable';
    end if;
    if old.completed and not new.completed then
      raise exception 'a completed race day cannot be un-completed';
    end if;
    return new;
  end if;
  if new.user_id <> v_me then
    raise exception 'race days can only be recorded for yourself';
  end if;
  select * into v_race from public.streak_races where id = new.race_id;
  if not found or v_me not in (v_race.player_a_id, v_race.player_b_id) then
    raise exception 'not a participant of this streak race';
  end if;
  if v_race.status <> 'active' or v_race.started_at is null then
    raise exception 'race days can only be recorded while the race is active';
  end if;
  if new.day < (v_race.started_at at time zone 'utc')::date - 1
     or new.day > (v_race.started_at at time zone 'utc')::date + v_race.duration_days
     or new.day > (now() at time zone 'utc')::date + 1 then
    raise exception 'race day is outside the race window';
  end if;
  return new;
end;
$$;

drop trigger if exists streak_race_days_guard_insert on public.streak_race_days;
create trigger streak_race_days_guard_insert
  before insert on public.streak_race_days
  for each row execute function public.streak_race_days_guard();

drop trigger if exists streak_race_days_guard_update on public.streak_race_days;
create trigger streak_race_days_guard_update
  before update on public.streak_race_days
  for each row execute function public.streak_race_days_guard();

-- ----------------------------------------------------------------------------
-- S-DB7: share link expiry + payload cap (SEC-14 / SEC-32)
-- expires_at is nullable (existing links never expire). Scoped snapshot
-- links created by live rooms / duels set it client-side. The payload cap
-- is added NOT VALID so pre-existing oversized rows cannot block the
-- migration; it still applies to every new/updated row.
-- ----------------------------------------------------------------------------

alter table public.share_links
  add column if not exists expires_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'share_links_payload_size_cap'
      and conrelid = 'public.share_links'::regclass
  ) then
    alter table public.share_links
      add constraint share_links_payload_size_cap
      check (pg_column_size(payload) <= 10485760) not valid;
  end if;
end;
$$;

create or replace function public.read_shared_resource(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'title', share.title,
    'resourceType', share.resource_type,
    'payload', share.payload
  )
  from public.share_links as share
  where (share.share_token = p_token or share.custom_slug = p_token)
    and (share.expires_at is null or share.expires_at > pg_catalog.now()
         or share.owner_id = (select auth.uid()))
    and (
      share.visibility = 'anyone'
      or share.owner_id = (select auth.uid())
      or (
        (select auth.uid()) is not null
        and exists (
          select 1
          from auth.users as invited_user
          where invited_user.id = (select auth.uid())
            and invited_user.email_confirmed_at is not null
            and exists (
              select 1
              from pg_catalog.unnest(share.allowed_emails) as invited_email(email)
              where pg_catalog.lower(invited_email.email) = pg_catalog.lower(invited_user.email)
            )
        )
      )
    )
  limit 1;
$$;

revoke all on function public.read_shared_resource(text) from public;
grant execute on function public.read_shared_resource(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- S-DB8: generous DB rate limits (SEC-05, partial)
-- Client throttles are bypassable via direct PostgREST; these triggers
-- are not. Limits are deliberately far above legitimate classroom use.
-- ----------------------------------------------------------------------------

create or replace function public.friendship_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (select count(*) from public.friendships
      where requester_id = new.requester_id
        and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many friend requests — try again later';
  end if;
  return new;
end;
$$;

drop trigger if exists friendships_rate_limit on public.friendships;
create trigger friendships_rate_limit
  before insert on public.friendships
  for each row execute function public.friendship_rate_limit();

create or replace function public.chat_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (select count(*) from public.chat_messages
      where sender_id = new.sender_id
        and created_at > now() - interval '1 minute') >= 60 then
    raise exception 'too many messages — slow down a moment';
  end if;
  return new;
end;
$$;

drop trigger if exists chat_messages_rate_limit on public.chat_messages;
create trigger chat_messages_rate_limit
  before insert on public.chat_messages
  for each row execute function public.chat_message_rate_limit();

-- ----------------------------------------------------------------------------
-- S-DB9: bucket ceiling + explicit grants (SEC-12 partial / SEC-23)
-- Existence-guarded: the bucket and chat-feature tables arrive with the
-- combined pending file. No policy rewrites here (see ordering note).
-- ----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from storage.buckets where id = 'knowly-images') then
    update storage.buckets
    set file_size_limit = 52428800  -- 50 MB, the client's largest cap (video)
    where id = 'knowly-images'
      and (file_size_limit is null or file_size_limit > 52428800);
  end if;
exception when undefined_table then
  null;  -- storage schema not present (scratch DBs); nothing to do
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['chat_reactions', 'link_previews', 'chat_reports', 'push_subscriptions']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from public, anon', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end if;
  end loop;
end;
$$;
