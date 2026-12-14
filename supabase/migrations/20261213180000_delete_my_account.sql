-- Self-service account deletion (FOSS compliance audit, item 7).
--
-- Knowly previously had no way for a user to delete their account: the
-- privacy policy routed deletion to a contact that was still a
-- placeholder, and "Erase everywhere" only emptied the synced library
-- copy. This RPC lets a signed-in user delete their own account and
-- social data. It is SECURITY DEFINER because deleting from auth.users
-- (and rows in tables whose RLS only allows select/update) needs
-- elevated rights; it only ever acts on auth.uid(), so a caller can
-- delete nobody but themselves.
--
-- Fred: run this once in the Supabase SQL editor. Until it runs, the
-- app's Delete account button reports that deletion is not enabled on
-- the server yet and points at the privacy contact instead of failing
-- silently.
--
-- Notes:
-- * Deletes are guarded per table (to_regclass) so the function still
--   works if an optional table was never created in this project.
-- * chat_reports rows ABOUT the user are not deleted here; they are a
--   safety record for the operator. (If a foreign key to auth.users
--   cascades, they will be removed with the auth row regardless.)
-- * Storage objects the user uploaded are removed: profile banners
--   in the public knowly-images bucket (banners/<uid>/...) and chat
--   attachments in the private chat-attachments bucket
--   (<thread-id>/<uid>/...). Group icons belong to the group and are
--   left for its remaining admins.
-- * Provider backups/logs expire on Supabase's schedule; this function
--   cannot recall copies other users already made.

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
