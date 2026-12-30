import { decodeNewsRecord } from '../_shared/html-entities.ts';
// reel-requests: pipeline side of "Make reel from selected posts" (admin -> public.reel_requests).
// Auth: header `x-sync-secret`, checked (constant time) against the SHA-256 in private.sync_secret (same secret as pipeline-sync).
// Actions:  claim          -> oldest queued request becomes 'dispatched'; returns {id, story_ids (in the chosen order), title, post_ids, mandi_endcard, custom_script, caption, ad_campaign_id, promo_mode}
//           get_script     -> {id} -> {custom_script, caption, ad_campaign_id, promo_mode}
//           get_bundle     -> {id} -> live stories, posts and mandi_rates for that reel request (includes Supabase-only 5000000xxx rows)
//           live_kalavad   -> fresh last-24-hours Kalavad posts + stories, latest edited copy, media_override / ai-ref photos
//           sign_upload    -> {tag, file: 'reel.mp4'|'poster.jpg'} -> returns signed Supabase Storage upload URL + public video/mp4 URL
//           mirror_release -> {tag, request_id?, caption?, script?} -> copies GitHub Release reel.mp4 + poster.jpg into Supabase Storage reels/<tag>/ and updates DB URLs
//           status         -> {id, status: rendering|ready|failed, progress?, run_url?, url?, poster?, tag?, duration?, caption?, script?, error?}
//                             'ready' also upserts public.reels so the reel shows in the admin + portal lists.
// Nothing secret is logged or returned.
import postgres from 'npm:postgres@3.4.5';
import { preferReelPhoto, selectLiveReelItems, selectVerifiedLiveReelItems } from '../_shared/reel-script.ts';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(decodeNewsRecord(b)), { status, headers: { 'content-type': 'application/json' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const str = (x: unknown, n: number) => (x == null || x === '' ? null : String(x).slice(0, n));
const httpsUrl = (x: unknown) => { const s = str(x, 500); return s && /^https:\/\//.test(s) ? s : null; };
const SUPA_URL = (Deno.env.get('SUPABASE_URL') || 'https://ieuvqiuzqyqfiiayafqo.supabase.co').replace(/\/+$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const REPO = 'dippaun/at-this-time-news';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = req.headers.get('x-sync-secret') || '';
  const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
  if (!row || secret.length < 32 || !same(await sha256(secret), row.sha256)) return json({ error: 'unauthorized' }, 401);
  let body: any; try { body = decodeNewsRecord(await req.json()); } catch { return json({ error: 'bad json' }, 400); }

  try {
    if (body.action === 'claim') {
      // a dispatch that never reported 'rendering' within 2 h (renders run one at a time) goes back to the queue
      await sql`update public.reel_requests set status = 'queued', progress = 'retrying dispatch', updated_at = now()
                where status = 'dispatched' and claimed_at < now() - interval '120 minutes'`;
      const rows = await sql`
        with r as (
          select id from public.reel_requests where status = 'queued' order by created_at limit 1 for update skip locked
        ), s as (
          select r.id, array_agg(p.story_id order by u.ord) as story_ids
          from r join public.reel_requests q on q.id = r.id
          cross join lateral unnest(q.post_ids) with ordinality as u(post_id, ord)
          join public.posts p on p.id = u.post_id
          group by r.id
        )
        update public.reel_requests q set status = 'dispatched', story_ids = s.story_ids, claimed_at = now(), updated_at = now(), progress = 'starting renderer'
        from s where q.id = s.id
        returning q.id, q.story_ids, q.title, q.post_ids, q.mandi_endcard, q.custom_script, q.caption, q.script, q.ad_campaign_id, q.promo_mode`;
      return json({ request: rows[0] || null });
    }

    if (body.action === 'get_script') {
      const id = Number(body.id);
      if (!id) return json({ error: 'bad id' }, 400);
      const [q] = await sql`select custom_script, script, caption, title, ad_campaign_id, promo_mode from public.reel_requests where id = ${id}`;
      const custom = (q?.custom_script || '').trim();
      return json({ ok: true, custom_script: custom, title: q?.title || '', caption: q?.caption || '', ad_campaign_id: q?.ad_campaign_id ?? 7, promo_mode: q?.promo_mode || 'default' });
    }

    if (body.action === 'get_bundle') {
      const id = Number(body.id);
      if (!id) return json({ error: 'bad id' }, 400);
      const [q] = await sql`select id, post_ids, story_ids, title, custom_script, script, caption, mandi_endcard, status, ad_campaign_id, promo_mode
                            from public.reel_requests where id = ${id}`;
      if (!q) return json({ error: 'not found' }, 404);
      const storyIds = (Array.isArray(q.story_ids) ? q.story_ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
      const postIds = (Array.isArray(q.post_ids) ? q.post_ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
      const stories = storyIds.length
        ? await sql`select id, title, excerpt, body, link, publisher, image_url, published_at, tag, place, kalavad, kscore, focus, category, via, public_url
                    from public.stories where id = any(${storyIds}::bigint[])`
        : [];
      const postsById = postIds.length
        ? await sql`select id, story_id, headline, summary, caption, hashtags, keywords, category, focus, lang, template, score, status, keyword, location,
                           frame_url, reel_frame_url, slides, media_override, edited_at, admin_version
                    from public.posts where id = any(${postIds}::bigint[])
                    order by edited_at desc nulls last, admin_version desc, id desc`
        : [];
      const postsByStory = storyIds.length
        ? await sql`select id, story_id, headline, summary, caption, hashtags, keywords, category, focus, lang, template, score, status, keyword, location,
                           frame_url, reel_frame_url, slides, media_override, edited_at, admin_version
                    from public.posts where story_id = any(${storyIds}::bigint[])
                    order by edited_at desc nulls last, admin_version desc, id desc`
        : [];
      const seenPosts = new Set();
      const posts = [...postsById, ...postsByStory].filter((p: any) => {
        const k = String(p.id);
        if (seenPosts.has(k)) return false;
        seenPosts.add(k);
        return true;
      });
      const byStory = new Map(stories.map((s: any) => [Number(s.id), s]));
      const orderedStories = storyIds.map((sid) => byStory.get(sid)).filter(Boolean);
      const mandi = await sql`select yard, date::text as date, commodity, min_price, max_price, modal_price, unit, arrival, source
                              from public.mandi_rates
                              where coalesce(source, '') <> ''
                              order by date desc
                              limit 1500`;
      const postsWithPhoto = posts.map((p: any) => {
        const story = byStory.get(Number(p.story_id)) || {};
        const photo = preferReelPhoto(p, story);
        return { ...p, photo_url: photo.url, photo_via: photo.via };
      });
      return json({
        ok: true,
        request: { id: q.id, post_ids: postIds, story_ids: storyIds, title: q.title || '', custom_script: (q.custom_script || ''), caption: q.caption || '', mandi_endcard: q.mandi_endcard !== false, status: q.status, ad_campaign_id: q.ad_campaign_id ?? 7, promo_mode: q.promo_mode || 'default' },
        stories: orderedStories,
        posts: postsWithPhoto,
        mandi_rates: mandi,
        custom_script: (q.custom_script || ''),
        caption: q.caption || '',
        ad_campaign_id: q.ad_campaign_id ?? 7,
        promo_mode: q.promo_mode || 'default',
        title: q.title || '',
      });
    }

    if (body.action === 'live_kalavad') {
      const rows = await sql`
        select p.id as post_id, p.story_id, p.headline, p.summary, p.caption, p.location, p.status, p.validation, p.media_override, p.rev, p.slide2, p.caption_parts, p.keyword, s.title as story_title, s.body as story_body, s.link as story_link, s.image_url as story_image_url,
               p.frame_url, p.reel_frame_url, p.slides, p.edited_at, p.admin_version, p.active, p.keywords, p.category, p.focus,
               s.id, s.title, s.excerpt, s.body, s.link, s.publisher, s.image_url, s.published_at, s.place, s.kalavad, s.tag, s.kscore, s.via, s.public_url
          from public.posts p
          join public.stories s on s.id = p.story_id
         where coalesce(s.kalavad, false) = true
           and coalesce(p.active, true) = true
           and coalesce(p.status, '') <> 'rejected'
           and coalesce(p.validation->>'duplicate_of', '') = ''
           and coalesce(p.validation->>'duplicate_reason', '') = ''
           and not exists (
             select 1 from public.reels r
              where p.id = any(coalesce(r.post_ids, '{}'))
                 or coalesce(r.story_ids, '[]'::jsonb) @> to_jsonb(s.id)
           )
           and s.published_at >= now() - interval '24 hours'
         order by coalesce(p.edited_at, p.pipeline_updated_at, s.published_at) desc, s.published_at desc`;
      // The renderer also receives unchecked candidates and runs the AI check before choosing any story.
      const live = body.include_unchecked === true
        ? selectLiveReelItems(rows as any, Date.now(), { deferUnchecked: true })
        : await selectVerifiedLiveReelItems(rows as any);
      const stories = live.map((r: any) => ({
        id: r.story_id || r.id, title: r.headline || r.title, excerpt: r.summary || r.excerpt, body: r.body || r.summary,
        link: r.link, publisher: r.publisher, image_url: r.photo_url || '', published_at: r.published_at,
        tag: r.tag, place: r.location || r.place, kalavad: true, kscore: r.kscore, category: r.category, via: r.via, public_url: r.public_url,
      }));
      const posts = live.map((r: any) => ({
        id: r.post_id, story_id: r.story_id, headline: r.headline, summary: r.summary, caption: r.caption, keywords: r.keywords,
        category: r.category, focus: r.focus, status: r.status, location: r.location, frame_url: r.frame_url,
        reel_frame_url: r.reel_frame_url, slides: r.slides, media_override: r.media_override, edited_at: r.edited_at,
        photo_url: r.photo_url, photo_via: r.photo_via,
      }));
      const mandi = await sql`select yard, date::text as date, commodity, min_price, max_price, modal_price, unit, arrival, source
                              from public.mandi_rates
                              where coalesce(source, '') <> ''
                              order by date desc
                              limit 1500`;
      return json({ ok: true, hours: 24, stories, posts, mandi_rates: mandi });
    }

    if (body.action === 'sign_upload') {
      const tag = String(body.tag || '').trim();
      const file = String(body.file || '').trim();
      if (!/^[a-zA-Z0-9._-]{4,80}$/.test(tag) || !['reel.mp4', 'poster.jpg'].includes(file)) return json({ error: 'bad tag or file' }, 400);
      if (!SERVICE_KEY) return json({ error: 'missing service key' }, 500);
      const path = `${tag}/${file}`;
      const r = await fetch(`${SUPA_URL}/storage/v1/object/upload/sign/reels/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, 'x-upsert': 'true', 'content-type': 'application/json' },
        body: '{}',
      });
      if (!r.ok) return json({ error: 'sign failed', status: r.status, detail: (await r.text()).slice(0, 200) }, 502);
      const j = await r.json();
      const signed = String(j.url || '');
      return json({
        ok: true,
        signed_url: signed.startsWith('http') ? signed : `${SUPA_URL}/storage/v1${signed}`,
        public_url: `${SUPA_URL}/storage/v1/object/public/reels/${path}`,
      });
    }

    if (body.action === 'mirror_release') {
      const tag = String(body.tag || '').trim();
      if (!/^[a-zA-Z0-9._-]{4,80}$/.test(tag)) return json({ error: 'bad tag' }, 400);
      if (!SERVICE_KEY) return json({ error: 'missing service key' }, 500);
      const base = `https://github.com/${REPO}/releases/download/${tag}`;
      const putFile = async (file: string, ct: string) => {
        const src = await fetch(`${base}/${file}`, { redirect: 'follow' });
        if (!src.ok) throw new Error(`fetch ${file} HTTP ${src.status}`);
        const buf = await src.arrayBuffer();
        const up = await fetch(`${SUPA_URL}/storage/v1/object/reels/${tag}/${file}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, 'content-type': ct, 'x-upsert': 'true', 'cache-control': 'public, max-age=31536000' },
          body: buf,
        });
        if (!up.ok) throw new Error(`upload ${file} HTTP ${up.status}: ${(await up.text()).slice(0, 150)}`);
        return `${SUPA_URL}/storage/v1/object/public/reels/${tag}/${file}`;
      };
      const mp4Url = await putFile('reel.mp4', 'video/mp4');
      let posterUrl: string | null = null;
      try { posterUrl = await putFile('poster.jpg', 'image/jpeg'); } catch { /* optional */ }
      const cap = str(body.caption, 4000);
      const scr = str(body.script, 8000);
      const reqId = Number(body.request_id || 0);
      if (reqId > 0) {
        await sql`update public.reel_requests set url = ${mp4Url}, poster = coalesce(${posterUrl}, poster),
          caption = coalesce(${cap}, caption), script = coalesce(${scr}, script), updated_at = now() where id = ${reqId}`;
      } else {
        await sql`update public.reel_requests set url = ${mp4Url}, poster = coalesce(${posterUrl}, poster),
          caption = coalesce(${cap}, caption), script = coalesce(${scr}, script), updated_at = now() where tag = ${tag}`;
      }
      await sql`update public.reels set url = ${mp4Url}, poster = coalesce(${posterUrl}, poster),
        caption = coalesce(${cap}, caption), script = coalesce(${scr}, script), synced_at = now() where tag = ${tag}`;
      return json({ ok: true, url: mp4Url, poster: posterUrl });
    }

    if (body.action === 'status') {
      const id = Number(body.id);
      const st = String(body.status || '');
      if (!id || !['dispatched', 'rendering', 'ready', 'failed'].includes(st)) return json({ error: 'bad status' }, 400);
      const done = st === 'ready' || st === 'failed';
      const [q] = await sql`
        update public.reel_requests set status = ${st}, progress = ${str(body.progress, 200)},
          run_url = coalesce(${httpsUrl(body.run_url)}, run_url), url = coalesce(${httpsUrl(body.url)}, url), poster = coalesce(${httpsUrl(body.poster)}, poster),
          tag = coalesce(${str(body.tag, 80)}, tag), duration = coalesce(${body.duration == null ? null : Number(body.duration)}, duration),
          caption = coalesce(nullif(caption, ''), ${str(body.caption, 4000)}),
          script = coalesce(nullif(custom_script, ''), nullif(script, ''), ${str(body.script, 8000)}),
          error = ${st === 'failed' ? str(body.error, 300) : null}, updated_at = now(), done_at = ${done ? sql`now()` : null}
        where id = ${id} and status <> 'cancelled' and (${st} <> 'dispatched' or status in ('queued', 'dispatched'))   -- never step back from rendering
        returning id, title, story_ids, url, poster, tag, caption, script`;
      if (!q) return json({ error: 'not found' }, 404);
      if (st === 'ready' && q.url && q.tag) {
        await sql`insert into public.reels (tag, url, poster, title, story_ids, post_ids, caption, script, custom_script, ad_campaign_id, promo_mode, status, created_at, synced_at)
                  select tag, url, poster, coalesce(nullif(title, ''), 'કાલાવડ સમાચાર બુલેટિન'), to_jsonb(coalesce(story_ids, '{}')), post_ids,
                         caption, script, custom_script, coalesce(ad_campaign_id, 7), coalesce(promo_mode, 'default'), 'approved', now(), now()
                  from public.reel_requests where id = ${id}
                  on conflict (tag) do update set url = excluded.url, poster = excluded.poster,
                    title = case when public.reels.edited_at is not null then public.reels.title else excluded.title end,
                    story_ids = case when public.reels.edited_at is not null then public.reels.story_ids else excluded.story_ids end,
                    post_ids = coalesce(excluded.post_ids, public.reels.post_ids),
                    caption = case when public.reels.edited_at is not null then public.reels.caption else coalesce(excluded.caption, public.reels.caption) end,
                    script = case when public.reels.edited_at is not null then public.reels.script else coalesce(excluded.script, public.reels.script) end,
                    custom_script = coalesce(excluded.custom_script, public.reels.custom_script),
                    ad_campaign_id = coalesce(excluded.ad_campaign_id, public.reels.ad_campaign_id, 7),
                    promo_mode = coalesce(excluded.promo_mode, public.reels.promo_mode, 'default'),
                    synced_at = now()`;
      }
      return json({ ok: true });
    }
    if (body.action === 'reel_gate_rows') {
      // Authoritative Supabase rows for the automatic bulletin renderer. Read-only.
      const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n: number) => Number.isSafeInteger(n) && n > 0).slice(0, 300);
      const links = (Array.isArray(body.links) ? body.links : []).filter((l: unknown) => typeof l === 'string' && l.length > 0).slice(0, 300) as string[];
      if (!ids.length && !links.length) return json({ ok: true, rows: [] });
      const rows = await sql`
        select p.*, p.id as post_id,
               s.title as story_title, s.excerpt as story_excerpt, s.body as story_body,
               s.link as story_link, s.publisher as story_publisher, s.image_url as story_image_url,
               s.published_at as story_published_at, s.place as story_place, s.tag as story_tag, s.kalavad as story_kalavad
          from public.stories s
          join public.posts p on p.story_id = s.id
         where s.id = any(${ids}::bigint[]) or s.link = any(${links}::text[])
         order by case when p.status = 'approved' or p.status = 'published' then 0 else 1 end, p.id desc
        `;
      return new Response(JSON.stringify({ ok: true, rows: rows.map((r: any) => ({ ...r, full_gate_post: true })) }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('reel-requests error', (e as Error).message?.slice(0, 300));
    return json({ error: 'failed', detail: (e as Error).message?.slice(0, 300) }, 500);
  }
});
