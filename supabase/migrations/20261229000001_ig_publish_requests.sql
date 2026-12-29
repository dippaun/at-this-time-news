-- Kalavad Admin manual Instagram upload -> GitHub uploader queue.
-- Editors/admins record a confirmed publish request here; the GitHub Actions worker
-- (kalavad-auto-pipeline concurrency group, GitHub secrets IG_USER_ID / IG_ACCESS_TOKEN) claims it and publishes.
-- No Instagram credentials are stored in Supabase.

create table if not exists public.ig_publish_requests (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('post', 'reel')),
  post_id bigint references public.posts(id) on delete cascade,
  reel_tag text,
  caption text not null check (char_length(btrim(caption)) between 1 and 2200),
  status text not null default 'queued' check (status in ('queued', 'publishing', 'published', 'failed', 'cancelled')),
  confirmed boolean not null default false check (confirmed),
  allow_older boolean not null default false,
  requested_by uuid default auth.uid(),
  requested_email text,
  error text,
  ig_media_id text,
  ig_published_at timestamptz,
  permalink text,
  worker_run text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  constraint ig_publish_requests_target check (
    (kind = 'post' and post_id is not null and reel_tag is null)
    or (kind = 'reel' and reel_tag is not null and post_id is null)
  )
);

comment on table public.ig_publish_requests is 'Confirmed manual Instagram uploads from Kalavad Admin. Published by the GitHub Actions uploader, never by the browser.';

create unique index if not exists ig_publish_requests_active_post_uidx
  on public.ig_publish_requests (post_id) where kind = 'post' and status in ('queued', 'publishing');
create unique index if not exists ig_publish_requests_active_reel_uidx
  on public.ig_publish_requests (reel_tag) where kind = 'reel' and status in ('queued', 'publishing');
create index if not exists ig_publish_requests_status_idx on public.ig_publish_requests (status, created_at);
create index if not exists ig_publish_requests_post_idx on public.ig_publish_requests (post_id) where post_id is not null;
create index if not exists ig_publish_requests_requested_by_idx on public.ig_publish_requests (requested_by);

-- Non-secret readiness signal written by the GitHub uploader.
create table if not exists public.ig_uploader_status (
  id smallint primary key default 1 check (id = 1),
  connected boolean not null default false,
  credentials_present boolean not null default false,
  enabled boolean not null default false,
  supabase_access boolean not null default false,
  username text,
  meta_ok boolean,
  last_meta_error text,
  last_meta_error_at timestamptz,
  last_checked timestamptz,
  worker_run text,
  updated_at timestamptz not null default now()
);
insert into public.ig_uploader_status (id) values (1) on conflict (id) do nothing;

alter table public.ig_publish_requests enable row level security;
alter table public.ig_uploader_status enable row level security;

revoke all on public.ig_publish_requests from anon, authenticated, public;
revoke all on public.ig_uploader_status from anon, authenticated, public;
grant select on public.ig_publish_requests to authenticated;
grant select on public.ig_uploader_status to authenticated;

drop policy if exists "editors read ig publish requests" on public.ig_publish_requests;
create policy "editors read ig publish requests" on public.ig_publish_requests
  for select to authenticated
  using ((select private.is_editor()));

drop policy if exists "editors read ig uploader status" on public.ig_uploader_status;
create policy "editors read ig uploader status" on public.ig_uploader_status
  for select to authenticated
  using ((select private.is_editor()));

-- Validate + normalise new requests. Runs for every insert path.
create or replace function private.ig_publish_requests_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  r record;
begin
  if tg_op = 'INSERT' then
    new.status := 'queued';
    new.error := null;
    new.ig_media_id := null;
    new.ig_published_at := null;
    new.permalink := null;
    new.claimed_at := null;
    new.finished_at := null;
    new.attempts := 0;
    new.created_at := now();
    new.updated_at := now();
    if new.requested_by is null then new.requested_by := (select auth.uid()); end if;
    if new.requested_by is not null and new.requested_email is null then
      select pr.email into new.requested_email from public.profiles pr where pr.id = new.requested_by;
    end if;
    new.caption := btrim(new.caption);

    if new.kind = 'post' then
      if new.post_id = 7 then
        raise exception 'protected_promo' using errcode = 'P0001';
      end if;
      select po.id, po.status, po.active, po.ig_media_id, po.ig_published_at into p from public.posts po where po.id = new.post_id;
      if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;
      if p.ig_media_id is not null or p.ig_published_at is not null then
        raise exception 'already_published' using errcode = 'P0001';
      end if;
      if p.status not in ('approved', 'published') then
        raise exception 'post_not_approved' using errcode = 'P0001';
      end if;
      if coalesce(p.active, true) = false then
        raise exception 'post_inactive' using errcode = 'P0001';
      end if;
    elsif new.kind = 'reel' then
      select re.tag, re.url, re.ig_media_id, re.ig_published_at into r from public.reels re where re.tag = new.reel_tag;
      if not found then raise exception 'reel_not_found' using errcode = 'P0001'; end if;
      if r.ig_media_id is not null or r.ig_published_at is not null then
        raise exception 'already_published' using errcode = 'P0001';
      end if;
      if coalesce(r.url, '') !~* '^https://' then
        raise exception 'reel_has_no_video' using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.ig_publish_requests_guard() from public, anon, authenticated;

drop trigger if exists ig_publish_requests_guard on public.ig_publish_requests;
create trigger ig_publish_requests_guard before insert on public.ig_publish_requests
  for each row execute function private.ig_publish_requests_guard();

-- Editors/admins create a confirmed request. Returns the request row (existing active one if a duplicate).
create or replace function public.ig_request_publish(
  p_kind text,
  p_post_id bigint default null,
  p_reel_tag text default null,
  p_caption text default null,
  p_confirmed boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  existing public.ig_publish_requests%rowtype;
  created public.ig_publish_requests%rowtype;
  cap text := btrim(coalesce(p_caption, ''));
begin
  if uid is null or not (select private.is_editor()) then
    return jsonb_build_object('ok', false, 'error', 'editors_only');
  end if;
  if p_confirmed is not true then
    return jsonb_build_object('ok', false, 'error', 'confirmation_required');
  end if;
  if p_kind not in ('post', 'reel') then
    return jsonb_build_object('ok', false, 'error', 'bad_kind');
  end if;
  if cap = '' then
    return jsonb_build_object('ok', false, 'error', 'caption_empty');
  end if;

  if p_kind = 'post' then
    select * into existing from public.ig_publish_requests
      where kind = 'post' and post_id = p_post_id and status in ('queued', 'publishing') limit 1;
  else
    select * into existing from public.ig_publish_requests
      where kind = 'reel' and reel_tag = p_reel_tag and status in ('queued', 'publishing') limit 1;
  end if;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'request', to_jsonb(existing));
  end if;

  begin
    insert into public.ig_publish_requests (kind, post_id, reel_tag, caption, confirmed, allow_older, requested_by)
    values (
      p_kind,
      case when p_kind = 'post' then p_post_id end,
      case when p_kind = 'reel' then p_reel_tag end,
      left(cap, 2200),
      true,
      true,          -- the editor explicitly confirmed this manual upload, so the 24h auto window does not apply
      uid
    )
    returning * into created;
  exception
    when unique_violation then
      if p_kind = 'post' then
        select * into existing from public.ig_publish_requests
          where kind = 'post' and post_id = p_post_id and status in ('queued', 'publishing') limit 1;
      else
        select * into existing from public.ig_publish_requests
          where kind = 'reel' and reel_tag = p_reel_tag and status in ('queued', 'publishing') limit 1;
      end if;
      return jsonb_build_object('ok', true, 'duplicate', true, 'request', to_jsonb(existing));
    when sqlstate 'P0001' then
      return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;

  insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
  values (uid, created.requested_email, 'instagram.request_publish', created.kind, coalesce(created.post_id::text, created.reel_tag),
          jsonb_build_object('request_id', created.id));

  return jsonb_build_object('ok', true, 'duplicate', false, 'request', to_jsonb(created));
end;
$$;
revoke all on function public.ig_request_publish(text, bigint, text, text, boolean) from public, anon;
grant execute on function public.ig_request_publish(text, bigint, text, text, boolean) to authenticated;

-- Editors may cancel their own request while it is still queued.
create or replace function public.ig_cancel_publish_request(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  row_ public.ig_publish_requests%rowtype;
begin
  if uid is null or not (select private.is_editor()) then
    return jsonb_build_object('ok', false, 'error', 'editors_only');
  end if;
  update public.ig_publish_requests
     set status = 'cancelled', finished_at = now(), updated_at = now()
   where id = p_id and status = 'queued'
     and (requested_by = uid or (select private.is_admin()))
  returning * into row_;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_queued'); end if;
  return jsonb_build_object('ok', true, 'request', to_jsonb(row_));
end;
$$;
revoke all on function public.ig_cancel_publish_request(bigint) from public, anon;
grant execute on function public.ig_cancel_publish_request(bigint) to authenticated;
