-- Reel admin parity with posts: editable caption/script/order/ad, publish status, Deep requests, and grants.
-- Built-in Atur જીરુ (id 7) is referenced as the default campaign and is never altered here.

-- ---------- columns ----------
alter table public.reels
  add column if not exists custom_script text,
  add column if not exists post_ids bigint[],
  add column if not exists ad_campaign_id bigint references public.ad_campaigns(id) on delete set null,
  add column if not exists promo_mode text not null default 'default',
  add column if not exists status text not null default 'approved',
  add column if not exists sort_order integer,
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by uuid references auth.users(id) on delete set null;

alter table public.reel_requests
  add column if not exists ad_campaign_id bigint references public.ad_campaigns(id) on delete set null,
  add column if not exists promo_mode text not null default 'default';

alter table public.atur_requests
  add column if not exists reel_tag text,
  add column if not exists reel_request_id bigint;

alter table public.reels drop constraint if exists reels_promo_mode_check;
alter table public.reels add constraint reels_promo_mode_check
  check (promo_mode in ('default', 'none', 'campaign'));
alter table public.reels drop constraint if exists reels_status_check;
alter table public.reels add constraint reels_status_check
  check (status in ('draft', 'approved', 'published', 'archived'));

alter table public.reel_requests drop constraint if exists reel_requests_promo_mode_check;
alter table public.reel_requests add constraint reel_requests_promo_mode_check
  check (promo_mode in ('default', 'none', 'campaign'));

create index if not exists reels_sort_idx on public.reels (sort_order nulls last, created_at desc);
create index if not exists reels_ad_campaign_idx on public.reels (ad_campaign_id);
create index if not exists reel_requests_ad_campaign_idx on public.reel_requests (ad_campaign_id);
create index if not exists atur_requests_reel_tag_idx on public.atur_requests (reel_tag) where reel_tag is not null;

-- Existing gallery reels default to the built-in Atur campaign, matching posts.
update public.reels
   set ad_campaign_id = coalesce(ad_campaign_id, 7),
       promo_mode = coalesce(nullif(promo_mode, ''), 'default'),
       status = coalesce(nullif(status, ''), 'approved')
 where ad_campaign_id is null or promo_mode is null or status is null;

update public.reel_requests
   set ad_campaign_id = coalesce(ad_campaign_id, 7),
       promo_mode = coalesce(nullif(promo_mode, ''), 'default')
 where ad_campaign_id is null or promo_mode is null;

-- ---------- editor writes ----------
create or replace function private.reel_requests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare open_n int; missing int; sid bigint;
begin
  if (select auth.uid()) is null then return new; end if;   -- service connection (pipeline) is not limited
  if tg_op = 'INSERT' then
    if (select count(distinct x) from unnest(new.post_ids) x) <> cardinality(new.post_ids) then raise exception 'duplicate posts in the selection'; end if;
    select count(*) into missing from unnest(new.post_ids) x where not exists (select 1 from public.posts p where p.id = x and p.story_id is not null);
    if missing > 0 then raise exception 'unknown post in the selection'; end if;
    select count(*) into open_n from public.reel_requests r where r.requested_by = (select auth.uid()) and r.status in ('queued','dispatched','rendering');
    if open_n >= 3 then raise exception 'you already have 3 reels in progress; wait for one to finish'; end if;
    new.status := 'queued';
    new.story_ids := array(select p.story_id from unnest(new.post_ids) with ordinality as u(post_id, ord) join public.posts p on p.id = u.post_id order by u.ord);
    new.created_at := now(); new.updated_at := now();
    if new.promo_mode is null or new.promo_mode = '' then new.promo_mode := 'default'; end if;
    if new.promo_mode = 'none' then new.ad_campaign_id := null;
    elsif new.ad_campaign_id is null then new.ad_campaign_id := 7; new.promo_mode := 'default';
    end if;
    perform private.audit('reel_request.create', 'reel_request', null, jsonb_build_object('posts', new.post_ids, 'title', new.title, 'ad_campaign_id', new.ad_campaign_id));
  elsif tg_op = 'UPDATE' then
    if old.status = 'queued' and new.status = 'cancelled' then
      new.updated_at := now();
      return new;
    end if;
    if not (select private.is_editor()) then raise exception 'editors only' using errcode = '42501'; end if;
    -- browsers may edit copy / order / ad; pipeline fields stay as they were
    new.status := old.status;
    new.url := old.url; new.poster := old.poster; new.tag := old.tag; new.duration := old.duration;
    new.run_url := old.run_url; new.progress := old.progress; new.error := old.error;
    new.requested_by := old.requested_by; new.created_at := old.created_at;
    new.claimed_at := old.claimed_at; new.done_at := old.done_at;
    if new.post_ids is distinct from old.post_ids then
      if new.post_ids is null or cardinality(new.post_ids) < 1 or cardinality(new.post_ids) > 8 then
        raise exception 'reel needs 1 to 8 posts';
      end if;
      if (select count(distinct x) from unnest(new.post_ids) x) <> cardinality(new.post_ids) then raise exception 'duplicate posts in the selection'; end if;
      select count(*) into missing from unnest(new.post_ids) x where not exists (select 1 from public.posts p where p.id = x and p.story_id is not null);
      if missing > 0 then raise exception 'unknown post in the selection'; end if;
      new.story_ids := array(select p.story_id from unnest(new.post_ids) with ordinality as u(post_id, ord) join public.posts p on p.id = u.post_id order by u.ord);
    elsif new.story_ids is distinct from old.story_ids then
      foreach sid in array coalesce(new.story_ids, '{}') loop
        if not exists (select 1 from public.stories s where s.id = sid) then raise exception 'unknown story in the reel'; end if;
      end loop;
    end if;
    if new.promo_mode = 'none' then new.ad_campaign_id := null;
    elsif new.ad_campaign_id is null then new.ad_campaign_id := 7;
    end if;
    new.updated_at := now();
    perform private.audit('reel_request.edit', 'reel_request', new.id::text, jsonb_build_object('title', new.title, 'ad_campaign_id', new.ad_campaign_id, 'posts', new.post_ids));
  end if;
  return new;
end $$;
revoke all on function private.reel_requests_guard() from public, anon, authenticated;

create or replace function private.reels_edit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if;
  if not (select private.is_editor()) then raise exception 'editors only' using errcode = '42501'; end if;
  new.tag := old.tag; new.url := old.url; new.poster := old.poster; new.created_at := old.created_at; new.synced_at := old.synced_at;
  if new.promo_mode = 'none' then new.ad_campaign_id := null;
  elsif new.ad_campaign_id is null then new.ad_campaign_id := 7;
  end if;
  if new.status = 'archived' then new.hidden := true;
  elsif new.status in ('draft', 'approved', 'published') and old.status = 'archived' then new.hidden := false;
  end if;
  new.edited_at := now();
  new.edited_by := (select auth.uid());
  perform private.audit('reel.edit', 'reel', new.tag, jsonb_build_object('status', new.status, 'ad_campaign_id', new.ad_campaign_id, 'story_ids', new.story_ids));
  return new;
end $$;
revoke all on function private.reels_edit_guard() from public, anon, authenticated;
drop trigger if exists reels_edit_guard on public.reels;
create trigger reels_edit_guard before update on public.reels for each row execute function private.reels_edit_guard();

-- ---------- RLS / grants ----------
drop policy if exists "editors delete reels" on public.reels;
create policy "editors delete reels" on public.reels
  for delete to authenticated
  using ((select private.is_editor()));

grant update (hidden, title, caption, script, custom_script, story_ids, post_ids, ad_campaign_id, promo_mode, status, sort_order)
  on public.reels to authenticated;
grant delete on public.reels to authenticated;

grant insert (post_ids, title, mandi_endcard, custom_script, caption, script, ad_campaign_id, promo_mode)
  on public.reel_requests to authenticated;
grant update (status, title, caption, script, custom_script, post_ids, story_ids, mandi_endcard, ad_campaign_id, promo_mode)
  on public.reel_requests to authenticated;

grant insert (reel_tag, reel_request_id) on public.atur_requests to authenticated;
grant update (reel_tag, reel_request_id) on public.atur_requests to authenticated;

-- ---------- promotion picker (same choices as posts) ----------
create or replace function public.reel_promotion(p_tag text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; dflt jsonb; choice text;
begin
  if not (select private.is_member()) then raise exception 'not allowed' using errcode = '42501'; end if;
  select tag, promo_mode, ad_campaign_id into r from public.reels where tag = p_tag;
  if not found then
    select tag, promo_mode, ad_campaign_id into r from public.reel_requests where tag = p_tag order by id desc limit 1;
  end if;
  dflt := private.default_promotion();
  choice := case
    when r.promo_mode = 'none' then 'none'
    when r.promo_mode = 'campaign' and r.ad_campaign_id is not null then r.ad_campaign_id::text
    else 'default' end;
  return jsonb_build_object(
    'tag', p_tag, 'choice', choice, 'promo_mode', coalesce(r.promo_mode, 'default'),
    'campaign_id', case when choice = 'none' then null else coalesce(r.ad_campaign_id, (dflt->>'id')::bigint) end,
    'band_url', case
      when choice = 'none' then null
      else coalesce((select band_reel_url from public.ad_campaigns where id = coalesce(r.ad_campaign_id, (dflt->>'id')::bigint)), dflt->>'band_reel_url') end,
    'default', dflt, 'campaigns', public.promo_campaigns());
end $$;

create or replace function public.set_reel_promo(p_tag text, p_choice text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid bigint; mode text;
begin
  if not (select private.is_editor()) then raise exception 'editors only' using errcode = '42501'; end if;
  if p_tag is null or p_tag !~ '^[A-Za-z0-9._-]{3,80}$' then raise exception 'bad tag' using errcode = '22023'; end if;
  if p_choice = 'none' then mode := 'none'; cid := null;
  elsif p_choice = 'default' then mode := 'default'; cid := coalesce((private.default_promotion()->>'id')::bigint, 7);
  elsif p_choice ~ '^[0-9]{1,18}$' then
    cid := p_choice::bigint; mode := 'campaign';
    if not exists (select 1 from public.ad_campaigns where id = cid and status = 'active') then
      raise exception 'campaign is not active' using errcode = '23514';
    end if;
  else raise exception 'bad choice' using errcode = '22023';
  end if;
  update public.reels set promo_mode = mode, ad_campaign_id = cid where tag = p_tag;
  update public.reel_requests set promo_mode = mode, ad_campaign_id = cid where tag = p_tag;
  perform private.audit('reel.promo', 'reel', p_tag, jsonb_build_object('choice', p_choice, 'campaign_id', cid));
  return public.reel_promotion(p_tag);
end $$;
revoke all on function public.reel_promotion(text), public.set_reel_promo(text, text) from public, anon;
grant execute on function public.reel_promotion(text), public.set_reel_promo(text, text) to authenticated;

-- Reels: editor-picked campaign on this reel wins, then a promoted post, then the default Atur band.
create or replace function private.ads_claim_reel(p_tag text, p_stories jsonb default '[]'::jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare ex record; c record; today date := (now() at time zone 'Asia/Kolkata')::date; forced bigint;
  rotate boolean := coalesce((select (value->>'auto_rotate')::boolean from public.app_settings where key = 'promotions'), false);
  picked_mode text; picked_id bigint;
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

  select promo_mode, ad_campaign_id into picked_mode, picked_id
    from public.reel_requests where tag = p_tag order by id desc limit 1;
  if picked_mode is null then
    select promo_mode, ad_campaign_id into picked_mode, picked_id from public.reels where tag = p_tag;
  end if;
  if picked_mode = 'none' then
    return jsonb_build_object('placement_id', null, 'reason', 'promotion removed on this reel');
  end if;
  if picked_id is not null then forced := picked_id; end if;

  if forced is null then
    select pp.campaign_id into forced
      from public.post_promotions pp join public.posts p on p.id = pp.post_id
      join public.ad_campaigns ac on ac.id = pp.campaign_id
     where pp.mode = 'on' and p.status <> 'rejected'
       and p.story_id in (select (e #>> '{}')::bigint from jsonb_array_elements(case when jsonb_typeof(p_stories) = 'array' then p_stories else '[]'::jsonb end) e where (e #>> '{}') ~ '^[0-9]+$')
       and ac.status = 'active' and (ac.starts_on is null or ac.starts_on <= today) and (ac.ends_on is null or ac.ends_on >= today)
     order by pp.updated_at desc limit 1;
  end if;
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
revoke all on function private.ads_claim_reel(text, jsonb) from public, anon, authenticated;
