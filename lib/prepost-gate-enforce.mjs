import crypto from 'node:crypto';
// Publish-time enforcement of the pre-post AI gate (see lib/prepost-ai-gate.mjs).
// Called by publishCarouselPost on the final slides, immediately before any Instagram container is created.
import { evaluatePrePostGate, photoUrlOf } from './prepost-ai-gate.mjs';
import { checkSourcePhotoBranding } from './photo-branding.mjs';
import { generateSubjectPhoto } from './ai-photo-subject.mjs';
import { inspectPhotoCandidate, defaultFetchPhoto } from './real-photo.mjs';

async function bridge() {
  return import('../scripts/atur-bridge-client.mjs');
}

export function isNoContentPost(p) {
  const q = String(p?.queue || p?.validation?.queue || p?.flags?.queue || '').toLowerCase();
  return /no[_ -]?content/.test(q) || /ન્યૂઝ કન્ટેન્ટ નથી/.test(String(p?.queue_label || p?.admin_queue || ''));
}

async function loadFullPost(postId) {
  const { callAturBridge } = await bridge();
  const got = await callAturBridge({ op: 'get_post', post_id: Number(postId) });
  return got?.post || null;
}

async function storeVerdict(postId, verdict, enabled) {
  if (!enabled || !postId) return false;
  try {
    const { callAturBridge } = await bridge();
    await callAturBridge({ op: 'save_ai_gate', post_id: Number(postId), verdict });
    return true;
  } catch (e) {
    verdict.store_error = String(e?.message || e).slice(0, 160);
    return false;
  }
}

/** Collect the article's lead image and images inside the article body only (not related-news thumbnails). */
async function articleImages(link) {
  if (!link || !/^https?:\/\//i.test(link)) return [];
  try {
    const res = await fetch(link, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) return [];
    const html = (await res.text()).slice(0, 600000);
    return extractReplacementImages(html, link);
  } catch {
    return [];
  }
}

export function extractReplacementImages(html, link = '') {
  const out = [];
  const add = (raw, alt = '') => {
    const u0 = String(raw || '').replace(/&amp;/g, '&').trim();
    if (!u0) return;
    try {
      const u = new URL(u0, link || undefined).href;
      if (/^https?:\/\//i.test(u) && !out.some((x) => x.url === u)) out.push({ url: u, alt });
    } catch {}
  };
  const attr = (tag, name) => {
    const m = tag.match(new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27)', 'i'));
    return m ? (m[1] ?? m[2] ?? '') : '';
  };
  for (const m of String(html || '').matchAll(/<meta\b[^>]*>/gi)) {
    const k = (attr(m[0], 'property') || attr(m[0], 'name')).toLowerCase();
    if (k === 'og:image' || k === 'og:image:secure_url' || k === 'twitter:image') add(attr(m[0], 'content'));
  }
  const page = String(html || '');
  const start = page.search(/<(?:div|section)[^>]+class=["'][^"']*(?:entry-content|article-content|article__content|article-body|story-content|post-content|content-inner|story__content)[^"']*["'][^>]*>/i);
  let block = '';
  if (start >= 0) {
    block = page.slice(start, start + 100000);
    const stop = block.search(/<(?:div|section|aside)[^>]+class=["'][^"']*(?:related|read-also|also-read|recommended|comments-area|sidebar)[^"']*["'][^>]*>/i);
    if (stop > 0) block = block.slice(0, stop);
  }
  for (const m of block.matchAll(/<img\b[^>]*>/gi)) {
    if (out.length >= 6) break;
    const src = attr(m[0], 'data-src') || attr(m[0], 'src');
    add(src, attr(m[0], 'alt'));
  }
  return out;
}

const shaBytes = (b) => crypto.createHash('sha256').update(Buffer.from(b)).digest('hex');

/** Try clean real article photos, then a subject-matched AI photo. Never generates for the no-content queue. */
async function findReplacementPhoto(p, tried, seenHashes = new Set()) {
  const candidates = [];
  const storyImg = String(p.story_image_url || '');
  if (storyImg && !/\/post-media\/ai\/|\/gate-ai-/.test(storyImg)) candidates.push({ url: storyImg, alt: '' });
  candidates.push(...await articleImages(p.story_link));
  for (const { url, alt } of candidates) {
    if (tried.has(url)) continue;
    tried.add(url);
    const pre = inspectPhotoCandidate({ url, alt });
    if (!pre.usable) continue;
    const got = await defaultFetchPhoto(url).catch(() => null);
    if (!got?.bytes) continue;
    const hash = shaBytes(got.bytes);
    if (seenHashes.has(hash)) continue;
    seenHashes.add(hash);
    const brand = await checkSourcePhotoBranding({ url, bytes: got.bytes }).catch(() => ({ reject: true }));
    if (brand.reject) continue;
    const { uploadPhotoBytes } = await bridge();
    const up = await uploadPhotoBytes(got.bytes, 'gate-' + p.id + '-' + Date.now());
    if (up) return { url: up, kind: 'real_article_photo', source: url };
  }
  if (isNoContentPost(p)) return null;
  const gen = await generateSubjectPhoto({ headline: p.headline, body: p.story_body || p.summary || '' }).catch(() => null);
  if (gen?.mode === 'ai-fallback' && gen.bytes) {
    const { uploadPhotoBytes } = await bridge();
    const up = await uploadPhotoBytes(gen.bytes, 'gate-ai-' + p.id + '-' + Date.now());
    if (up) return { url: up, kind: 'subject_ai_photo' };
  }
  return null;
}

/**
 * Returns { allow, verdict, post } where post may have new frame_url/slides after a photo repair.
 * opts.live: live publish (photo repair allowed and slides uploaded). Dry runs never modify the post.
 * opts.slide1Bytes/slide2Bytes: final rendered slides when available.
 */
export async function enforcePrePostGate(post, opts = {}) {
  const live = !!opts.live;
  const store = opts.store !== false && !!post?.id && Number(post.id) !== 7;
  if (Number(post?.id) === 7) return { allow: true, verdict: { verdict: 'skipped', allow: true, reasons: ['protected_promo'] }, post };
  if (!post?.id) {
    return { allow: false, verdict: { verdict: 'retry', allow: false, retry: true, reasons: ['post_id_missing'], plain_reason: 'The AI check could not identify the post. Not published.' }, post };
  }
  let full;
  try {
    full = await loadFullPost(post.id);
  } catch (e) {
    full = null;
  }
  if (!full) {
    const v = { verdict: 'retry', allow: false, retry: true, reasons: ['post_load_failed'], plain_reason: 'The AI check could not load the post from Supabase. Not published; it will be checked again later.', checked_at: new Date().toISOString() };
    return { allow: false, verdict: v, post };
  }
  let current = { ...full, frame_url: post.frame_url || full.frame_url, slides: post.slides || full.slides };
  const captionOverride = post.caption && post.caption !== full.caption ? post.caption : '';
  const repairs = [];
  const tried = new Set([photoUrlOf(full)].filter(Boolean));
  const seenHashes = new Set();
  let hashesLoaded = false;
  let slide1Bytes = opts.slide1Bytes || null;
  let slide2Bytes = opts.slide2Bytes || null;
  let verdict;
  for (let attempt = 0; attempt < 3; attempt++) {
    verdict = await evaluatePrePostGate(current, { captionOverride, slide1Bytes, slide2Bytes, fetchFn: opts.fetchFn, apiKey: opts.apiKey });
    if (verdict.verdict !== 'photo_fail' || !live || attempt === 2) break;
    if (!hashesLoaded) {
      hashesLoaded = true;
      const rejected = photoUrlOf(current);
      if (rejected) {
        const got = await defaultFetchPhoto(rejected).catch(() => null);
        if (got?.bytes) seenHashes.add(shaBytes(got.bytes));
      }
    }
    const rep = await findReplacementPhoto(current, tried, seenHashes);
    if (!rep) { repairs.push({ attempt, result: 'no_replacement_photo' }); break; }
    try {
      const { callAturBridge } = await bridge();
      await callAturBridge({ op: 'set_gate_photo', post_id: Number(post.id), photo_url: rep.url });
      const { rerenderPostWithLiveBand } = await import('./ig-post-band.mjs');
      const rr = await rerenderPostWithLiveBand(post.id, { upload: true });
      repairs.push({ attempt, kind: rep.kind, photo_url: rep.url, rerendered: !!rr.uploaded });
      const reloaded = await loadFullPost(post.id);
      current = { ...reloaded, frame_url: rr.frame_url || reloaded.frame_url, slides: rr.slides || reloaded.slides };
      slide1Bytes = null;
      slide2Bytes = null;
    } catch (e) {
      repairs.push({ attempt, kind: rep.kind, error: String(e?.message || e).slice(0, 160) });
      break;
    }
  }
  if (repairs.length) verdict.photo_repairs = repairs;
  if (verdict.verdict === 'photo_fail') {
    verdict.plain_reason = verdict.plain_reason + (live ? ' No clean replacement photo passed the check, so the post was not published.' : ' The post was not published.');
  }
  // Final Slide 2 inspection (Dec 30, 2026): the copy printed on the final Slide 2 must be a short summary of the main
  // story, fit the card without clipping, carry the verified source line, and not mix in a second story or raw article text.
  // If it fails, re-render once (live only); if it still fails or cannot be checked, block. Fail closed.
  try {
    const s2 = await inspectFinalSlide2(post.id, current, opts.slide2Render || null, { live, repaired: repairs.some((r) => r.rerendered) });
    verdict.slide2_check = s2.check;
    if (s2.post) { current = { ...current, frame_url: s2.post.frame_url || current.frame_url, slides: s2.post.slides || current.slides }; }
    if (!s2.ok && verdict.allow) {
      verdict = { ...verdict, verdict: 'reject', allow: false, reasons: [...(verdict.reasons || []), ...s2.check.reasons.map((r) => 'slide2:' + r)],
        plain_reason: 'Slide 2 is not a clean summary of this story (' + s2.check.reasons.join(', ') + '). Not published to Instagram.' };
    } else if (!s2.ok) {
      verdict.reasons = [...(verdict.reasons || []), ...s2.check.reasons.map((r) => 'slide2:' + r)];
    }
  } catch (e) {
    verdict = { ...verdict, verdict: verdict.allow ? 'retry' : verdict.verdict, allow: false, retry: true, reasons: [...(verdict.reasons || []), 'slide2_check_error'],
      plain_reason: (verdict.allow ? 'The Slide 2 check could not finish. Not published; it will be checked again later.' : verdict.plain_reason), slide2_check_error: String(e?.message || e).slice(0, 160) };
  }
  verdict.path = opts.path || null;
  await storeVerdict(post.id, verdict, store);
  const outPost = { ...post, frame_url: current.frame_url, slides: current.slides };
  return { allow: verdict.allow === true, verdict, post: outPost };
}

async function inspectFinalSlide2(postId, current, rendered, { live, repaired }) {
  const { buildFinalSlide2, checkSlide2Copy, slide2LayoutFit } = await import('./slide2-final.mjs');
  const body = String(current.story_body || current.summary || '');
  const place = String(current.location || current.story_place || '');
  const evaluate = (points, footer, layout) => {
    const c = checkSlide2Copy({ headline: current.headline, points, footer, body, place, custom: false, layout });
    return c;
  };
  let check;
  if (rendered && Array.isArray(rendered.points) && rendered.points.length && !repaired) {
    check = evaluate(rendered.points, rendered.footer, rendered.layout || slide2LayoutFit({ headline: current.headline, points: rendered.points }));
    check.mode = rendered.mode || null;
    return { ok: check.ok, check };
  }
  // No record of what was printed (re-render skipped, or slides re-rendered after a photo repair): rebuild the final
  // Slide 2 copy. Live: re-render and upload it so the published image is the checked one. Dry run: check only.
  const built = await buildFinalSlide2(current);
  if (!built.ok) return { ok: false, check: { ok: false, reasons: built.reasons?.length ? built.reasons : [built.mode], mode: built.mode } };
  const layout = slide2LayoutFit({ headline: current.headline, points: built.slide2.points });
  check = evaluate(built.slide2.points, built.slide2.footer, layout);
  check.mode = built.mode;
  if (!check.ok) return { ok: false, check };
  if (!live) { check.note = 'dry_run_checked_rebuilt_copy'; return { ok: true, check }; }
  const { rerenderPostWithLiveBand } = await import('./ig-post-band.mjs');
  const rr = await rerenderPostWithLiveBand(postId, { upload: true });
  const after = evaluate(rr.slide2_points, rr.slide2_footer, rr.slide2_layout);
  after.mode = rr.slide2_mode;
  after.rerendered = !!rr.uploaded;
  if (!rr.uploaded) return { ok: false, check: { ...after, ok: false, reasons: [...after.reasons, 'slide2_rerender_not_uploaded'] } };
  return { ok: after.ok, check: after, post: { frame_url: rr.frame_url, slides: rr.slides } };
}
