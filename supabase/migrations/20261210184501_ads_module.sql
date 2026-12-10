-- Ads (જાહેરાત): advertiser campaigns shown as a footer band on posts (1080x1350) and reels (1080x1920).
-- Placements are claimed ONLY by the pipeline (ads-sync Edge Function, direct DB, advisory lock) => accurate, idempotent counts.
-- Browser: members read; editors/admins create, edit, pause, delete campaigns and upload creatives (bucket 'ads').

create table public.ad_campaigns (
  id bigint generated always as identity primary key,
  advertiser text not null check (char_length(btrim(advertiser)) between 1 and 120),
  line text not null default '' check (char_length(line) <= 160),
  poster_url text not null check (poster_url ~ '^https://'),
  poster_path text,
  poster_w int check (poster_w > 0), poster_h int check (poster_h > 0),
  band_post_url text not null check (band_post_url ~ '^https://'),
  band_reel_url text not null check (band_reel_url ~ '^https://'),
  creative_rev int not null default 1,
  target_posts int not null default 0 check (target_posts between 0 and 10000),
  target_reels int not null default 0 check (target_reels between 0 and 10000),
  starts_on date,
  ends_on date,
  status text not null default 'active' check (status in ('active','paused')),
  is_demo boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ad_campaigns_dates check (ends_on is null or starts_on is null or ends_on >= starts_on),
  constraint ad_campaigns_some_target check (target_posts + target_reels > 0)
);
create index ad_campaigns_created_by_idx on public.ad_campaigns (created_by);
create index ad_campaigns_active_idx on public.ad_campaigns (id) where status = 'active';

create table public.ad_placements (
  id bigint generated always as identity primary key,
  campaign_id bigint not null references public.ad_campaigns(id) on delete cascade,
  kind text not null check (kind in ('post','reel')),
  target text not null check (char_length(target) between 1 and 80),   -- post id, or reel release tag
  post_id bigint,
  creative_url text not null,
  creative_rev int not null default 1,
  status text not null default 'placed' check (status in ('pending','placed','released')),
  thumb_url text,
  placed_at timestamptz not null default now(),
  confirmed_at timestamptz,
  released_at timestamptz,
  note text,
  constraint ad_placements_one_per_target unique (kind, target)
);
create index ad_placements_campaign_idx on public.ad_placements (campaign_id, kind, status);
create index ad_placements_pending_idx on public.ad_placements (placed_at) where status = 'pending';

-- Counts per campaign (security_invoker: RLS of the caller applies)
create view public.ad_campaign_stats with (security_invoker = true) as
select c.id as campaign_id,
  count(*) filter (where p.kind = 'post' and p.status = 'placed')  as posts_done,
  count(*) filter (where p.kind = 'post' and p.status = 'pending') as posts_pending,
  count(*) filter (where p.kind = 'reel' and p.status = 'placed')  as reels_done,
  count(*) filter (where p.kind = 'reel' and p.status = 'pending') as reels_pending,
  count(*) filter (where p.status = 'released') as released,
  max(p.placed_at) filter (where p.status <> 'released') as last_placed_at
from public.ad_campaigns c left join public.ad_placements p on p.campaign_id = c.id
group by c.id;

-- ---------- triggers ----------
create or replace function private.ad_campaigns_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare used_posts int; used_reels int; ch jsonb;
begin
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid()); new.created_at := now(); new.updated_at := now(); new.creative_rev := 1;
    if (select auth.uid()) is not null then perform private.audit('ad.created', 'ad', new.id::text, jsonb_build_object('advertiser', new.advertiser, 'posts', new.target_posts, 'reels', new.target_reels)); end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if (select auth.uid()) is not null then perform private.audit('ad.deleted', 'ad', old.id::text, jsonb_build_object('advertiser', old.advertiser)); end if;
    return old;
  end if;
  new.id := old.id; new.created_by := old.created_by; new.created_at := old.created_at; new.updated_at := now();
  -- a new creative applies to FUTURE placements only (existing placements keep the creative they were rendered with)
  if new.band_post_url is distinct from old.band_post_url or new.band_reel_url is distinct from old.band_reel_url or new.poster_url is distinct from old.poster_url then
    new.creative_rev := old.creative_rev + 1;
  else new.creative_rev := old.creative_rev; end if;
  -- targets can never drop below what is already placed / reserved
  select count(*) filter (where kind = 'post'), count(*) filter (where kind = 'reel') into used_posts, used_reels
    from public.ad_placements where campaign_id = old.id and status in ('placed','pending');
  if new.target_posts < used_posts then raise exception 'target_posts (%) is below the % posts already placed', new.target_posts, used_posts using errcode = '23514'; end if;
  if new.target_reels < used_reels then raise exception 'target_reels (%) is below the % reels already placed', new.target_reels, used_reels using errcode = '23514'; end if;
  if (select auth.uid()) is not null then
    ch := jsonb_build_object('advertiser', new.advertiser);
    if new.status is distinct from old.status then ch := ch || jsonb_build_object('status', new.status); end if;
    if new.creative_rev <> old.creative_rev then ch := ch || jsonb_build_object('creative_rev', new.creative_rev); end if;
    if new.target_posts <> old.target_posts or new.target_reels <> old.target_reels then ch := ch || jsonb_build_object('posts', new.target_posts, 'reels', new.target_reels); end if;
    perform private.audit(case when new.status is distinct from old.status then 'ad.' || new.status else 'ad.updated' end, 'ad', new.id::text, ch);
  end if;
  return new;
end $$;
create trigger ad_campaigns_guard before insert or update or delete on public.ad_campaigns for each row execute function private.ad_campaigns_guard();

-- A rejected post gives its ad slot back (only unpublished posts can be rejected).
create or replace function private.ad_release_on_reject() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.ad_placements set status = 'released', released_at = now(), note = 'post rejected'
   where kind = 'post' and target = new.id::text and status <> 'released';
  return new;
end $$;
create trigger posts_ad_release after update of status on public.posts for each row
  when (new.status = 'rejected' and old.status is distinct from 'rejected') execute function private.ad_release_on_reject();

-- ---------- pipeline claims (called only by the ads-sync Edge Function over the direct DB connection) ----------
-- p_posts: [post ids] newest first. Returns one row per post that HAS an ad after the call.
create or replace function private.ads_claim_posts(p_posts jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  pid bigint; ex record; c record; res jsonb := '[]'::jsonb; today date := (now() at time zone 'Asia/Kolkata')::date; full_ boolean := false; new_ int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('att_ads_claim'));
  update public.ad_placements set status = 'released', released_at = now(), note = 'reservation expired'
   where status = 'pending' and placed_at < now() - interval '3 hours';
  for pid in select (e #>> '{}')::bigint from jsonb_array_elements(coalesce(p_posts, '[]'::jsonb)) e loop
    select * into ex from public.ad_placements where kind = 'post' and target = pid::text;
    if found and ex.status <> 'released' then
      res := res || jsonb_build_array(jsonb_build_object('post_id', pid, 'placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'creative_rev', ex.creative_rev, 'is_new', false));
      continue;
    end if;
    if full_ then continue; end if;
    -- eligible: an active, unpublished (draft / ready) Kalavad post
    if not exists (select 1 from public.posts p join public.stories s on s.id = p.story_id
                   where p.id = pid and p.active and s.kalavad and p.status in ('draft','approved')) then continue; end if;
    -- fair rotation: lowest share of its target first, then the one that waited longest
    select ac.id, ac.band_post_url, ac.creative_rev into c
      from public.ad_campaigns ac
      left join lateral (select count(*) as n, max(x.placed_at) as last from public.ad_placements x
                         where x.campaign_id = ac.id and x.kind = 'post' and x.status in ('placed','pending')) u on true
     where ac.status = 'active' and ac.target_posts > u.n
       and (ac.starts_on is null or ac.starts_on <= today) and (ac.ends_on is null or ac.ends_on >= today)
     order by (u.n::numeric / ac.target_posts), u.last nulls first, ac.id
     limit 1;
    if not found then full_ := true; continue; end if;
    insert into public.ad_placements (campaign_id, kind, target, post_id, creative_url, creative_rev, status)
    values (c.id, 'post', pid::text, pid, c.band_post_url, c.creative_rev, 'placed')
    on conflict (kind, target) do update set campaign_id = excluded.campaign_id, creative_url = excluded.creative_url, creative_rev = excluded.creative_rev,
      status = 'placed', placed_at = now(), released_at = null, confirmed_at = null, note = null
    returning * into ex;
    new_ := new_ + 1;
    res := res || jsonb_build_array(jsonb_build_object('post_id', pid, 'placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'creative_rev', ex.creative_rev, 'is_new', true));
  end loop;
  return jsonb_build_object('placements', res, 'new', new_);
end $$;

-- Reserve a reel slot for a release tag (idempotent per tag). Pending until confirmed; expires after 3 h.
create or replace function private.ads_claim_reel(p_tag text) returns jsonb
language plpgsql set search_path = '' as $$
declare ex record; c record; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_tag is null or p_tag !~ '^[A-Za-z0-9._-]{3,80}$' then raise exception 'bad tag'; end if;
  perform pg_advisory_xact_lock(hashtext('att_ads_claim'));
  update public.ad_placements set status = 'released', released_at = now(), note = 'reservation expired'
   where status = 'pending' and placed_at < now() - interval '3 hours';
  select * into ex from public.ad_placements where kind = 'reel' and target = p_tag;
  if found and ex.status <> 'released' then
    return jsonb_build_object('placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'status', ex.status, 'is_new', false);
  end if;
  if found then return jsonb_build_object('placement_id', null, 'reason', 'released earlier for this tag'); end if;
  select ac.id, ac.band_reel_url, ac.creative_rev into c
    from public.ad_campaigns ac
    left join lateral (select count(*) as n, max(x.placed_at) as last from public.ad_placements x
                       where x.campaign_id = ac.id and x.kind = 'reel' and x.status in ('placed','pending')) u on true
   where ac.status = 'active' and ac.target_reels > u.n
     and (ac.starts_on is null or ac.starts_on <= today) and (ac.ends_on is null or ac.ends_on >= today)
   order by (u.n::numeric / ac.target_reels), u.last nulls first, ac.id
   limit 1;
  if not found then return jsonb_build_object('placement_id', null, 'reason', 'no active campaign with reels remaining'); end if;
  insert into public.ad_placements (campaign_id, kind, target, creative_url, creative_rev, status)
  values (c.id, 'reel', p_tag, c.band_reel_url, c.creative_rev, 'pending') returning * into ex;
  return jsonb_build_object('placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'status', ex.status, 'is_new', true);
end $$;

create or replace function private.ads_confirm_reel(p_tag text, p_ok boolean, p_thumb text) returns jsonb
language plpgsql set search_path = '' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('att_ads_claim'));
  if p_ok then
    update public.ad_placements set status = 'placed', confirmed_at = now(), thumb_url = nullif(left(coalesce(p_thumb, ''), 500), '')
     where kind = 'reel' and target = p_tag and status = 'pending';
  else
    update public.ad_placements set status = 'released', released_at = now(), note = 'reel render failed'
     where kind = 'reel' and target = p_tag and status = 'pending';
  end if;
  get diagnostics n = row_count;
  return jsonb_build_object('updated', n);
end $$;

revoke all on function private.ad_campaigns_guard(), private.ad_release_on_reject(), private.ads_claim_posts(jsonb),
  private.ads_claim_reel(text), private.ads_confirm_reel(text, boolean, text) from public, anon, authenticated;

-- ---------- RLS + Data API ----------
alter table public.ad_campaigns enable row level security;
alter table public.ad_placements enable row level security;
create policy "members read ads" on public.ad_campaigns for select to authenticated using ((select private.is_member()));
create policy "editors create ads" on public.ad_campaigns for insert to authenticated with check ((select private.is_editor()));
create policy "editors update ads" on public.ad_campaigns for update to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));
create policy "editors delete ads" on public.ad_campaigns for delete to authenticated using ((select private.is_editor()));
create policy "members read ad placements" on public.ad_placements for select to authenticated using ((select private.is_member()));

revoke all on public.ad_campaigns, public.ad_placements, public.ad_campaign_stats from anon, authenticated;
grant select, delete on public.ad_campaigns to authenticated;
grant insert (advertiser, line, poster_url, poster_path, poster_w, poster_h, band_post_url, band_reel_url, target_posts, target_reels, starts_on, ends_on, status, is_demo),
      update (advertiser, line, poster_url, poster_path, poster_w, poster_h, band_post_url, band_reel_url, target_posts, target_reels, starts_on, ends_on, status, is_demo)
   on public.ad_campaigns to authenticated;
grant select on public.ad_placements, public.ad_campaign_stats to authenticated;

-- ---------- Storage: public bucket for posters + rendered footer bands ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ads', 'ads', true, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/png','image/jpeg','image/webp'];
create policy "ads members read" on storage.objects for select to authenticated using (bucket_id = 'ads' and (select private.is_member()));
create policy "ads editors upload" on storage.objects for insert to authenticated with check (bucket_id = 'ads' and (select private.is_editor()));
create policy "ads editors update" on storage.objects for update to authenticated using (bucket_id = 'ads' and (select private.is_editor())) with check (bucket_id = 'ads' and (select private.is_editor()));
create policy "ads editors delete" on storage.objects for delete to authenticated using (bucket_id = 'ads' and (select private.is_editor()));
