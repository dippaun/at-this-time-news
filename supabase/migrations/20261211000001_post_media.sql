-- Replace media on a post (admin/editor upload or "Remake photo with AI").
-- posts.media_override = { url, kind: image|video, poster?, source: upload|ai, prompt?, at, by } set by editors/admins through RLS;
-- the pipeline pulls it, downloads the file into its media store, re-renders the 2-slide post + reel frame, and pushes media_applied = override.at.
alter table public.posts add column if not exists media_override jsonb, add column if not exists media_applied text;
alter table public.posts drop constraint if exists posts_media_override_url;
alter table public.posts add constraint posts_media_override_url check (
  media_override is null or (
    media_override->>'url' like 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/%'
    and coalesce(media_override->>'kind', 'image') in ('image', 'video')
    and (media_override->>'poster' is null or media_override->>'poster' like 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/%')
  ));
grant update (media_override) on public.posts to authenticated;

-- a media change is a human edit: bump admin_version so the pipeline pulls it, and audit it
create or replace function private.posts_human_edit()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare ch jsonb := '{}';
begin
  if (select auth.uid()) is null then return new; end if;   -- pipeline (direct DB) writes are not human edits
  if new.status is distinct from old.status then ch := ch || jsonb_build_object('status', jsonb_build_array(old.status, new.status)); end if;
  if new.headline is distinct from old.headline then ch := ch || jsonb_build_object('headline', new.headline); end if;
  if new.summary is distinct from old.summary then ch := ch || jsonb_build_object('summary', true); end if;
  if new.caption is distinct from old.caption then ch := ch || jsonb_build_object('caption', true); end if;
  if new.hashtags is distinct from old.hashtags then ch := ch || jsonb_build_object('hashtags', true); end if;
  if new.media_override is distinct from old.media_override then
    ch := ch || jsonb_build_object('media', coalesce(new.media_override->>'source', 'reverted'));
    if new.media_override is not null then new.media_override := new.media_override || jsonb_build_object('by', (select auth.uid()), 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')); end if;
  end if;
  if ch = '{}'::jsonb then return new; end if;
  new.admin_version := old.admin_version + 1;
  new.edited_by := (select auth.uid());
  new.edited_at := now();
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_by := (select auth.uid()); new.approved_at := now();
  end if;
  perform private.audit(case when ch ? 'status' then 'post.' || new.status when ch ? 'media' then 'post.media' else 'post.edit' end, 'post', new.id::text, ch);
  return new;
end $function$;

-- Storage: public-read bucket, only editors/admins may write
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-media', 'post-media', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "post-media members read" on storage.objects;
drop policy if exists "post-media editors insert" on storage.objects;
drop policy if exists "post-media editors update" on storage.objects;
drop policy if exists "post-media editors delete" on storage.objects;
create policy "post-media members read" on storage.objects for select to authenticated using (bucket_id = 'post-media' and (select private.is_member()));
create policy "post-media editors insert" on storage.objects for insert to authenticated with check (bucket_id = 'post-media' and (select private.is_editor()));
create policy "post-media editors update" on storage.objects for update to authenticated using (bucket_id = 'post-media' and (select private.is_editor())) with check (bucket_id = 'post-media' and (select private.is_editor()));
create policy "post-media editors delete" on storage.objects for delete to authenticated using (bucket_id = 'post-media' and (select private.is_editor()));
