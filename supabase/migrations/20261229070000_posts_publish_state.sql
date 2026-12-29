-- Kalavad Admin: the database is the single source of truth for Instagram publish state.
-- 1) Any post that has an Instagram media id / publish time is status 'published', whichever path wrote it
--    (scripts/ig-autopublish.mjs, scripts/kalavad-auto-pipeline.mjs, atur-bridge mark_ig_published, instagram-publish edge function).
--    The same trigger keeps pipeline-sync from pushing a published post back to 'approved'/'draft' on its next upsert.
-- 2) A post that becomes 'approved' (or 'published') gets approved_at when it is still null, so auto-approved posts
--    are counted by the "approved today" KPI.

create or replace function private.posts_publish_state()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.ig_media_id is not null or new.ig_published_at is not null then
    if new.ig_published_at is null then
      new.ig_published_at := case when tg_op = 'UPDATE' then coalesce(old.ig_published_at, now()) else now() end;
    end if;
    new.status := 'published';
  end if;

  if new.status in ('approved', 'published') and new.approved_at is null then
    if tg_op = 'INSERT' then
      new.approved_at := coalesce(new.ig_published_at, now());
    elsif old.status is distinct from new.status
       or (old.ig_media_id is null and old.ig_published_at is null and (new.ig_media_id is not null or new.ig_published_at is not null)) then
      new.approved_at := coalesce(new.ig_published_at, now());
    end if;
  end if;
  return new;
end
$$;

revoke all on function private.posts_publish_state() from public, anon, authenticated;

drop trigger if exists posts_publish_state on public.posts;
create trigger posts_publish_state
  before insert or update on public.posts
  for each row execute function private.posts_publish_state();

-- Backfill: posts already on Instagram but still 'approved'.
update public.posts
   set status = 'published',
       approved_at = coalesce(approved_at, ig_published_at, now())
 where (ig_media_id is not null or ig_published_at is not null)
   and status is distinct from 'published';

-- Backfill: approved posts whose approved_at was never recorded (auto-approved by the pipeline).
update public.posts
   set approved_at = coalesce(edited_at, created_at, now())
 where status in ('approved', 'published')
   and approved_at is null;

-- Live refresh in Admin: stream row changes for posts and reels (RLS still applies to subscribers).
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'posts') then
    alter publication supabase_realtime add table public.posts;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reels') then
    alter publication supabase_realtime add table public.reels;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reel_requests') then
    alter publication supabase_realtime add table public.reel_requests;
  end if;
end
$$;
