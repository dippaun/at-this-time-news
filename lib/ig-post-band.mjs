import { decodeNewsRecord, decodeNewsText } from './html-entities.mjs';
// Re-render a Kalavad post's Slide 1 + Slide 2 with the LIVE promotion band from Supabase right before it goes to Instagram.
// Band rule (same as Admin previews via public.post_bands): per-post promotion 'off' => no band; otherwise the active
// ad placement creative for the post; otherwise private.default_promotion(). Read through the worker-only atur-bridge op
// 'post_band' (private.worker_post_band), so post_bands stays closed to the public.
// If the band cannot be resolved or its image cannot be fetched, this throws: the caller must NOT publish with the old
// hardcoded public/brand/atur-band-post.png.
import { renderPosterTemplate, renderPosterDetail } from './poster-template.mjs';
import { atmDate } from './atm-layout.mjs';
import { layoutFromPost } from './poster-layout.mjs';
import { callAturBridge, pngToJpgBuffer } from '../scripts/atur-bridge-client.mjs';
import { resolveSlide2 } from './slide2.mjs';
import { verifyNewsSource, evaluateNewsCandidate } from './news-engine.mjs';
import { fetchArticleHtml, extractArticleParagraphs } from './kalavad-sources.mjs';
import { extractMainArticle } from './slide2-summary.mjs';
import { sanitizePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';
import { socialPlatformOf } from './social-news-pages.mjs';
import { buildFinalSlide2, checkSlide2Copy, slide2LayoutFit } from './slide2-final.mjs';

async function fetchBytes(url, what) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${what} HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error(`${what} is empty: ${url}`);
  return buf;
}

/** Resolve the live band for a post. Returns { band: Buffer|null, bandUrl: string|null, off: boolean }. */
export async function resolveLiveBand(postId) {
  const r = await callAturBridge({ op: 'post_band', post_id: Number(postId) });
  if (!r || r.ok === false) throw new Error(`post_band failed for #${postId}`);
  const bandUrl = r.band ? String(r.band) : null;
  if (!bandUrl) {
    // No band only when the promotion is explicitly off, or when there is no default promotion at all.
    if (r.off || !r.default) return { band: null, bandUrl: null, off: !!r.off };
    throw new Error(`live promotion band missing for #${postId}`);
  }
  if (!/^https:\/\//i.test(bandUrl)) throw new Error(`live promotion band is not an https URL for #${postId}: ${bandUrl}`);
  const band = await fetchBytes(bandUrl, 'promotion band');
  return { band, bandUrl, off: false };
}

const overridePhoto = (p) => {
  const mo = p?.media_override;
  if (!mo || !mo.url) return null;
  return mo.kind === 'video' ? mo.poster || null : mo.url;
};

async function publishTalukaRecheck(p, postId) {
  let body = p.story_body || p.summary || '';
  const link = p.story_link || '';
  if (/^https?:/i.test(link) && !socialPlatformOf(link)) {
    try {
      const res = await fetchArticleHtml(link, { timeoutMs: 15000 });
      const html = typeof res === 'string' ? res : (res?.html || '');
      if (html) {
        const fresh = extractMainArticle(extractArticleParagraphs(html, (t) => sanitizePosterText(stripNewsBoilerplate(t))).join('\n'));
        if (fresh && fresh.length >= 200) body = fresh;
      }
    } catch { /* use stored body */ }
  }
  body = sanitizePosterText(stripNewsBoilerplate(body), { collapse: false });
  const decision = evaluateNewsCandidate({
    title: p.headline || p.story_title || '',
    summary: sanitizePosterText(stripNewsBoilerplate(p.summary || '')),
    body,
    publisher: p.story_publisher,
    link,
    publishedAt: p.story_published_at,
  });
  if (decision.isNews === true) return { ok: true, body };
  const reason = String(decision.hardFailReason || 'below_score');
  // Only location / source / content failures block here; the 24h window and score are enforced by the
  // ready-post selection and the AI pre-post check.
  if (/outside_kalavad|other_taluka|kalavad|verified_source|article_body|not_news|promo/i.test(reason)) return { ok: false, reason, body };
  return { ok: true, body };
}

/**
 * Re-render Slide 1 and Slide 2 for postId with the live band.
 * opts.upload=false (dry run): render only, return byte sizes, do not upload or write the DB.
 * opts.upload=true: upload new JPGs and save them to posts.frame_url / posts.slides.
 */
export async function rerenderPostWithLiveBand(postId, opts = {}) {
  const upload = !!opts.upload;
  const got = await callAturBridge({ op: 'get_post', post_id: Number(postId) });
  let p = decodeNewsRecord(got?.post);
  if (!p) throw new Error(`post #${postId} not found`);
  // Both automatic and manual Instagram uploads come through here. Never render an empty or uncredited Slide 2.
  const custom = p.summarizer === 'custom' || p.story_via === 'admin-custom';
  const verified = verifyNewsSource(p.story_publisher, p.story_link);
  let source = verified.ok ? verified.sourceName : '';
  if (!source && custom) source = p.story_publisher || 'AT THIS TIME Kalavad';
  if (!source) throw new Error(`Slide 2 for post #${postId} has no verified news source (${verified.reason}); nothing was published to Instagram`);
  // Slide 2 = short summary of the main story + verified source line (never the raw article). See lib/slide2-final.mjs.
  const finalS2 = await buildFinalSlide2(p, opts.slide2 || {});
  if (!finalS2.ok) throw new Error(`Slide 2 for post #${postId} could not be built as a clean summary (${finalS2.mode}: ${(finalS2.reasons || []).join(', ')}); nothing was published to Instagram`);
  const detail = { headline: p.headline, summary: p.summary, body: p.story_body || (Array.isArray(p.caption_parts?.body) ? p.caption_parts.body : null), keywords: p.keywords, tag: p.keyword, slide2: finalS2.slide2, caption_parts: p.caption_parts, source: source };
  const copy = resolveSlide2(detail);
  if (!copy.points.some((x) => String(x || '').trim())) throw new Error(`Slide 2 for post #${postId} has no story content; nothing was published to Instagram`);
  const s2check = checkSlide2Copy({ headline: copy.headline || p.headline, points: copy.points, footer: copy.footer, body: p.story_body || p.summary, place: p.location || p.story_place || '', custom: finalS2.mode === 'saved_slide2' });
  if (!s2check.ok) throw new Error(`Slide 2 for post #${postId} failed the Slide 2 check (${s2check.reasons.join(', ')}); nothing was published to Instagram`);
  const { band, bandUrl, off } = await resolveLiveBand(postId);

  let fallback = overridePhoto(p) || p.story_image_url || '';
  // Publish-time re-check: the stored body must still be genuine Kalavad-taluka news from a verified source.
  // Prefer the freshly fetched main article, because a stored body can contain sidebar / related headlines.
  if (!custom) {
    const taluka = await publishTalukaRecheck(p, postId);
    if (!taluka.ok) throw new Error(`Post #${postId} failed the publish-time Kalavad taluka re-check (${taluka.reason}); nothing was published to Instagram`);
    if (taluka.body) p = { ...p, story_body: taluka.body };
  }
  const lay = layoutFromPost(p, fallback);
  const photos = [];
  for (const slot of lay.slots) {
    if (slot.url && /^https:\/\//i.test(slot.url)) photos.push({ src: await fetchBytes(slot.url, 'slide photo'), fx: slot.fx, fy: slot.fy, zoom: slot.zoom });
    else photos.push(null);
  }
  // Slide 1 must carry a real photo or a stored subject-matching AI fallback. Never publish the placeholder card.
  if (!custom && !photos.some((x) => x && x.src)) {
    throw new Error(`Slide 1 for post #${postId} has no stored photo (placeholder Slide 1); nothing was published to Instagram`);
  }
  const location = decodeNewsText(p.location || p.story_place || 'કાલાવડ');
  const publishedAt = p.story_published_at || p.created_at || Date.now();
  const date = new Date(publishedAt);
  const s1 = await renderPosterTemplate({
    headline: p.headline, location, date: atmDate(date), photo: photos[0]?.src || null, photos, photoCount: lay.count,
    handle: '@at_this_time_kalavad', band,
  });
  const s2 = await renderPosterDetail({
    ...detail, location, date: atmDate(date),
    handle: '@at_this_time_kalavad', band,
  });
  if (!s1?.png?.length || !s2?.png?.length || !(s2.meta?.points > 0)) throw new Error(`Both slides must render for post #${postId}; nothing was published to Instagram`);
  const jpg1 = pngToJpgBuffer(s1.png);
  const jpg2 = pngToJpgBuffer(s2.png);
  if (!jpg1?.length || !jpg2?.length) throw new Error(`Both slides must render for post #${postId}; nothing was published to Instagram`);
  const layout = slide2LayoutFit({ headline: copy.headline || p.headline, points: copy.points, chips: copy.chips || [], hasBand: !!band });
  const layoutCheck = checkSlide2Copy({ headline: copy.headline || p.headline, points: copy.points, footer: copy.footer, layout });
  const layoutReasons = layoutCheck.reasons.filter((x) => /clipped|too_small/.test(x));
  if (layoutReasons.length) throw new Error(`Slide 2 for post #${postId} does not fit the card cleanly (${layoutReasons.join(', ')}); nothing was published to Instagram`);
  const info = { post_id: Number(postId), band_url: bandUrl, band_off: off, bytes1: jpg1.length, bytes2: jpg2.length, slide2_points: copy.points, slide2_footer: copy.footer, slide2_mode: finalS2.mode, slide2_layout: layout };
  if (!upload) return { ...info, uploaded: false, jpg1, jpg2 };

  const stamp = Date.now();
  const [u1, u2] = await Promise.all([
    callAturBridge({ op: 'upload_storage', bucket: 'posters', path: `atur/ig-${postId}-${stamp}-s1.jpg`, content_type: 'image/jpeg', bytes_b64: jpg1.toString('base64') }),
    callAturBridge({ op: 'upload_storage', bucket: 'posters', path: `atur/ig-${postId}-${stamp}-s2.jpg`, content_type: 'image/jpeg', bytes_b64: jpg2.toString('base64') }),
  ]);
  if (!u1?.public_url || !u2?.public_url) throw new Error(`slide upload failed for #${postId}`);
  const slides = Array.isArray(p.slides) ? [...p.slides] : [];
  slides[0] = u2.public_url;
  await callAturBridge({ op: 'update_post', post_id: Number(postId), frame_url: u1.public_url, slides });
  return { ...info, uploaded: true, frame_url: u1.public_url, slide2_url: u2.public_url, slides };
}
