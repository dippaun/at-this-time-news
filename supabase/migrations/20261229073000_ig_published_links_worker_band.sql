-- Dedupe record of stories already published to Instagram, kept after the posts/stories wipe so the
-- Kalavad auto pipeline does not create and auto-publish them again. Read by atur-bridge list_recent_stories.
create table if not exists private.ig_published_links (
  post_id bigint primary key,
  story_id bigint,
  link text,
  title text,
  ig_media_id text,
  ig_published_at timestamptz,
  recorded_at timestamptz not null default now()
);
alter table private.ig_published_links enable row level security;
revoke all on private.ig_published_links from public, anon, authenticated;

insert into private.ig_published_links (post_id, story_id, link, title, ig_media_id, ig_published_at) values
(7907, 16589, 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/kalavad/news/chhatar-school-principal-shilpaben-chauhan-farewell-kalavad-140037254.html', 'શિલ્પાબેન ચૌહાણની બદલી થતાં વિદાય સમારોહ યોજાયો: છતર તાલુકા શાળામાં 13 વર્ષ શિક્ષક અને આચાર્ય તરીકે સેવા આપ... - Divya Bhaskar', '18113178875211528', '2026-12-28T04:35:26.467+00:00'),
(7908, 16590, 'https://www.gujaratsamachar.com/news/jamnagar/two-youths-caught-consuming-ganja-in-kalavad-police-action-in-chaman-tekri-and-kumbhanathpara-40989306555', 'કાલાવડમાં ગાંજાનું સેવન કરનારા બે યુવકો ઝડપાયા : એનડીપીએસ એક્ટ હેઠળ ગુના નોંધાયા - Gujarat Samachar', '18186162493434750', '2026-12-28T04:38:11.257+00:00'),
(5000002016, 5000002015, 'https://news.google.com/rss/articles/CBMikAJBVV95cUxPd1JNLXBfVWlqZnpoaVkybjNSeG5YVkJ2Sk1ud1lhVU1oRURNV3N6UTl0QWxUNzlCMGxtU3Rzd1dXWEZ4bWFKaWR1ajQ3NVhCZVNJdWJVM3U5LUpORkZqcEd6eF9vWEZJZktUNloyNi1zWU1iTFRvYkE0bkZQS09xak1FZ1dRYjRvRExoZFVkaGhmUFJXYXdzbU1jVXJKbXVaT3VXZHNNLXVLb0hrZjZGdjlYX0ZxWFExckFjdVRjT2J4OXh6SXVKbHpMMjhkLVd5dlNKWjh6eHM0MVNnQkp2aGlXS05qTWRIM2k1Z1otT2g0WWIydy1XSkExZkczb05Pd3pBaUJuLWtxZVhpSmpJdg?oc=5', 'કાલાવડના સતીયા ગામમાં જમીનના વિવાદમાં 9 શખ્સોની ટોળકીનો હુમલો, પુત્રને છોડાવવા વચ્ચે પડેલાં વૃદ્ધ માતાનું મોત', '18152766850572258', '2026-12-28T04:37:30.894+00:00'),
(5000002019, 5000002018, 'https://news.google.com/rss/articles/CBMi-gFBVV95cUxPbm54V3NuU3VTeGx0Mi1JQnhaNGhUN3pWcW0wMWxXVnk4ZXEzTThTVGFFdVFoRW1mY0VSU19hRHNQZFB0OGRjczRmUnB3OGt5ZnNPdEhVZEZ4Y2tHelpnUGdPZENwcWhLUENEbkNZT1FRRHhqcmJPOVZ4S2xYanIwT0ZuZ1BlbnRLem11cmRDcTRtc3I1ZDhrSndibm1iMm8tQWdtMUkzUENpX0tCellaQUxKbU56SEctX0JEVjVMNS0wWmJ5UVFYZnVlMWIwWVVMSG5OX2FYRjk2OHptQjRveFh3aXE0eTFPWHEzd0J0aDV5YWtFR2h3cmhB?oc=5', 'કાલાવડના મોટાવડાળાની સીમમાં તીનપત્તીનો જુગાર રમતા 6 શખ્સો ઝ', '17927623638464912', '2026-12-28T04:36:49.979+00:00'),
(5000002022, 5000002021, 'https://news.google.com/rss/articles/CBMizAFBVV95cUxQMjF2b0JNQVA0b1BGOFltRk4xMUd0U1hJSWNGblZxaGJ6bkpBN0t6QnFwMDJXdmlyLTRhZzFhNlFxZEppcFNtdUdfdzJkOWVkeFkySzRyYTg3cXdicldHMVZhZFgteEhlRFhiUDItdVYzWHltaHY5ai1kanZBeTlWRU5qU3ZkaEtVRTE3dHozSE96TmZUdFlrZjJrbFNGbU9ZakdPY1ZBNkJlYXNKcDFIR1cxbmNhRjBJRkIxZ3g2aHVOUFV4TUlad3QwQlE?oc=5', 'કાલાવડ-રાજકોટ હાઈવે પર ટ્રકની અડફેટે બાઈકચાલકનું કરુણ મૃત્યુ', '18043144523895477', '2026-12-28T04:36:10.22+00:00'),
(5000002026, 5000002025, 'https://news.google.com/rss/articles/CBMiygFBVV95cUxPbTZJYzdCM0NfeF83M05FUXdVYUR3MDQ1X1lVUUp2d3lsQnF4QU13akJUa1RzajVWNWhsTVBLT3BYVDlBQmc2M1ZlMFhsbnVCbDBFenpWQ3VYWW9EckVQVk9pQktNc0lUTnBQcGtUSFhCbEdJcVhHMzQyTl9OZHAwWmpEOTFaVWl6QUU2T1JVbmZfd0ROQVMzTzJiT3JxQkRfV2Z1S1RVME5DSFdSYTRyV0pOeHoyX1BPRHdOSE1VRDJvUDFsVy1lOWln?oc=5', 'કાલાવડમાં જાહેરમાં તીનપત્તીનો જુગાર રમતા બે શખ્સો ઝડપાયા, રૂ.900 રોકડ કબજે', '18356778430268721', '2026-12-27T20:24:40.354+00:00'),
(5000002028, 5000002028, 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/sports-equipment-for-children-was-also-placed-in-the-school-grounds-of-dudhala-village-dbp-140118702.html', 'પાણીની અછત ટાળવા દુધાળા ગામમાં તળાવ ઊંડું કરાયું: દુધાળા ગામની શાળાના ગ્રાઉન્ડમાં બાળકો માટે રમત ગમતના સાધનો પણ મૂકવામાં આવ્યા', '17963404719331380', '2026-12-28T04:34:44.808+00:00'),
(5000002029, 5000002029, 'https://www.gstv.in/news/sports/36-years-old-record-broken-vaibhav-suryavanshi-breaks-sachin-tendulkars-record', '૩૬ વર્ષ જૂનો રેકોર્ડ ધ્વસ્ત! વૈભવ સૂર્યવંશીએ તોડ્યો સચિન તેંડુલકરનો મહાકીર્તિમાન', '17969893935250072', '2026-12-28T09:15:31.526+00:00'),
(5000002030, 5000002030, 'https://www.gujaratsamachar.com/news/jamnagar/following-the-prime-ministers-possible-visit-to-jamnagar-the-municipal-administration-is-active-a-campaign-is-underway-to-remove-pressure-from-main-roads-21315915565', 'વડાપ્રધાનના સંભવિત જામનગર પ્રવાસને પગલે મહાનગરપાલિકા તંત્ર સક્રિય, મુખ્ય માર્ગો પરથી દબાણો હટાવવાની ઝુંબેશ', '18424923364085521', '2026-12-28T09:16:11.344+00:00')
on conflict (post_id) do nothing;

-- Worker-only band lookup: same rule as public.post_bands (per-post placement > off > default promotion),
-- but without the signed-in member check, so the Instagram publisher can read it through atur-bridge.
create or replace function private.worker_post_band(p_post bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare dflt jsonb; pr_mode text; pl_url text; band text;
begin
  dflt := private.default_promotion();
  select pr.mode into pr_mode from public.post_promotions pr where pr.post_id = p_post;
  select creative_url into pl_url from public.ad_placements
   where kind = 'post' and target = p_post::text and status <> 'released'
   order by id desc limit 1;
  if pl_url is not null then band := pl_url;
  elsif pr_mode = 'off' then band := null;
  else band := dflt->>'band_post_url';
  end if;
  return jsonb_build_object('post_id', p_post, 'band', band, 'mode', pr_mode, 'placement', pl_url is not null, 'default', dflt->>'band_post_url');
end
$$;
revoke all on function private.worker_post_band(bigint) from public, anon, authenticated;

create or replace function private.worker_post_band(p_post bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare dflt jsonb; pr_mode text; pl_url text; band text;
begin
  dflt := private.default_promotion();
  select pr.mode into pr_mode from public.post_promotions pr where pr.post_id = p_post;
  select creative_url into pl_url from public.ad_placements
   where kind = 'post' and target = p_post::text and status <> 'released'
   order by id desc limit 1;
  -- identical to public.post_bands: mode 'off' wins, then the active placement, then the default promotion
  if pr_mode = 'off' then band := null;
  else band := coalesce(pl_url, dflt->>'band_post_url');
  end if;
  return jsonb_build_object('post_id', p_post, 'band', band, 'off', pr_mode = 'off', 'mode', pr_mode, 'default', dflt->>'band_post_url');
end
$$;
revoke all on function private.worker_post_band(bigint) from public, anon, authenticated;
