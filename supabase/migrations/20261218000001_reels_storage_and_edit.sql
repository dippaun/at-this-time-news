-- Reels: public Storage bucket for video/mp4 inline iOS playback + editable caption/script/custom_script columns
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reels', 'reels', true, 104857600, ARRAY['video/mp4', 'image/jpeg'])
on conflict (id) do update
  set public = true,
      file_size_limit = greatest(coalesce(storage.buckets.file_size_limit, 0), 104857600),
      allowed_mime_types = ARRAY['video/mp4', 'image/jpeg'];

alter table public.reel_requests
  add column if not exists caption text,
  add column if not exists script text,
  add column if not exists custom_script text;

alter table public.reels
  add column if not exists caption text,
  add column if not exists script text;

drop policy if exists "editors edit reel requests" on public.reel_requests;
create policy "editors edit reel requests" on public.reel_requests
  for update to authenticated
  using ((select private.is_editor()))
  with check ((select private.is_editor()));
