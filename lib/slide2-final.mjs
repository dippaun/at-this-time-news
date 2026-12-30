// Final Slide 2 copy for AT THIS TIME Kalavad (Dec 30, 2026).
// Every server render path (automatic draft, publish-time live-band re-render, Admin upload and the publish-request
// worker, which both publish through publishCarouselPost) prints ONLY a short Gujarati summary of the main story,
// plus the verified source on the last line ("સ્રોત: <Publisher>").
// Why: ceee4cc9 summarized Slide 2 only while the automatic draft was rendered. The summarized points were never saved
// (posts.slide2 stays null), so the publish-time re-render in lib/ig-post-band.mjs rebuilt Slide 2 from the raw article
// body through resolveSlide2 -> deriveDetailPoints ("full content"), pasting the whole article, second stories included.
import { resolveSlide2, parseSlide2, formatSourceLine, deriveDetailPoints } from './slide2.mjs';
import { summarizeSlide2Bullets, extractMainArticle, bulletsStayOnStory } from './slide2-summary.mjs';
import { verifyNewsSource, loadNewsEngineModel, gujaratiVillageMentioned } from './news-engine.mjs';
import { sanitizePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';
import { fitSlide2 } from './atm-text-fit.mjs';
import { atmPlan, bandHeight, ATM } from './atm-layout.mjs';

const GU_LEN = (x) => [...String(x || '')].length;
const norm = (x) => String(x || '').replace(/[^\u0A80-\u0AFF\w]/g, '').toLowerCase();

export const SLIDE2_LIMITS = { maxPoints: 5, minPoints: 2, maxPointChars: 200, maxTotalChars: 720, minBulletSize: 23 };

const BOILERPLATE_RE = /summarized by ai|check important info|may make mistakes|આ પણ વાંચો|વધુ વાંચો|સંબંધિત સમાચાર|read also|also read|related news|અમારી એપ|ડાઉનલોડ કરો|સબ્સ્ક્રાઇબ|subscribe|follow us|ફોલો કરો/i;
const NO_DETAILS_RE = /આ\s+(?:અંગે|વિશે|સંદર્ભે)\s+(?:અન્ય|વધુ|બીજી)\s+(?:કોઈ\s+)?(?:વિગતો|વિગત|માહિતી)\s+(?:હજુ\s+)?(?:આપવામાં\s+આવી\s+નથી|ઉપલબ્ધ\s+નથી|મળી\s+નથી)/;
const SECOND_STORY_CUE_RE = /થોડા\s+સમય\s+પહેલા|થોડા\s+દિવસ\s+પહેલા|અગાઉ\s+પણ|બીજી\s+ઘટના|અન્ય\s+એક\s+(?:ઘટના|કિસ્સો|બનાવ)|બંને\s+ગામ/;

function sentences(text) {
  return sanitizePosterText(String(text || ''), { collapse: false })
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 6);
}

function villagesIn(text) {
  const m = loadNewsEngineModel();
  const listed = (m.villages || []).map((v) => String(v.gu || '').trim()).filter((v) => v && gujaratiVillageMentioned(text, v));
  // Also catch "<name> ગામ(ે/માં/ના)" mentions of villages missing from the bundled list (e.g. વિરવાવ ગામે).
  const named = [...String(text || '').matchAll(/([\u0A80-\u0AFF]{3,})\s+ગામ(?:ે|માં|ના|ની|નું|નો)?(?![\u0A80-\u0AFF])/g)].map((x) => x[1])
    .filter((v) => !/^(?:આ|તે|એ|બંને|અન્ય|દરેક|પોતાના|પોતાનું|આખા|સમગ્ર|નજીકના|પડોશના|દ્વારા|અમારા|અમારું|તેમના|તેમના|આપણા|ગ્રામ્ય|એક|બીજા|ઘણા|કેટલાક|જે|અને|પણ)$/.test(v));
  return [...new Set([...listed, ...named])];
}

/** Other Kalavad villages named in the points but not in the headline or the post's own place label. */
export function foreignVillages(points, headline, place = '') {
  const own = new Set([...villagesIn(headline), ...villagesIn(place)]);
  const out = [];
  for (const p of points || []) for (const v of villagesIn(p)) if (!own.has(v) && !String(headline || '').includes(v)) out.push(v);
  return [...new Set(out)];
}

function dropRepeatedHalf(s) {
  const words = String(s).split(/\s+/);
  for (let len = Math.floor(words.length / 2); len >= 4; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const seg = words.slice(i, i + len).join(' ');
      const rest = words.slice(i + len).join(' ');
      if (rest.includes(seg)) return words.slice(i).join(' ');
    }
  }
  return s;
}

/** Deterministic short summary of the main story (used when Gemini is unavailable or returns something unusable). */
export function deterministicSlide2Points({ headline, body, summary, place } = {}) {
  const b = String(body || ''), sm = String(summary || '');
  const main = extractMainArticle(stripNewsBoilerplate(sm && b && !b.includes(sm.slice(0, 60)) ? sm + String.fromCharCode(10) + b : (b || sm)));
  const headVillages = villagesIn(headline + ' ' + (place || ''));
  const kept = [];
  for (const s of sentences(main)) {
    if (BOILERPLATE_RE.test(s) || NO_DETAILS_RE.test(s)) continue;
    const vs = villagesIn(s);
    if (headVillages.length && vs.some((v) => !headVillages.includes(v))) break; // a different village's incident starts here
    if (kept.length && SECOND_STORY_CUE_RE.test(s)) break;
    if (norm(s) === norm(headline)) continue;
    kept.push(s);
  }
  // Shorten very long sentences at clause boundaries; keep at most 5 bullets within the length budget.
  const pieces = [];
  for (let s of kept) {
    s = dropRepeatedHalf(s);
    if (GU_LEN(s) <= SLIDE2_LIMITS.maxPointChars) { pieces.push(s); continue; }
    if (!/[,;]/.test(s)) {
      const words = s.split(/\s+/); let cur = '';
      for (const w of words) { if (cur && GU_LEN(cur + ' ' + w) > SLIDE2_LIMITS.maxPointChars) { pieces.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
      if (cur) pieces.push(cur);
      continue;
    }
    let cur = '';
    for (const c of s.split(/(?<=[,;])\s+/)) {
      const next = cur ? cur + ' ' + c : c;
      if (cur && GU_LEN(next) > SLIDE2_LIMITS.maxPointChars) { pieces.push(cur); cur = c; } else cur = next;
    }
    if (cur) pieces.push(cur);
  }
  const out = [];
  let total = 0;
  for (const p of pieces) {
    if (out.length >= SLIDE2_LIMITS.maxPoints) break;
    if (total + GU_LEN(p) > SLIDE2_LIMITS.maxTotalChars && out.length >= SLIDE2_LIMITS.minPoints) break;
    out.push(/[.!?।]$/.test(p) ? p : p + '.');
    total += GU_LEN(p);
  }
  return out;
}

/** Raw-article detection: bullets that are long verbatim slices of the article, or that together reproduce most of it. */
export function looksLikeRawArticle(points, body) {
  const b = norm(body);
  if (!b || b.length < 200) return false;
  const pts = (points || []).map(norm).filter(Boolean);
  const verbatim = pts.filter((p) => p.length >= 60 && b.includes(p));
  const covered = verbatim.reduce((a, p) => a + p.length, 0);
  const total = pts.reduce((a, p) => a + p.length, 0);
  if (total > SLIDE2_LIMITS.maxTotalChars) return true;
  return verbatim.length >= 2 && covered >= 0.6 * total && covered >= 0.35 * b.length;
}

/**
 * Check the Slide 2 copy that will be printed. Returns { ok, reasons[] }.
 * layout: optional { fits, bulletSize } from the renderer.
 */
export function checkSlide2Copy({ headline, points, footer, body, place, custom = false, layout = null } = {}) {
  const reasons = [];
  const pts = (points || []).map((p) => String(p || '').trim()).filter(Boolean);
  if (pts.length < SLIDE2_LIMITS.minPoints) reasons.push('slide2_fewer_than_2_points');
  if (pts.length > SLIDE2_LIMITS.maxPoints) reasons.push('slide2_too_many_points');
  if (!/^સ્રોત:\s*\S/.test(String(footer || '').trim())) reasons.push('slide2_source_missing');
  if (pts.some((p) => GU_LEN(p) > SLIDE2_LIMITS.maxPointChars + 40)) reasons.push('slide2_point_too_long');
  if (pts.reduce((a, p) => a + GU_LEN(p), 0) > SLIDE2_LIMITS.maxTotalChars + 120) reasons.push('slide2_text_too_long');
  if (pts.some((p) => /\.\.\.$|…$/.test(p))) reasons.push('slide2_truncated_stub');
  if ([...pts, footer].some((p) => BOILERPLATE_RE.test(String(p || '')))) reasons.push('slide2_boilerplate');
  if (body && looksLikeRawArticle(pts, body)) reasons.push('slide2_raw_article_text');
  const fv = foreignVillages(pts, headline, place);
  if (fv.length) reasons.push('slide2_second_story_place:' + fv.join(','));
  if (pts.some((p) => SECOND_STORY_CUE_RE.test(p))) reasons.push('slide2_second_story_cue');
  if (body && !custom) {
    const stay = bulletsStayOnStory(pts, headline, extractMainArticle(body));
    if (!stay.ok) reasons.push('slide2_off_story:' + stay.unknown.join(','));
  }
  if (layout) {
    if (layout.fits === false) reasons.push('slide2_text_clipped');
    if (layout.bulletSize != null && layout.bulletSize < SLIDE2_LIMITS.minBulletSize) reasons.push('slide2_text_too_small:' + layout.bulletSize);
  }
  return { ok: reasons.length === 0, reasons, points: pts };
}

/** Same layout maths as atmDetailTree, so we know before publishing whether the text fits and how big it is. */
export function slide2LayoutFit({ headline, points, chips = [], bandW = 0, bandH = 0, hasBand = true } = {}) {
  const head = String(headline || '');
  const pts = (points || []).map((p) => String(p || '').trim()).filter(Boolean);
  const bh = hasBand ? (bandW && bandH ? bandHeight(bandW, bandH) : ATM.BAND_H) : 0;
  const P = atmPlan(bh);
  const availH = P.contentBottom - P.contentTop;
  const footerH = 12 + 2 + 12 + Math.ceil(26 * 1.4) + 4;
  const chipsH = chips.length ? 12 + 44 : 0;
  const fixedH = 50 + 16 + 16 + 2 + 10 + chipsH + footerH;
  const headLen = [...head].length;
  const hsz = headLen <= 40 ? 50 : headLen <= 75 ? 44 : headLen <= 110 ? 39 : 35;
  const total = pts.join('').length;
  const ps0 = total > 620 ? 27 : total > 460 ? 30 : total > 300 ? 33 : total > 180 ? 36 : 40;
  const fit = fitSlide2({ headline: head, points: pts, width: ATM.IN_W, availH, fixedH, startHead: hsz, startBullet: ps0 });
  return { fits: fit.fits, bulletSize: fit.bulletSize, headSize: fit.headSize };
}

function bodyOf(p) {
  return String(p.story_body || (Array.isArray(p.caption_parts?.body) ? p.caption_parts.body.join('\n') : '') || p.summary || '');
}

export function sourceForPost(p) {
  const custom = p.summarizer === 'custom' || p.story_via === 'admin-custom';
  const verified = verifyNewsSource(p.story_publisher, p.story_link);
  let source = verified.ok ? verified.sourceName : '';
  if (!source && custom) source = p.story_publisher || 'AT THIS TIME Kalavad';
  return { source, custom, reason: verified.reason };
}

/**
 * Build the final Slide 2 copy for a post row (atur-bridge get_post shape).
 * Returns { ok, slide2: {points, footer}, source, mode, reasons, checks }.
 * Editor-written posts.slide2 points are kept when they pass the checks; otherwise the main story is summarized.
 */
export async function buildFinalSlide2(p, opts = {}) {
  const headline = String(p.headline || '');
  const body = bodyOf(p);
  const place = String(p.location || p.story_place || '');
  const { source, custom } = sourceForPost(p);
  const footer = formatSourceLine(source);
  const attempts = [];
  const tryPoints = (points, mode, isCustom = false) => {
    let c = checkSlide2Copy({ headline, points, footer, body, place, custom: isCustom });
    // A summary that drifted into a second story: drop only the bullets about the other place / incident and re-check.
    if (!c.ok && !isCustom && c.reasons.every((r) => /second_story|off_story/.test(r))) {
      const kept = (points || []).filter((pt) => !foreignVillages([pt], headline, place).length && !SECOND_STORY_CUE_RE.test(pt));
      if (kept.length >= SLIDE2_LIMITS.minPoints && kept.length < (points || []).length) {
        const c2 = checkSlide2Copy({ headline, points: kept, footer, body, place, custom: false });
        if (c2.ok) { attempts.push({ mode, ok: true, reasons: [], dropped_second_story_points: points.length - kept.length }); return { ok: true, slide2: { points: c2.points, footer }, source, mode, attempts }; }
      }
    }
    attempts.push({ mode, ok: c.ok, reasons: c.reasons });
    return c.ok ? { ok: true, slide2: { points: c.points, footer }, source, mode, attempts } : null;
  };

  const edited = parseSlide2(p.slide2);
  const editorOwned = edited?.points?.length && (p.edited_by || p.edited_at || custom || edited.custom);
  if (edited?.points?.length) {
    const r = tryPoints(edited.points, 'saved_slide2', !!editorOwned || custom);
    if (r) return r;
  }
  if (editorOwned) {
    // Never silently replace an editor's own Slide 2 text; report it so the check blocks the post.
    return { ok: false, slide2: null, source, mode: 'editor_slide2_failed', attempts, reasons: attempts.flatMap((a) => a.reasons) };
  }
  if (!footer) return { ok: false, slide2: null, source, mode: 'no_verified_source', attempts, reasons: ['slide2_source_missing'] };

  const summarize = opts.summarize || summarizeSlide2Bullets;
  if (opts.useGemini !== false && body.length >= 40) {
    try {
      const s = await summarize({ headline, article: body });
      if (s?.ok && s.points?.length) {
        const r = tryPoints(s.points, 'gemini_summary');
        if (r) return r;
      } else attempts.push({ mode: 'gemini_summary', ok: false, reasons: [s?.reason || 'summary_failed'] });
    } catch (e) {
      attempts.push({ mode: 'gemini_summary', ok: false, reasons: ['gemini_error'] });
    }
  }
  const det = deterministicSlide2Points({ headline, body, summary: p.summary, place });
  const r = tryPoints(det, 'deterministic_summary');
  if (r) return r;
  return { ok: false, slide2: null, source, mode: 'no_clean_summary', attempts, reasons: [...new Set(attempts.flatMap((a) => a.reasons))] };
}

/** The copy the OLD renderer would print (for diagnostics/tests). */
export function legacySlide2(p) {
  return resolveSlide2({ headline: p.headline, summary: p.summary, body: bodyOf(p), slide2: p.slide2, caption_parts: p.caption_parts, source: p.story_publisher });
}
export { deriveDetailPoints };
