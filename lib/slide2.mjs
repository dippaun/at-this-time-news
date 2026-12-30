import { decodeHtmlEntities } from './html-entities.mjs';
// Slide 2 ("વિગતવાર સમાચાર") copy: custom admin edits win; otherwise derive points/chips cleanly.
// Shared by the Kalavad admin live preview, the ATM layout callers, and the pipeline renderers.
// Updated Dec 27, 2026: credits verified main news source on the last line of Slide 2 ("સ્રોત: <Publisher>").
import { sanitizeHeadline, sanitizePosterText, truncatePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';

export const SLIDE2_KICKER = 'વિગતવાર સમાચાર';
export const SLIDE2_FOOTER = 'સંપૂર્ણ વિગત કૅપ્શનમાં વાંચો';
export const SWIPE_CUE = 'વિગત માટે સ્વાઇપ કરો';

const SOURCE_PREFIX = 'સ્રોત: ';
const SOURCE_NOISE_RE = /\s*(?:[-|–—]\s*)?(?:gujarati\s*news|news\s*gujarati|live\s*news|breaking\s*news|video)\s*$/i;

const cleanPt = (x) => sanitizePosterText(stripNewsBoilerplate(decodeHtmlEntities(x || '').replace(/^[\s•\-*✅▪️◾●]+/, '').replace(/#\S+/g, '')));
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

const GU_LEN = (x) => [...String(x || '')].length;
const sentenceSplit = (t) => {
  // Don't split inside Gujarati abbreviations (રૂા. ૮.૭૫, રહે. ડેકોરા, ઉ.વ., તા., જિ., શ્રી.) or after digits.
  const ABBR_DOT = /(?<![\u0A80-\u0AFF])(?:રૂા|રૂ|રહે|ઉ\.વ|તા|જિ|શ્રી|ડૉ|સ્વ|નં|મો|પ્રો|[\u0AE6-\u0AEF0-9])\.(?=\s)/g;
  return sanitizePosterText(String(t || ''), { collapse: false })
    .replace(ABBR_DOT, (m) => m.slice(0, -1) + '\u0001')
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((x) => cleanPt(x.replace(/\u0001/g, '.')))
    .filter((x) => x.length > 6);
};
/** Split an over-long sentence at clause boundaries (comma / semicolon) into complete pieces of <= max chars. */
function splitLongPoint(text, max) {
  if (GU_LEN(text) <= max) return [text];
  const clauses = String(text).split(/(?<=[,;])\s+(?![\u0AE6-\u0AEF0-9])/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const c of clauses) {
    const next = cur ? cur + ' ' + c : c;
    if (cur && GU_LEN(next) > max) { out.push(cur); cur = c; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}
const endSentence = (x) => (/[.!?।]$/.test(x.trim()) ? x.trim() : x.trim() + '.');

/**
 * Slide 2 key points = the FULL news content (Deep, Dec 28 2026: "the back side should contain full content").
 * Uses explicit points first, then every sentence of the summary + full article body (deduplicated, headline repeats skipped),
 * never cut to a "..." stub: long sentences are split at clause boundaries, and when there are more than 5 pieces,
 * neighbours are merged so nothing is dropped. Returns up to 5 complete bullets.
 */
export function deriveDetailPoints(d = {}) {
  const headKey = normKey(sanitizeHeadline(d.headline || ''));
  const bodyLines = Array.isArray(d.body) ? d.body : String(d.body || '').split(/\n+/);
  const explicit = asList(d.points).map(cleanPt).filter((x) => x.length > 6);
  const all = [];
  const push = (x) => {
    const xk = normKey(x);
    if (!xk) return;
    if (headKey && xk === headKey) return; // headline repeated as a sentence
    // Near-duplicate (e.g. a summary cut mid-sentence at 500 chars vs the full body sentence): keep the longer, complete one.
    const dup = all.findIndex((p) => { const k = normKey(p); return k === xk || (k.length > 24 && xk.length > 24 && (k.includes(xk) || xk.includes(k))); });
    if (dup >= 0) { if (GU_LEN(x) > GU_LEN(all[dup])) all[dup] = x; return; }
    all.push(x);
  };
  explicit.forEach(push);
  for (const x of [...sentenceSplit(d.summary), ...bodyLines.flatMap(sentenceSplit)]) push(x);
  // Split very long sentences into complete clauses.
  let pieces = all.flatMap((x) => splitLongPoint(x, 230));
  // More than 5 pieces: merge the neighbouring pair that yields the shortest combined bullet, until 5 remain.
  while (pieces.length > 5) {
    let best = 0, bestLen = Infinity;
    for (let i = 0; i < pieces.length - 1; i++) {
      const len = GU_LEN(pieces[i]) + GU_LEN(pieces[i + 1]);
      if (len < bestLen) { bestLen = len; best = i; }
    }
    pieces.splice(best, 2, endSentence(pieces[best]) + ' ' + pieces[best + 1]);
  }
  return pieces;
}

/** Substantive-content check for Slide 2 (used by auto-approve): several complete Gujarati bullets, enough text, no stubs. */
export function slide2ContentCheck(points) {
  const pts = (Array.isArray(points) ? points : []).map((p) => String(p || '').trim()).filter(Boolean);
  const reasons = [];
  const gu = (x) => (x.match(/[\u0A80-\u0AFF]/g) || []).length;
  const complete = pts.filter((p) => GU_LEN(p) >= 25 && gu(p) >= 15 && !/\.\.\.$|…$/.test(p));
  const total = pts.reduce((a, p) => a + gu(p), 0);
  if (pts.length < 2) reasons.push('slide2_fewer_than_2_points');
  if (complete.length < 2) reasons.push('slide2_stub_points');
  if (total < 160) reasons.push('slide2_too_short:' + total);
  if (pts.some((p) => /\.\.\.$|…$/.test(p))) reasons.push('slide2_truncated_stub');
  return { ok: reasons.length === 0, reasons, points: pts.length, totalGujarati: total };
}

export function deriveChips({ tag, keywords, pointCount } = {}) {
  return [...new Set([tag, ...asList(keywords)].map((x) => decodeHtmlEntities(x || '').replace(/^#/, '').trim()).filter((x) => x && x.length <= 18 && /[\u0A80-\u0AFF]/.test(x)))].slice(0, (pointCount ?? 0) <= 3 ? 4 : 0);
}

/** Parse posts.slide2 / flags.slide2. Empty / missing => null (caller falls back to derived copy). */
export function parseSlide2(raw) {
  if (raw == null || raw === '') return null;
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const points = Array.isArray(o.points) ? o.points.map(cleanPt).filter(Boolean).slice(0, 5) : null;
  const chips = Array.isArray(o.chips) ? o.chips.map((c) => sanitizePosterText(decodeHtmlEntities(c || '').replace(/^#/, ''))).filter(Boolean).slice(0, 4) : null;
  const kicker = o.kicker != null && String(o.kicker).trim() ? sanitizePosterText(o.kicker) : '';
  const headline = o.headline != null && String(o.headline).trim() ? sanitizeHeadline(o.headline) : '';
  const footer = o.footer != null && String(o.footer).trim() ? sanitizePosterText(o.footer) : '';
  if (!(points && points.length) && !(chips && chips.length) && !kicker && !headline && !footer && o.points == null && o.chips == null) return null;
  return { kicker, headline, points, chips, footer };
}

// Cut scraped related-news sections and remove generated filler that adds no fact about the story.
const RELATED_RE = /(?:આ\s+પણ\s+વાંચો|વધુ\s+વાંચો\s*[:：]|સંબંધિત\s+(?:સમાચાર|સ્ટોરી)|આ\s+પણ\s+જુઓ\s*[:：]|\b(?:read\s+also|also\s+read|related\s+news|related\s+stories)\b)/i;
const NO_DETAILS_RE = /આ\s+(?:અંગે|વિશે|સંદર્ભે)\s+(?:અન્ય|વધુ|બીજી)\s+(?:કોઈ\s+)?(?:વિગતો|વિગત|માહિતી)\s+(?:હજુ\s+)?(?:આપવામાં\s+આવી\s+નથી|ઉપલબ્ધ\s+નથી|મળી\s+નથી)\s*[.।]?/gu;
function mainStoryOnly(value) {
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) {
      if (typeof v !== 'string') { out.push(v); continue; }
      const s = decodeHtmlEntities(v);
      const m = s.search(RELATED_RE);
      const cut = (m >= 0 ? s.slice(0, m) : s).replace(NO_DETAILS_RE, '').trim();
      if (cut) out.push(cut);
      if (m >= 0) break;
    }
    return out;
  }
  if (typeof value !== 'string') return value;
  const s = decodeHtmlEntities(value);
  const m = s.search(RELATED_RE);
  return (m >= 0 ? s.slice(0, m) : s).replace(NO_DETAILS_RE, '').trim();
}

// Short main-story Slide 2 (Dec 30, 2026): never paste the whole article. Browser-safe (no fs), shared with Admin preview.
const S2_STOP_VILLAGE = /^(?:આ|તે|એ|બંને|અન્ય|દરેક|પોતાના|પોતાનું|આખા|સમગ્ર|નજીકના|પડોશના|દ્વારા|અમારા|તેમના|આપણા|ગ્રામ્ય|એક|બીજા|ઘણા|કેટલાક|જે|અને|પણ)$/;
const S2_SECOND_CUE = /થોડા\s+સમય\s+પહેલા|થોડા\s+દિવસ\s+પહેલા|અગાઉ\s+પણ|બીજી\s+ઘટના|અન્ય\s+એક\s+(?:ઘટના|કિસ્સો|બનાવ)|બંને\s+ગામ/;
const s2NamedVillages = (text) => [...String(text || '').matchAll(/([\u0A80-\u0AFF]{3,})\s+ગામ(?:ે|માં|ના|ની|નું|નો)?(?![\u0A80-\u0AFF])/g)].map((x) => x[1]).filter((v) => !S2_STOP_VILLAGE.test(v));
export function shortMainStoryPoints({ headline, points, summary, body } = {}) {
  const headKey = normKey(sanitizeHeadline(headline || ''));
  const bodyLines = Array.isArray(body) ? body : String(body || '').split(/\n+/);
  const headVillages = s2NamedVillages(headline);
  const seq = [];
  const push = (x) => {
    const k = normKey(x);
    if (!k || (headKey && k === headKey)) return;
    const dup = seq.findIndex((q) => { const kk = normKey(q); return kk === k || (kk.length > 24 && k.length > 24 && (kk.includes(k) || k.includes(kk))); });
    if (dup >= 0) { if ([...x].length > [...seq[dup]].length) seq[dup] = x; return; }
    seq.push(x);
  };
  asList(points).map(cleanPt).filter((x) => x.length > 6).forEach(push);
  for (const x of [...sentenceSplit(summary), ...bodyLines.flatMap(sentenceSplit)]) push(x);
  const kept = [];
  for (const s of seq) {
    const vs = s2NamedVillages(s);
    if (kept.length && vs.some((v) => !headVillages.includes(v) && !String(headline || '').includes(v))) break;
    if (kept.length && S2_SECOND_CUE.test(s)) break;
    kept.push(s);
  }
  const pieces = kept.flatMap((x) => splitLongPoint(x, 190));
  const out = [];
  let total = 0;
  for (const p of pieces) {
    if (out.length >= 5) break;
    if (total + [...p].length > 700 && out.length >= 2) break;
    out.push(p);
    total += [...p].length;
  }
  return out;
}

/** Resolve the copy that Slide 2 should print for a post / frame-data object. */
export function resolveSlide2(src = {}) {
  const custom = parseSlide2(src.slide2);
  const cap = src.caption_parts || src.captionParts || {};
  const capPoints = Array.isArray(src.points) && src.points.length ? src.points : (Array.isArray(cap.points) ? cap.points : []);
  const capBody = src.body != null ? src.body : (Array.isArray(cap.body) ? cap.body : src.story?.body);
  const headline = custom?.headline || sanitizeHeadline(src.headline);
  const derivedPoints = shortMainStoryPoints({ headline, points: mainStoryOnly(capPoints), summary: mainStoryOnly(src.summary), body: mainStoryOnly(capBody) });
  const points = custom?.points?.length ? mainStoryOnly(custom.points) : derivedPoints;
  const chips = custom && custom.chips ? custom.chips : deriveChips({ tag: src.keyword || src.tag, keywords: src.keywords, pointCount: points.length });
  const rawSource = src.source || src.sourceName || src.publisher || src.story?.publisher || '';
  const sourceLine = formatSourceLine(rawSource);
  let footer = custom?.footer || '';
  if (sourceLine) {
    footer = sourceLine;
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
  const ch = (chips || []).map((c) => sanitizePosterText(decodeHtmlEntities(c || '').replace(/^#/, ''))).filter(Boolean).slice(0, 4);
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
