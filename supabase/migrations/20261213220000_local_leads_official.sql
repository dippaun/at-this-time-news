-- Government sources watch (Gujarat Information Dept Jamnagar district releases, Jamnagar district portal notices):
-- leads of type 'official' with the official source URL. High-confidence Kalavad matches (place name in the title, released in the last 14 days)
-- are auto-queued through the same lead_draft job that the admin "Create draft" button uses -> the normal pipeline writes a DRAFT only.
alter table public.local_leads drop constraint if exists local_leads_type_check;
alter table public.local_leads add constraint local_leads_type_check check (type in ('place_new','place_closed','place_reopened','place_trending','news','video','alert','official'));
alter table public.jobs add column if not exists auto boolean not null default false;
