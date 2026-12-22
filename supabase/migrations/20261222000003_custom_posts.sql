-- Kalavad admin: editors create their own posts (1 / 2 / 3 photos) from the Create Post tab.
-- Ids come from private.mandi_share_seq (>= 5e9), same as other admin-made drafts, so the pipeline
-- never treats them as scraped rows. Content is stored as written: no AI rewrite.
-- Built-in Atur જીરુ (id 7) is only referenced as the default promotion and is never altered here.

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
  if (select auth.uid()) is null then return new; end if;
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

create or replace function private.custom_media_url(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null
    and p_url ~ '^https://ieuvqiuzqyqfiiayafqo\.supabase\.co/storage/v1/object/public/post-media/'
$$;
revoke all on function private.custom_media_url(text) from public, anon, authenticated;

create or replace function public.admin_create_custom_post(
  p_headline text,
  p_body text,
  p_caption text,
  p_location text,
  p_images text[],
  p_count int,
  p_status text,
  p_hashtags jsonb default '[]'::jsonb,
  p_frame_url text default null,
  p_slide2_url text default null,
  p_promo text default 'default'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sid bigint; pid bigint; n int; i int; loc text; body text; cap text; head text;
  slots jsonb := '[]'::jsonb; st text; tags jsonb;
begin
  if not (select private.is_editor()) then raise exception 'editors and admins only' using errcode = '42501'; end if;
  n := coalesce(p_count, 0);
  if n < 1 or n > 3 then raise exception 'choose 1, 2 or 3 images' using errcode = '22023'; end if;
  if p_images is null or cardinality(p_images) <> n then raise exception 'upload every photo slot' using errcode = '22023'; end if;
  for i in 1..n loop
    if not private.custom_media_url(p_images[i]) then raise exception 'photo must be an uploaded post-media file' using errcode = '22023'; end if;
    slots := slots || jsonb_build_array(jsonb_build_object('url', p_images[i]));
  end loop;
  head := left(trim(coalesce(p_headline, '')), 220);
  body := left(trim(coalesce(p_body, '')), 6000);
  cap := left(trim(coalesce(p_caption, '')), 2200);
  loc := left(trim(coalesce(nullif(p_location, ''), 'કાલાવડ')), 80);
  if head = '' then raise exception 'headline is required' using errcode = '22023'; end if;
  if body = '' then raise exception 'detailed content is required' using errcode = '22023'; end if;
  if cap = '' then cap := left(head || E'\n\n' || body, 2200); end if;
  st := case when p_status in ('draft', 'approved') then p_status else 'draft' end;
  if p_frame_url is not null and p_frame_url !~ '^https://ieuvqiuzqyqfiiayafqo\.supabase\.co/storage/v1/object/public/post-media/slides/' then
    raise exception 'slide 1 must be an uploaded post-media/slides file' using errcode = '22023';
  end if;
  if p_slide2_url is not null and p_slide2_url !~ '^https://ieuvqiuzqyqfiiayafqo\.supabase\.co/storage/v1/object/public/post-media/slides/' then
    raise exception 'slide 2 must be an uploaded post-media/slides file' using errcode = '22023';
  end if;
  tags := case when jsonb_typeof(coalesce(p_hashtags, '[]'::jsonb)) = 'array' then p_hashtags else '[]'::jsonb end;

  sid := nextval('private.mandi_share_seq');
  pid := nextval('private.mandi_share_seq');
  insert into public.stories (id, title, excerpt, body, link, publisher, image_url, published_at, tag, place, kalavad, kscore, focus, category, via, public_url)
  values (sid, head, left(body, 700), body, null, null, p_images[1], now(), 'kalavad', loc, true, 80, 'local', 'general', 'admin-custom',
          'https://dippaun.github.io/at-this-time-news/kalavad/story/' || sid || '/');
  insert into public.posts (
    id, story_id, headline, summary, caption, hashtags, keywords, category, focus, lang, template, score, status, keyword, location,
    frame_url, slides, rev, summarizer, active, admin_version, admin_synced_version, created_at, pipeline_updated_at,
    media_override, poster_layout
  ) values (
    pid, sid, head, left(body, 700), cap, tags, jsonb_build_array(loc), 'general', 'local', 'gu', 'custom', 80, st, loc, loc,
    p_frame_url, case when p_slide2_url is null then '[]'::jsonb else jsonb_build_array(p_slide2_url) end, 1, 'custom', true, 1, 0, now(), now(),
    jsonb_build_object('url', p_images[1], 'kind', 'image', 'source', 'upload'),
    jsonb_build_object('count', n, 'slots', slots)
  );
  if st = 'approved' then
    update public.posts set approved_by = (select auth.uid()), approved_at = now() where id = pid;
  end if;
  if p_promo is not null and p_promo <> '' and p_promo <> 'default' then
    perform public.set_post_promo(pid, p_promo);
  end if;
  perform private.audit('post.custom_create', 'post', pid::text, jsonb_build_object('count', n, 'status', st, 'headline', head));
  return jsonb_build_object('post_id', pid, 'story_id', sid, 'status', st);
end $$;

create or replace function public.admin_save_custom_post(
  p_post_id bigint,
  p_headline text,
  p_body text,
  p_caption text,
  p_location text,
  p_images text[],
  p_count int,
  p_status text default null,
  p_hashtags jsonb default null,
  p_frame_url text default null,
  p_slide2_url text default null,
  p_promo text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p record; n int; i int; loc text; body text; cap text; head text; slots jsonb := '[]'::jsonb; st text;
begin
  if not (select private.is_editor()) then raise exception 'editors and admins only' using errcode = '42501'; end if;
  select po.*, s.via as story_via into p from public.posts po join public.stories s on s.id = po.story_id where po.id = p_post_id;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  if coalesce(p.summarizer, '') <> 'custom' and coalesce(p.story_via, '') <> 'admin-custom' then
    raise exception 'only custom posts can be saved here' using errcode = '42501';
  end if;
  n := coalesce(p_count, 0);
  if n < 1 or n > 3 then raise exception 'choose 1, 2 or 3 images' using errcode = '22023'; end if;
  if p_images is null or cardinality(p_images) <> n then raise exception 'upload every photo slot' using errcode = '22023'; end if;
  for i in 1..n loop
    if not private.custom_media_url(p_images[i]) then raise exception 'photo must be an uploaded post-media file' using errcode = '22023'; end if;
    slots := slots || jsonb_build_array(jsonb_build_object('url', p_images[i]));
  end loop;
  head := left(trim(coalesce(p_headline, '')), 220);
  body := left(trim(coalesce(p_body, '')), 6000);
  cap := left(trim(coalesce(p_caption, '')), 2200);
  loc := left(trim(coalesce(nullif(p_location, ''), 'કાલાવડ')), 80);
  if head = '' then raise exception 'headline is required' using errcode = '22023'; end if;
  if body = '' then raise exception 'detailed content is required' using errcode = '22023'; end if;
  if cap = '' then cap := left(head || E'\n\n' || body, 2200); end if;
  if p_frame_url is not null and p_frame_url !~ '^https://ieuvqiuzqyqfiiayafqo\.supabase\.co/storage/v1/object/public/post-media/slides/' then
    raise exception 'slide 1 must be an uploaded post-media/slides file' using errcode = '22023';
  end if;
  if p_slide2_url is not null and p_slide2_url !~ '^https://ieuvqiuzqyqfiiayafqo\.supabase\.co/storage/v1/object/public/post-media/slides/' then
    raise exception 'slide 2 must be an uploaded post-media/slides file' using errcode = '22023';
  end if;
  st := case
    when p_status in ('draft', 'approved') then p_status
    when p_status = 'published' and (select private.is_admin()) then 'published'
    else p.status end;

  update public.stories set title = head, excerpt = left(body, 700), body = body, image_url = p_images[1], place = loc, published_at = coalesce(published_at, now())
   where id = p.story_id;
  update public.posts set
    headline = head, summary = left(body, 700), caption = cap, location = loc, keyword = loc,
    hashtags = case when p_hashtags is null then hashtags else p_hashtags end,
    status = st,
    frame_url = coalesce(p_frame_url, frame_url),
    slides = case when p_slide2_url is null then slides else jsonb_build_array(p_slide2_url) end,
    media_override = jsonb_build_object('url', p_images[1], 'kind', 'image', 'source', 'upload'),
    poster_layout = jsonb_build_object('count', n, 'slots', slots),
    rev = rev + 1,
    pipeline_updated_at = now()
  where id = p_post_id;
  if p_promo is not null and p_promo <> '' then
    perform public.set_post_promo(p_post_id, p_promo);
  end if;
  perform private.audit('post.custom_save', 'post', p_post_id::text, jsonb_build_object('count', n, 'status', st));
  return jsonb_build_object('post_id', p_post_id, 'story_id', p.story_id, 'status', st);
end $$;

revoke all on function public.admin_create_custom_post(text, text, text, text, text[], int, text, jsonb, text, text, text) from public, anon;
revoke all on function public.admin_save_custom_post(bigint, text, text, text, text, text[], int, text, jsonb, text, text, text) from public, anon;
grant execute on function public.admin_create_custom_post(text, text, text, text, text[], int, text, jsonb, text, text, text) to authenticated;
grant execute on function public.admin_save_custom_post(bigint, text, text, text, text, text[], int, text, jsonb, text, text, text) to authenticated;
