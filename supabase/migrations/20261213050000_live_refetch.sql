-- Live refetch: when each story was FIRST fetched (stories.synced_at is bumped on every push, so it cannot say), and a log of every discovery run.
alter table public.stories add column if not exists fetched_at timestamptz;
update public.stories set fetched_at = coalesce(published_at, synced_at, now()) where fetched_at is null;
alter table public.stories alter column fetched_at set default now();
alter table public.stories alter column fetched_at set not null;
create index if not exists stories_kalavad_fetched_idx on public.stories (kalavad, fetched_at desc);

create table if not exists public.discovery_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz not null default now(),
  status text not null default 'ok',
  trigger text,
  fetched int not null default 0,
  new_stories int not null default 0,
  new_kalavad int not null default 0,
  new_posts int not null default 0,
  gh_run bigint,
  gh_event text,
  note text
);
create index if not exists discovery_runs_started_idx on public.discovery_runs (started_at desc);
alter table public.discovery_runs enable row level security;
drop policy if exists "members read discovery runs" on public.discovery_runs;
create policy "members read discovery runs" on public.discovery_runs for select to authenticated using ((select private.is_member()));
revoke all on public.discovery_runs from anon, authenticated;
grant select on public.discovery_runs to authenticated;

-- "No new news" popup threshold (minutes), editable in Settings > Pipeline
update public.app_settings set value = value || '{"noNewsMinutes":30}'::jsonb where key = 'pipeline' and not (value ? 'noNewsMinutes');
