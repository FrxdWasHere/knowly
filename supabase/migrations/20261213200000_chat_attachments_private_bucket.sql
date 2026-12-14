-- Private chat-attachments bucket (bucket split, 13 Dec 2026 — SEC-12/SEC-15).
--
-- Fred's decision: profile banners and group icons stay in the public
-- `knowly-images` bucket; chat attachments move to a new PRIVATE
-- bucket, `chat-attachments`, readable only by members of the thread
-- through short-lived signed URLs. Messages store a
-- `chat-attachment://<thread-id>/<uploader-id>/<file>` marker, never
-- a URL, so there is no permanent anyone-with-the-URL copy.
--
-- Path layout: <thread-id>/<uploader-user-id>/<uuid>.<ext>
-- Policies:
--   * select: members of the thread in segment 1 (this is what lets
--     createSignedUrl succeed for viewers; the bucket itself is
--     private, so unsigned fetches are refused).
--   * insert: thread members, into their own uploader folder only.
--   * update/delete: the uploader only (unsend deletes the object;
--     other members can no longer delete someone else's file).
-- Bucket limits mirror the client caps: 50 MB ceiling (video), and
-- an allowed-MIME list matching what the client stores (media types
-- as-is, plain files as application/octet-stream — SEC-09).
--
-- Ordering: idempotent and order-independent against the combined
-- pending file, the security migration, and the account-deletion
-- migration. It references public.is_thread_member (already-run 5.2
-- chain). If the knowly-images policies still carry the old
-- chat-attachments branch (combined file run before this split was
-- decided), the guarded block at the end recreates them without it.
--
-- Fred: run this once in the Supabase SQL editor (or run the amended
-- combined pending file, which now contains this section — not
-- both; running both is harmless because every statement here is
-- idempotent).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-attachments',
  'chat-attachments',
  false,
  52428800, -- 50 MB, the client's largest cap (video)
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v',
    'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg',
    'audio/wav', 'audio/x-wav',
    'application/octet-stream'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat-attachments member read" on storage.objects;
create policy "chat-attachments member read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and public.is_thread_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "chat-attachments member upload" on storage.objects;
create policy "chat-attachments member upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.is_thread_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "chat-attachments uploader update" on storage.objects;
create policy "chat-attachments uploader update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.is_thread_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "chat-attachments uploader delete" on storage.objects;
create policy "chat-attachments uploader delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- If knowly-images still has the pre-split chat-attachments branch
-- (old combined file), recreate its three policies: upload/update
-- keep only the banners and group-icons branches (no new public
-- chat uploads), while DELETE keeps a legacy chat-attachments
-- branch (thread members, chat-attachments/<thread-id>/...) so
-- unsending a pre-split message can still remove its public object
-- instead of silently leaving it served. The app only deletes its
-- own messages; this matches the pre-split delete scope.
--
-- Deploy order: ship a marker-capable client before/with this
-- migration. Older clients treat chat-attachment:// markers as
-- URLs (unreadable) and lose public-bucket chat uploads once the
-- upload branch closes; re-running this SQL is not a client
-- rollback. Guarded: is_thread_admin arrives
-- with the 5.2.3 section of the combined file; without it there is
-- nothing to recreate yet.
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_thread_admin'
  ) and exists (select 1 from storage.buckets where id = 'knowly-images') then
    execute $pol$
      drop policy if exists "knowly-images upload own" on storage.objects;
      create policy "knowly-images upload own" on storage.objects
        for insert to authenticated
        with check (
          bucket_id = 'knowly-images'
          and (
            ((storage.foldername(name))[1] = 'banners'
             and (storage.foldername(name))[2] = auth.uid()::text)
            or ((storage.foldername(name))[1] = 'group-icons'
             and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
             and public.is_thread_admin((storage.foldername(name))[2]::uuid))
          )
        );
      drop policy if exists "knowly-images update own" on storage.objects;
      create policy "knowly-images update own" on storage.objects
        for update to authenticated
        using (
          bucket_id = 'knowly-images'
          and (
            ((storage.foldername(name))[1] = 'banners'
             and (storage.foldername(name))[2] = auth.uid()::text)
            or ((storage.foldername(name))[1] = 'group-icons'
             and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
             and public.is_thread_admin((storage.foldername(name))[2]::uuid))
          )
        );
      drop policy if exists "knowly-images delete own" on storage.objects;
      create policy "knowly-images delete own" on storage.objects
        for delete to authenticated
        using (
          bucket_id = 'knowly-images'
          and (
            ((storage.foldername(name))[1] = 'banners'
             and (storage.foldername(name))[2] = auth.uid()::text)
            or ((storage.foldername(name))[1] = 'group-icons'
             and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
             and public.is_thread_admin((storage.foldername(name))[2]::uuid))
            or ((storage.foldername(name))[1] = 'chat-attachments'
             and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
             and public.is_thread_member((storage.foldername(name))[2]::uuid))
          )
        );
    $pol$;
  end if;
exception when undefined_table then
  null; -- storage schema not present (scratch DBs); nothing to do
end;
$$;
