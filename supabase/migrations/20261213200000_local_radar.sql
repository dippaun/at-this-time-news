-- Kalavad local radar ("Google Location Traffic" admin tab): public place data (Google Places API New) + public news/alert signals -> story leads.
-- Only public PLACE and NEWS data. No individual people are tracked. Nothing here publishes anything: leads become drafts only through the normal pipeline.

create table if not exists public.local_radar_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  trigger text,
  google_enabled boolean not null default false,
  calls jsonb not null default '{}',     -- API call counts per endpoint / SKU
  counts jsonb not null default '{}',    -- places scanned, leads created per type
  areas jsonb not null default '[]',     -- area slugs scanned this run
  note text
);

create table if not exists public.local_places (       -- latest known state of each Google place in the radar area
  place_id text primary key,
  name text not null default '',
  primary_type text, types jsonb not null default '[]',
  business_status text,
  rating real, user_rating_count int,
  lat double precision, lng double precision,
  address text, maps_uri text,
  area text,                                           -- area slug from config/kalavad-areas.json
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_run bigint
);
create index if not exists local_places_area_idx on public.local_places (area);

create table if not exists public.local_place_snapshots (
  id bigserial primary key,
  run_id bigint references public.local_radar_runs(id) on delete cascade,
  place_id text not null,
  area text,
  name text, primary_type text, business_status text,
  rating real, user_rating_count int,
  scanned_at timestamptz not null default now()
);
create index if not exists local_place_snapshots_place_idx on public.local_place_snapshots (place_id, scanned_at desc);

create table if not exists public.local_area_scans (   -- which areas have a Google baseline (first scan only records, never flags "new")
  area text primary key,
  first_scan_at timestamptz not null default now(),
  last_scan_at timestamptz not null default now(),
  scans int not null default 1
);

create table if not exists public.local_leads (
  id bigserial primary key,
  type text not null check (type in ('place_new','place_closed','place_reopened','place_trending','news','video','alert')),
  title text not null default '',
  summary text not null default '',
  place_name text,
  village text,
  category text,
  lat double precision, lng double precision,
  maps_url text,
  source_url text,
  source_name text,
  place_id text,
  detected_at timestamptz not null default now(),
  published_at timestamptz,
  score int not null default 0,
  status text not null default 'new' check (status in ('new','approved','dismissed','converted')),
  dedupe_key text not null unique,
  meta jsonb not null default '{}',
  run_id bigint references public.local_radar_runs(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz
);
create index if not exists local_leads_status_idx on public.local_leads (status, detected_at desc);
create index if not exists local_leads_type_idx on public.local_leads (type, detected_at desc);
create index if not exists local_leads_village_idx on public.local_leads (village);
create index if not exists local_leads_run_idx on public.local_leads (run_id);
create index if not exists local_leads_updated_by_idx on public.local_leads (updated_by);
create index if not exists local_place_snapshots_run_idx on public.local_place_snapshots (run_id);

-- stamp who changed a lead; only status can change from the browser
create or replace function private.local_leads_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    new.updated_by := auth.uid(); new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists local_leads_guard on public.local_leads;
create trigger local_leads_guard before update on public.local_leads for each row execute function private.local_leads_guard();

alter table public.local_radar_runs enable row level security;
alter table public.local_places enable row level security;
alter table public.local_place_snapshots enable row level security;
alter table public.local_area_scans enable row level security;
alter table public.local_leads enable row level security;

revoke all on public.local_radar_runs, public.local_places, public.local_place_snapshots, public.local_area_scans, public.local_leads from anon, authenticated;
grant select on public.local_radar_runs, public.local_places, public.local_area_scans, public.local_leads to authenticated;
grant update (status) on public.local_leads to authenticated;
revoke all on sequence public.local_leads_id_seq, public.local_radar_runs_id_seq, public.local_place_snapshots_id_seq from anon, authenticated;

drop policy if exists "members read leads" on public.local_leads;
create policy "members read leads" on public.local_leads for select to authenticated using ((select private.is_member()));
drop policy if exists "editors update leads" on public.local_leads;
create policy "editors update leads" on public.local_leads for update to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));
drop policy if exists "members read radar runs" on public.local_radar_runs;
create policy "members read radar runs" on public.local_radar_runs for select to authenticated using ((select private.is_member()));
drop policy if exists "members read places" on public.local_places;
create policy "members read places" on public.local_places for select to authenticated using ((select private.is_member()));
drop policy if exists "members read area scans" on public.local_area_scans;
create policy "members read area scans" on public.local_area_scans for select to authenticated using ((select private.is_member()));

-- "Create draft": a lead becomes a pipeline job; the pipeline writes the post through its normal path (validator, image chain, photo gate) as a DRAFT only.
alter table public.jobs add column if not exists lead_id bigint references public.local_leads(id) on delete set null;
create index if not exists jobs_lead_idx on public.jobs (lead_id);
alter table public.jobs drop constraint if exists jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check check (kind in ('regenerate_frame','regenerate_text','lead_draft'));

create or replace function public.lead_create_draft(p_lead bigint) returns bigint language plpgsql security definer set search_path = '' as $$
declare j bigint; l public.local_leads;
begin
  if not (select private.is_editor()) then raise exception 'editors only'; end if;
  select * into l from public.local_leads where id = p_lead;
  if l.id is null then raise exception 'lead not found'; end if;
  select id into j from public.jobs where lead_id = p_lead and kind = 'lead_draft' and status = 'queued';
  if j is null then
    insert into public.jobs (kind, post_id, lead_id, status, requested_by) values ('lead_draft', null, p_lead, 'queued', auth.uid()) returning id into j;
  end if;
  update public.local_leads set status = 'converted', meta = meta || jsonb_build_object('draft_job', j) where id = p_lead;
  perform private.audit('lead_create_draft', 'local_leads', p_lead::text, jsonb_build_object('job', j));
  return j;
end $$;
revoke all on function public.lead_create_draft(bigint) from public, anon;
grant execute on function public.lead_create_draft(bigint) to authenticated;
