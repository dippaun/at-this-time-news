import { decodeNewsText } from './html-entities.mjs';
import crypto from 'node:crypto';

// The static export serves this "being prepared" image (scripts/frame-pending.jpg) when a frame is deferred.
const PENDING_FRAME_SHA256 = 'e0dba3ab994587d40ee00b8e6c7303032a9e5ce3266fa0ade1527fec372ebfda';
// Official Meta Instagram Graph API v21.0 Carousel Auto-Publisher for AT THIS TIME Kalavad.
// Strictly defaults to DRY-RUN mode unless IG_AUTOPUBLISH_ENABLED === 'true' AND IG_USER_ID + IG_ACCESS_TOKEN are set.
// Never logs secrets or tokens. Prevents double-posting via ig_media_id / ig_published_at checks.

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

export function isAutoPublishEnabled(env = process.env) {
  return (
    String(env.IG_AUTOPUBLISH_ENABLED || '').toLowerCase() === 'true' &&
    Boolean(String(env.IG_USER_ID || '').trim()) &&
    Boolean(String(env.IG_ACCESS_TOKEN || '').trim())
  );
}

/** Validate and build the 2-slide Instagram Carousel payload from a Supabase post row. */
export function buildCarouselPayload(post) {
  if (!post || typeof post !== 'object') {
    return { ok: false, reason: 'missing_post' };
  }
  if (post.ig_media_id || post.ig_published_at) {
    return { ok: false, reason: 'already_published', igMediaId: post.ig_media_id || null };
  }
  const slide1 = String(post.frame_url || '').trim();
  const slides = Array.isArray(post.slides) ? post.slides : [];
  const slide2 = String(slides[0] || '').trim();
  const caption = decodeNewsText(post.caption || post.headline || '');

  if (!/^https:\/\//i.test(slide1)) {
    return { ok: false, reason: 'missing_public_slide1_url' };
  }
  if (!/^https:\/\//i.test(slide2)) {
    return { ok: false, reason: 'missing_public_slide2_url' };
  }
  if (slide1 === slide2) {
    return { ok: false, reason: 'duplicate_slide2_url' };
  }
  if (!caption) {
    return { ok: false, reason: 'missing_caption' };
  }
  return {
    ok: true,
    payload: {
      media_type: 'CAROUSEL',
      caption: caption.slice(0, 2200),
      children: [
        { image_url: slide1, is_carousel_item: true, slide: 1 },
        { image_url: slide2, is_carousel_item: true, slide: 2 },
      ],
    },
  };
}

async function graphRequest(fetchFn, url, { method = 'GET', params = null, retries = 2, retryDelayMs = 1500 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const init = { method, headers: { accept: 'application/json' }, signal: AbortSignal.timeout(25000) };
      let target = url;
      if (params && method === 'POST') {
        init.headers['content-type'] = 'application/x-www-form-urlencoded';
        init.body = new URLSearchParams(params).toString();
      } else if (params && method === 'GET') {
        const qs = new URLSearchParams(params).toString();
        target = `${url}${url.includes('?') ? '&' : '?'}${qs}`;
      }
      const res = await fetchFn(target, init);
      const data = await res.json().catch(() => ({}));
      if (res.ok && !data.error) return data;
      const code = data?.error?.code || res.status;
      const msg = data?.error?.message || `HTTP ${res.status}`;
      const retryable = res.status >= 500 || res.status === 429 || code === 2 || code === 4 || code === 17;
      lastErr = new Error(`Meta Graph API error (${code}): ${msg}`);
      if (!retryable || attempt === retries) throw lastErr;
    } catch (e) {
      lastErr = e;
      if (attempt === retries) throw lastErr;
    }
    await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
  }
  throw lastErr;
}

/**
 * Publish a single 2-slide carousel post to Instagram via the official Graph API.
 * Strictly DRY-RUN unless live publishing is explicitly enabled.
 */
export async function publishCarouselPost(post, opts = {}) {
  const env = opts.env || process.env;
  const live = opts.live !== undefined ? Boolean(opts.live) : isAutoPublishEnabled(env);
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  // Use the live promotion band from Supabase (per-post pick > off > default) instead of the hardcoded Atur band.
  // Dry run renders only; a live publish uploads the new slides and saves them to frame_url/slides first.
  // If the band cannot be resolved or fetched, fail this post instead of publishing the stale band.
  let bandRender = null;
  if (post?.id && opts.rerenderBand !== false) {
    try {
      const { rerenderPostWithLiveBand } = await import('./ig-post-band.mjs');
      const rr = await rerenderPostWithLiveBand(post.id, { upload: live });
      bandRender = { band_url: rr.band_url, band_off: rr.band_off, uploaded: rr.uploaded, bytes1: rr.bytes1, bytes2: rr.bytes2, jpg1: rr.jpg1 || null, jpg2: rr.jpg2 || null, slide2_points: rr.slide2_points || null, slide2_footer: rr.slide2_footer || null, slide2_mode: rr.slide2_mode || null, slide2_layout: rr.slide2_layout || null };
      if (rr?.uploaded) {
        post = { ...post, frame_url: rr.frame_url, slides: rr.slides };
      } else if (live) {
        throw new Error('Both slides were not uploaded');
      }
    } catch (e) {
      return { ok: false, skipped: true, dryRun: !live, postId: post.id ?? null, reason: 'band_render_failed', error: `Not published to Instagram: both slides could not be rendered. ${String(e?.message || e).slice(0, 220)}` };
    }
  }

  // Pre-post AI check on the FINAL slides (after the live band re-render), immediately before publishing.
  // Fail closed: reject / photo failure / check error => not published. Dry runs run the same check and report it.
  let gate = null;
  if (opts.prePostGate !== false) {
    try {
      const { enforcePrePostGate } = await import('./prepost-gate-enforce.mjs');
      gate = await enforcePrePostGate(post, {
        live, slide1Bytes: bandRender?.jpg1 || null, slide2Bytes: bandRender?.jpg2 || null, slide2Render: bandRender ? { points: bandRender.slide2_points, footer: bandRender.slide2_footer, mode: bandRender.slide2_mode, layout: bandRender.slide2_layout } : null, path: opts.gatePath || null,
      });
    } catch (e) {
      gate = { allow: false, verdict: { verdict: 'retry', allow: false, retry: true, reasons: ['gate_error'], plain_reason: 'The AI check failed to run. Not published; it will be checked again later.', error: String(e?.message || e).slice(0, 160) } };
    }
    if (!gate.allow) {
      const v = gate.verdict || {};
      return {
        ok: false, skipped: true, dryRun: !live, postId: post?.id ?? null,
        reason: 'ai_check_' + (v.verdict || 'retry'), retry: v.verdict === 'retry' || v.verdict === 'photo_fail',
        ai_check: v,
        error: 'Not published to Instagram: ' + (v.plain_reason || 'AI check did not pass.'),
      };
    }
    if (gate.post) post = { ...post, frame_url: gate.post.frame_url || post.frame_url, slides: gate.post.slides || post.slides };
  }

  const built = buildCarouselPayload(post);
  if (!built.ok) {
    return { ok: false, skipped: true, dryRun: !live, postId: post?.id ?? null, reason: built.reason, error: `Not published to Instagram: both slides are required (${built.reason}).` };
  }

  if (!live) {
    return {
      ok: true,
      skipped: false,
      dryRun: true,
      postId: post.id ?? null,
      reason: 'dry_run_mode',
      ai_check: gate ? gate.verdict : null,
      band: bandRender,
      payload: built.payload,
    };
  }

  const igUserId = String(opts.igUserId || env.IG_USER_ID || '').trim();
  const accessToken = String(opts.accessToken || env.IG_ACCESS_TOKEN || '').trim();
  if (!igUserId || !accessToken) {
    return { ok: false, skipped: true, dryRun: true, postId: post.id ?? null, reason: 'missing_ig_credentials' };
  }

  // Verify both final images before creating any Instagram container.
  for (const child of built.payload.children) {
    let problem = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetchFn(child.image_url, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(20000) });
        if (!res.ok) {
          problem = `HTTP ${res.status}`;
        } else {
          const buf = Buffer.from(await res.arrayBuffer());
          const jpeg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
          const png = buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
          if (!jpeg && !png) problem = 'not a JPEG or PNG image';
          else if (crypto.createHash('sha256').update(buf).digest('hex') === PENDING_FRAME_SHA256) problem = 'slide is still being prepared';
          else problem = '';
        }
      } catch (e) {
        problem = String(e?.message || e).slice(0, 160);
      }
      if (!problem) break;
      if (attempt < 2) await sleep(1000 * (attempt + 1));
    }
    if (problem) {
      return { ok: false, skipped: true, dryRun: false, postId: post.id ?? null, reason: `slide${child.slide}_unavailable`, error: `Not published to Instagram: Slide ${child.slide} is unavailable (${problem}). Both slides are required.` };
    }
  }

  // If a previous run published this carousel and was cancelled before ig_media_id was saved,
  // the same caption is already on Instagram. Record that media instead of publishing again.
  try {
    const recent = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
      method: 'GET',
      params: { fields: 'id,caption,timestamp', limit: '25', access_token: accessToken },
      retries: 1,
    });
    const want = decodeNewsText(built.payload.caption).replace(/\s+/g, ' ').trim();
    const hit = (recent?.data || []).find((m) => decodeNewsText(m?.caption || '').replace(/\s+/g, ' ').trim() === want && want);
    if (hit?.id) {
      const publishedAt = hit.timestamp ? new Date(hit.timestamp).toISOString() : new Date().toISOString();
      if (typeof opts.onPublished === 'function') {
        await opts.onPublished({ postId: post.id, ig_media_id: String(hit.id), ig_published_at: publishedAt });
      }
      return { ok: true, skipped: true, dryRun: false, postId: post.id ?? null, reason: 'already_on_instagram', ig_media_id: String(hit.id), ig_published_at: publishedAt };
    }
  } catch (e) {
    return { ok: false, skipped: true, dryRun: false, postId: post.id ?? null, reason: 'duplicate_check_failed', retry: true, error: 'Not published to Instagram: could not confirm this story is not already on Instagram. ' + String(e?.message || e).slice(0, 160) };
  }

  // Step 1 & 2: Create child image containers for Slide 1 and Slide 2
  const childIds = [];
  for (const child of built.payload.children) {
    const cRes = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
      method: 'POST',
      params: {
        image_url: child.image_url,
        is_carousel_item: 'true',
        access_token: accessToken,
      },
    });
    if (!cRes?.id) throw new Error(`Failed to create carousel child container for slide ${child.slide}`);
    childIds.push(String(cRes.id));
  }

  // Step 3: Create parent CAROUSEL container
  const parentRes = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
    method: 'POST',
    params: {
      media_type: 'CAROUSEL',
      children: childIds.join(','),
      caption: decodeNewsText(built.payload.caption).slice(0, 2200),
      access_token: accessToken,
    },
  });
  const creationId = String(parentRes?.id || '');
  if (!creationId) throw new Error('Failed to create parent CAROUSEL container');

  // Step 4: Poll container status until FINISHED
  const maxPolls = opts.maxPolls ?? 6;
  const pollMs = opts.pollDelayMs ?? 3000;
  let carouselReady = false;
  for (let p = 0; p < maxPolls; p++) {
    const st = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(creationId)}`, {
      method: 'GET',
      params: { fields: 'status_code', access_token: accessToken },
    });
    const code = String(st?.status_code || '').toUpperCase();
    if (code === 'FINISHED' || code === 'PUBLISHED') { carouselReady = true; break; }
    if (code === 'ERROR' || code === 'EXPIRED') {
      throw new Error(`Carousel container failed with status_code=${code}`);
    }
    if (p < maxPolls - 1) await sleep(pollMs);
  }
  if (!carouselReady) throw new Error('Not published to Instagram: the two-slide carousel was not ready. Try again.');

  // Step 5: Publish carousel container
  const pubRes = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(igUserId)}/media_publish`, {
    method: 'POST',
    params: { creation_id: creationId, access_token: accessToken },
  });
  const mediaId = String(pubRes?.id || '');
  if (!mediaId) throw new Error('media_publish returned no id');

  const publishedAt = new Date().toISOString();
  if (typeof opts.onPublished === 'function') {
    await opts.onPublished({ postId: post.id, ig_media_id: mediaId, ig_published_at: publishedAt });
  }

  return {
    ok: true,
    skipped: false,
    dryRun: false,
    postId: post.id ?? null,
    ig_media_id: mediaId,
    ig_published_at: publishedAt,
  };
}

/**
 * Publish a batch of ready posts with rate-limit spacing and max-per-run cap.
 */
export async function publishBatch(posts = [], opts = {}) {
  const env = opts.env || process.env;
  const maxPerRun = Math.max(1, Number(opts.maxPerRun ?? env.IG_MAX_POSTS_PER_RUN ?? 3));
  const delayMs = Math.max(0, Number(opts.delayMs ?? env.IG_POST_DELAY_MS ?? 15000));
  const live = opts.live !== undefined ? Boolean(opts.live) : isAutoPublishEnabled(env);
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  const results = [];
  let publishedCount = 0;

  for (const post of posts) {
    if (publishedCount >= maxPerRun) {
      results.push({ ok: false, skipped: true, dryRun: !live, postId: post?.id ?? null, reason: 'max_per_run_reached' });
      continue;
    }
    const r = await publishCarouselPost(post, { ...opts, live, env, sleep });
    results.push(r);
    if (r.ok && !r.skipped) {
      publishedCount++;
      if (live && delayMs > 0 && publishedCount < maxPerRun) {
        await sleep(delayMs);
      }
    }
  }

  return {
    live,
    dryRun: !live,
    maxPerRun,
    attempted: results.length,
    published: results.filter((r) => r.ok && !r.skipped && !r.dryRun).length,
    dryRunPlanned: results.filter((r) => r.ok && !r.skipped && r.dryRun).length,
    skipped: results.filter((r) => r.skipped).length,
    failed: results.filter((r) => !r.ok && !r.skipped).length,
    results,
  };
}

/**
 * Optional helper to exchange/refresh a long-lived Meta Graph API user access token (60-day validity).
 * Never logs the token value.
 */
export async function refreshLongLivedToken({ accessToken, appId, appSecret, fetchFn = globalThis.fetch }) {
  if (!accessToken || !appId || !appSecret) {
    throw new Error('Missing accessToken, appId, or appSecret for token refresh');
  }
  const data = await graphRequest(fetchFn, `${GRAPH_BASE}/oauth/access_token`, {
    method: 'GET',
    params: {
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: accessToken,
    },
  });
  return {
    access_token: String(data.access_token || ''),
    token_type: String(data.token_type || 'bearer'),
    expires_in: Number(data.expires_in || 0),
  };
}

/**
 * Publish one Instagram Reel (media_type=REELS) from a public MP4 URL.
 * Strictly DRY-RUN unless live publishing is explicitly enabled.
 * Never logs the access token.
 */
export async function publishReelVideo({ videoUrl, caption, coverUrl = '' }, opts = {}) {
  const env = opts.env || process.env;
  const live = opts.live !== undefined ? Boolean(opts.live) : isAutoPublishEnabled(env);
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  const video = String(videoUrl || '').trim();
  const cap = decodeNewsText(caption || '');
  if (!/^https:\/\//i.test(video) || !/\.mp4(\?|$)/i.test(video)) {
    return { ok: false, skipped: true, dryRun: !live, reason: 'missing_public_mp4_url' };
  }
  if (!cap) return { ok: false, skipped: true, dryRun: !live, reason: 'missing_caption' };
  if (/summarized by ai|check important info/i.test(cap)) {
    return { ok: false, skipped: true, dryRun: !live, reason: 'caption_boilerplate' };
  }

  const payload = {
    media_type: 'REELS',
    video_url: video,
    caption: cap.slice(0, 2200),
    share_to_feed: 'true',
  };
  if (/^https:\/\//i.test(String(coverUrl || ''))) payload.cover_url = String(coverUrl).trim();

  if (!live) {
    return { ok: true, skipped: false, dryRun: true, reason: 'dry_run_mode', payload };
  }

  const igUserId = String(opts.igUserId || env.IG_USER_ID || '').trim();
  const accessToken = String(opts.accessToken || env.IG_ACCESS_TOKEN || '').trim();
  if (!igUserId || !accessToken) {
    return { ok: false, skipped: true, dryRun: true, reason: 'missing_ig_credentials' };
  }

  const created = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
    method: 'POST',
    params: { ...payload, access_token: accessToken },
  });
  const creationId = String(created?.id || '');
  if (!creationId) throw new Error('Failed to create REELS container');

  const maxPolls = opts.maxPolls ?? 40;
  const pollMs = opts.pollDelayMs ?? 5000;
  let status = '';
  for (let p = 0; p < maxPolls; p++) {
    const st = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(creationId)}`, {
      method: 'GET',
      params: { fields: 'status_code', access_token: accessToken },
    });
    status = String(st?.status_code || '').toUpperCase();
    if (status === 'FINISHED' || status === 'PUBLISHED') break;
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new Error(`Reel container failed with status_code=${status}`);
    }
    if (p < maxPolls - 1) await sleep(pollMs);
  }
  if (status !== 'FINISHED' && status !== 'PUBLISHED') {
    throw new Error(`Reel container not ready (status_code=${status || 'unknown'})`);
  }

  const pubRes = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(igUserId)}/media_publish`, {
    method: 'POST',
    params: { creation_id: creationId, access_token: accessToken },
  });
  const mediaId = String(pubRes?.id || '');
  if (!mediaId) throw new Error('media_publish returned no id');

  let permalink = null;
  try {
    const meta = await graphRequest(fetchFn, `${GRAPH_BASE}/${encodeURIComponent(mediaId)}`, {
      method: 'GET',
      params: { fields: 'permalink,media_type,timestamp', access_token: accessToken },
    });
    permalink = meta?.permalink || null;
  } catch {
    permalink = null;
  }

  return {
    ok: true,
    skipped: false,
    dryRun: false,
    ig_media_id: mediaId,
    ig_published_at: new Date().toISOString(),
    permalink,
    creation_id: creationId,
  };
}
