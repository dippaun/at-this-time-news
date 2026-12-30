import { decodeNewsRecord } from '../_shared/html-entities.ts';
// atur-bridge: Live connection between Kalavad Admin and Atur webhook routine.
// Path 1 (Admin UI): Bearer JWT + editor/admin role in public.profiles -> logs public.atur_requests + sends signed webhook to Atur.
// Path 2 (Atur Worker): X-Atur-Signature (HMAC-SHA256 with ATUR_BRIDGE_SIGNING_SECRET) -> live Supabase read/write/storage ops.
// Secrets are never logged or returned.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import { sanitizeHeadline, sanitizePosterText } from '../_shared/gujarati-text.ts';

const SUPA_URL = (Deno.env.get('SUPABASE_URL') || 'https://ieuvqiuzqyqfiiayafqo.supabase.co').replace(/\/+$/, '');
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const WEBHOOK_URL = Deno.env.get('ATUR_WEBHOOK_URL') || 'https://api2.cursor.sh/automations/webhook/182f66eb-aa30-5a57-94dc-f297459dc693';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });

const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-atur-signature',
  'access-control-allow-methods': 'POST, OPTIONS',
  vary: 'origin',
});

const ALLOWED_ACTIONS = new Set(['fetch_news', 'update_photo', 'update_copy', 'make_audio_video', 'custom']);
const ALLOWED_BUCKETS = new Set(['posters', 'reels', 'post-media']);

async function getSigningSecret(): Promise<string> {
  const envVal = (Deno.env.get('ATUR_BRIDGE_SIGNING_SECRET') || '').trim();
  if (envVal.length >= 16) return envVal;
  const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'atur_bridge_signing_secret' limit 1`;
  const v = String(kv?.k || '').trim();
  if (v.length < 16) throw new Error('signing secret not configured');
  return v;
}

// Worker calls (Atur scripts -> atur-bridge) use atur_bridge_worker_secret; fall back to the signing secret if it is not set.
async function getWorkerSecrets(): Promise<string[]> {
  const out: string[] = [];
  const envW = (Deno.env.get('ATUR_BRIDGE_WORKER_SECRET') || '').trim();
  if (envW.length >= 16) out.push(envW);
  const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'atur_bridge_worker_secret' limit 1`;
  const w = String(kv?.k || '').trim();
  if (w.length >= 16 && !out.includes(w)) out.push(w);
  try { const s = await getSigningSecret(); if (!out.includes(s)) out.push(s); } catch { /* worker secret alone is enough */ }
  if (!out.length) throw new Error('worker secret not configured');
  return out;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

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

async function coverWorkerSecret(): Promise<string> {
  const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'atur_bridge_worker_secret' limit 1`;
  const worker = String(kv?.k || '').trim();
  if (worker.length >= 32) return worker;
  return (Deno.env.get('KALAVAD_SYNC_SECRET') || '').trim();
}
async function queueBridgeCovers(tags: string[]) {
  if (!tags.length) return;
  try {
    const secret = await coverWorkerSecret();
    if (!secret) throw new Error('cover credentials not configured');
    scheduleCovers(tags, secret);
  } catch (e) {
    console.error('reel cover scheduling failed', String((e as Error)?.message || e).slice(0, 160));
  }
}

async function handleWorker(body: any, json: (b: unknown, s?: number) => Response): Promise<Response> {
  const op = String(body?.op || '');
  const admin = createClient(SUPA_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

  if (op === 'list_recent_stories') {
    const limit = Math.max(1, Math.min(400, Number(body.limit) || 200));
    const rows = await sql`
      select id, title, link, published_at, place, tag
      from public.stories
      order by coalesce(published_at, synced_at, fetched_at) desc nulls last
      limit ${limit}`;
    // Stories already published to Instagram before the 29 Dec 2026 wipe stay in the dedupe list,
    // so the auto pipeline never recreates and re-publishes them.
    const published = await sql`
      select post_id as id, title, link, ig_published_at as published_at
      from private.ig_published_links
      where link is not null or title is not null`;
    return json({ ok: true, stories: [...rows, ...published] });
  }

  if (op === 'post_band') {
    // post_id 0 => default promotion only (used when the post row does not exist yet, first render).
    const postId = body.post_id == null ? 0 : Number(body.post_id);
    if (!Number.isInteger(postId) || postId < 0) return json({ error: 'invalid post_id' }, 400);
    const [row] = await sql`select private.worker_post_band(${postId}) as band`;
    return json({ ok: true, ...(row?.band || {}) });
  }

  if (op === 'get_post') {
    const postId = Number(body.post_id);
    if (!Number.isInteger(postId) || postId <= 0) return json({ error: 'invalid post_id' }, 400);
    const [row] = await sql`
      select p.*,
             s.title as story_title, s.excerpt as story_excerpt, s.body as story_body,
             s.link as story_link, s.publisher as story_publisher, s.image_url as story_image_url,
             s.published_at as story_published_at, s.place as story_place, s.tag as story_tag, s.kalavad as story_kalavad
      from public.posts p
      left join public.stories s on s.id = p.story_id
      where p.id = ${postId}
      limit 1`;
    if (!row) return json({ error: 'post not found' }, 404);
    return json({ ok: true, post: row });
  }

  if (op === 'upload_storage') {
    const bucket = String(body.bucket || 'posters');
    if (!ALLOWED_BUCKETS.has(bucket)) return json({ error: 'invalid bucket' }, 400);
    const filePath = String(body.path || '').replace(/^\/+/, '').replace(/\.\./g, '');
    if (!filePath || filePath.length > 240) return json({ error: 'invalid path' }, 400);
    const contentType = String(body.content_type || 'image/jpeg');
    const bytes = decodeBase64(String(body.bytes_b64 || ''));
    if (!bytes.length) return json({ error: 'empty file' }, 400);
    const { error } = await admin.storage.from(bucket).upload(filePath, bytes, { contentType, upsert: true });
    if (error) return json({ error: error.message }, 500);
    const publicUrl = `${SUPA_URL}/storage/v1/object/public/${bucket}/${filePath}`;
    return json({ ok: true, public_url: publicUrl, bytes: bytes.length });
  }

  if (op === 'upsert_story_post') {
    const st = decodeNewsRecord(body.story || {});
    const po = decodeNewsRecord(body.post || {});
    if (!st.title || !po.headline) return json({ error: 'story.title and post.headline required' }, 400);
    const nowIso = new Date().toISOString();
    const pubAt = st.published_at || nowIso;

    const res = await sql.begin(async (tx: any) => {
      await tx`select pg_advisory_xact_lock(hashtext('atur_story_post_id'))`;
      // Dedup by exact link if present
      const nextStoryId = async () => {
        const [row] = await tx`
          select greatest(
            coalesce((select max(id) from public.stories), 0),
            coalesce((select max(id) from private.cleared_stories), 0)
          )::bigint + 1 as m`;
        return Number(row.m);
      };
      const nextPostId = async () => {
        const [row] = await tx`
          select greatest(
            coalesce((select max(id) from public.posts), 0),
            coalesce((select max(id) from private.cleared_posts), 0)
          )::bigint + 1 as m`;
        return Number(row.m);
      };
      const insertPost = async (storyId: number, postId: number) => {
        const slides = Array.isArray(po.slides) ? po.slides : [];
        const hashtags = Array.isArray(po.hashtags) ? po.hashtags : ['#AtThisTimeKalavad', '#Kalavad', '#Jamnagar', '#GujaratNews'];
        const keywords = Array.isArray(po.keywords) ? po.keywords : [];
        const inserted = await tx`
          insert into public.posts (
            id, story_id, headline, summary, caption, hashtags, keywords,
            category, focus, lang, template, score, status, keyword, location,
            frame_url, reel_frame_url, slides, rev, summarizer, active,
            admin_version, admin_synced_version, created_at, pipeline_updated_at, synced_at
          ) values (
            ${postId},
            ${storyId},
            ${sanitizeHeadline(po.headline).slice(0, 400)},
            ${po.summary ? sanitizePosterText(po.summary).slice(0, 1500) : null},
            ${po.caption ? sanitizePosterText(po.caption).slice(0, 2200) : null},
            ${tx.json(hashtags)},
            ${tx.json(keywords)},
            ${po.category ? String(po.category).slice(0, 60) : 'Local'},
            ${po.focus ? String(po.focus).slice(0, 40) : 'local'},
            ${po.lang || 'gu'},
            ${po.template || 'atm-v3'},
            ${Number(po.score ?? 85)},
            ${po.status || 'draft'},
            ${po.keyword ? String(po.keyword).slice(0, 80) : 'કાલાવડ'},
            ${po.location ? String(po.location).slice(0, 80) : 'કાલાવડ'},
            ${po.frame_url ? String(po.frame_url).slice(0, 1000) : null},
            ${po.reel_frame_url ? String(po.reel_frame_url).slice(0, 1000) : null},
            ${tx.json(slides)},
            1,
            ${po.summarizer || 'atur-live'},
            true,
            0,
            0,
            ${nowIso},
            ${nowIso},
            ${nowIso}
          )
          returning id`;
        if (!inserted.length) throw new Error(`post insert skipped for id ${postId}`);
        return Number(inserted[0].id);
      };

      // Dedup by exact link if present. If the story survived but its post was
      // skipped (cleared-id collision), attach a new post instead of returning null.
      if (st.link) {
        const [existing] = await tx`select id from public.stories where link = ${String(st.link)} limit 1`;
        if (existing) {
          const storyId = Number(existing.id);
          const [exPost] = await tx`select id from public.posts where story_id = ${storyId} limit 1`;
          if (exPost) return { story_id: storyId, post_id: Number(exPost.id), duplicate: true };
          const postId = await insertPost(storyId, await nextPostId());
          return { story_id: storyId, post_id: postId, duplicate: true, repaired: true };
        }
      }
      const storyId = await nextStoryId();
      const postId = await nextPostId();

      const storyInserted = await tx`
        insert into public.stories (
          id, title, excerpt, body, link, publisher, image_url, published_at,
          tag, place, kalavad, kscore, focus, category, via, public_url, synced_at, fetched_at
        ) values (
          ${storyId},
          ${sanitizeHeadline(st.title).slice(0, 500)},
          ${st.excerpt ? sanitizePosterText(st.excerpt).slice(0, 1500) : null},
          ${st.body ? sanitizePosterText(st.body).slice(0, 8000) : null},
          ${st.link ? String(st.link).slice(0, 1000) : null},
          ${st.publisher ? String(st.publisher).slice(0, 200) : null},
          ${st.image_url ? String(st.image_url).slice(0, 1000) : null},
          ${pubAt},
          ${st.tag ? String(st.tag).slice(0, 80) : 'કાલાવડ'},
          ${st.place ? String(st.place).slice(0, 80) : 'કાલાવડ'},
          ${st.kalavad !== false},
          ${Number(st.kscore ?? 80)},
          ${st.focus ? String(st.focus).slice(0, 40) : 'local'},
          ${st.category ? String(st.category).slice(0, 60) : 'Local'},
          ${st.via ? String(st.via).slice(0, 60) : 'atur-live'},
          ${st.public_url ? String(st.public_url).slice(0, 1000) : null},
          ${nowIso},
          ${nowIso}
        )
        returning id`;

      if (!storyInserted.length) throw new Error(`story insert skipped for id ${storyId}`);

      await insertPost(storyId, postId);

      return { story_id: storyId, post_id: postId, duplicate: false };
    });

    return json({ ok: true, ...res });
  }

  if (op === 'update_post') {
    const postId = Number(body.post_id);
    if (!Number.isInteger(postId) || postId <= 0) return json({ error: 'invalid post_id' }, 400);
    const [existing] = await sql`select id, story_id, headline, summary, caption, frame_url, slides, rev from public.posts where id = ${postId} limit 1`;
    if (!existing) return json({ error: 'post not found' }, 404);
    const nowIso = new Date().toISOString();
    const headline = body.headline != null ? sanitizeHeadline(body.headline).slice(0, 400) : existing.headline;
    const summary = body.summary != null ? sanitizePosterText(body.summary).slice(0, 1500) : existing.summary;
    const caption = body.caption != null ? sanitizePosterText(body.caption).slice(0, 2200) : existing.caption;
    const frame_url = body.frame_url != null ? String(body.frame_url).slice(0, 1000) : existing.frame_url;
    const slides = Array.isArray(body.slides) ? body.slides : existing.slides;
    const nextRev = Number(existing.rev || 1) + 1;

    await sql`
      update public.posts
      set headline = ${headline},
          summary = ${summary},
          caption = ${caption},
          frame_url = ${frame_url},
          slides = ${sql.json(slides || [])},
          rev = ${nextRev},
          pipeline_updated_at = ${nowIso},
          synced_at = ${nowIso}
      where id = ${postId}`;

    if (body.story_image_url && existing.story_id) {
      await sql`update public.stories set image_url = ${String(body.story_image_url).slice(0, 1000)}, synced_at = ${nowIso} where id = ${existing.story_id}`;
    }
    return json({ ok: true, post_id: postId, rev: nextRev, frame_url, slides });
  }

  // Instagram auto-publisher (worker only, HMAC-signed): approved, not-yet-published Kalavad posts whose story is within the 24h window.
  // Mirrors scripts/ig-autopublish.mjs filters: status=approved, ig_media_id is null, ig_published_at is null.
  // Extra safety: Kalavad stories only, story published within last 24h, active posts only, never protected promo id 7.
  if (op === 'list_ig_ready_posts') {
    const limit = Math.max(1, Math.min(10, Number(body.limit) || 3));
    const rows = await sql`
      select p.id, p.headline, p.caption, p.frame_url, p.slides, p.status, p.ig_media_id, p.ig_published_at,
             s.published_at as story_published_at
      from public.posts p
      join public.stories s on s.id = p.story_id
      where p.status = 'approved'
        and p.ig_media_id is null
        and p.ig_published_at is null
        and p.id <> 7
        and coalesce(p.active, true) = true
        and s.kalavad = true
        and s.published_at >= now() - interval '24 hours'
        and s.published_at <= now() + interval '5 minutes'
      order by p.id asc
      limit ${limit}`;
    return json({ ok: true, posts: rows });
  }

  // Record a successful Instagram publish. Only touches ig_media_id / ig_published_at, and only on an approved,
  // still-unpublished post (never rewrites copy, never re-marks an already published post).

  // Fresh Kalavad drafts that no editor has touched, for automatic re-evaluation.
  if (op === 'list_fresh_drafts') {
    const rows = await sql`
      select p.id, p.story_id, p.headline, p.summary, p.caption, p.status, p.frame_url, p.slides,
             p.admin_version, p.admin_synced_version, p.edited_by, p.edited_at, p.validation, p.slide2,
             p.location, p.keyword, p.summarizer,
             s.title as story_title, s.excerpt as story_excerpt, s.body as story_body,
             s.link as story_link, s.publisher as story_publisher, s.image_url as story_image_url,
             s.published_at as story_published_at, s.place as story_place, s.kalavad as story_kalavad
      from public.posts p
      join public.stories s on s.id = p.story_id
      where p.status = 'draft'
        and p.id <> 7
        and p.ig_media_id is null
        and p.ig_published_at is null
        and coalesce(p.active, true) = true
        and p.edited_by is null
        and p.edited_at is null
        and coalesce(p.admin_version, 0) <= coalesce(p.admin_synced_version, 0)
        and s.published_at >= now() - interval '24 hours'
      order by p.id asc
      limit 40`;
    return json({ ok: true, posts: rows });
  }

  // Auto-approval / auto-rejection of an untouched draft. Never changes rejected, approved, or published rows,
  // and never overrides an editor.
  if (op === 'set_auto_status') {
    const postId = Number(body.post_id);
    const status = String(body.status || '');
    if (!Number.isInteger(postId) || postId <= 0 || postId === 7) return json({ error: 'invalid post_id' }, 400);
    if (!['approved', 'rejected'].includes(status)) return json({ error: 'invalid status' }, 400);
    const rows = await sql`
      update public.posts
      set status = ${status},
          approved_at = case when ${status} = 'approved' then coalesce(approved_at, now()) else approved_at end,
          pipeline_updated_at = now()
      where id = ${postId}
        and status = 'draft'
        and ig_media_id is null
        and ig_published_at is null
        and edited_by is null
        and edited_at is null
        and coalesce(admin_version, 0) <= coalesce(admin_synced_version, 0)
      returning id, status`;
    if (!rows.length) return json({ ok: false, error: 'post not an untouched draft', post_id: postId }, 409);
    if (typeof body.body === 'string' || typeof body.summary === 'string' || typeof body.caption === 'string') {
      await sql`
        update public.posts
        set summary = coalesce(${body.summary != null ? String(body.summary).slice(0, 1500) : null}, summary),
            caption = coalesce(${body.caption != null ? String(body.caption).slice(0, 2200) : null}, caption)
        where id = ${postId}`;
    }
    if (typeof body.body === 'string') {
      await sql`update public.stories set body = ${String(body.body).slice(0, 8000)}, excerpt = ${String(body.body).slice(0, 500)} where id = (select story_id from public.posts where id = ${postId})`;
    }
    if (body.frame_url || Array.isArray(body.slides)) {
      await sql`
        update public.posts
        set frame_url = coalesce(${body.frame_url ? String(body.frame_url).slice(0, 1000) : null}, frame_url),
            slides = coalesce(${Array.isArray(body.slides) ? sql.json(body.slides) : null}, slides)
        where id = ${postId}`;
    }
    return json({ ok: true, post_id: postId, status: rows[0].status });
  }

  if (op === 'ig_published_today') {
    const [row] = await sql`
      select count(*)::int as n
      from public.posts
      where id <> 7
        and ig_published_at is not null
        and (ig_published_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date`;
    const [reelRow] = await sql`
      select count(*)::int as n
      from public.reels
      where ig_published_at is not null
        and (ig_published_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date`;
    return json({
      ok: true,
      published_today: Number(row?.n || 0),
      limit: 7,
      reels_published_today: Number(reelRow?.n || 0),
      reel_limit: 1,
    });
  }

  if (op === 'mark_ig_published') {
    const postId = Number(body.post_id);
    const mediaId = String(body.ig_media_id || '').trim().slice(0, 64);
    if (!Number.isInteger(postId) || postId <= 0 || postId === 7) return json({ error: 'invalid post_id' }, 400);
    if (!/^[0-9]{5,64}$/.test(mediaId)) return json({ error: 'invalid ig_media_id' }, 400);
    const publishedAt = body.ig_published_at && !Number.isNaN(Date.parse(String(body.ig_published_at)))
      ? new Date(String(body.ig_published_at)).toISOString()
      : new Date().toISOString();
    const rows = await sql`
      update public.posts
      set ig_media_id = ${mediaId}, ig_published_at = ${publishedAt}
      where id = ${postId}
        and status = 'approved'
        and ig_media_id is null
        and ig_published_at is null
      returning id, ig_media_id, ig_published_at`;
    if (!rows.length) return json({ ok: false, error: 'post not approved or already marked published', post_id: postId }, 409);
    return json({ ok: true, post_id: postId, ig_media_id: rows[0].ig_media_id, ig_published_at: rows[0].ig_published_at });
  }

  if (op === 'upsert_reel') {
    const tag = String(body.tag || '').slice(0, 120);
    const url = String(body.url || '').slice(0, 1000);
    if (!tag || !url) return json({ error: 'tag and url required' }, 400);
    const poster = body.poster ? String(body.poster).slice(0, 1000) : null;
    const title = body.title ? String(body.title).slice(0, 300) : 'AT THIS TIME KALAVAD Reel';
    const postIds = Array.isArray(body.post_ids) ? body.post_ids.map(Number).filter(Number.isInteger) : [];
    const storyIds = Array.isArray(body.story_ids) ? body.story_ids.map(Number).filter(Number.isInteger) : [];
    const duration = body.duration != null ? Number(body.duration) : null;
    const caption = body.caption ? String(body.caption).slice(0, 2200) : null;
    const script = body.script ? String(body.script).slice(0, 4000) : null;
    const nowIso = new Date().toISOString();

    const [reqRow] = await sql`
      insert into public.reel_requests (
        post_ids, story_ids, title, status, progress, url, poster, tag, duration, caption, script, done_at, updated_at
      ) values (
        ${postIds}, ${storyIds}, ${title}, 'ready', '100% done', ${url}, ${poster}, ${tag}, ${duration}, ${caption}, ${script}, ${nowIso}, ${nowIso}
      ) returning id`;

    await sql`
      insert into public.reels (tag, url, poster, title, story_ids, hidden, created_at, synced_at, caption, script, post_ids)
      values (${tag}, ${url}, ${poster}, ${title}, ${sql.json(storyIds)}, false, ${nowIso}, ${nowIso}, ${caption}, ${script}, ${postIds.length ? postIds : null}::bigint[])
      on conflict (tag) do update set
        url = excluded.url,
        poster = excluded.poster,
        title = excluded.title,
        story_ids = excluded.story_ids,
        caption = excluded.caption,
        script = excluded.script,
        post_ids = case when public.reels.edited_at is not null then public.reels.post_ids else coalesce(excluded.post_ids, public.reels.post_ids) end,
        synced_at = excluded.synced_at`;

    const [saved] = await sql`select cover_url, ig_media_id, ig_published_at from public.reels where tag = ${tag}`;
    const queued = !!saved && !String(saved.cover_url || '').trim() && !saved.ig_media_id && !saved.ig_published_at;
    if (queued) await queueBridgeCovers([tag]);
    return json({ ok: true, tag, reel_request_id: reqRow?.id, url, poster, cover_url: saved?.cover_url || null, cover_queued: queued });
  }

  if (op === 'get_reel') {
    const tag = String(body.tag || '').trim();
    const requestId = String(body.request_id || '').trim();
    const videoUrl = String(body.video_url || '').trim();
    let reel: any = null;
    if (tag) {
      [reel] = await sql`select tag, url, poster, cover_url, ig_media_id, ig_published_at from public.reels where tag = ${tag}`;
    } else if (/^[0-9]+$/.test(requestId)) {
      [reel] = await sql`select r.tag, r.url, r.poster, r.cover_url, r.ig_media_id, r.ig_published_at
        from public.reels r join public.reel_requests q on q.tag = r.tag where q.id = ${Number(requestId)}`;
    } else if (videoUrl) {
      const releaseTag = videoUrl.match(/\/releases\/download\/([^/]+)\//)?.[1] || '';
      [reel] = await sql`select tag, url, poster, cover_url, ig_media_id, ig_published_at from public.reels
        where url = ${videoUrl} or tag = ${releaseTag} order by (url = ${videoUrl}) desc nulls last limit 1`;
    } else {
      return json({ error: 'tag, request_id or video_url required' }, 400);
    }
    return json({ ok: true, reel: reel || null });
  }

  if (op === 'ensure_reel_cover') {
    const tag = String(body.tag || '').trim();
    if (!tag) return json({ error: 'tag required' }, 400);
    const [reel] = await sql`select tag, cover_url from public.reels where tag = ${tag}`;
    if (!reel) return json({ error: 'reel not found' }, 404);
    if (String(reel.cover_url || '').trim()) return json({ ok: true, tag, cover_url: String(reel.cover_url).trim(), mode: 'existing' });
    const secret = await coverWorkerSecret();
    if (!secret) return json({ error: 'cover credentials not configured' }, 503);
    const r = await fetch(SUPA_URL + '/functions/v1/reel-cover', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sync-secret': secret },
      body: JSON.stringify({ tag, only_if_missing: true }),
      signal: AbortSignal.timeout(240000),
    });
    const data = await r.json().catch(() => ({}));
    return json(data, r.status);
  }

  if (op === 'update_request') {
    const id = String(body.request_id || '').trim();
    if (!id) return json({ error: 'request_id required' }, 400);
    const status = String(body.status || 'done').slice(0, 40);
    const resultNote = body.result_note != null ? String(body.result_note).slice(0, 1000) : null;
    await sql`
      update public.atur_requests
      set status = ${status}, result_note = ${resultNote}, updated_at = now()
      where id = ${id}::uuid`;
    return json({ ok: true, request_id: id, status });
  }

  // ---- Kalavad Admin manual Instagram uploads (public.ig_publish_requests) ----
  // Worker side only (HMAC). Returns how many confirmed requests are waiting, without claiming.
  if (op === 'ig_pending_count') {
    const [row] = await sql`select count(*)::int as n, min(created_at) as oldest from public.ig_publish_requests where status = 'queued'`;
    const [busy] = await sql`select count(*)::int as n from public.ig_publish_requests where status = 'publishing'`;
    return json({ ok: true, queued: row?.n || 0, publishing: busy?.n || 0, oldest: row?.oldest || null });
  }

  // Atomically claim the oldest queued request (FOR UPDATE SKIP LOCKED) and return its media.
  // Stale 'publishing' claims (> 30 min, worker died) are failed, never silently retried, to avoid double posts.
  if (op === 'ig_claim_publish_request') {
    await sql`update public.ig_publish_requests
      set status = 'failed', error = 'Worker stopped while publishing; check Instagram before retrying.', finished_at = now(), updated_at = now()
      where status = 'publishing' and claimed_at < now() - interval '30 minutes'`;
    const run = String(body.worker_run || '').slice(0, 200) || null;
    const [claimed] = await sql`
      with c as (
        select id from public.ig_publish_requests where status = 'queued' order by created_at, id limit 1 for update skip locked
      )
      update public.ig_publish_requests q
        set status = 'publishing', claimed_at = now(), updated_at = now(), attempts = q.attempts + 1, worker_run = ${run}
        from c where q.id = c.id
      returning q.*`;
    if (!claimed) return json({ ok: true, request: null });

    const fail = async (reason: string) => {
      await sql`update public.ig_publish_requests set status = 'failed', error = ${reason}, finished_at = now(), updated_at = now() where id = ${claimed.id}`;
      return json({ ok: true, request: null, skipped: { id: claimed.id, reason } });
    };

    if (claimed.kind === 'post') {
      const [p] = await sql`select id, headline, caption, frame_url, slides, status, active, ig_media_id, ig_published_at from public.posts where id = ${claimed.post_id}`;
      if (!p) return fail('post_not_found');
      if (Number(p.id) === 7) return fail('protected_promo');
      if (p.ig_media_id || p.ig_published_at) {
        await sql`update public.ig_publish_requests set status = 'published', ig_media_id = ${p.ig_media_id}, ig_published_at = ${p.ig_published_at}, error = 'Already on Instagram before this request ran.', finished_at = now(), updated_at = now() where id = ${claimed.id}`;
        return json({ ok: true, request: null, skipped: { id: claimed.id, reason: 'already_published' } });
      }
      return json({ ok: true, request: { id: claimed.id, kind: 'post', caption: claimed.caption, post: { ...p, caption: claimed.caption } } });
    }
    const [r] = await sql`select tag, url, poster, cover_url, caption, ig_media_id, ig_published_at from public.reels where tag = ${claimed.reel_tag}`;
    if (!r) return fail('reel_not_found');
    if (r.ig_media_id || r.ig_published_at) {
      await sql`update public.ig_publish_requests set status = 'published', ig_media_id = ${r.ig_media_id}, ig_published_at = ${r.ig_published_at}, error = 'Already on Instagram before this request ran.', finished_at = now(), updated_at = now() where id = ${claimed.id}`;
      return json({ ok: true, request: null, skipped: { id: claimed.id, reason: 'already_published' } });
    }
    return json({ ok: true, request: { id: claimed.id, kind: 'reel', caption: claimed.caption, reel: r } });
  }

  // Finish a claimed request. On success also marks posts/reels ig_media_id + ig_published_at.
  if (op === 'ig_finish_publish_request') {
    const id = Number(body.id);
    const status = String(body.status || '');
    if (!Number.isInteger(id) || id <= 0) return json({ error: 'invalid id' }, 400);
    if (!['published', 'failed', 'queued'].includes(status)) return json({ error: 'invalid status' }, 400);
    const [req] = await sql`select * from public.ig_publish_requests where id = ${id}`;
    if (!req) return json({ error: 'request not found' }, 404);
    if (status === 'queued') {
      // dry-run / not enabled: put it back without publishing
      await sql`update public.ig_publish_requests set status = 'queued', claimed_at = null, updated_at = now() where id = ${id} and status = 'publishing'`;
      return json({ ok: true });
    }
    if (status === 'failed') {
      const err = String(body.error || 'publish failed').slice(0, 500);
      await sql`update public.ig_publish_requests set status = 'failed', error = ${err}, finished_at = now(), updated_at = now() where id = ${id} and status = 'publishing'`;
      return json({ ok: true });
    }
    const mediaId = String(body.ig_media_id || '').trim().slice(0, 64);
    if (!/^[0-9]{5,64}$/.test(mediaId)) return json({ error: 'invalid ig_media_id' }, 400);
    const publishedAt = body.ig_published_at && !Number.isNaN(Date.parse(String(body.ig_published_at)))
      ? new Date(String(body.ig_published_at)).toISOString() : new Date().toISOString();
    const permalink = body.permalink ? String(body.permalink).slice(0, 300) : null;
    if (req.kind === 'post' && Number(req.post_id) !== 7) {
      await sql`update public.posts set ig_media_id = ${mediaId}, ig_published_at = ${publishedAt}
        where id = ${req.post_id} and ig_media_id is null and ig_published_at is null`;
    } else if (req.kind === 'reel') {
      await sql`update public.reels set ig_media_id = ${mediaId}, ig_published_at = ${publishedAt}
        where tag = ${req.reel_tag} and ig_media_id is null and ig_published_at is null`;
    }
    await sql`update public.ig_publish_requests set status = 'published', ig_media_id = ${mediaId}, ig_published_at = ${publishedAt},
      permalink = ${permalink}, error = null, finished_at = now(), updated_at = now() where id = ${id}`;
    await sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
      values (${req.requested_by}, ${req.requested_email}, ${'instagram.publish_' + req.kind}, ${req.kind}, ${String(req.post_id ?? req.reel_tag ?? '')},
        ${sql.json({ ig_media_id: mediaId, request_id: id, via: 'github-uploader' })})`.catch(() => {});
    return json({ ok: true });
  }

  // Non-secret readiness signal from the GitHub uploader.
  if (op === 'ig_record_readiness') {
    const connected = body.connected === true;
    const creds = body.credentials_present === true;
    const enabled = body.enabled === true;
    const supa = body.supabase_access === true;
    const username = body.username ? String(body.username).replace(/^@/, '').slice(0, 64) : null;
    const metaOk = typeof body.meta_ok === 'boolean' ? body.meta_ok : null;
    const metaErr = body.last_meta_error ? String(body.last_meta_error).slice(0, 500) : null;
    const run = body.worker_run ? String(body.worker_run).slice(0, 200) : null;
    await sql`insert into public.ig_uploader_status (id, connected, credentials_present, enabled, supabase_access, username, meta_ok, last_meta_error, last_meta_error_at, last_checked, worker_run, updated_at)
      values (1, ${connected}, ${creds}, ${enabled}, ${supa}, ${username}, ${metaOk}, ${metaErr}, ${metaErr ? new Date().toISOString() : null}, now(), ${run}, now())
      on conflict (id) do update set
        connected = excluded.connected,
        credentials_present = excluded.credentials_present,
        enabled = excluded.enabled,
        supabase_access = excluded.supabase_access,
        username = coalesce(excluded.username, public.ig_uploader_status.username),
        meta_ok = coalesce(excluded.meta_ok, public.ig_uploader_status.meta_ok),
        last_meta_error = case when excluded.meta_ok is true then null when excluded.last_meta_error is not null then excluded.last_meta_error else public.ig_uploader_status.last_meta_error end,
        last_meta_error_at = case when excluded.meta_ok is true then null when excluded.last_meta_error is not null then now() else public.ig_uploader_status.last_meta_error_at end,
        last_checked = now(),
        worker_run = coalesce(excluded.worker_run, public.ig_uploader_status.worker_run),
        updated_at = now()`;
    return json({ ok: true });
  }

  // Pre-post AI gate (worker only): merge the verdict into posts.validation.ai_prepost without touching other fields or rev.
  if (op === 'save_ai_gate') {
    const postId = Number(body.post_id);
    if (!Number.isInteger(postId) || postId <= 0) return json({ error: 'invalid post_id' }, 400);
    const verdict = body.verdict;
    if (!verdict || typeof verdict !== 'object' || Array.isArray(verdict)) return json({ error: 'invalid verdict' }, 400);
    const [row] = await sql`update public.posts
      set validation = coalesce(validation, '{}'::jsonb) || jsonb_build_object('ai_prepost', ${sql.json(verdict)}::jsonb)
      where id = ${postId}
      returning id, validation`;
    if (!row) return json({ error: 'post not found' }, 404);
    return json({ ok: true, post_id: postId, ai_prepost: row.validation?.ai_prepost ?? null });
  }

  // Pre-post AI gate photo repair (worker only): point the post at a replacement photo before re-rendering its slides.
  if (op === 'set_gate_photo') {
    const postId = Number(body.post_id);
    const url = String(body.photo_url || '').trim();
    if (!Number.isInteger(postId) || postId <= 0) return json({ error: 'invalid post_id' }, 400);
    if (!/^https:\/\//i.test(url) || url.length > 1000) return json({ error: 'invalid photo_url' }, 400);
    const [p] = await sql`select id, story_id, media_override, poster_layout from public.posts where id = ${postId} limit 1`;
    if (!p) return json({ error: 'post not found' }, 404);
    if (p.story_id) await sql`update public.stories set image_url = ${url}, synced_at = now() where id = ${p.story_id}`;
    const mo = p.media_override && typeof p.media_override === 'object' && p.media_override.url && p.media_override.kind !== 'video'
      ? { ...p.media_override, url } : p.media_override;
    let lay = p.poster_layout;
    if (lay && typeof lay === 'object' && Array.isArray(lay.slots) && lay.slots.length) {
      lay = { ...lay, slots: lay.slots.map((slot: any, i: number) => i !== 0 ? slot : (typeof slot === 'string' ? url : { ...(slot || {}), url })) };
    }
    await sql`update public.posts set media_override = ${mo ? sql.json(mo) : null}, poster_layout = ${lay ? sql.json(lay) : null} where id = ${postId}`;
    return json({ ok: true, post_id: postId, photo_url: url });
  }

  return json({ error: `unknown op: ${op}` }, 400);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const ch = cors(origin);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...ch, 'content-type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: ch });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const rawBody = await req.text();
  let body: any;
  try { body = JSON.parse(rawBody || '{}'); } catch { return json({ error: 'bad json' }, 400); }

  // Path 2: Signed Atur worker call
  const sigHeader = req.headers.get('x-atur-signature') || '';
  if (sigHeader) {
    try {
      const m = sigHeader.match(/t=(\d+),v1=([0-9a-f]{64})/i);
      if (!m) return json({ error: 'bad signature format' }, 401);
      const t = Number(m[1]);
      const v1 = m[2].toLowerCase();
      if (Math.abs(Math.floor(Date.now() / 1000) - t) > 300) return json({ error: 'signature expired' }, 401);
      let okSig = false;
      for (const secret of await getWorkerSecrets()) {
        const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`);
        if (safeEq(v1, expected)) okSig = true;
      }
      if (!okSig) return json({ error: 'invalid signature' }, 401);
      return await handleWorker(body, json);
    } catch (e: any) {
      return json({ error: String(e?.message || e) }, 500);
    }
  }

  // Path 1: Kalavad Admin UI call (JWT + editor/admin profile)
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return json({ error: 'not signed in' }, 401);

  const admin = createClient(SUPA_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user) return json({ error: 'not signed in' }, 401);

  const [me] = await sql`select role, email from public.profiles where id = ${u.user.id}`;
  if (!me || !['editor', 'admin'].includes(me.role)) return json({ error: 'editors and admins only' }, 403);

  const action = String(body.action || '').trim();
  if (!ALLOWED_ACTIONS.has(action)) return json({ error: 'invalid action' }, 400);

  const postId = body.post_id != null && body.post_id !== '' ? String(body.post_id).slice(0, 64) : null;
  const storyId = body.story_id != null && body.story_id !== '' ? String(body.story_id).slice(0, 64) : null;
  const reelTag = body.reel_tag != null && String(body.reel_tag).trim() ? String(body.reel_tag).trim().slice(0, 80) : null;
  const reelRequestId = Number(body.reel_request_id);
  const reelReq = Number.isInteger(reelRequestId) && reelRequestId > 0 ? reelRequestId : null;
  const note = body.note != null && String(body.note).trim() ? String(body.note).trim().slice(0, 1000) : null;
  const voice = body.voice ? String(body.voice).slice(0, 64) : 'kanika';
  const format = body.format ? String(body.format).slice(0, 64) : '9:16';
  const caption = body.caption != null ? String(body.caption).slice(0, 4000) : null;
  const script = body.script != null ? String(body.script).slice(0, 8000) : null;
  const adCampaignId = Number(body.ad_campaign_id);
  const adId = Number.isInteger(adCampaignId) && adCampaignId > 0 ? adCampaignId : null;

  const [inserted] = await sql`
    insert into public.atur_requests (action, post_id, story_id, note, status, requested_by, reel_tag, reel_request_id)
    values (${action}, ${postId}, ${storyId}, ${note}, 'queued', ${u.user.id}, ${reelTag}, ${reelReq})
    returning id, created_at`;

  const requestId = String(inserted.id);
  const webhookPayload = {
    request_id: requestId,
    action,
    post_id: postId,
    story_id: storyId,
    reel_tag: reelTag,
    reel_request_id: reelReq,
    caption,
    script,
    ad_campaign_id: adId,
    note,
    voice,
    format,
    requested_at: inserted.created_at instanceof Date ? inserted.created_at.toISOString() : String(inserted.created_at),
  };

  let webhookStatus = 0;
  try {
    const secret = await getSigningSecret();
    const payloadRaw = JSON.stringify(webhookPayload);
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacSha256Hex(secret, `${t}.${payloadRaw}`);
    const wr = await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-atur-signature': `t=${t},v1=${sig}`,
      },
      body: payloadRaw,
      signal: AbortSignal.timeout(15000),
    });
    webhookStatus = wr.status;
    await wr.text().catch(() => '');
    if (!wr.ok) {
      await sql`update public.atur_requests set result_note = ${'webhook HTTP ' + wr.status}, updated_at = now() where id = ${requestId}::uuid`;
    }
  } catch (e: any) {
    await sql`update public.atur_requests set result_note = ${'webhook error: ' + String(e?.message || e).slice(0, 200)}, updated_at = now() where id = ${requestId}::uuid`;
  }

  return json({ ok: true, request_id: requestId, webhook_status: webhookStatus });
});
