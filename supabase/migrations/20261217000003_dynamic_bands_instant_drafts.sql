-- Dynamic promotion rendering: the admin draws every Kalavad Slide 1 / Slide 2 live in the browser with the promotion band from the DB.
-- post_bands(ids) = the band each post carries right now (same rules as post_promotion(): editor-picked placement > 'off' > default).
create or replace function public.post_bands(p_ids bigint[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare dflt jsonb; out jsonb;
begin
  if not (select private.is_member()) then raise exception 'not allowed' using errcode = '42501'; end if;
  dflt := private.default_promotion();
  select coalesce(jsonb_object_agg(x.id::text, x.band), '{}'::jsonb) into out from (
    select i.id, case when pr.mode = 'off' then null else coalesce(pl.creative_url, dflt->>'band_post_url') end as band
    from unnest(coalesce(p_ids, '{}'::bigint[])) as i(id)
    left join public.post_promotions pr on pr.post_id = i.id
    left join lateral (select creative_url from public.ad_placements where kind = 'post' and target = i.id::text and status <> 'released' order by id desc limit 1) pl on true
  ) x;
  return jsonb_build_object('default', dflt->>'band_post_url', 'bands', out);
end $$;
revoke all on function public.post_bands(bigint[]) from public, anon;
grant execute on function public.post_bands(bigint[]) to authenticated;

-- Instant drafts from the Social Media / Google Location Traffic tabs: the lead remembers the post it became.
alter table public.local_leads add column if not exists post_id bigint references public.posts(id) on delete set null;
create index if not exists local_leads_post_idx on public.local_leads (post_id);

-- editors read the lead -> draft link in Google Location Traffic
grant select (post_id) on public.local_leads to authenticated;
