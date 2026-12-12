-- Include promotion (પ્રમોશન ઉમેરો): per-post promotion choice made in the admin post draft editor.
-- mode 'on'  = the editor included a campaign's ad on this post (claims a post slot of that campaign right away)
-- mode 'off' = the editor removed the ad from this post (slot given back; the automatic rotation never re-adds it)
-- No row = automatic behaviour as before (the pipeline's rotation claims slots for the freshest drafts).
-- Reels: a reel built from a post with mode 'on' carries that campaign's reel footer (private.ads_claim_reel checks it).
create table public.post_promotions (
  post_id bigint primary key references public.posts(id) on delete cascade,
  mode text not null check (mode in ('on','off')),
  campaign_id bigint references public.ad_campaigns(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index post_promotions_campaign_idx on public.post_promotions (campaign_id);
alter table public.post_promotions enable row level security;
create policy "members read post promotions" on public.post_promotions for select to authenticated using ((select private.is_member()));
revoke all on public.post_promotions from anon, authenticated;
grant select on public.post_promotions to authenticated;

-- Active campaigns an editor can pick, with remaining post / reel slots (most remaining posts first).
create or replace function public.promo_campaigns() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not (select private.is_member()) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', ac.id, 'advertiser', ac.advertiser, 'is_demo', ac.is_demo,
        'posts_left', greatest(ac.target_posts - u.np, 0), 'reels_left', greatest(ac.target_reels - u.nr, 0),
        'band_post_url', ac.band_post_url) order by (ac.target_posts - u.np) desc, ac.id)
      from public.ad_campaigns ac
      left join lateral (select count(*) filter (where x.kind = 'post') as np, count(*) filter (where x.kind = 'reel') as nr
                         from public.ad_placements x where x.campaign_id = ac.id and x.status in ('placed','pending')) u on true
     where ac.status = 'active'
       and (ac.starts_on is null or ac.starts_on <= (now() at time zone 'Asia/Kolkata')::date)
       and (ac.ends_on is null or ac.ends_on >= (now() at time zone 'Asia/Kolkata')::date)), '[]'::jsonb) end
$$;

-- Current promotion state of one post.
create or replace function public.post_promotion(p_post bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pr record; pl record; adv text;
begin
  if not (select private.is_member()) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into pr from public.post_promotions where post_id = p_post;
  select * into pl from public.ad_placements where kind = 'post' and target = p_post::text and status <> 'released';
  if pl.id is not null then select advertiser into adv from public.ad_campaigns where id = pl.campaign_id; end if;
  return jsonb_build_object('post_id', p_post, 'mode', pr.mode, 'on', pl.id is not null,
    'campaign_id', pl.campaign_id, 'advertiser', adv, 'placement_id', pl.id, 'band_url', pl.creative_url,
    'campaigns', public.promo_campaigns());
end $$;

-- Editor toggles "Include promotion" on a post. p_on = true claims a post slot of p_campaign (null = the active campaign
-- with the most remaining post slots; the campaign already on the post if it has one). p_on = false releases the slot.
create or replace function public.set_post_promotion(p_post bigint, p_on boolean, p_campaign bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare po record; ex record; c record; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (select private.is_editor()) then raise exception 'editor or admin role required' using errcode = '42501'; end if;
  select p.id, p.status, p.active, s.kalavad into po from public.posts p left join public.stories s on s.id = p.story_id where p.id = p_post;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('att_ads_claim'));
  select * into ex from public.ad_placements where kind = 'post' and target = p_post::text;

  if not p_on then
    if ex.id is not null and ex.status <> 'released' then
      update public.ad_placements set status = 'released', released_at = now(), note = 'promotion removed by editor' where id = ex.id;
    end if;
    insert into public.post_promotions (post_id, mode, campaign_id, updated_by) values (p_post, 'off', null, (select auth.uid()))
      on conflict (post_id) do update set mode = 'off', campaign_id = null, updated_by = excluded.updated_by, updated_at = now();
    perform private.audit('promo.off', 'post', p_post::text, jsonb_build_object('campaign_id', ex.campaign_id));
    return public.post_promotion(p_post);
  end if;

  if po.status not in ('draft','approved') or not po.active then raise exception 'promotion can be added to drafts and ready posts only' using errcode = '23514'; end if;

  -- already carrying an ad and no other campaign asked: keep it
  if ex.id is not null and ex.status <> 'released' and (p_campaign is null or p_campaign = ex.campaign_id) then
    insert into public.post_promotions (post_id, mode, campaign_id, updated_by) values (p_post, 'on', ex.campaign_id, (select auth.uid()))
      on conflict (post_id) do update set mode = 'on', campaign_id = excluded.campaign_id, updated_by = excluded.updated_by, updated_at = now();
    return public.post_promotion(p_post);
  end if;

  if p_campaign is not null then
    select ac.id, ac.band_post_url, ac.creative_rev, ac.target_posts into c from public.ad_campaigns ac
     where ac.id = p_campaign and ac.status = 'active' and (ac.starts_on is null or ac.starts_on <= today) and (ac.ends_on is null or ac.ends_on >= today);
    if not found then raise exception 'campaign is not active' using errcode = '23514'; end if;
  else
    select ac.id, ac.band_post_url, ac.creative_rev, ac.target_posts into c from public.ad_campaigns ac
     where ac.status = 'active' and (ac.starts_on is null or ac.starts_on <= today) and (ac.ends_on is null or ac.ends_on >= today)
     order by (ac.target_posts - (select count(*) from public.ad_placements x where x.campaign_id = ac.id and x.kind = 'post' and x.status in ('placed','pending'))) desc, ac.id
     limit 1;
    if not found then raise exception 'no active campaign' using errcode = '23514'; end if;
  end if;
  if (select count(*) from public.ad_placements x where x.campaign_id = c.id and x.kind = 'post' and x.status in ('placed','pending')) >= c.target_posts then
    raise exception 'campaign has no post slots remaining' using errcode = '23514';
  end if;
  -- switching campaign: the old campaign gets its slot back
  if ex.id is not null and ex.status <> 'released' then
    update public.ad_placements set status = 'released', released_at = now(), note = 'promotion switched campaign' where id = ex.id;
  end if;
  insert into public.ad_placements (campaign_id, kind, target, post_id, creative_url, creative_rev, status, note)
  values (c.id, 'post', p_post::text, p_post, c.band_post_url, c.creative_rev, 'placed', 'promotion included by editor')
  on conflict (kind, target) do update set campaign_id = excluded.campaign_id, creative_url = excluded.creative_url, creative_rev = excluded.creative_rev,
    status = 'placed', placed_at = now(), released_at = null, confirmed_at = null, note = excluded.note;
  insert into public.post_promotions (post_id, mode, campaign_id, updated_by) values (p_post, 'on', c.id, (select auth.uid()))
    on conflict (post_id) do update set mode = 'on', campaign_id = excluded.campaign_id, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit('promo.on', 'post', p_post::text, jsonb_build_object('campaign_id', c.id));
  return public.post_promotion(p_post);
end $$;

revoke all on function public.promo_campaigns(), public.post_promotion(bigint), public.set_post_promotion(bigint, boolean, bigint) from public, anon;
grant execute on function public.promo_campaigns(), public.post_promotion(bigint), public.set_post_promotion(bigint, boolean, bigint) to authenticated;

-- Automatic rotation: never re-add an ad an editor removed; promoted posts keep the slot the editor claimed.
create or replace function private.ads_claim_posts(p_posts jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  pid bigint; ex record; c record; res jsonb := '[]'::jsonb; today date := (now() at time zone 'Asia/Kolkata')::date; full_ boolean := false; new_ int := 0;
  ids bigint[];
begin
  perform pg_advisory_xact_lock(hashtext('att_ads_claim'));
  update public.ad_placements set status = 'released', released_at = now(), note = 'reservation expired'
   where status = 'pending' and placed_at < now() - interval '3 hours';
  -- posts the pipeline knows about + every post an editor promoted / un-promoted (so an older promoted post is applied too)
  select coalesce(array_agg(distinct x), '{}') into ids from (
    select (e #>> '{}')::bigint as x from jsonb_array_elements(coalesce(p_posts, '[]'::jsonb)) e
    union select post_id from public.post_promotions) z;
  for pid in select u.x from unnest(ids) u(x) order by array_position(ids, u.x) loop
    select * into ex from public.ad_placements where kind = 'post' and target = pid::text;
    if found and ex.status <> 'released' then
      res := res || jsonb_build_array(jsonb_build_object('post_id', pid, 'placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'creative_rev', ex.creative_rev, 'is_new', false));
      continue;
    end if;
    if exists (select 1 from public.post_promotions pp where pp.post_id = pid and pp.mode = 'off') then continue; end if;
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

-- Reel slot. p_stories = story ids in the reel (custom request or daily bulletin). If one of them belongs to a post whose editor
-- turned "Include promotion" on, the reel carries THAT campaign's reel footer (its reel slot is counted); otherwise unchanged rotation.
create or replace function private.ads_claim_reel(p_tag text, p_stories jsonb default '[]'::jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare ex record; c record; today date := (now() at time zone 'Asia/Kolkata')::date; forced bigint;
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
  if forced is not null then
    select ac.id, ac.band_reel_url, ac.creative_rev into c from public.ad_campaigns ac where ac.id = forced;
    insert into public.ad_placements (campaign_id, kind, target, creative_url, creative_rev, status, note)
    values (c.id, 'reel', p_tag, c.band_reel_url, c.creative_rev, 'pending', 'promotion included on a post in this reel') returning * into ex;
    return jsonb_build_object('placement_id', ex.id, 'campaign_id', ex.campaign_id, 'creative_url', ex.creative_url, 'status', ex.status, 'is_new', true, 'promo', true);
  end if;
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
drop function if exists private.ads_claim_reel(text);
revoke all on function private.ads_claim_posts(jsonb), private.ads_claim_reel(text, jsonb) from public, anon, authenticated;
