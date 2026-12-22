-- Kalavad admin: multi-image Slide 1 layouts (1 / 2 / 3 / 4 photos).
-- posts.poster_layout = { count: 1-4, slots: [{ url, fx, fy, zoom }], at, by }
-- Null / missing keeps the original single-photo poster (backward compatible).
alter table public.posts add column if not exists poster_layout jsonb;
comment on column public.posts.poster_layout is 'Optional Slide 1 photo layout {count, slots[{url, fx, fy, zoom}]}. Null = single photo as before.';

alter table public.posts drop constraint if exists posts_poster_layout_ok;
alter table public.posts add constraint posts_poster_layout_ok check (
  poster_layout is null or (
    jsonb_typeof(poster_layout) = 'object'
    and coalesce((poster_layout->>'count')::int, 1) between 1 and 4
    and jsonb_typeof(coalesce(poster_layout->'slots', '[]'::jsonb)) = 'array'
    and jsonb_array_length(coalesce(poster_layout->'slots', '[]'::jsonb)) <= 4
  )
);

grant update (poster_layout) on public.posts to authenticated;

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
  if to_jsonb(new) ? 'slide2' and (to_jsonb(new)->'slide2') is distinct from (to_jsonb(old)->'slide2') then
    ch := ch || jsonb_build_object('slide2', true);
  end if;
  if new.poster_layout is distinct from old.poster_layout then
    ch := ch || jsonb_build_object('layout', coalesce(new.poster_layout->>'count', '1'));
    if new.poster_layout is not null then
      new.poster_layout := new.poster_layout || jsonb_build_object('by', (select auth.uid()), 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    end if;
  end if;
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
  perform private.audit(case when ch ? 'status' then 'post.' || new.status when ch ? 'media' then 'post.media' when ch ? 'layout' then 'post.layout' else 'post.edit' end, 'post', new.id::text, ch);
  return new;
end $function$;
