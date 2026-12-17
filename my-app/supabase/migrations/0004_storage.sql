-- ============================================================================
-- ERRANDS — 0004_storage.sql
-- Buckets and storage policies. Every object is keyed by "<user_id>/<file>" so
-- ownership can be derived from the path.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',       'avatars',       true,  5 * 1024 * 1024,  array['image/jpeg', 'image/png', 'image/webp']),
  ('errand-images', 'errand-images', true,  8 * 1024 * 1024,  array['image/jpeg', 'image/png', 'image/webp']),
  ('chat-images',   'chat-images',   false, 8 * 1024 * 1024,  array['image/jpeg', 'image/png', 'image/webp']),
  ('verification',  'verification',  false, 10 * 1024 * 1024, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- avatars (public read, owner write)
-- ----------------------------------------------------------------------------

drop policy if exists "avatars are publicly readable" on storage.objects;
create policy "avatars are publicly readable" on storage.objects
  for select to public
  using (bucket_id = 'avatars');

drop policy if exists "users manage their own avatar" on storage.objects;
create policy "users manage their own avatar" on storage.objects
  for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- errand-images (public read, owner write)
-- ----------------------------------------------------------------------------

drop policy if exists "errand images are publicly readable" on storage.objects;
create policy "errand images are publicly readable" on storage.objects
  for select to public
  using (bucket_id = 'errand-images');

drop policy if exists "users manage their own errand images" on storage.objects;
create policy "users manage their own errand images" on storage.objects
  for all to authenticated
  using (bucket_id = 'errand-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'errand-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- chat-images (private: uploader writes, conversation members read)
-- Path convention: "<conversation_id>/<user_id>/<file>"
-- ----------------------------------------------------------------------------

drop policy if exists "conversation members read chat images" on storage.objects;
create policy "conversation members read chat images" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-images'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "conversation members upload chat images" on storage.objects;
create policy "conversation members upload chat images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-images'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "uploaders delete their chat images" on storage.objects;
create policy "uploaders delete their chat images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-images'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- verification (private: owner writes, only admins read)
-- ----------------------------------------------------------------------------

drop policy if exists "users upload their verification documents" on storage.objects;
create policy "users upload their verification documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'verification'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "verification documents readable by owner and admins" on storage.objects;
create policy "verification documents readable by owner and admins" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'verification'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );
