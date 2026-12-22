-- Playable Kalavad video news: keep a stored MP4 / YouTube URL on social items and posts,
-- allow MP4 copies in the social-media bucket, and expose approved video posts to the public portal
-- without source handles, channel names, or permalinks.

alter table public.social_items add column if not exists stored_video_url text;
alter table public.posts add column if not exists video_url text;
alter table public.posts add column if not exists video_kind text;
alter table public.posts add column if not exists video_poster text;
alter table public.stories add column if not exists video_url text;
alter table public.stories add column if not exists video_kind text;

alter table public.posts drop constraint if exists posts_video_kind_check;
alter table public.posts add constraint posts_video_kind_check
  check (video_kind is null or video_kind in ('mp4', 'youtube'));
alter table public.stories drop constraint if exists stories_video_kind_check;
alter table public.stories add constraint stories_video_kind_check
  check (video_kind is null or video_kind in ('mp4', 'youtube'));

create index if not exists posts_video_public_idx
  on public.posts (status, id desc)
  where video_url is not null and status in ('approved', 'published') and active;

-- Instagram MP4 copies (thumbnails stay JPEG/PNG/WebP). 50 MB matches post-media.
update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
 where id = 'social-media';

-- Public Kalavad portal feed: approved / published video posts only. No source, handle, or permalink.
create or replace function public.kalavad_public_video_news(p_limit int default 24)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.item order by x.published_at desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', p.id,
      'story_id', p.story_id,
      'headline', p.headline,
      'summary', p.summary,
      'location', coalesce(nullif(p.location, ''), 'કાલાવડ'),
      'published_at', coalesce(s.published_at, p.created_at),
      'video_url', p.video_url,
      'video_kind', p.video_kind,
      'poster', coalesce(p.video_poster, s.image_url),
      'status', p.status
    ) as item,
    coalesce(s.published_at, p.created_at) as published_at
    from public.posts p
    join public.stories s on s.id = p.story_id
    where p.active
      and s.kalavad
      and p.status in ('approved', 'published')
      and p.video_url is not null
      and p.video_kind in ('mp4', 'youtube')
      and p.video_url ~ '^https://'
    order by coalesce(s.published_at, p.created_at) desc
    limit greatest(1, least(coalesce(p_limit, 24), 48))
  ) x
$$;
revoke all on function public.kalavad_public_video_news(int) from public;
grant execute on function public.kalavad_public_video_news(int) to anon, authenticated;
