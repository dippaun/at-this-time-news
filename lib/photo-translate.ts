/**
 * Gujarati -> English visual keyword translator for stock-photo search (POSTER_MODE=template), Rs 0.
 *
 * Deep's instruction: "when news arrives first convert it into English and then find relatable image".
 *   1. Translate the Gujarati headline (+ short summary) to English:
 *        a) Gemini text model (only when the key works; it returns 402 when prepayment credits are depleted),
 *        b) Claude Haiku (claude-haiku-4-5-20251001) when ANTHROPIC_API_KEY is set,
 *        c) FREE Google Translate endpoint (no key): translate.googleapis.com translate_a/t (dict-chrome-ex),
 *           then clients5.google.com, then translate_a/single (client=gtx).
 *   2. Clean the English into visual stock queries: strip specific local place names (Kalavad, Jamnagar, Rajkot, ...),
 *      news filler (new, trending, song, today, ...) and stop words, keep concrete visual nouns, and expand a few
 *      common topics (bridal makeup -> "Indian bridal makeup", rain -> "rain farm field", heat -> "Indian weather heat sun").
 *      EVERY query is then anchored to rural Gujarat / India. Generic "temperature" / "thermometer" is rewritten so
 *      stock search cannot return a US Fahrenheit photo. Bare city names stay out, so search cannot return a random aerial.
 * Never calls any image model. Never logs keys.
 */

import { indiaAnchorQueries } from './india-photo';

export type TranslateVia = 'gemini' | 'claude' | 'google-translate' | 'passthrough' | 'none';
export type VisualQueryResult = { english: string; via: TranslateVia; queries: string[]; geo: boolean };

const GUJARATI = /[\u0A80-\u0AFF]/;

async function getJson(url: string, ms: number, init: RequestInit = {}): Promise<any | null> {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

const KEYWORD_ASK = (text: string) =>
  'Translate this Gujarati news headline to English, then give 3-5 concrete English visual subject keywords for a stock photo that matches the story (objects, people types, events, scenes). '
  + 'ALWAYS include Indian / rural Gujarat context such as "rural India", "Gujarat village", "Indian farmer", "India agriculture". '
  + 'NEVER use generic "temperature" or "thermometer" (those return US Fahrenheit stock photos); for heat or weather use "Indian weather heat sun" or "Gujarat village summer". '
  + 'No specific city / village names, no names of people, no news filler words. Return JSON {"english": string, "keywords": string[]}.\n\n' + text;

function parseKw(t: string): { english: string; keywords: string[] } | null {
  try {
    const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    if (o && (o.english || Array.isArray(o.keywords))) return { english: String(o.english || ''), keywords: (Array.isArray(o.keywords) ? o.keywords : []).map(String) };
  } catch { /* ignore */ }
  return null;
}

async function geminiKeywords(text: string): Promise<{ english: string; keywords: string[] } | null> {
  const key = process.env.GEMINI_API_KEY; if (!key || process.env.PHOTO_TRANSLATE_AI === '0') return null;
  for (const m of ['gemini-3.5-flash-lite', 'gemini-3.5-flash']) {
    const j = await getJson(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, 15000, {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: KEYWORD_ASK(text) }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 300 } }),
    });
    if (!j) return null; // 402 / quota / network: don't try more Gemini models
    const o = parseKw(String(j?.candidates?.[0]?.content?.parts?.[0]?.text || ''));
    if (o) return o;
  }
  return null;
}

async function claudeKeywords(text: string): Promise<{ english: string; keywords: string[] } | null> {
  const key = process.env.ANTHROPIC_API_KEY; if (!key || process.env.PHOTO_TRANSLATE_AI === '0') return null;
  const j = await getJson('https://api.anthropic.com/v1/messages', 15000, {
    method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 300, messages: [{ role: 'user', content: KEYWORD_ASK(text) }] }),
  });
  return j ? parseKw(String(j?.content?.[0]?.text || '')) : null;
}

/** Free, keyless Google Translate (Gujarati -> English). Tries the endpoints that answer automated clients. */
export async function googleTranslateGuEn(text: string): Promise<string | null> {
  const q = encodeURIComponent(text.slice(0, 600));
  const urls = [
    `https://translate.googleapis.com/translate_a/t?client=dict-chrome-ex&sl=gu&tl=en&q=${q}`,
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=gu&tl=en&q=${q}`,
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=gu&tl=en&dt=t&q=${q}`,
  ];
  for (const u of urls) {
    const j = await getJson(u, 8000, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } });
    if (!j || !Array.isArray(j)) continue;
    let out = '';
    if (typeof j[0] === 'string') out = j.join(' ');
    else if (Array.isArray(j[0]) && typeof j[0][0] === 'string') out = j[0].join(' ');
    else if (Array.isArray(j[0])) out = j[0].map((seg: any) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('');
    out = out.replace(/\s+/g, ' ').trim();
    if (out) return out;
  }
  return null;
}

// ---------- cleaning ----------
const PLACES = new Set(('kalavad kalavd kalawad jamnagar rajkot jasdan taluka taluko district panthak '
  + 'ahmedabad surat vadodara bhavnagar junagadh morbi gondal dwarka kutch bhuj porbandar amreli botad gir somnath gandhinagar mehsana patan banaskantha sabarkantha '
  + 'navsari valsad bharuch nadiad anand kheda dahod panchmahal mahisagar aravalli tapi dang state city town').split(' '));
const FILLER = new Set(('a an the of in on at by for with and or to from is are was were be been being this that these those its their his her it as into over under after before '
  + 'new news trending breaking today yesterday tomorrow update updates video videos viral song songs report reports amid says say said will would shall can may might '
  + 'begins begin began start starts started launch launched held about more than up out not no so also just now again still very big major '
  + 'till until due fear case cases matter issue issues action demand decision announced announcement claim claims told according people persons rs crore lakh '
  + 'january february march april june july august september october november december pm am '
  + 'photo photos photograph image picture documentary realistic scene showing shows seen').split(' '));

const TOPIC_EXPANSIONS: [RegExp, string[]][] = [
  [/\bbridal\b.*\bmake ?up\b|\bmake ?up\b.*\bbridal\b|\bbride\b|\bbridal\b/i, ['Indian bridal makeup', 'bridal makeup bride', 'Indian bride']],
  [/\bmake ?up\b/i, ['Indian makeup artist']],
  [/\bwedding\b|\bmarriage\b/i, ['Indian wedding Gujarat']],
  [/\b(temperature|thermometer|heatwave|heat wave|scorching)\b/i, ['Indian weather heat sun', 'Gujarat village summer heat', 'rural India hot sun dry field']],
  [/\b(hot|heat|garmi)\b/i, ['Indian weather heat sun', 'Gujarat village summer heat']],
  [/\b(cold|winter|chilly|thand)\b/i, ['Gujarat village winter morning fog', 'rural India winter field']],
  [/\brain\b|\bshowers?\b|\bmonsoon\b/i, ['rain farm field Gujarat', 'rain clouds Indian village', 'monsoon rain rural India']],
  [/\bmela\b|\bfair\b|\bexhibition\b/i, ['fair stalls handicraft India', 'handicraft fair India', 'craft stalls market Gujarat']],
  [/\bswadeshi\b/i, ['handicraft stalls India']],
  [/\bgarba\b/i, ['garba dance Gujarat']],
];

export const GEO_TOPIC = /\b(flood|flooding|cyclone|aerial|city|lake|dam|river|coast|beach|map)\b/i;

/** English text -> ordered stock-search queries without place names or news filler. */
export function visualQueriesFromEnglish(english: string): { queries: string[]; geo: boolean } {
  const text = String(english || '').toLowerCase().replace(/[^a-z\s-]/g, ' ').replace(/-/g, ' ');
  const words = text.split(/\s+/).filter(Boolean);
  const uniq = [...new Set(words.filter((w) => w.length > 2 && !PLACES.has(w) && !FILLER.has(w)))];
  const cleaned = uniq.join(' ');
  const expansions = TOPIC_EXPANSIONS.filter(([re]) => re.test(cleaned)).flatMap(([, qs]) => qs);
  const queries = indiaAnchorQueries([...new Set([
    ...expansions,
    cleaned,
    uniq.slice(0, 3).join(' '),
    uniq.slice(0, 2).join(' '),
  ].map((q) => q.trim()).filter((q) => q.length > 2))]);
  return { queries, geo: GEO_TOPIC.test(cleaned + ' ' + expansions.join(' ')) };
}

const cache = new Map<string, VisualQueryResult>();

/** Full step: Gujarati (or English) story text -> English -> cleaned visual stock queries. */
export async function englishVisualQueries(headline: string, summary = ''): Promise<VisualQueryResult> {
  const head = String(headline || '').replace(/\s+/g, ' ').trim();
  const snip = String(summary || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const ck = `${head}|${snip}`;
  const hit = cache.get(ck); if (hit) return hit;
  const text = snip && snip !== head ? `${head}. ${snip}` : head;
  let english = '', via: TranslateVia = 'none', aiKw: string[] = [];
  if (GUJARATI.test(text)) {
    const g = await geminiKeywords(text);
    const c = !g ? await claudeKeywords(text) : null;
    if (g || c) { const o = (g || c)!; english = [o.english, ...o.keywords].join(' '); aiKw = o.keywords; via = g ? 'gemini' : 'claude'; }
    else { english = (await googleTranslateGuEn(text)) || ''; via = english ? 'google-translate' : 'none'; }
  } else { english = text; via = 'passthrough'; }
  english = english.replace(/[\u0A80-\u0AFF]+/g, ' ').replace(/\s+/g, ' ').trim();
  const v = visualQueriesFromEnglish(english);
  const aiQ = aiKw.length ? visualQueriesFromEnglish(aiKw.join(' ')).queries.slice(0, 2) : [];
  const res: VisualQueryResult = { english, via, queries: [...new Set([...aiQ, ...v.queries])], geo: v.geo };
  cache.set(ck, res);
  return res;
}
