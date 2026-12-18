-- Atur live bridge: request log table + public posters storage bucket
create table if not exists public.atur_requests (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  post_id text,
  story_id text,
  note text,
  status text not null default 'queued',
  result_note text,
  requested_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_atur_requests_created_at on public.atur_requests (created_at desc);
create index if not exists idx_atur_requests_post_id on public.atur_requests (post_id) where post_id is not null;

alter table public.atur_requests enable row level security;

grant select, insert, update on public.atur_requests to authenticated;

drop policy if exists "members read atur requests" on public.atur_requests;
create policy "members read atur requests" on public.atur_requests
  for select to authenticated
  using ((select private.is_member()));

drop policy if exists "editors insert atur requests" on public.atur_requests;
create policy "editors insert atur requests" on public.atur_requests
  for insert to authenticated
  with check ((select private.is_editor()));

drop policy if exists "editors update atur requests" on public.atur_requests;
create policy "editors update atur requests" on public.atur_requests
  for update to authenticated
  using ((select private.is_editor()))
  with check ((select private.is_editor()));

insert into storage.buckets (id, name, public)
values ('posters', 'posters', true)
on conflict (id) do update set public = true;
