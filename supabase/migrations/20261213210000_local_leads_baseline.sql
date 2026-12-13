-- Google Location Traffic: places Google already showed as closed on the FIRST scan of an area are baseline only (closure date unknown).
-- They are kept but hidden by default behind the "Show baseline" filter; only closures detected as a change between two scans are real leads.
alter table public.local_leads add column if not exists baseline boolean not null default false;
update public.local_leads set baseline = true where type = 'place_closed' and coalesce((meta->>'at_baseline')::boolean, false) and not baseline;
create index if not exists local_leads_baseline_idx on public.local_leads (baseline, status, detected_at desc);
