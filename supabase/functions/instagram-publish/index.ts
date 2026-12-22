// instagram-publish: official Meta Instagram Graph API publishing for AT THIS TIME Kalavad.
// Auth: signed-in Kalavad editor/admin JWT (verify_jwt is off at the gateway; this function checks Auth itself).
// Default is LOCKED dry-run. Live Graph calls happen only when ALL of:
//   1. body.confirm_live === true
//   2. INSTAGRAM_LIVE_ENABLED === 'true'
//   3. INSTAGRAM_IG_USER_ID and INSTAGRAM_ACCESS_TOKEN are set
// Never logs or returns token values. Never uses Instagram username/password login.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});

const GRAPH = 'https://graph.facebook.com/v21.0';
const HANDLE = '@atthistime_kalavad';
const GRAPH_VERSION = 'v21.0';
const CAPTION_MAX = 2200;

type Json = Record<string, unknown>;

const envLive = () => Deno.env.get('INSTAGRAM_LIVE_ENABLED') === 'true';
const envIgUser = () => (Deno.env.get('INSTAGRAM_IG_USER_ID') || '').trim();
const envToken = () => (Deno.env.get('INSTAGRAM_ACCESS_TOKEN') || '').trim();

function missingSecrets(): string[] {
  const missing: string[] = [];
  if (!envIgUser()) missing.push('INSTAGRAM_IG_USER_ID');
  if (!envToken()) missing.push('INSTAGRAM_ACCESS_TOKEN');
  if (!envLive()) missing.push('INSTAGRAM_LIVE_ENABLED=true');
  return missing;
}

function liveReady() {
  return missingSecrets().length === 0;
}

function httpsUrl(u: unknown): string | null {
  const s = String(u || '').trim();
  return /^https:\/\//i.test(s) ? s : null;
}

function captionOf(caption: unknown, hashtags: unknown): string {
  let cap = String(caption || '').trim();
  const tags = Array.isArray(hashtags) ? hashtags.map((h) => String(h || '').trim()).filter(Boolean) : [];
  for (const tag of tags) {
    const t = tag.startsWith('#') ? tag : '#' + tag;
    if (t.length > 1 && !cap.includes(t)) cap = (cap ? cap + ' ' : '') + t;
  }
  return cap.slice(0, CAPTION_MAX);
}

function slideUrls(post: { frame_url?: string | null; slides?: unknown }): string[] {
  const slide1 = httpsUrl(post.frame_url);
  const raw = Array.isArray(post.slides) ? post.slides : [];
  const extras = raw.map(httpsUrl).filter((u): u is string => !!u && u !== slide1);
  let slide2 = extras[0] || null;
  if (!slide2 && slide1) {
    const guess = slide1.replace(/(-v\d+)\.jpe?g$/i, '$1-s4.jpg');
    if (guess !== slide1) slide2 = guess;
  }
  return [slide1, slide2].filter((u): u is string => !!u);
}

function dryRun(payload_preview: Json, extra: Json = {}) {
  const missing = missingSecrets();
  return {
    ok: true,
    mode: 'dry_run',
    ready: missing.length === 0,
    missing,
    live_enabled: envLive(),
    configured: missing.length === 0,
    handle: HANDLE,
    graph_version: GRAPH_VERSION,
    payload_preview,
    ...extra,
  };
}

async function graph(path: string, init: RequestInit & { query?: Record<string, string> } = {}) {
  const token = envToken();
  const url = new URL(path.startsWith('http') ? path : `${GRAPH}${path.startsWith('/') ? path : '/' + path}`);
  if (init.query) for (const [k, v] of Object.entries(init.query)) url.searchParams.set(k, v);
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let body: any = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { error: { message: text.slice(0, 240) } }; }
  if (!res.ok || body?.error) {
    const msg = String(body?.error?.message || body?.error_message || `Graph HTTP ${res.status}`).slice(0, 300);
    throw new Error(msg);
  }
  return body;
}

async function graphPost(path: string, params: Record<string, string>) {
  const body = new URLSearchParams(params);
  return graph(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
}

async function waitFinished(containerId: string, tries = 20, delayMs = 3000) {
  for (let i = 0; i < tries; i++) {
    const st = await graph(`/${containerId}`, { query: { fields: 'status_code' } });
    const code = String(st.status_code || '');
    if (code === 'FINISHED' || code === 'PUBLISHED') return code;
    if (code === 'ERROR' || code === 'EXPIRED') throw new Error(`Instagram container ${code}`);
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error('Instagram container still processing');
}

async function publishContainer(creationId: string) {
  const ig = envIgUser();
  const pub = await graphPost(`/${ig}/media_publish`, { creation_id: creationId });
  const mediaId = String(pub.id || '');
  if (!mediaId) throw new Error('Instagram publish returned no media id');
  return mediaId;
}

async function publishSingleImage(imageUrl: string, caption: string) {
  const ig = envIgUser();
  const created = await graphPost(`/${ig}/media`, { image_url: imageUrl, caption });
  const id = String(created.id || '');
  if (!id) throw new Error('Instagram media container missing');
  await waitFinished(id, 12, 2000);
  return publishContainer(id);
}

async function publishCarousel(images: string[], caption: string) {
  const ig = envIgUser();
  const children: string[] = [];
  for (const image_url of images) {
    const child = await graphPost(`/${ig}/media`, { image_url, is_carousel_item: 'true' });
    const id = String(child.id || '');
    if (!id) throw new Error('Instagram carousel item missing');
    await waitFinished(id, 12, 2000);
    children.push(id);
  }
  const parent = await graphPost(`/${ig}/media`, {
    media_type: 'CAROUSEL',
    children: children.join(','),
    caption,
  });
  const parentId = String(parent.id || '');
  if (!parentId) throw new Error('Instagram carousel container missing');
  await waitFinished(parentId);
  return publishContainer(parentId);
}

async function publishReel(videoUrl: string, caption: string) {
  const ig = envIgUser();
  const created = await graphPost(`/${ig}/media`, {
    media_type: 'REELS',
    video_url: videoUrl,
    caption,
    share_to_feed: 'true',
  });
  const id = String(created.id || '');
  if (!id) throw new Error('Instagram reel container missing');
  await waitFinished(id, 30, 4000);
  return publishContainer(id);
}

async function loadPost(postId: number) {
  const [p] = await sql`select id, status, caption, hashtags, frame_url, slides, ig_media_id, ig_published_at
    from public.posts where id = ${postId}`;
  return p || null;
}

async function loadReel(reelId: unknown) {
  const raw = String(reelId ?? '').trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const [req] = await sql`select id, tag, url, poster, caption, status from public.reel_requests where id = ${Number(raw)}`;
    if (req?.tag) {
      const [reel] = await sql`select tag, url, poster, caption, status, ig_media_id, ig_published_at from public.reels where tag = ${req.tag}`;
      if (reel) return { ...reel, reel_request_id: req.id, caption: reel.caption || req.caption, url: reel.url || req.url, poster: reel.poster || req.poster };
    }
    if (req) return { tag: req.tag, url: req.url, poster: req.poster, caption: req.caption, status: req.status, ig_media_id: null, ig_published_at: null, reel_request_id: req.id };
  }
  const [reel] = await sql`select tag, url, poster, caption, status, ig_media_id, ig_published_at from public.reels where tag = ${raw}`;
  return reel || null;
}

function postPreview(post: any) {
  const images = slideUrls(post);
  const caption = captionOf(post.caption, post.hashtags);
  return {
    kind: images.length > 1 ? 'carousel' : 'image',
    post_id: post.id,
    status: post.status,
    caption,
    image_urls: images,
    slide1: images[0] || null,
    slide2: images[1] || null,
    already_published: !!post.ig_media_id,
    ig_media_id: post.ig_media_id || null,
    ig_published_at: post.ig_published_at || null,
    graph: images.length > 1
      ? { media_type: 'CAROUSEL', children: images, caption }
      : { image_url: images[0] || null, caption },
  };
}

function reelPreview(reel: any) {
  const video = httpsUrl(reel.url);
  const caption = captionOf(reel.caption, null);
  return {
    kind: 'reel',
    reel_id: reel.tag || reel.reel_request_id || null,
    reel_tag: reel.tag || null,
    reel_request_id: reel.reel_request_id || null,
    status: reel.status,
    caption,
    video_url: video,
    poster: httpsUrl(reel.poster),
    already_published: !!reel.ig_media_id,
    ig_media_id: reel.ig_media_id || null,
    ig_published_at: reel.ig_published_at || null,
    graph: { media_type: 'REELS', video_url: video, caption, share_to_feed: true },
  };
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'not signed in' }, 401);
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user) return json({ error: 'not signed in' }, 401);
  const [me] = await sql`select role, email from public.profiles where id = ${u.user.id}`;
  if (!me || !['editor', 'admin'].includes(me.role)) return json({ error: 'editors and admins only' }, 403);

  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const action = String(b.action || 'status');
  const confirmLive = b.confirm_live === true;

  try {
    if (action === 'status') {
      const missing = missingSecrets();
      return json({
        ok: true,
        live_enabled: envLive(),
        configured: missing.length === 0,
        handle: HANDLE,
        graph_version: GRAPH_VERSION,
        missing,
        mode: missing.length ? 'dry_run' : 'live_ready',
      });
    }

    if (action === 'refresh_token') {
      // Manual helper. Stay locked unless live publishing is fully configured, and never return token material.
      if (!liveReady()) {
        return json({ ok: true, mode: 'dry_run', ready: false, missing: missingSecrets(), refreshed: false, valid: false, handle: HANDLE, graph_version: GRAPH_VERSION });
      }
      try {
        const ig = envIgUser();
        const meIg = await graph(`/${ig}`, { query: { fields: 'id,username' } });
        let refreshed = false;
        let expires_in: number | null = null;
        try {
          const igRefresh = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(envToken())}`);
          const ij = await igRefresh.json().catch(() => ({}));
          if (igRefresh.ok && ij?.access_token) { refreshed = true; expires_in = Number(ij.expires_in) || null; }
        } catch { /* Page tokens are not Instagram-user tokens; the /{ig-user-id} check above is enough. */ }
        const appId = (Deno.env.get('INSTAGRAM_APP_ID') || '').trim();
        const appSecret = (Deno.env.get('INSTAGRAM_APP_SECRET') || '').trim();
        if (!refreshed && appId && appSecret) {
          try {
            const fb = await fetch(`${GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(envToken())}`);
            const fj = await fb.json().catch(() => ({}));
            if (fb.ok && fj?.access_token) { refreshed = true; expires_in = Number(fj.expires_in) || null; }
          } catch { /* optional exchange */ }
        }
        return json({
          ok: true, refreshed, valid: true, expires_in, username: meIg.username || null,
          handle: HANDLE, graph_version: GRAPH_VERSION,
          note: refreshed
            ? 'Meta issued a refreshed token. Save it as the INSTAGRAM_ACCESS_TOKEN Edge Function secret. This response does not include the token.'
            : 'Token is valid. Rotate INSTAGRAM_ACCESS_TOKEN in Supabase secrets when Meta requires it.',
        });
      } catch (e) {
        return json({ ok: false, refreshed: false, valid: false, error: String((e as Error).message || e).slice(0, 240), handle: HANDLE, graph_version: GRAPH_VERSION }, 502);
      }
    }

    if (action === 'publish_post') {
      const postId = Number(b.post_id);
      if (!Number.isInteger(postId) || postId <= 0) return json({ error: 'bad post_id' }, 400);
      const post = await loadPost(postId);
      if (!post) return json({ error: 'post not found' }, 404);
      const preview = postPreview(post);
      if (!preview.slide1) return json({ error: 'post has no public Slide 1 image URL' }, 400);
      if (!preview.caption) return json({ error: 'caption is empty' }, 400);

      const canLive = confirmLive && liveReady();
      if (!canLive) return json(dryRun(preview, { action, post_id: postId }));

      if (post.ig_media_id) {
        return json({ ok: true, mode: 'live', already_published: true, ig_media_id: post.ig_media_id, ig_published_at: post.ig_published_at, handle: HANDLE });
      }
      if (!['approved', 'published'].includes(String(post.status))) {
        return json({ error: 'approve the post before a live Instagram publish' }, 400);
      }

      const mediaId = preview.image_urls.length > 1
        ? await publishCarousel(preview.image_urls, preview.caption)
        : await publishSingleImage(preview.image_urls[0], preview.caption);
      const publishedAt = new Date().toISOString();
      await sql`update public.posts set ig_media_id = ${mediaId}, ig_published_at = ${publishedAt} where id = ${postId}`;
      await sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
        values (${u.user.id}, ${me.email}, 'instagram.publish_post', 'post', ${String(postId)}, ${sql.json({ ig_media_id: mediaId, handle: HANDLE } as any)})`.catch(() => {});
      return json({ ok: true, mode: 'live', ig_media_id: mediaId, ig_published_at: publishedAt, handle: HANDLE, post_id: postId });
    }

    if (action === 'publish_reel') {
      const reel = await loadReel(b.reel_id ?? b.reel_tag ?? b.tag);
      if (!reel) return json({ error: 'reel not found' }, 404);
      const preview = reelPreview(reel);
      if (!preview.video_url) return json({ error: 'reel has no public video URL' }, 400);
      if (!preview.caption) return json({ error: 'caption is empty' }, 400);

      const canLive = confirmLive && liveReady();
      if (!canLive) return json(dryRun(preview, { action, reel_id: preview.reel_id }));

      if (reel.ig_media_id) {
        return json({ ok: true, mode: 'live', already_published: true, ig_media_id: reel.ig_media_id, ig_published_at: reel.ig_published_at, handle: HANDLE });
      }

      const mediaId = await publishReel(preview.video_url, preview.caption);
      const publishedAt = new Date().toISOString();
      if (reel.tag) await sql`update public.reels set ig_media_id = ${mediaId}, ig_published_at = ${publishedAt} where tag = ${reel.tag}`;
      await sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
        values (${u.user.id}, ${me.email}, 'instagram.publish_reel', 'reel', ${String(reel.tag || reel.reel_request_id || '')}, ${sql.json({ ig_media_id: mediaId, handle: HANDLE } as any)})`.catch(() => {});
      return json({ ok: true, mode: 'live', ig_media_id: mediaId, ig_published_at: publishedAt, handle: HANDLE, reel_id: preview.reel_id });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('instagram-publish', String((e as Error).message || e).slice(0, 240));
    return json({ error: 'publish_failed', message: String((e as Error).message || e).slice(0, 240) }, 502);
  }
});
