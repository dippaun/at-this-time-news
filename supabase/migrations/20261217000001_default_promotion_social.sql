-- Final demo (Dec 17, 2026): built-in default promotion (Atur) + Social Media radar. Everything lives in Postgres; the admin and the
-- pipeline read it from here. RLS on every table, explicit GRANTs, privileged writes only through checked RPCs / Edge Functions.

-- ===================================================================== 1. Built-in default promotion
alter table public.ad_campaigns add column if not exists is_builtin boolean not null default false;
alter table public.ad_campaigns add column if not exists is_default boolean not null default false;
alter table public.ad_campaigns add column if not exists contact text check (contact is null or char_length(contact) <= 60);
create unique index if not exists ad_campaigns_one_default on public.ad_campaigns ((true)) where is_default;

-- built-in campaigns cannot be deleted (pause them or pick another default instead)
create or replace function private.ad_builtin_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.is_builtin then raise exception 'the built-in promotion cannot be deleted (pause it or choose another default)' using errcode = '42501'; end if;
  return old;
end $$;
drop trigger if exists ad_builtin_guard on public.ad_campaigns;
create trigger ad_builtin_guard before delete on public.ad_campaigns for each row execute function private.ad_builtin_guard();
revoke all on function private.ad_builtin_guard() from public, anon, authenticated;

-- promotion settings (auto_rotate = old automatic rotation of paid campaigns; off by default: every post carries the DEFAULT promotion
-- unless the editor picks another campaign or "no promotion" on that post)
insert into public.app_settings (key, value) values ('promotions', '{"auto_rotate": false}'::jsonb) on conflict (key) do nothing;

-- Editors choose the default promotion (null = no default). Invoker rights: RLS "editors update ads" applies.
create or replace function public.set_default_promotion(p_campaign bigint) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  if not (select private.is_editor()) then raise exception 'editors only' using errcode = '42501'; end if;
  if p_campaign is not null and not exists (select 1 from public.ad_campaigns where id = p_campaign and status = 'active') then
    raise exception 'campaign is not active' using errcode = '23514'; end if;
  update public.ad_campaigns set is_default = false, updated_at = now() where is_default and id is distinct from p_campaign;
  if p_campaign is not null then update public.ad_campaigns set is_default = true, updated_at = now() where id = p_campaign; end if;
  perform private.audit('promo.default', 'ad_campaigns', coalesce(p_campaign::text, 'none'), '{}'::jsonb);
  return jsonb_build_object('default', p_campaign);
end $$;
revoke all on function public.set_default_promotion(bigint) from public, anon;
grant execute on function public.set_default_promotion(bigint) to authenticated;
grant update (is_default) on public.ad_campaigns to authenticated;
grant insert (contact), update (contact) on public.ad_campaigns to authenticated;

-- The default campaign as JSON (null when none / not active today).
create or replace function private.default_promotion() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', ac.id, 'advertiser', ac.advertiser, 'band_post_url', ac.band_post_url, 'band_reel_url', ac.band_reel_url,
                            'poster_url', ac.poster_url, 'creative_rev', ac.creative_rev, 'is_builtin', ac.is_builtin)
    from public.ad_campaigns ac
   where ac.is_default and ac.status = 'active'
     and (ac.starts_on is null or ac.starts_on <= (now() at time zone 'Asia/Kolkata')::date)
     and (ac.ends_on is null or ac.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
   limit 1
$$;
revoke all on function private.default_promotion() from public, anon;
grant execute on function private.default_promotion() to authenticated;

-- Campaigns an editor can pick (now with default / built-in flags and the reel band).
create or replace function public.promo_campaigns() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not (select private.is_member()) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', ac.id, 'advertiser', ac.advertiser, 'is_demo', ac.is_demo, 'is_default', ac.is_default, 'is_builtin', ac.is_builtin,
        'posts_left', greatest(ac.target_posts - u.np, 0), 'reels_left', greatest(ac.target_reels - u.nr, 0),
        'band_post_url', ac.band_post_url, 'band_reel_url', ac.band_reel_url) order by ac.is_default desc, (ac.target_posts - u.np) desc, ac.id)
      from public.ad_campaigns ac
      left join lateral (select count(*) filter (where x.kind = 'post') as np, count(*) filter (where x.kind = 'reel') as nr
                         from public.ad_placements x where x.campaign_id = ac.id and x.status in ('placed','pending')) u on true
     where ac.status = 'active'
       and (ac.starts_on is null or ac.starts_on <= (now() at time zone 'Asia/Kolkata')::date)
       and (ac.ends_on is null or ac.ends_on >= (now() at time zone 'Asia/Kolkata')::date)), '[]'::jsonb) end
$$;

-- Current promotion of one post: choice = 'campaign' (editor picked one), 'none' (editor removed it) or 'default' (no choice => default campaign).
create or replace function public.post_promotion(p_post bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pr record; pl record; adv text; dflt jsonb;
begin
  if not (select private.is_member()) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into pr from public.post_promotions where post_id = p_post;
  select * into pl from public.ad_placements where kind = 'post' and target = p_post::text and status <> 'released';
  if pl.id is not null then select advertiser into adv from public.ad_campaigns where id = pl.campaign_id; end if;
  dflt := private.default_promotion();
  return jsonb_build_object('post_id', p_post, 'mode', pr.mode, 'on', pl.id is not null or (pr.mode is distinct from 'off' and dflt is not null),
    'choice', case when pr.mode = 'off' then 'none' when pl.id is not null then 'campaign' else 'default' end,
    'campaign_id', coalesce(pl.campaign_id, case when pr.mode is distinct from 'off' then (dflt->>'id')::bigint end),
    'advertiser', coalesce(adv, case when pr.mode is distinct from 'off' then dflt->>'advertiser' end), 'placement_id', pl.id,
    'band_url', coalesce(pl.creative_url, case when pr.mode is distinct from 'off' then dflt->>'band_post_url' end),
    'default', dflt, 'campaigns', public.promo_campaigns());
end $$;

-- One call for the draft editor's promotion picker: p_choice = 'default' | 'none' | '<campaign id>'.
create or replace function public.set_post_promo(p_post bigint, p_choice text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ex record;
begin
  if not (select private.is_editor()) then raise exception 'editors only' using errcode = '42501'; end if;
  if not exists (select 1 from public.posts where id = p_post) then raise exception 'post not found' using errcode = 'P0002'; end if;
  if p_choice = 'default' then
    select * into ex from public.ad_placements where kind = 'post' and target = p_post::text;
    if ex.id is not null and ex.status <> 'released' then
      update public.ad_placements set status = 'released', released_at = now(), note = 'editor chose the default promotion' where id = ex.id;
    end if;
    delete from public.post_promotions where post_id = p_post;
    perform private.audit('promo.default_on_post', 'post', p_post::text, '{}'::jsonb);
    return public.post_promotion(p_post);
  elsif p_choice = 'none' then
    return public.set_post_promotion(p_post, false, null);
  elsif p_choice ~ '^[0-9]{1,18}$' then
    return public.set_post_promotion(p_post, true, p_choice::bigint);
  end if;
  raise exception 'bad choice' using errcode = '22023';
end $$;
revoke all on function public.set_post_promo(bigint, text) from public, anon;
grant execute on function public.set_post_promo(bigint, text) to authenticated;

-- Pipeline claim: existing placements are returned as before; NEW automatic placements only when promotions.auto_rotate is on.
-- Every other post carries the default promotion (returned once as 'default'); 'off' = posts where the editor removed promotion.
create or replace function private.ads_claim_posts(p_posts jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  pid bigint; ex record; c record; res jsonb := '[]'::jsonb; today date := (now() at time zone 'Asia/Kolkata')::date; full_ boolean := false; new_ int := 0;
  ids bigint[]; rotate boolean := coalesce((select (value->>'auto_rotate')::boolean from public.app_settings where key = 'promotions'), false);
begin
  perform pg_advisory_xact_lock(hashtext('att_ads_claim'));
  update public.ad_placements set status = 'released', released_at = now(), note = 'reservation expired'
   where status = 'pending' and placed_at < now() - interval '3 hours';
  select coalesce(array_agg(distinct x), '{}') into ids from (
    select (e #>> '{}')::bigint as x from jsonb_array_elements(coalesce(p_posts, '[]'::jsonb)) e
    union select post_id from public.post_promotions) z;
  for pid in select u.x from unnest(ids) u(x) order by array_position(ids, u.x) loop
    select * into ex from public.ad_placements where kind = 'post' and target = pid::text;
    if found and ex.status <> 'released' then
      res := res || jsonb_build_array(jsonb_build_object('post_id', pid, 'placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'creative_rev', ex.creative_rev, 'is_new', false));
      continue;
    end if;
    if not rotate or full_ then continue; end if;
    if exists (select 1 from public.post_promotions pp where pp.post_id = pid and pp.mode = 'off') then continue; end if;
    if not exists (select 1 from public.posts p join public.stories s on s.id = p.story_id
                   where p.id = pid and p.active and s.kalavad and p.status in ('draft','approved')) then continue; end if;
    select ac.id, ac.band_post_url, ac.creative_rev into c
      from public.ad_campaigns ac
      left join lateral (select count(*) as n, max(x.placed_at) as last from public.ad_placements x
                         where x.campaign_id = ac.id and x.kind = 'post' and x.status in ('placed','pending')) u on true
     where ac.status = 'active' and not ac.is_default and ac.target_posts > u.n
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
  return jsonb_build_object('placements', res, 'new', new_, 'default', private.default_promotion(),
    'off', coalesce((select jsonb_agg(post_id) from public.post_promotions where mode = 'off'), '[]'::jsonb));
end $$;

-- Reels: a promoted post's campaign wins; otherwise the DEFAULT campaign's reel band (rotation of paid campaigns only with auto_rotate).
create or replace function private.ads_claim_reel(p_tag text, p_stories jsonb default '[]'::jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare ex record; c record; today date := (now() at time zone 'Asia/Kolkata')::date; forced bigint;
  rotate boolean := coalesce((select (value->>'auto_rotate')::boolean from public.app_settings where key = 'promotions'), false);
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
  select pp.campaign_id into forced
    from public.post_promotions pp join public.posts p on p.id = pp.post_id
    join public.ad_campaigns ac on ac.id = pp.campaign_id
   where pp.mode = 'on' and p.status <> 'rejected'
     and p.story_id in (select (e #>> '{}')::bigint from jsonb_array_elements(case when jsonb_typeof(p_stories) = 'array' then p_stories else '[]'::jsonb end) e where (e #>> '{}') ~ '^[0-9]+$')
     and ac.status = 'active' and (ac.starts_on is null or ac.starts_on <= today) and (ac.ends_on is null or ac.ends_on >= today)
   order by pp.updated_at desc limit 1;
  if forced is null and not rotate then forced := (private.default_promotion()->>'id')::bigint; end if;
  if forced is not null then
    select ac.id, ac.band_reel_url, ac.creative_rev into c from public.ad_campaigns ac where ac.id = forced;
    insert into public.ad_placements (campaign_id, kind, target, creative_url, creative_rev, status, note)
    values (c.id, 'reel', p_tag, c.band_reel_url, c.creative_rev, 'pending', 'promotion on this reel') returning * into ex;
    return jsonb_build_object('placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'status', ex.status, 'is_new', true, 'promo', true);
  end if;
  if not rotate then return jsonb_build_object('placement_id', null, 'reason', 'no default promotion'); end if;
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
revoke all on function private.ads_claim_posts(jsonb), private.ads_claim_reel(text, jsonb) from public, anon, authenticated;

-- Automatic placements made by the old rotation (no editor choice) give way to the default promotion.
update public.ad_placements x set status = 'released', released_at = now(), note = 'default promotion (Atur) takes over'
 where x.kind = 'post' and x.status <> 'released'
   and not exists (select 1 from public.post_promotions pp where pp.post_id = x.post_id and pp.mode = 'on' and pp.campaign_id = x.campaign_id);

-- ===================================================================== 2. Social Media radar
create table if not exists public.social_accounts (
  id bigint generated always as identity primary key,
  platform text not null default 'instagram' check (platform in ('instagram','x','facebook','youtube','threads','web')),
  handle text not null check (char_length(btrim(handle)) between 1 and 80 and handle !~ '\s'),
  label text check (label is null or char_length(label) <= 120),
  url text check (url is null or url ~ '^https://'),
  active boolean not null default true,
  last_scan_at timestamptz, last_status text, last_found int, last_error text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists social_accounts_handle_uq on public.social_accounts (platform, lower(handle));
create index if not exists social_accounts_created_by_idx on public.social_accounts (created_by);

create table if not exists public.social_keywords (
  id bigint generated always as identity primary key,
  word text not null check (char_length(btrim(word)) between 2 and 60),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists social_keywords_word_uq on public.social_keywords (lower(word));
create index if not exists social_keywords_created_by_idx on public.social_keywords (created_by);

create table if not exists public.social_scan_runs (
  id bigint generated always as identity primary key,
  trigger text not null default 'manual' check (trigger in ('manual','schedule','test')),
  started_at timestamptz not null default now(), finished_at timestamptz,
  status text not null default 'running' check (status in ('running','ok','partial','error')),
  found int not null default 0, new_items int not null default 0,
  report jsonb not null default '[]'::jsonb,
  requested_by uuid references auth.users(id) on delete set null
);
create index if not exists social_scan_runs_started_idx on public.social_scan_runs (started_at desc);
create index if not exists social_scan_runs_requested_by_idx on public.social_scan_runs (requested_by);

create table if not exists public.social_items (
  id bigint generated always as identity primary key,
  platform text not null check (platform in ('instagram','x','facebook','youtube','threads','web')),
  account_id bigint references public.social_accounts(id) on delete set null,
  handle text, author text,
  external_id text not null check (char_length(external_id) between 1 and 200),
  permalink text not null check (permalink ~ '^https://'),
  caption text not null default '' check (char_length(caption) <= 5000),
  media_type text not null default 'image' check (media_type in ('image','video','carousel','text')),
  media_url text, thumb_url text, stored_media_url text,
  posted_at timestamptz,
  matched_keywords text[] not null default '{}',
  found_via text not null default 'account' check (found_via in ('account','keyword')),
  news_score int not null default 0 check (news_score between 0 and 100),
  news_reason text,
  status text not null default 'new' check (status in ('new','drafted','dismissed')),
  job_id bigint references public.jobs(id) on delete set null,
  post_id bigint,
  run_id bigint references public.social_scan_runs(id) on delete set null,
  first_seen_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint social_items_uq unique (platform, external_id)
);
create index if not exists social_items_feed_idx on public.social_items (status, posted_at desc nulls last);
create index if not exists social_items_account_idx on public.social_items (account_id);
create index if not exists social_items_job_idx on public.social_items (job_id);
create index if not exists social_items_run_idx on public.social_items (run_id);

alter table public.social_accounts enable row level security;
alter table public.social_keywords enable row level security;
alter table public.social_scan_runs enable row level security;
alter table public.social_items enable row level security;
create policy "members read social accounts" on public.social_accounts for select to authenticated using ((select private.is_member()));
create policy "editors add social accounts" on public.social_accounts for insert to authenticated with check ((select private.is_editor()));
create policy "editors edit social accounts" on public.social_accounts for update to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));
create policy "editors delete social accounts" on public.social_accounts for delete to authenticated using ((select private.is_editor()));
create policy "members read social keywords" on public.social_keywords for select to authenticated using ((select private.is_member()));
create policy "editors add social keywords" on public.social_keywords for insert to authenticated with check ((select private.is_editor()));
create policy "editors edit social keywords" on public.social_keywords for update to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));
create policy "editors delete social keywords" on public.social_keywords for delete to authenticated using ((select private.is_editor()));
create policy "members read social runs" on public.social_scan_runs for select to authenticated using ((select private.is_member()));
create policy "members read social items" on public.social_items for select to authenticated using ((select private.is_member()));
create policy "editors triage social items" on public.social_items for update to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));

revoke all on public.social_accounts, public.social_keywords, public.social_scan_runs, public.social_items from anon, authenticated;
grant select, delete on public.social_accounts, public.social_keywords to authenticated;
grant insert (platform, handle, label, url, active), update (platform, handle, label, url, active) on public.social_accounts to authenticated;
grant insert (word, active), update (word, active) on public.social_keywords to authenticated;
grant select on public.social_scan_runs, public.social_items to authenticated;
grant update (status) on public.social_items to authenticated;

create or replace function private.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at := now(); return new; end $$;
revoke all on function private.touch_updated_at() from public, anon, authenticated;
drop trigger if exists social_accounts_touch on public.social_accounts;
create trigger social_accounts_touch before update on public.social_accounts for each row execute function private.touch_updated_at();
drop trigger if exists social_items_touch on public.social_items;
create trigger social_items_touch before update on public.social_items for each row execute function private.touch_updated_at();

-- "Make News Draft": the item becomes a pipeline job; the pipeline writes the post through its normal path
-- (validator, image chain, photo / watermark gate) as a DRAFT only. The source link stays internal (never in the post).
alter table public.jobs add column if not exists social_item_id bigint references public.social_items(id) on delete set null;
create index if not exists jobs_social_item_idx on public.jobs (social_item_id);
alter table public.jobs drop constraint if exists jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check check (kind in ('regenerate_frame','regenerate_text','lead_draft','social_draft'));

create or replace function public.social_make_draft(p_item bigint) returns bigint language plpgsql security definer set search_path = '' as $$
declare j bigint; it public.social_items;
begin
  if not (select private.is_editor()) then raise exception 'editors only' using errcode = '42501'; end if;
  select * into it from public.social_items where id = p_item;
  if it.id is null then raise exception 'item not found' using errcode = 'P0002'; end if;
  if coalesce(it.stored_media_url, it.media_url, it.thumb_url) is null then raise exception 'this item has no image or video' using errcode = '23514'; end if;
  select id into j from public.jobs where social_item_id = p_item and kind = 'social_draft' and status in ('queued','done');
  if j is null then
    insert into public.jobs (kind, post_id, social_item_id, status, requested_by) values ('social_draft', null, p_item, 'queued', auth.uid()) returning id into j;
  end if;
  update public.social_items set status = 'drafted', job_id = j where id = p_item;
  perform private.audit('social_make_draft', 'social_items', p_item::text, jsonb_build_object('job', j));
  return j;
end $$;
revoke all on function public.social_make_draft(bigint) from public, anon;
grant execute on function public.social_make_draft(bigint) to authenticated;

-- Seed: the 4 Instagram pages Deep shared + Kalavad-area keywords (editable in the admin).
insert into public.social_accounts (platform, handle, label, url, created_by) values
  ('instagram', 'i_love_kalavad1', 'I LOVE KALAVAD', 'https://www.instagram.com/i_love_kalavad1', null),
  ('instagram', 'swaraj_rajkot', 'Swaraj Rajkot', 'https://www.instagram.com/swaraj_rajkot', null),
  ('instagram', 'phulchhab.digital', 'Phulchhab Digital', 'https://www.instagram.com/phulchhab.digital', null),
  ('instagram', 'ilovejamnagar', 'I Love Jamnagar', 'https://www.instagram.com/ilovejamnagar', null)
on conflict do nothing;
insert into public.social_keywords (word, created_by) values
  ('કાલાવડ', null), ('kalavad', null), ('kalawad', null), ('જામનગર', null), ('jamnagar', null), ('રાજકોટ', null),
  ('rajkot', null), ('લાલપુર', null), ('ધ્રોલ', null), ('નિકાવા', null)
on conflict do nothing;
