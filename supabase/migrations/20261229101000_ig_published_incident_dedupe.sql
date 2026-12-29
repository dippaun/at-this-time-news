-- Keep a durable snapshot of every Instagram publication for cross-outlet incident deduplication.
alter table private.ig_published_links
  add column if not exists body text,
  add column if not exists place text,
  add column if not exists alt_titles jsonb not null default '[]'::jsonb;

create index if not exists ig_published_links_published_at_idx
  on private.ig_published_links (ig_published_at desc);

create or replace function private.snapshot_ig_published_post(p public.posts)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.stories%rowtype;
begin
  if p.id = 7 then return; end if;
  if p.ig_media_id is null and p.ig_published_at is null then return; end if;
  select * into s from public.stories where id = p.story_id;

  insert into private.ig_published_links as l
    (post_id, story_id, link, title, ig_media_id, ig_published_at, body, place, alt_titles)
  values (
    p.id, p.story_id, s.link,
    coalesce(nullif(btrim(p.headline), ''), nullif(btrim(s.title), '')),
    p.ig_media_id, coalesce(p.ig_published_at, now()),
    left(coalesce(nullif(btrim(s.body), ''), nullif(btrim(p.summary), ''), nullif(btrim(s.excerpt), ''), p.caption), 4000),
    coalesce(nullif(btrim(p.location), ''), nullif(btrim(s.place), '')),
    case when nullif(btrim(s.title), '') is not null and btrim(s.title) <> btrim(coalesce(p.headline, ''))
      then jsonb_build_array(btrim(s.title)) else '[]'::jsonb end
  )
  on conflict (post_id) do update set
    story_id = coalesce(l.story_id, excluded.story_id),
    link = coalesce(nullif(l.link, ''), excluded.link),
    title = coalesce(nullif(l.title, ''), excluded.title),
    ig_media_id = coalesce(l.ig_media_id, excluded.ig_media_id),
    ig_published_at = coalesce(l.ig_published_at, excluded.ig_published_at),
    body = coalesce(nullif(l.body, ''), excluded.body),
    place = coalesce(nullif(l.place, ''), excluded.place),
    alt_titles = case when l.alt_titles = '[]'::jsonb then excluded.alt_titles else l.alt_titles end;
end;
$$;
revoke all on function private.snapshot_ig_published_post(public.posts) from public, anon, authenticated;

create or replace function private.record_ig_published_incident()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.snapshot_ig_published_post(old);
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.ig_media_id is null and old.ig_published_at is null then
      perform private.snapshot_ig_published_post(new);
    elsif new.ig_media_id is not null or new.ig_published_at is not null then
      -- Fill any missing snapshot without replacing the content captured at publication.
      if not exists (select 1 from private.ig_published_links where post_id = new.id and nullif(title, '') is not null) then
        perform private.snapshot_ig_published_post(new);
      end if;
    end if;
    return new;
  end if;
  perform private.snapshot_ig_published_post(new);
  return new;
end;
$$;
revoke all on function private.record_ig_published_incident() from public, anon, authenticated;

drop trigger if exists posts_record_ig_published_incident on public.posts;
create trigger posts_record_ig_published_incident
after insert or update of ig_media_id, ig_published_at on public.posts
for each row
when (new.ig_media_id is not null or new.ig_published_at is not null)
execute function private.record_ig_published_incident();

drop trigger if exists posts_preserve_ig_published_incident on public.posts;
create trigger posts_preserve_ig_published_incident
before delete on public.posts
for each row
when (old.ig_media_id is not null or old.ig_published_at is not null)
execute function private.record_ig_published_incident();

-- Capture any Instagram posts published since the earlier backfill.
do $$
declare p public.posts;
begin
  for p in select * from public.posts where id <> 7 and (ig_media_id is not null or ig_published_at is not null)
  loop
    perform private.snapshot_ig_published_post(p);
  end loop;
end $$;

create or replace function private.recent_ig_published(p_days integer default 5)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'post_id', l.post_id,
    'story_id', l.story_id,
    'link', l.link,
    'title', coalesce(nullif(l.title, ''), p.headline),
    'body', left(coalesce(l.body, s.body, p.summary, ''), 4000),
    'place', coalesce(l.place, ''),
    'alt_titles', l.alt_titles,
    'ig_published_at', coalesce(l.ig_published_at, l.recorded_at)
  ) order by coalesce(l.ig_published_at, l.recorded_at) desc), '[]'::jsonb)
  from private.ig_published_links l
  left join public.posts p on p.id = l.post_id
  left join public.stories s on s.id = l.story_id
  where coalesce(l.ig_published_at, l.recorded_at) >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 5), 14)));
$$;
revoke all on function private.recent_ig_published(integer) from public, anon, authenticated;

create or replace function public.worker_recent_ig_published(p_days integer default 5)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt()) ->> 'role', '') <> 'service_role' then
    raise exception 'worker access required' using errcode = '42501';
  end if;
  return private.recent_ig_published(p_days);
end;
$$;
revoke all on function public.worker_recent_ig_published(integer) from public, anon, authenticated;
grant execute on function public.worker_recent_ig_published(integer) to service_role;

notify pgrst, 'reload schema';
