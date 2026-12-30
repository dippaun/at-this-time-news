
// Slide 2 copy from the main article only, summarized into Gujarati factual bullets.
import { sanitizePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';
import { stripRelatedNewsTail } from './gujarati-text.mjs';

const TAIL_RE = /(?:આ પણ વાંચો|વધુ વાંચો|સંબંધિત સમાચાર|સંબંધિત સ્ટોરી|read also|also read|related news|related stories|ટ્રેન્ડિંગ|trending)/i;
const BYLINE_RE = /^(?:લેખક|રિપોર્ટર|સંવાદદાતા|by|written by)\s*[:：-]/i;
const MENU_RE = /^(?:હોમ|home|મેનુ|menu|લૉગિન|login|વિડિયો|web stories|live tv)$/i;

export function extractMainArticle(text, headline = '') {
  let s = stripRelatedNewsTail(stripNewsBoilerplate(String(text || '')));
  const early = String(text || '').search(TAIL_RE);
  if (early >= 0) s = stripNewsBoilerplate(String(text || '').slice(0, early));
  const cut = s.search(TAIL_RE);
  if (cut >= 0) s = s.slice(0, cut);
  const lines = s.split(/\n+/).map((l) => sanitizePosterText(l)).filter(Boolean);
  const kept = [];
  for (const line of lines) {
    if (BYLINE_RE.test(line) || MENU_RE.test(line)) continue;
    if (TAIL_RE.test(line) && kept.length) break;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

function tokens(text) {
  return new Set(String(text || '').split(/[^\u0A80-\u0AFFA-Za-z0-9]+/).filter((w) => w.length >= 3));
}

const PLACE_OR_PERSON_RE = /[\u0A80-\u0AFF]{3,}(?:ભાઈ|બેન|જી)?/g;

/** Reject bullets that mention places or people absent from the headline and main story. */
const COMMON = new Set('તપાસ દરમિયાન બંને મામલે સંબંધિત કાર્યવાહી અધિકારીઓએ શરૂ કરી હતી હતું હતા થઈ થયું થયા ગામમાં ગામના તાલુકાના તાલુકા પોલીસ લોકો સામે માટે અને સાથે પછી પહેલા આવી આવ્યું નોંધાઈ ઝડપાઈ ઝડપાયું કુલ બે ત્રણ ચાર સમાચાર ઘટના બનાવ સ્થળે હાજર ટીમે કંપનીની ચેકિંગ'.split(' '));
const OUTSIDE = ['અમદાવાદ','સુરત','વડોદરા','રાજકોટ','ભાવનગર','મુંબઈ','દિલ્હી','નાગપુર','મહારાષ્ટ્ર','જામનગર','લાલપુર','ઓસ્ટ્રેલિયા','ભારત'];

function stem(w) {
  return w.replace(/(માંથી|માં|થી|ના|ની|નું|ને|એ|ઓ|ો)$/u, '');
}

/** Reject bullets that mention places or people absent from the headline and main story. */
export function bulletsStayOnStory(bullets, headline, mainArticle) {
  const sourceText = String(headline || '') + ' ' + String(mainArticle || '');
  const source = new Set([...tokens(sourceText)].map(stem));
  const bad = [];
  for (const b of bullets || []) {
    for (const place of OUTSIDE) {
      if (String(b).includes(place) && !sourceText.includes(place)) bad.push(place);
    }
    const words = String(b).match(/[\u0A80-\u0AFF]{4,}/g) || [];
    for (const w of words) {
      const st = stem(w);
      if (COMMON.has(w) || COMMON.has(st)) continue;
      if ([...source].some((s) => s.includes(st) || st.includes(s))) continue;
      // Only treat an unmatched word as off-story when it looks like a name or place.
      if (/(ભાઈ|બેન|પુર|નગર|ગામ)$/.test(w) || /^[A-Z]/.test(w)) bad.push(w);
    }
    const latin = String(b).match(/\b[A-Z][A-Za-z]{3,}\b/g) || [];
    for (const w of latin) if (!sourceText.toLowerCase().includes(w.toLowerCase())) bad.push(w);
  }
  return { ok: bad.length === 0, unknown: [...new Set(bad)].slice(0, 8) };
}

export async function summarizeSlide2Bullets({ headline, article, apiKey = process.env.GEMINI_API_KEY } = {}) {
  const main = extractMainArticle(article, headline);
  if (!main || main.length < 40) return { ok: false, points: [], reason: 'no_main_article', main };
  if (!apiKey) return { ok: false, points: [], reason: 'no_gemini_key', main };
  const ask = [
    'Summarize ONLY this Gujarati news article into 3 to 5 factual Gujarati bullet points about this story only.',
    'Cover who, what, where, when, and action taken, but only facts present in the article.',
    'Invent nothing. Do not include related news, other stories, menus, bylines, read-also text, or scraped boilerplate.',
    'Each bullet must be a complete sentence. Return JSON only: {"points":["..."]}.',
    'Headline: ' + headline,
    'Article: ' + main.slice(0, 3500),
  ].join('\n');
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: ask }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) return { ok: false, points: [], reason: 'gemini_http_' + r.status, main };
    const j = await r.json();
    const parsed = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const points = (Array.isArray(parsed.points) ? parsed.points : []).map((p) => sanitizePosterText(p)).filter((p) => p.length > 12).slice(0, 5);
    const check = bulletsStayOnStory(points, headline, main);
    if (!check.ok) return { ok: false, points, reason: 'off_story_entities:' + check.unknown.join(','), main };
    if (points.length < 2) return { ok: false, points, reason: 'too_few_points', main };
    return { ok: true, points, reason: 'summarized', main };
  } catch (e) {
    return { ok: false, points: [], reason: 'gemini_error', main };
  }
}
