-- Share mandi (APMC) rates: modal price column, a record of every share created from the admin, reel end-card switches.
-- Creatives are rendered in the admin (satori, same layout as the pipeline's reel end card), uploaded to the post-media bucket (mandi/*.png) and turned into
-- a normal draft (stories + posts rows, template mandi_post / mandi_story) by the mandi-share Edge Function, which re-reads the real rates from
-- public.mandi_rates itself. Publishing stays stubbed.
alter table public.mandi_rates add column if not exists modal_price numeric;

create sequence if not exists private.mandi_share_seq start with 5000000000;   -- ids of admin-made stories/posts (pipeline ids are small)
revoke all on sequence private.mandi_share_seq from public, anon, authenticated;

create table if not exists public.mandi_shares (
  id bigint generated always as identity primary key,
  post_id bigint references public.posts(id) on delete set null,
  yard text not null,
  rate_date date not null,
  kinds text[] not null check (kinds <@ array['post','story']::text[] and cardinality(kinds) between 1 and 2),
  crops jsonb not null,                 -- exactly what was printed: [{name,min,max,modal,delta}]
  caption text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists mandi_shares_post_idx on public.mandi_shares (post_id);
create index if not exists mandi_shares_created_by_idx on public.mandi_shares (created_by);
create index if not exists mandi_shares_created_idx on public.mandi_shares (created_at desc);
alter table public.mandi_shares enable row level security;
drop policy if exists "members read mandi shares" on public.mandi_shares;
create policy "members read mandi shares" on public.mandi_shares for select to authenticated using ((select private.is_member()));
revoke all on public.mandi_shares from anon, authenticated;
grant select on public.mandi_shares to authenticated;

-- Reel end card: per custom reel request (default on) and for the daily bulletin (app_settings.reels.mandi_endcard)
alter table public.reel_requests add column if not exists mandi_endcard boolean not null default true;
grant insert (post_ids, title, mandi_endcard) on public.reel_requests to authenticated;
insert into public.app_settings (key, value) values ('reels', '{"mandi_endcard": true}') on conflict (key) do nothing;
