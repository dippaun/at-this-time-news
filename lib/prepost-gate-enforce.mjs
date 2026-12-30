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

async function articleOgImage(link) {
  if (!link || !/^https?:\/\//i.test(link)) return '';
  try {
    const res = await fetch(link, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) return '';
    const html = (await res.text()).slice(0, 600000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    const u = m?.[1] || '';
    return /^https?:\/\//i.test(u) ? u : '';
  } catch {
    return '';
  }
}

/** Try a clean real article photo, then a subject-matched AI photo. Returns { url, kind } or null. Never generates for the no-content queue. */
async function findReplacementPhoto(p, tried) {
  const candidates = [];
  const storyImg = String(p.story_image_url || '');
  if (storyImg && !/\/post-media\/ai\//.test(storyImg)) candidates.push(storyImg);
  const og = await articleOgImage(p.story_link);
  if (og) candidates.push(og);
  for (const url of candidates) {
    if (tried.has(url)) continue;
    tried.add(url);
    const pre = inspectPhotoCandidate({ url });
    if (!pre.usable) continue;
    const got = await defaultFetchPhoto(url).catch(() => null);
    if (!got?.bytes) continue;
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
  let slide1Bytes = opts.slide1Bytes || null;
  let slide2Bytes = opts.slide2Bytes || null;
  let verdict;
  for (let attempt = 0; attempt < 3; attempt++) {
    verdict = await evaluatePrePostGate(current, { captionOverride, slide1Bytes, slide2Bytes, fetchFn: opts.fetchFn, apiKey: opts.apiKey });
    if (verdict.verdict !== 'photo_fail' || !live || attempt === 2) break;
    const rep = await findReplacementPhoto(current, tried);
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
  verdict.path = opts.path || null;
  await storeVerdict(post.id, verdict, store);
  const outPost = { ...post, frame_url: current.frame_url, slides: current.slides };
  return { allow: verdict.allow === true, verdict, post: outPost };
}
