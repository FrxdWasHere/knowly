-- Social P0 (30 Dec 2026): friendship party-pin + duel score guards.
-- Fred: run once in the Supabase SQL editor (after 20261217090000).
-- Idempotent: functions are create-or-replace, triggers drop/recreate.
-- NOT run by the agent; live RLS/two-account behaviour is unverified
-- until Fred applies this and the two-account test is run.
--
-- Fixes (audit 09-social / security C-02 + C-04):
-- 1. Friendships declined->pending revive: parties are derived
--    server-side from the OLD row (reviver -> other party), ignoring
--    any client-supplied requester_id/addressee_id. Previously the
--    revive exempted party changes and only rewrote them when the
--    reviver was the old addressee, so the old requester could PATCH
--    in a victim as requester, then accept as addressee: a forged
--    "accepted" friendship with someone who never consented.
-- 2. Duels: terminal rows (completed/declined/expired) reject ANY
--    update (previously a same-status completed->completed PATCH could
--    rewrite a score and flip the recomputed winner); each side's
--    result is write-once; scores/time/hints are bounded; completion
--    requires both scores and winner_id is always recomputed (never
--    client-retained); INSERT nulls all result columns, rejects
--    self-duels, bounds question_count, clamps expires_at, and
--    requires an accepted friendship (also excludes blocked pairs).
--    Challenger pending->declined (cancel/withdraw) is now allowed,
--    matching the client's cancelDuel.

-- ----------------------------------------------------------------------------
-- 1. friendships_guard: party-pin on revive
-- ----------------------------------------------------------------------------

create or replace function public.friendships_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  -- Service role / dashboard (no auth.uid()) bypasses.
  if v_me is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.requester_id <> v_me then
      raise exception 'friendship requester must be the caller';
    end if;
    if new.addressee_id = v_me then
      raise exception 'cannot friend yourself';
    end if;
    if new.status not in ('pending', 'blocked') then
      raise exception 'friendship must start pending or blocked';
    end if;
    new.blocked_by := case when new.status = 'blocked' then v_me else null end;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if current_setting('knowly.account_deletion', true) = v_me::text
       and v_me in (old.requester_id, old.addressee_id) then
      return old;
    end if;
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

  if old.status = 'declined' and new.status = 'pending' then
    -- Revive party-pin: direction is derived from the old row only.
    -- Whatever parties the client sent are discarded, so a revive can
    -- never reassign the row to (or from) a third party.
    new.requester_id := v_me;
    new.addressee_id := case
      when v_me = old.requester_id then old.addressee_id
      else old.requester_id
    end;
  elsif (new.requester_id, new.addressee_id) is distinct from
        (old.requester_id, old.addressee_id) then
    raise exception 'friendship parties are immutable';
  end if;

  if old.status = 'blocked' then
    if old.blocked_by is not null and old.blocked_by <> v_me then
      raise exception 'only the user who blocked can change a blocked friendship';
    end if;
    if new.status = 'blocked' then
      -- Same-status update cannot transfer unblock rights.
      new.blocked_by := old.blocked_by;
    end if;
  elsif new.status = 'blocked' then
    new.blocked_by := v_me;
    return new;
  end if;

  if new.status is distinct from old.status then
    if old.status = 'pending' and new.status in ('accepted', 'declined') then
      if v_me <> old.addressee_id then
        raise exception 'only the addressee can accept or decline a request';
      end if;
    elsif old.status = 'declined' and new.status = 'pending' then
      null; -- revive; parties pinned above
    elsif old.status = 'blocked' and new.status in ('pending', 'declined') then
      null; -- blocker lifting via update; allowed above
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
-- 2. duels_guard: write-once results, terminal immutability, bounds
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
    if new.challenged_id = v_me then
      raise exception 'cannot duel yourself';
    end if;
    if new.question_count is null
       or new.question_count < 1
       or new.question_count > 200 then
      raise exception 'duel question_count out of range';
    end if;
    if not exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = v_me and f.addressee_id = new.challenged_id)
          or (f.requester_id = new.challenged_id and f.addressee_id = v_me))
    ) then
      raise exception 'can only duel an accepted friend';
    end if;
    -- Start clean regardless of what the client sent: no pre-filled
    -- result/tie-break columns, no winner, pending, bounded expiry.
    new.status := 'pending';
    new.challenger_score := null;
    new.challenger_time_ms := null;
    new.challenger_hints_used := 0;
    new.challenger_completed_at := null;
    new.challenged_score := null;
    new.challenged_time_ms := null;
    new.challenged_hints_used := 0;
    new.challenged_completed_at := null;
    new.winner_id := null;
    new.expires_at := least(
      coalesce(new.expires_at, now() + interval '7 days'),
      now() + interval '7 days'
    );
    if new.expires_at <= now() then
      raise exception 'duel expires_at must be in the future';
    end if;
    return new;
  end if;

  -- UPDATE. Terminal duels are immutable on ANY update, not only on a
  -- status change: a completed->completed score rewrite must not flip
  -- the winner.
  if old.status in ('completed', 'declined', 'expired') then
    raise exception 'duel is already %', old.status;
  end if;

  if v_me not in (old.challenger_id, old.challenged_id) then
    raise exception 'not a duel participant';
  end if;

  -- Identity/deck fields frozen.
  if (new.challenger_id, new.challenged_id, new.deck_snapshot_id,
      new.deck_title, new.question_count, new.seed, new.expires_at)
     is distinct from
     (old.challenger_id, old.challenged_id, old.deck_snapshot_id,
      old.deck_title, old.question_count, old.seed, old.expires_at) then
    raise exception 'duel identity fields are immutable';
  end if;

  -- Each side may write only its own result columns, and only once:
  -- once a side has a score/completed_at, its result cannot change
  -- (no rewriting after seeing the opponent's score).
  if v_me = old.challenger_id then
    if (new.challenged_score, new.challenged_time_ms,
        new.challenged_hints_used, new.challenged_completed_at)
       is distinct from
       (old.challenged_score, old.challenged_time_ms,
        old.challenged_hints_used, old.challenged_completed_at) then
      raise exception 'cannot write the opponent''s duel result';
    end if;
    if (old.challenger_completed_at is not null or old.challenger_score is not null)
       and (new.challenger_score, new.challenger_time_ms,
            new.challenger_hints_used, new.challenger_completed_at)
           is distinct from
           (old.challenger_score, old.challenger_time_ms,
            old.challenger_hints_used, old.challenger_completed_at) then
      raise exception 'duel result is write-once';
    end if;
    if old.challenger_completed_at is null
       and new.challenger_completed_at is not null then
      new.challenger_completed_at := now();
    end if;
  else
    if (new.challenger_score, new.challenger_time_ms,
        new.challenger_hints_used, new.challenger_completed_at)
       is distinct from
       (old.challenger_score, old.challenger_time_ms,
        old.challenger_hints_used, old.challenger_completed_at) then
      raise exception 'cannot write the opponent''s duel result';
    end if;
    if (old.challenged_completed_at is not null or old.challenged_score is not null)
       and (new.challenged_score, new.challenged_time_ms,
            new.challenged_hints_used, new.challenged_completed_at)
           is distinct from
           (old.challenged_score, old.challenged_time_ms,
            old.challenged_hints_used, old.challenged_completed_at) then
      raise exception 'duel result is write-once';
    end if;
    if old.challenged_completed_at is null
       and new.challenged_completed_at is not null then
      new.challenged_completed_at := now();
    end if;
  end if;

  -- Result bounds (both sides; opponent columns are unchanged above,
  -- so this also rejects completing over a legacy out-of-bounds row).
  if (new.challenger_score is not null
        and (new.challenger_score < 0 or new.challenger_score > old.question_count))
     or (new.challenged_score is not null
        and (new.challenged_score < 0 or new.challenged_score > old.question_count))
     or coalesce(new.challenger_time_ms, 0) < 0
     or coalesce(new.challenged_time_ms, 0) < 0
     or coalesce(new.challenger_hints_used, 0) < 0
     or coalesce(new.challenged_hints_used, 0) < 0 then
    raise exception 'duel result out of range';
  end if;

  -- Status transitions.
  if new.status is distinct from old.status then
    if new.status = 'declined' then
      -- Challenged declines, or challenger withdraws (cancelDuel);
      -- either way only while pending.
      if old.status <> 'pending' then
        raise exception 'only a pending duel can be declined or withdrawn';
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
         or new.challenged_completed_at is null
         or new.challenger_score is null
         or new.challenged_score is null then
        raise exception 'duel cannot complete before both sides finish';
      end if;
    else
      raise exception 'invalid duel transition % -> %', old.status, new.status;
    end if;
  end if;

  -- Winner is computed here, never trusted or retained from the client.
  if new.status = 'completed' then
    if new.challenger_score is null or new.challenged_score is null then
      raise exception 'duel cannot complete before both sides finish';
    end if;
    new.winner_id := case
      when new.challenger_score > new.challenged_score then new.challenger_id
      when new.challenged_score > new.challenger_score then new.challenged_id
      when coalesce(new.challenger_time_ms, 2147483647)
         < coalesce(new.challenged_time_ms, 2147483647) then new.challenger_id
      when coalesce(new.challenged_time_ms, 2147483647)
         < coalesce(new.challenger_time_ms, 2147483647) then new.challenged_id
      when coalesce(new.challenger_hints_used, 0)
         < coalesce(new.challenged_hints_used, 0) then new.challenger_id
      when coalesce(new.challenged_hints_used, 0)
         < coalesce(new.challenger_hints_used, 0) then new.challenged_id
      else null
    end;
  else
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
