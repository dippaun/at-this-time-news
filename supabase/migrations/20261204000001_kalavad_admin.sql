-- AT THIS TIME · Kalavad admin: schema, roles, RLS, audit.
-- Authorisation comes ONLY from public.profiles.role (never user_metadata). Pipeline writes go through the
-- pipeline-sync Edge Function (shared secret, direct DB connection), never from the browser.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------- Roles ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'viewer' check (role in ('admin','editor','viewer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function private.app_role() returns text
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = (select auth.uid())
$$;
create or replace function private.is_editor() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role in ('admin','editor') from public.profiles p where p.id = (select auth.uid())), false)
$$;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role = 'admin' from public.profiles p where p.id = (select auth.uid())), false)
$$;
create or replace function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()))
$$;
revoke all on function private.app_role(), private.is_editor(), private.is_admin(), private.is_member() from public, anon;
grant execute on function private.app_role(), private.is_editor(), private.is_admin(), private.is_member() to authenticated;

-- ---------- Content (written by the pipeline) ----------
create table public.stories (
  id bigint primary key,                 -- SQLite items.id
  title text not null default '',
  excerpt text not null default '',
  link text,
  publisher text,
  image_url text,
  published_at timestamptz,
  tag text not null default '',
  place text not null default '',
  kalavad boolean not null default false, -- Kalavad is the primary subject
  kscore int not null default 0,
  focus text,
  category text,
  via text,
  public_url text,
  synced_at timestamptz not null default now()
);
create index stories_kalavad_pub_idx on public.stories (kalavad, published_at desc);

create table public.posts (
  id bigint primary key,                 -- SQLite posts.id
  story_id bigint references public.stories(id) on delete cascade,
  headline text not null default '',
  summary text not null default '',
  caption text not null default '',
  hashtags jsonb not null default '[]',
  keywords jsonb not null default '[]',
  category text, focus text, lang text, template text,
  score real,
  status text not null default 'draft' check (status in ('draft','approved','rejected','published')),
  keyword text not null default '',
  location text not null default '',
  frame_url text, reel_frame_url text,
  slides jsonb not null default '[]',
  rev int not null default 1,
  summarizer text,
  active boolean not null default true,
  admin_version int not null default 0,          -- bumped on every human edit
  admin_synced_version int not null default 0,   -- last version the pipeline applied
  edited_by uuid references auth.users(id) on delete set null,
  edited_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  pipeline_updated_at timestamptz,
  synced_at timestamptz not null default now()
);
create index posts_status_idx on public.posts (status, created_at desc);
create index posts_story_idx on public.posts (story_id);
create index posts_keyword_idx on public.posts (keyword, created_at desc);
create index posts_pending_idx on public.posts (id) where admin_version > admin_synced_version;
create index posts_edited_by_idx on public.posts (edited_by);
create index posts_approved_by_idx on public.posts (approved_by);

create table public.reels (
  tag text primary key,
  url text, poster text, title text,
  story_ids jsonb not null default '[]',
  hidden boolean not null default false,
  created_at timestamptz,
  synced_at timestamptz not null default now()
);

create table public.mandi_rates (
  id bigint generated always as identity primary key,
  yard text not null, date date not null, commodity text not null,
  min_price numeric, max_price numeric, unit text, arrival text,
  source text not null default '',
  synced_at timestamptz not null default now(),
  unique (yard, date, commodity, source)
);
create index mandi_rates_date_idx on public.mandi_rates (date desc, yard);

create table public.sources (
  id bigint primary key,
  name text, url text, lang text, focus text,
  enabled boolean not null default true,
  admin_version int not null default 0,
  admin_synced_version int not null default 0,
  last_status text, last_count int, last_fetched_at timestamptz,
  synced_at timestamptz not null default now()
);

-- ---------- Config (written by admins, read by the pipeline) ----------
create table public.keywords (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('village','watch')),
  parent text not null default 'kalavad',
  en text not null,
  gu text not null default '',
  enabled boolean not null default true,
  origin text not null default 'admin' check (origin in ('config','admin')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (kind, parent, en)
);
create index keywords_created_by_idx on public.keywords (created_by);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index app_settings_updated_by_idx on public.app_settings (updated_by);

create table public.jobs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('regenerate_frame','regenerate_text')),
  post_id bigint references public.posts(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','done','failed')),
  result text,
  requested_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index jobs_queued_idx on public.jobs (created_at) where status = 'queued';
create index jobs_post_idx on public.jobs (post_id);
create index jobs_requested_by_idx on public.jobs (requested_by);

create table public.sync_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  counts jsonb not null default '{}'
);
create index sync_runs_at_idx on public.sync_runs (at desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_email text,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'
);
create index audit_log_at_idx on public.audit_log (at desc);

-- ---------- Triggers ----------
create or replace function private.audit(p_action text, p_entity text, p_id text, p_details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
  values ((select auth.uid()), (select u.email from auth.users u where u.id = (select auth.uid())), p_action, p_entity, p_id, coalesce(p_details, '{}'));
end $$;
revoke all on function private.audit(text, text, text, jsonb) from public, anon, authenticated;

-- Human edits of a post: bump admin_version so the pipeline pulls them; stamp who/when; audit.
create or replace function private.posts_human_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ch jsonb := '{}';
begin
  if (select auth.uid()) is null then return new; end if;   -- pipeline (direct DB) writes are not human edits
  if new.status is distinct from old.status then ch := ch || jsonb_build_object('status', jsonb_build_array(old.status, new.status)); end if;
  if new.headline is distinct from old.headline then ch := ch || jsonb_build_object('headline', new.headline); end if;
  if new.summary is distinct from old.summary then ch := ch || jsonb_build_object('summary', true); end if;
  if new.caption is distinct from old.caption then ch := ch || jsonb_build_object('caption', true); end if;
  if new.hashtags is distinct from old.hashtags then ch := ch || jsonb_build_object('hashtags', true); end if;
  if ch = '{}'::jsonb then return new; end if;
  new.admin_version := old.admin_version + 1;
  new.edited_by := (select auth.uid());
  new.edited_at := now();
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_by := (select auth.uid()); new.approved_at := now();
  end if;
  perform private.audit(case when ch ? 'status' then 'post.' || new.status else 'post.edit' end, 'post', new.id::text, ch);
  return new;
end $$;
create trigger posts_human_edit before update on public.posts for each row execute function private.posts_human_edit();

create or replace function private.sources_human_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or new.enabled is not distinct from old.enabled then return new; end if;
  new.admin_version := old.admin_version + 1;
  perform private.audit(case when new.enabled then 'source.enable' else 'source.disable' end, 'source', new.id::text, jsonb_build_object('name', new.name));
  return new;
end $$;
create trigger sources_human_edit before update on public.sources for each row execute function private.sources_human_edit();

create or replace function private.config_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return coalesce(new, old); end if;
  if tg_table_name = 'app_settings' and tg_op <> 'DELETE' then new.updated_by := (select auth.uid()); new.updated_at := now(); end if;
  perform private.audit(tg_table_name || '.' || lower(tg_op), tg_table_name,
    case when tg_table_name = 'app_settings' then coalesce(new.key, old.key) else coalesce(new.id, old.id)::text end,
    case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger keywords_audit before insert or update or delete on public.keywords for each row execute function private.config_audit();
create trigger app_settings_audit before insert or update or delete on public.app_settings for each row execute function private.config_audit();

create or replace function private.jobs_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    perform private.audit('job.' || new.kind, 'post', new.post_id::text, '{}');
  end if;
  return new;
end $$;
create trigger jobs_audit after insert on public.jobs for each row execute function private.jobs_audit();

-- Profiles: role changes mirror into app_metadata (display only; RLS reads profiles), keep >= 1 admin, audit.
create or replace function private.profiles_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if old.role = 'admin' and new.role <> 'admin'
       and (select count(*) from public.profiles where role = 'admin' and id <> old.id) = 0 then
      raise exception 'At least one admin must remain';
    end if;
    if new.role is distinct from old.role then
      update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || jsonb_build_object('role', new.role) where id = new.id;
      perform private.audit('user.role', 'user', new.email, jsonb_build_object('from', old.role, 'to', new.role));
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function private.profiles_guard();

-- Public sign-ups are blocked: only accounts created by an admin (app_metadata.created_by = 'admin-panel',
-- which only the service role / SQL can set) are accepted. app_metadata is not user-editable.
create or replace function private.block_public_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data->>'created_by', '') <> 'admin-panel' then
    raise exception 'Sign-ups are disabled. Ask an admin to create your account.';
  end if;
  return new;
end $$;
create trigger block_public_signup before insert on auth.users for each row execute function private.block_public_signup();

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r text := coalesce(new.raw_app_meta_data->>'role', 'viewer');
begin
  if r not in ('admin','editor','viewer') then r := 'viewer'; end if;
  insert into public.profiles (id, email, display_name, role)
  values (new.id, new.email, coalesce(new.raw_app_meta_data->>'display_name', split_part(new.email, '@', 1)), r)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();
revoke all on function private.posts_human_edit(), private.sources_human_edit(), private.config_audit(), private.jobs_audit(),
  private.profiles_guard(), private.block_public_signup(), private.handle_new_user() from public, anon, authenticated;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.stories enable row level security;
alter table public.posts enable row level security;
alter table public.reels enable row level security;
alter table public.mandi_rates enable row level security;
alter table public.sources enable row level security;
alter table public.keywords enable row level security;
alter table public.app_settings enable row level security;
alter table public.jobs enable row level security;
alter table public.sync_runs enable row level security;
alter table public.audit_log enable row level security;

-- Read: any signed-in team member (viewer, editor, admin)
create policy "members read stories" on public.stories for select to authenticated using ((select private.is_member()));
create policy "members read posts" on public.posts for select to authenticated using ((select private.is_member()));
create policy "members read reels" on public.reels for select to authenticated using ((select private.is_member()));
create policy "members read mandi" on public.mandi_rates for select to authenticated using ((select private.is_member()));
create policy "members read sources" on public.sources for select to authenticated using ((select private.is_member()));
create policy "members read keywords" on public.keywords for select to authenticated using ((select private.is_member()));
create policy "members read settings" on public.app_settings for select to authenticated using ((select private.is_member()));
create policy "members read jobs" on public.jobs for select to authenticated using ((select private.is_member()));
create policy "members read sync runs" on public.sync_runs for select to authenticated using ((select private.is_member()));
create policy "editors read audit" on public.audit_log for select to authenticated using ((select private.is_editor()));
create policy "own or admin read profiles" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

-- Editors + admins: review drafts (approve / reject / edit), hide reels, queue regenerate jobs
create policy "editors update posts" on public.posts for update to authenticated
  using ((select private.is_editor()))
  with check ((select private.is_editor()) and (status <> 'published' or (select private.is_admin())));
create policy "editors update reels" on public.reels for update to authenticated
  using ((select private.is_editor())) with check ((select private.is_editor()));
create policy "editors queue jobs" on public.jobs for insert to authenticated
  with check ((select private.is_editor()) and requested_by = (select auth.uid()) and status = 'queued');

-- Admins only: keywords / villages, settings, sources, users
create policy "admins insert keywords" on public.keywords for insert to authenticated with check ((select private.is_admin()));
create policy "admins update keywords" on public.keywords for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admins delete keywords" on public.keywords for delete to authenticated using ((select private.is_admin()) and origin = 'admin');
create policy "admins insert settings" on public.app_settings for insert to authenticated with check ((select private.is_admin()));
create policy "admins update settings" on public.app_settings for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admins update sources" on public.sources for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admins update profiles" on public.profiles for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------- Data API exposure (tables are not auto-exposed): least privilege, column-scoped writes ----------
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.stories, public.posts, public.reels, public.mandi_rates, public.sources,
  public.keywords, public.app_settings, public.jobs, public.sync_runs, public.audit_log to authenticated;
grant update (status, headline, summary, caption, hashtags) on public.posts to authenticated;
grant update (hidden) on public.reels to authenticated;
grant update (enabled) on public.sources to authenticated;
grant update (role, display_name) on public.profiles to authenticated;
grant insert (kind, parent, en, gu, enabled) on public.keywords to authenticated;
grant update (enabled, gu) on public.keywords to authenticated;
grant delete on public.keywords to authenticated;
grant insert (key, value), update (value) on public.app_settings to authenticated;
grant insert (kind, post_id) on public.jobs to authenticated;

-- ---------- Pipeline shared secret (only its SHA-256 is stored; plain value lives in GitHub + nowhere else) ----------
create table private.sync_secret (id int primary key default 1 check (id = 1), sha256 text not null, created_at timestamptz not null default now());
revoke all on private.sync_secret from public, anon, authenticated;

-- Default settings
insert into public.app_settings (key, value) values
  ('brand', '{"brandName":"AT THIS TIME","handle":"@at_this_time_jasdan","whatsapp":"72038 88088"}'),
  ('pipeline', '{"maxPerRun":6,"autoApproveScore":0}'),
  ('instagram', '{"mode":"demo","note":"Publishing is stubbed. Approved = ready to post."}');
