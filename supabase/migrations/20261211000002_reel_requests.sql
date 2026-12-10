-- Reels from selected posts: editors pick posts (in order) in the admin, the pipeline renders an AI-reporter bulletin of exactly those stories.
-- Browser: insert (post_ids, title) + read. Status/URLs are written only by the reel-requests Edge Function (shared pipeline secret).
create table if not exists public.reel_requests (
  id bigint generated always as identity primary key,
  post_ids bigint[] not null check (cardinality(post_ids) between 1 and 8),
  story_ids bigint[],
  title text not null default '' check (length(title) <= 120),
  status text not null default 'queued' check (status in ('queued','dispatched','rendering','ready','failed','cancelled')),
  progress text,
  run_url text,
  url text,
  poster text,
  tag text,
  duration real,
  error text,
  requested_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  claimed_at timestamptz,
  done_at timestamptz
);
create index if not exists reel_requests_status_idx on public.reel_requests (status, created_at);
create index if not exists reel_requests_requested_by_idx on public.reel_requests (requested_by);

-- Guard: valid posts only, no duplicates, max 3 open requests per user; audit.
create or replace function private.reel_requests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare open_n int; missing int;
begin
  if (select auth.uid()) is null then return new; end if;   -- service connection (pipeline) is not limited
  if tg_op = 'INSERT' then
    if (select count(distinct x) from unnest(new.post_ids) x) <> cardinality(new.post_ids) then raise exception 'duplicate posts in the selection'; end if;
    select count(*) into missing from unnest(new.post_ids) x where not exists (select 1 from public.posts p where p.id = x and p.story_id is not null);
    if missing > 0 then raise exception 'unknown post in the selection'; end if;
    select count(*) into open_n from public.reel_requests r where r.requested_by = (select auth.uid()) and r.status in ('queued','dispatched','rendering');
    if open_n >= 3 then raise exception 'you already have 3 reels in progress; wait for one to finish'; end if;
    new.status := 'queued'; new.story_ids := null; new.created_at := now(); new.updated_at := now();
    perform private.audit('reel_request.create', 'reel_request', null, jsonb_build_object('posts', new.post_ids, 'title', new.title));
  elsif tg_op = 'UPDATE' then
    -- browsers may only cancel their own (or, for admins, any) still-queued request
    if not (old.status = 'queued' and new.status = 'cancelled') then raise exception 'only a queued request can be cancelled'; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
revoke all on function private.reel_requests_guard() from public, anon, authenticated;
drop trigger if exists reel_requests_guard on public.reel_requests;
create trigger reel_requests_guard before insert or update on public.reel_requests for each row execute function private.reel_requests_guard();

alter table public.reel_requests enable row level security;
drop policy if exists "members read reel requests" on public.reel_requests;
create policy "members read reel requests" on public.reel_requests for select to authenticated using ((select private.is_member()));
drop policy if exists "editors request reels" on public.reel_requests;
create policy "editors request reels" on public.reel_requests for insert to authenticated
  with check ((select private.is_editor()) and requested_by = (select auth.uid()));
drop policy if exists "editors cancel own queued reels" on public.reel_requests;
create policy "editors cancel own queued reels" on public.reel_requests for update to authenticated
  using ((select private.is_editor()) and status = 'queued' and (requested_by = (select auth.uid()) or (select private.is_admin())))
  with check (status = 'cancelled');

revoke all on public.reel_requests from anon, authenticated;
grant select on public.reel_requests to authenticated;
grant insert (post_ids, title) on public.reel_requests to authenticated;
grant update (status) on public.reel_requests to authenticated;
