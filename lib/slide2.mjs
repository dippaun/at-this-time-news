// Slide 2 ("વિગતવાર સમાચાર") copy: custom admin edits win; otherwise derive points/chips the same way as before.
// Shared by the Kalavad admin live preview, the ATM layout callers, and the pipeline renderers.
import { sanitizeHeadline, sanitizePosterText, truncatePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';

export const SLIDE2_KICKER = 'વિગતવાર સમાચાર';
export const SLIDE2_FOOTER = 'સંપૂર્ણ વિગત કૅપ્શનમાં વાંચો';
export const SWIPE_CUE = 'વિગત માટે સ્વાઇપ કરો';

const cleanPt = (x) => sanitizePosterText(stripNewsBoilerplate(String(x || '').replace(/^[\s•\-*✅▪️◾●]+/, '').replace(/#\S+/g, '')));
const asList = (x) => (Array.isArray(x) ? x : typeof x === 'string' ? (() => { try { const v = JSON.parse(x); return Array.isArray(v) ? v : []; } catch { return []; } })() : []);

/** Same key-point derivation the pipeline used before custom Slide 2 edits existed. */
export function deriveDetailPoints(d = {}) {
  const sentences = (t) => sanitizePosterText(String(t || ''), { collapse: false }).split(/(?<=[.!?।])\s+|\n+/).map(cleanPt).filter((x) => x.length > 6);
  const pts = asList(d.points).map(cleanPt).filter((x) => x.length > 6);
  const key = (x) => x.replace(/[^\u0A80-\u0AFF\w]/g, '').slice(0, 24);
  const bodyLines = Array.isArray(d.body) ? d.body : String(d.body || '').split(/\n+/);
  for (const x of [...sentences(d.summary), ...bodyLines.flatMap(sentences)]) {
    if (pts.length >= 4) break;
    if (!pts.some((p) => key(p) === key(x))) pts.push(x);
  }
  return pts.slice(0, 5).map((x) => ([...x].length > 150 ? truncatePosterText(x, 150) : x));
}

export function deriveChips({ tag, keywords, pointCount } = {}) {
  return [...new Set([tag, ...asList(keywords)].map((x) => String(x || '').replace(/^#/, '').trim()).filter((x) => x && x.length <= 18 && /[\u0A80-\u0AFF]/.test(x)))].slice(0, (pointCount ?? 0) <= 3 ? 4 : 0);
}

/** Parse posts.slide2 / flags.slide2. Empty / missing => null (caller falls back to derived copy). */
export function parseSlide2(raw) {
  if (raw == null || raw === '') return null;
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const points = Array.isArray(o.points) ? o.points.map(cleanPt).filter(Boolean).slice(0, 5) : null;
  const chips = Array.isArray(o.chips) ? o.chips.map((c) => sanitizePosterText(String(c || '').replace(/^#/, ''))).filter(Boolean).slice(0, 4) : null;
  const kicker = o.kicker != null && String(o.kicker).trim() ? sanitizePosterText(o.kicker) : '';
  const headline = o.headline != null && String(o.headline).trim() ? sanitizeHeadline(o.headline) : '';
  const footer = o.footer != null && String(o.footer).trim() ? sanitizePosterText(o.footer) : '';
  if (!(points && points.length) && !(chips && chips.length) && !kicker && !headline && !footer && o.points == null && o.chips == null) return null;
  return { kicker, headline, points, chips, footer };
}

/** Resolve the copy that Slide 2 should print for a post / frame-data object. */
export function resolveSlide2(src = {}) {
  const custom = parseSlide2(src.slide2);
  const cap = src.caption_parts || src.captionParts || {};
  const capPoints = Array.isArray(src.points) && src.points.length ? src.points : (Array.isArray(cap.points) ? cap.points : []);
  const capBody = src.body != null ? src.body : (Array.isArray(cap.body) ? cap.body : src.story?.body);
  const derivedPoints = deriveDetailPoints({ points: capPoints, summary: src.summary, body: capBody });
  const points = custom?.points?.length ? custom.points : derivedPoints;
  const chips = custom && custom.chips ? custom.chips : deriveChips({ tag: src.keyword || src.tag, keywords: src.keywords, pointCount: points.length });
  return {
    kicker: custom?.kicker || SLIDE2_KICKER,
    headline: custom?.headline || sanitizeHeadline(src.headline),
    points,
    chips,
    footer: custom?.footer || SLIDE2_FOOTER,
    custom: !!custom,
  };
}

/** Pack the admin form into a jsonb payload (or null to clear custom edits). */
export function packSlide2({ kicker, headline, points, chips, footer } = {}) {
  const pts = (points || []).map(cleanPt).filter(Boolean).slice(0, 5);
  const ch = (chips || []).map((c) => sanitizePosterText(String(c || '').replace(/^#/, ''))).filter(Boolean).slice(0, 4);
  const out = {
    kicker: sanitizePosterText(kicker) || SLIDE2_KICKER,
    headline: sanitizeHeadline(headline),
    points: pts,
    chips: ch,
    footer: sanitizePosterText(footer) || SLIDE2_FOOTER,
  };
  if (!out.headline && !out.points.length && !out.chips.length) return null;
  return out;
}
