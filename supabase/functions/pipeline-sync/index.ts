import { decodeNewsRecord } from '../_shared/html-entities.ts';
// pipeline-sync: the ONLY write path for the GitHub Actions pipeline.
// Auth: header `x-sync-secret`, compared (constant time) against a SHA-256 stored in private.sync_secret.
// The plain secret lives only in the GitHub repo secret KALAVAD_SYNC_SECRET. Nothing secret is logged or returned.
import postgres from 'npm:postgres@3.4.5';
import { sanitizeHeadline, sanitizePosterText, stripNewsBoilerplate } from '../_shared/gujarati-text.ts';
import { MAX_NEWS_AGE_HOURS, isFreshNews } from '../_shared/news-age.ts';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const arr = (x: unknown) => (Array.isArray(x) ? x : []);

// Generate covers after the reel row is saved, without holding up the caller.
function scheduleCovers(tags: string[], secret: string) {
  const unique = [...new Set(tags)].filter(Boolean);
  if (!unique.length) return;
  const base = (Deno.env.get('SUPABASE_URL') || 'https://ieuvqiuzqyqfiiayafqo.supabase.co').replace(/\/+$/, '');
  const work = (async () => {
    for (const tag of unique) {
      try {
        const r = await fetch(base + '/functions/v1/reel-cover', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-sync-secret': secret },
          body: JSON.stringify({ tag, only_if_missing: true }),
          signal: AbortSignal.timeout(240000),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.ok) console.error('reel cover failed', tag, r.status, String(data.error || '').slice(0, 160));
      } catch (e) {
        console.error('reel cover failed', tag, String((e as Error)?.message || e).slice(0, 160));
      }
    }
  })();
  const runtime = (globalThis as any).EdgeRuntime;
  if (runtime && typeof runtime.waitUntil === 'function') runtime.waitUntil(work);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = req.headers.get('x-sync-secret') || '';
  const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
  if (!row || secret.length < 32 || !same(await sha256(secret), row.sha256)) return json({ error: 'unauthorized' }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }

  try {
    if (body.action === 'set_ai_key') { // stores an AI / scraping API key for the Edge Functions in Supabase Vault (encrypted); never returned or logged
      const NAMES: Record<string, string> = { gemini_api_key: 'Gemini key (caption-ai, media-ai, social-media-sync)', anthropic_api_key: 'Claude key (Gujarati writer: caption-ai, social-media-sync)',
        apify_api_token: 'Apify token (social-media-sync: Instagram / Facebook / X)', elevenlabs_api_key: 'ElevenLabs key (anchor voice)' };
      const name = String(body.name || 'gemini_api_key');
      if (!NAMES[name]) return json({ error: 'bad name' }, 400);
      const k = String(body.key || '');
      if (k.length < 20 || k.length > 300) return json({ error: 'bad key' }, 400);
      const [ex] = await sql`select id from vault.secrets where name = ${name}`;
      if (ex) await sql`select vault.update_secret(${ex.id}, ${k}, ${name}, ${NAMES[name]})`;
      else await sql`select vault.create_secret(${k}, ${name}, ${NAMES[name]})`;
      return json({ ok: true, stored: true });
    }

    if (body.action === 'reel_stories') { // anchor-reel renderer: admin-made drafts (Social Media / Location Traffic "Make News Draft", ids >= 5e9) that are not in the pipeline DB
      const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 20);
      if (!ids.length) return json({ ok: true, stories: [] });
      const rows = await sql`select s.id, s.title, s.excerpt, s.body, s.link, s.image_url, s.published_at, s.tag, s.via, s.place, s.category, s.focus,
          p.id as post_id, p.headline, p.summary, p.caption, p.location, p.media_override
        from public.stories s left join public.posts p on p.story_id = s.id
        where s.id = any(${ids}::bigint[]) order by p.id desc nulls last`;
      const seen = new Set(); const stories = rows.filter((r: any) => !seen.has(String(r.id)) && seen.add(String(r.id)));
      return json({ ok: true, stories });
    }

    if (body.action === 'pull') {
      let posts;
      try {
        posts = await sql`select p.id, p.status, p.headline, p.summary, p.caption, p.hashtags, p.media_override, p.poster_layout, p.slide2, p.validation, p.admin_version,
            p.video_url, p.video_kind, p.video_poster, p.location, p.story_id, p.keyword, p.frame_url, p.slides, p.summarizer, p.template,
            s.title as story_title, s.excerpt as story_excerpt, s.body as story_body, s.image_url as story_image, s.published_at as story_published_at,
            s.place as story_place, s.link as story_link, s.kalavad as story_kalavad, s.video_url as story_video_url, s.video_kind as story_video_kind, s.via as story_via
          from public.posts p left join public.stories s on s.id = p.story_id
          where p.admin_version > p.admin_synced_version order by p.id limit 200`;
      } catch {
        posts = await sql`select id, status, headline, summary, caption, hashtags, media_override, validation, admin_version from public.posts where admin_version > admin_synced_version order by id limit 200`;
      }
      const sources = await sql`select id, enabled, admin_version from public.sources where admin_version > admin_synced_version`;
      const keywords = await sql`select kind, parent, en, gu, origin from public.keywords where enabled order by id`;
      const settings = await sql`select key, value from public.app_settings`;
      const jobs = await sql`select j.id, j.kind, j.post_id, j.lead_id, case when j.lead_id is null then null else jsonb_build_object('id', l.id, 'type', l.type, 'title', l.title, 'summary', l.summary, 'village', l.village, 'place_name', l.place_name, 'source_url', l.source_url, 'maps_url', l.maps_url, 'published_at', l.published_at, 'lat', l.lat, 'lng', l.lng) end as lead,
          case when j.social_item_id is null then null else jsonb_build_object('id', si.id, 'platform', si.platform, 'permalink', si.permalink, 'caption', si.caption, 'media_type', si.media_type, 'image_url', coalesce(si.stored_media_url, si.thumb_url, case when si.media_type = 'image' then si.media_url end), 'video_url', coalesce(si.stored_video_url, case when si.platform = 'youtube' then si.permalink else si.media_url end), 'posted_at', si.posted_at) end as social
        from public.jobs j left join public.local_leads l on l.id = j.lead_id left join public.social_items si on si.id = j.social_item_id where j.status = 'queued' order by j.id limit 20`;
      return json({ posts, sources, keywords, settings, jobs });
    }

    if (body.action === 'ack') {
      for (const p of arr(body.posts)) await sql`update public.posts set admin_synced_version = greatest(admin_synced_version, ${Number(p.version)}) where id = ${Number(p.id)}`;
      for (const s of arr(body.sources)) await sql`update public.sources set admin_synced_version = greatest(admin_synced_version, ${Number(s.version)}) where id = ${Number(s.id)}`;
      for (const j of arr(body.jobs)) await sql`update public.jobs set status = ${j.ok ? 'done' : 'failed'}, result = ${String(j.result || '').slice(0, 300)}, done_at = now() where id = ${Number(j.id)}`;
      // social_draft jobs: link the found social item to the draft post the pipeline made (failed jobs put the item back to 'new')
      for (const j of arr(body.jobs)) await sql`update public.social_items si set post_id = coalesce(substring(jb.result from 'post #([0-9]+)')::bigint, si.post_id), status = case when jb.status = 'failed' then 'new' else si.status end from public.jobs jb where jb.id = ${Number(j.id)} and jb.kind = 'social_draft' and si.id = jb.social_item_id`;
      return json({ ok: true });
    }

    if (body.action === 'run_log') { // one row per discovery run (GitHub Actions pipeline): shown in the admin Watcher tab + used for the "scraper down" warning
      const started = body.started_at && !isNaN(Date.parse(body.started_at)) ? new Date(body.started_at) : new Date();
      const n = (x: unknown) => Math.max(0, Math.min(1e6, Number(x) || 0));
      const status = ['ok', 'error', 'partial'].includes(body.status) ? body.status : 'ok';
      const [row] = await sql`
        insert into public.discovery_runs (started_at, finished_at, status, trigger, fetched, new_stories, new_kalavad, new_posts, gh_run, gh_event, note)
        values (${started}, now(), ${status}, ${String(body.trigger || '').slice(0, 20)}, ${n(body.fetched)},
          (select count(*) from public.stories where fetched_at >= ${started}), (select count(*) from public.stories where kalavad and fetched_at >= ${started}),
          ${n(body.posts)}, ${body.run ? Number(body.run) || null : null}, ${String(body.event || '').slice(0, 30)}, ${String(body.note || '').slice(0, 300)})
        returning id, new_stories, new_kalavad`;
      await sql`delete from public.discovery_runs where started_at < now() - interval '30 days'`;
      return json({ ok: true, id: row.id, new_stories: Number(row.new_stories), new_kalavad: Number(row.new_kalavad) });
    }

    if (body.action === 'push') {
      const existingStories = new Set((await sql`select id from public.stories`).map((r: any) => String(r.id)));
      const existingPosts = new Set((await sql`select id from public.posts`).map((r: any) => String(r.id)));
      const allStories = arr(decodeNewsRecord(body.stories)).map((x: any) => ({ ...x, title: sanitizeHeadline(x.title), excerpt: sanitizePosterText(x.excerpt), body: sanitizePosterText(x.body) }));
      const stories = allStories.filter((x: any) => (x.kalavad === true || x.kalavad === 't') && (isFreshNews(x.published_at) || existingStories.has(String(x.id))));
      const keptStoryIds = new Set([...existingStories, ...stories.map((x: any) => String(x.id))]);
      const cleanParts = (cp: any) => {
        if (!cp || typeof cp !== 'object') return cp;
        return { ...cp, hook: sanitizePosterText(cp.hook), body: Array.isArray(cp.body) ? cp.body.map((x: any) => sanitizePosterText(x)).filter(Boolean) : cp.body,
          points: Array.isArray(cp.points) ? cp.points.map((x: any) => sanitizePosterText(x)).filter(Boolean) : cp.points, cta: cp.cta ? sanitizePosterText(cp.cta, { collapse: false }) : cp.cta };
      };
      const cleanSlide2 = (s2: any) => {
        if (!s2 || typeof s2 !== 'object') return s2;
        return { ...s2, kicker: s2.kicker ? sanitizePosterText(s2.kicker) : s2.kicker, headline: s2.headline ? sanitizeHeadline(s2.headline) : s2.headline,
          footer: s2.footer ? sanitizePosterText(s2.footer) : s2.footer, points: Array.isArray(s2.points) ? s2.points.map((x: any) => sanitizePosterText(x)).filter(Boolean) : s2.points,
          chips: Array.isArray(s2.chips) ? s2.chips.map((x: any) => sanitizePosterText(x)).filter(Boolean) : s2.chips };
      };
      const allPosts = arr(decodeNewsRecord(body.posts)).map((x: any) => ({ ...x, headline: sanitizeHeadline(x.headline), summary: sanitizePosterText(x.summary), caption: sanitizePosterText(stripNewsBoilerplate(x.caption), { collapse: false }), caption_parts: cleanParts(x.caption_parts), slide2: cleanSlide2(x.slide2) }));
      const posts = allPosts.filter((x: any) => keptStoryIds.has(String(x.story_id)) || existingPosts.has(String(x.id)));
      const skippedStories = allStories.length - stories.length;
      const skippedPosts = allPosts.length - posts.length;
      if (skippedStories || skippedPosts) console.log(`pipeline-sync: skipped ${skippedStories} stories and ${skippedPosts} posts outside the ${MAX_NEWS_AGE_HOURS}h window`);
      const reels = arr(decodeNewsRecord(body.reels)), mandi = arr(body.mandi), sources = arr(body.sources);
      let newReelTags: string[] = [];
      await sql.begin(async (tx: any) => {
        if (stories.length) await tx`
          insert into public.stories (id, title, excerpt, body, link, publisher, image_url, published_at, tag, place, kalavad, kscore, focus, category, via, public_url, synced_at)
          select id, coalesce(title,''), coalesce(excerpt,''), coalesce(body,''), link, publisher, image_url, published_at, coalesce(tag,''), coalesce(place,''), coalesce(kalavad,false), coalesce(kscore,0), focus, category, via, public_url, now()
          from jsonb_to_recordset(${tx.json(stories)}::jsonb) as x(id bigint, title text, excerpt text, body text, link text, publisher text, image_url text, published_at timestamptz,
            tag text, place text, kalavad boolean, kscore int, focus text, category text, via text, public_url text)
          on conflict (id) do update set title = excluded.title, excerpt = excluded.excerpt, body = excluded.body, link = excluded.link, publisher = excluded.publisher, image_url = case
            when excluded.image_url like '%/storage/v1/object/public/post-media/%' then excluded.image_url
            when public.stories.image_url like '%/storage/v1/object/public/%' then public.stories.image_url
            when public.stories.image_url like '%/ai/ref-%' then public.stories.image_url
            else excluded.image_url end,
            published_at = excluded.published_at, tag = excluded.tag, place = excluded.place, kalavad = excluded.kalavad, kscore = excluded.kscore, focus = excluded.focus,
            category = excluded.category, via = excluded.via, public_url = excluded.public_url, synced_at = now()`;
        if (posts.length) await tx`
          insert into public.posts as p (id, story_id, headline, summary, caption, hashtags, keywords, category, focus, lang, template, score, status, keyword, location,
            frame_url, reel_frame_url, slides, rev, summarizer, caption_parts, media_applied, validation, active, created_at, pipeline_updated_at, synced_at)
          select id, story_id, coalesce(headline,''), coalesce(summary,''), coalesce(caption,''), coalesce(hashtags,'[]'), coalesce(keywords,'[]'), category, focus, lang, template, score,
            coalesce(status,'draft'), coalesce(keyword,''), coalesce(location,''), frame_url, reel_frame_url, coalesce(slides,'[]'), coalesce(rev,1), summarizer, caption_parts, media_applied, validation, true,
            coalesce(created_at, now()), pipeline_updated_at, now()
          from jsonb_to_recordset(${tx.json(posts)}::jsonb) as x(id bigint, story_id bigint, headline text, summary text, caption text, hashtags jsonb, keywords jsonb, category text,
            focus text, lang text, template text, score real, status text, keyword text, location text, frame_url text, reel_frame_url text, slides jsonb, rev int, summarizer text, caption_parts jsonb, media_applied text, validation jsonb,
            created_at timestamptz, pipeline_updated_at timestamptz)
          on conflict (id) do update set
            -- never overwrite a human edit the pipeline has not applied yet
            headline = case when p.admin_version > p.admin_synced_version then p.headline else excluded.headline end,
            summary  = case when p.admin_version > p.admin_synced_version then p.summary  else excluded.summary  end,
            caption  = case when p.admin_version > p.admin_synced_version then p.caption  else excluded.caption  end,
            hashtags = case when p.admin_version > p.admin_synced_version then p.hashtags else excluded.hashtags end,
            status   = case when p.admin_version > p.admin_synced_version then p.status when p.status = 'published' then p.status when excluded.status = 'draft' and p.status in ('approved', 'rejected') then p.status else excluded.status end,
            story_id = excluded.story_id, keywords = excluded.keywords, category = excluded.category, focus = excluded.focus, lang = excluded.lang, template = excluded.template,
            score = excluded.score, keyword = excluded.keyword, location = excluded.location, frame_url = case when p.frame_url like '%/storage/v1/object/public/%' then p.frame_url else excluded.frame_url end, reel_frame_url = excluded.reel_frame_url,
            slides = case when p.frame_url like '%/storage/v1/object/public/%' then p.slides else excluded.slides end, rev = case when p.frame_url like '%/storage/v1/object/public/%' then greatest(coalesce(p.rev, 1), coalesce(excluded.rev, 1)) else excluded.rev end, summarizer = excluded.summarizer, caption_parts = coalesce(excluded.caption_parts, p.caption_parts), media_applied = excluded.media_applied, validation = case when p.admin_version > p.admin_synced_version then p.validation else excluded.validation end, active = true, pipeline_updated_at = excluded.pipeline_updated_at, synced_at = now()`;
        if (body.full && posts.length) await tx`update public.posts set active = false where active and left(coalesce(template, ''), 6) <> 'mandi_' and id < 5000000000 and not (id = any(${posts.map((p: any) => Number(p.id))}::bigint[]))`;   // admin-made drafts (mandi-share, Social Media / Location Traffic instant drafts; ids >= 5e9) are not pipeline rows
        if (reels.length) {
        const syncedReels = await tx`
          insert into public.reels (tag, url, poster, title, story_ids, created_at, synced_at)
          select tag, url, poster, title, coalesce(story_ids,'[]'), created_at, now() from jsonb_to_recordset(${tx.json(reels)}::jsonb)
            as x(tag text, url text, poster text, title text, story_ids jsonb, created_at timestamptz)
          on conflict (tag) do update set url = excluded.url, poster = excluded.poster,
            title = case when public.reels.edited_at is not null then public.reels.title else excluded.title end,
            story_ids = case when public.reels.edited_at is not null then public.reels.story_ids else excluded.story_ids end,
            synced_at = now()
            returning tag, cover_url, hidden, status, ig_media_id, ig_published_at, (xmax = 0) as inserted`;
        newReelTags = syncedReels.filter((r: any) => r.inserted && !String(r.cover_url || '').trim() && !r.hidden && r.status !== 'archived' && !r.ig_media_id && !r.ig_published_at).map((r: any) => String(r.tag));
        }
        if (mandi.length) {
          await tx`
            insert into public.mandi_rates (yard, date, commodity, min_price, max_price, modal_price, unit, arrival, source, synced_at)
            select yard, date, commodity, min_price, max_price, modal_price, unit, arrival, coalesce(source,''), now() from jsonb_to_recordset(${tx.json(mandi)}::jsonb)
              as x(yard text, date date, commodity text, min_price numeric, max_price numeric, modal_price numeric, unit text, arrival text, source text)
            on conflict (yard, date, commodity, source) do update set min_price = excluded.min_price, max_price = excluded.max_price, modal_price = coalesce(excluded.modal_price, public.mandi_rates.modal_price), unit = excluded.unit, arrival = excluded.arrival, synced_at = now()`;
          await tx`delete from public.mandi_rates where date < current_date - 90`;
        }
        if (sources.length) await tx`
          insert into public.sources as s (id, name, url, lang, focus, enabled, last_status, last_count, last_fetched_at, synced_at)
          select id, name, url, lang, focus, coalesce(enabled,true), last_status, last_count, last_fetched_at, now() from jsonb_to_recordset(${tx.json(sources)}::jsonb)
            as x(id bigint, name text, url text, lang text, focus text, enabled boolean, last_status text, last_count int, last_fetched_at timestamptz)
          on conflict (id) do update set name = excluded.name, url = excluded.url, lang = excluded.lang, focus = excluded.focus,
            enabled = case when s.admin_version > s.admin_synced_version then s.enabled else excluded.enabled end,
            last_status = excluded.last_status, last_count = excluded.last_count, last_fetched_at = excluded.last_fetched_at, synced_at = now()`;
        await tx`insert into public.sync_runs (kind, counts) values ('push', ${tx.json({ stories: stories.length, posts: posts.length, reels: reels.length, mandi: mandi.length, sources: sources.length, run: body.run || null })})`;
        await tx`delete from public.sync_runs where at < now() - interval '14 days'`;
      });
      scheduleCovers(newReelTags, secret);
      return json({ ok: true, stories: stories.length, posts: posts.length, reels: reels.length, mandi: mandi.length, sources: sources.length });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('sync error', (e as Error).message?.slice(0, 300));
    return json({ error: 'sync failed', detail: (e as Error).message?.slice(0, 300) }, 500);
  }
});
