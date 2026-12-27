// Slide 2 ("વિગતવાર સમાચાર") copy: custom admin edits win; otherwise derive points/chips cleanly.
// Shared by the Kalavad admin live preview, the ATM layout callers, and the pipeline renderers.
// Updated Dec 27, 2026: credits verified main news source on the last line of Slide 2 ("સ્રોત: <Publisher>").
import { sanitizeHeadline, sanitizePosterText, truncatePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';

export const SLIDE2_KICKER = 'વિગતવાર સમાચાર';
export const SLIDE2_FOOTER = 'સંપૂર્ણ વિગત કૅપ્શનમાં વાંચો';
export const SWIPE_CUE = 'વિગત માટે સ્વાઇપ કરો';

const SOURCE_PREFIX = 'સ્રોત: ';
const SOURCE_NOISE_RE = /\s*(?:[-|–—]\s*)?(?:gujarati\s*news|news\s*gujarati|live\s*news|breaking\s*news|video)\s*$/i;

const cleanPt = (x) => sanitizePosterText(stripNewsBoilerplate(String(x || '').replace(/^[\s•\-*✅▪️◾●]+/, '').replace(/#\S+/g, '')));
const asList = (x) => (Array.isArray(x) ? x : typeof x === 'string' ? (() => { try { const v = JSON.parse(x); return Array.isArray(v) ? v : []; } catch { return []; } })() : []);
const normKey = (x) => String(x || '').replace(/[^\u0A80-\u0AFF\w]/g, '').toLowerCase().slice(0, 32);

/** Format a verified news source cleanly for the last line of Slide 2 (never duplicated or cut off). */
export function formatSourceLine(source) {
  let s = sanitizePosterText(String(source || ''));
  if (!s) return '';
  s = s.replace(/^સ્રોત\s*:\s*/i, '').replace(/^source\s*:\s*/i, '').trim();
  s = s.replace(SOURCE_NOISE_RE, '').replace(/^[-|–—:;,.\s]+|[-|–—:;,.\s]+$/g, '').trim();
  if (!s || s.length < 2) return '';
  const line = `${SOURCE_PREFIX}${s}`;
  return [...line].length > 52 ? truncatePosterText(line, 52) : line;
}

/** Same key-point derivation the pipeline used, enhanced to skip headline-duplicate filler bullets. */
export function deriveDetailPoints(d = {}) {
  const headKey = normKey(sanitizeHeadline(d.headline || ''));
  // Don't split inside Gujarati abbreviations (રૂા. ૮.૭૫, રહે. ડેકોરા, ઉ.વ., તા., જિ., શ્રી.) or after digits.
  const ABBR_DOT = /(?:રૂા|રહે|ઉ\.વ|તા|જિ|શ્રી|ડૉ|સ્વ|નં|મો|પ્રો|[\u0AE6-\u0AEF0-9])\.(?=\s)/g;
  const sentences = (t) => sanitizePosterText(String(t || ''), { collapse: false })
    .replace(ABBR_DOT, (m) => m.slice(0, -1) + '\u0001')
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((x) => cleanPt(x.replace(/\u0001/g, '.')))
    .filter((x) => x.length > 6);
  const pts = asList(d.points).map(cleanPt).filter((x) => x.length > 6);
  const bodyLines = Array.isArray(d.body) ? d.body : String(d.body || '').split(/\n+/);
  for (const x of [...sentences(d.summary), ...bodyLines.flatMap(sentences)]) {
    if (pts.length >= 4) break;
    const xk = normKey(x);
    if (!xk) continue;
    if (headKey && xk === headKey && pts.length > 0) continue;
    if (!pts.some((p) => normKey(p) === xk)) pts.push(x);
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
  const headline = custom?.headline || sanitizeHeadline(src.headline);
  const derivedPoints = deriveDetailPoints({ headline, points: capPoints, summary: src.summary, body: capBody });
  const points = custom?.points?.length ? custom.points : derivedPoints;
  const chips = custom && custom.chips ? custom.chips : deriveChips({ tag: src.keyword || src.tag, keywords: src.keywords, pointCount: points.length });
  const rawSource = src.source || src.sourceName || src.publisher || src.story?.publisher || '';
  const sourceLine = formatSourceLine(rawSource);
  let footer = custom?.footer || '';
  if (sourceLine) {
    if (!footer) {
      footer = sourceLine;
    } else if (!footer.includes('સ્રોત:')) {
      footer = sourceLine;
    }
  } else if (!footer) {
    footer = SLIDE2_FOOTER;
  }
  return {
    kicker: custom?.kicker || SLIDE2_KICKER,
    headline,
    points,
    chips,
    footer,
    source: sourceLine ? sourceLine.replace(/^સ્રોત:\s*/, '') : '',
    custom: !!custom,
  };
}

/** Pack the admin form into a jsonb payload (or null to clear custom edits). */
export function packSlide2({ kicker, headline, points, chips, footer, source } = {}) {
  const pts = (points || []).map(cleanPt).filter(Boolean).slice(0, 5);
  const ch = (chips || []).map((c) => sanitizePosterText(String(c || '').replace(/^#/, ''))).filter(Boolean).slice(0, 4);
  const sourceLine = formatSourceLine(source);
  const out = {
    kicker: sanitizePosterText(kicker) || SLIDE2_KICKER,
    headline: sanitizeHeadline(headline),
    points: pts,
    chips: ch,
    footer: sanitizePosterText(footer) || sourceLine || SLIDE2_FOOTER,
  };
  if (!out.headline && !out.points.length && !out.chips.length) return null;
  return out;
}
