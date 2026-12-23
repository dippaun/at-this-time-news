import { createHash } from 'crypto';
import { kvGet, kvSet, log } from './db';
import { acceptKickerHook, splitHeadline } from './headline';
import { sanitizeHeadline, sanitizePosterText } from './gujarati-text';

export type Provider = 'gemini' | 'claude' | 'extractive';
export type Summary = {
  headline: string; summary: string; keywords: string[]; hashtags: string[]; category: string; score: number; caption: string;
  summarizer: Provider; model?: string;
  kicker?: string; hook?: string; // v3 template: short context line + punchy main line (our own wording)
  person?: boolean; yard?: string; imagePrompt?: string; rates?: { commodity: string; min: number; max: number }[];
};
type In = { title: string; description: string; publisher: string; focus: string; category: string; priority: number; published_at: number; lang: string };
export type AiConfig = { provider: 'auto' | Provider; geminiModel: string; claudeModel: string };

const CATEGORIES = ['Agriculture', 'Industry', 'Weather', 'Politics', 'Crime', 'Business', 'Sports', 'Health', 'Education', 'Gujarat'];
export const GEMINI_DEFAULT = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Tried in order if the configured model is retired / overloaded
const GEMINI_FALLBACKS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest'];
// Claude: newest live Sonnet (checked against /v1/models 2026-12-18), then Haiku 4.5 if that model is unavailable
export const CLAUDE_DEFAULT = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const CLAUDE_FALLBACKS = ['claude-sonnet-5', 'claude-haiku-4-5-20251001'];
const LEGACY_CLAUDE = /^claude-(3|haiku-4-5)/; // (Claude 5.x models reject `temperature`: it is only sent to 3.x / 4.x models) // old workspace defaults saved in settings are upgraded to CLAUDE_DEFAULT
const GEMINI_MIN_GAP_MS = Number(process.env.GEMINI_MIN_GAP_MS || 1500); // Paid Tier 1 has a much higher RPM than the free tier (was 7000)

const KEY: Record<'gemini' | 'claude', string | undefined> = {
  gemini: process.env.GEMINI_API_KEY,
  claude: process.env.ANTHROPIC_API_KEY,
};

// A new / upgraded key (e.g. free tier -> Gemini Paid Tier 1) must not inherit the old key's quota back-offs saved in the state DB:
// keep a short one-way fingerprint of each key (never the key) and clear that provider's back-offs when it changes.
let keysChecked = false;
export function resetBackoffsOnKeyChange() {
  if (keysChecked) return; keysChecked = true;
  const clear: Record<'gemini' | 'claude', string[]> = { gemini: ['gemini_down_until', 'gemini_image_down_until', 'caption_down_until'], claude: ['claude_down_until'] };
  for (const p of ['gemini', 'claude'] as const) {
    const k = KEY[p]; if (!k) continue;
    const fp = createHash('sha256').update('gns-key-fp:' + k).digest('hex').slice(0, 12);
    if (kvGet(`${p}_key_fp`) !== fp) { for (const x of clear[p]) kvSet(x, '0'); kvSet(`${p}_last_error`, ''); kvSet(`${p}_key_fp`, fp); }
  }
}

function provStatus(p: 'gemini' | 'claude') {
  resetBackoffsOnKeyChange();
  const until = Number(kvGet(`${p}_down_until`) || 0);
  return {
    configured: !!KEY[p],
    available: !!KEY[p] && Date.now() > until,
    lastError: kvGet(`${p}_last_error`) || '',
    lastOk: Number(kvGet(`${p}_last_ok`) || 0),
    retryAt: until,
  };
}

/** Which provider will be used next and the health of each. */
export function aiStatus(cfg?: Partial<AiConfig>) {
  const gemini = provStatus('gemini'), claude = provStatus('claude');
  const provider = cfg?.provider || (process.env.AI_PROVIDER as any) || 'auto';
  const order = chain(provider);
  const active = order.find((p) => p === 'extractive' || (p === 'gemini' ? gemini.available : claude.available)) || 'extractive';
  return { provider, active, gemini, claude, available: active !== 'extractive', lastError: gemini.lastError || claude.lastError, configured: gemini.configured || claude.configured };
}

function chain(provider: string): Provider[] {
  if (provider === 'gemini') return ['gemini', 'extractive'];
  if (provider === 'claude') return ['claude', 'extractive'];
  if (provider === 'extractive') return ['extractive'];
  return ['claude', 'gemini', 'extractive']; // auto: Claude is the primary Gujarati writer, Gemini Paid Tier the fallback
}

function buildPrompt(it: In, lang: 'en' | 'gu') {
  const langLine = lang === 'gu'
    ? 'Write headline, summary and caption in Gujarati (ગુજરાતી script). Keywords should be in Gujarati; hashtags in English or Gujarati without spaces. Use ONLY Gujarati script (plus English/digits) — never Hindi, Telugu or any other Indian script.'
    : 'Write everything in clear English (translate if the source is Gujarati).';
  return `You are the social-media news editor for a Gujarat news page whose PRIMARY audience is farmers and agri-traders (Rajkot, Gondal, Saurashtra APMC yards), with industry/business as the second focus.
Story:
Title: ${it.title}
Details: ${it.description || '(only the headline is available)'}

${langLine}
FAITHFULNESS RULE: use ONLY facts stated in the Title and Details above. Never add names, numbers, places, causes, quotes or outcomes that are not written there; if the details are thin, the summary may only restate the headline facts in other words. Do not guess or embellish. Keep names, places and figures exactly as given.
STRICT RULE: never mention the news source, publisher, newspaper, TV channel, website, URL, "via", "source" or "reported by" in ANY field (these posts are published under our own brand).
Return ONLY a JSON object with keys:
"headline": punchy headline, max 12 words,
"kicker": the headline split for a TV-style poster, part 1: the first words of YOUR headline (place + subject, up to 8 words, max 46 characters) that lead into the hook,
"hook": part 2: the remaining words of YOUR headline, the punchy payoff (2-4 words, max 26 characters; the key number/outcome goes here, e.g. "15 મિનિટ છવાશે અંધારપટ"). kicker + hook must be the headline's own words in the same order (you may drop a few filler words, but never add, reword or reorder), no exclamation marks, no clickbait that the story does not support, never a person's name for an accused,
"summary": 2-3 short factual sentences (max 55 words). Do not invent facts beyond the story,
"keywords": array of 5-8 keywords,
"hashtags": array of 5-8 hashtags each starting with #,
"category": one of ${CATEGORIES.join(', ')},
"score": integer 1-10 for how postworthy this is for the page (agriculture/mandi prices/weather-for-farmers highest, industry next, Rajkot/Saurashtra boost),
"caption": 1-2 line Gujarati caption that restates the headline (no emojis, no hashtags, no call to action),
"person": true if the story is mainly about one named person (appointment, award, achievement, obituary, profile), else false,
"yard": ONLY the short APMC / market-yard name in Gujarati (max 4 words, e.g. "ગોંડલ યાર્ડ") if the story is about a specific yard, otherwise exactly "" (empty string, no explanation),
"rates": ONLY if the story text explicitly lists commodity prices: array of {"commodity" (Gujarati name), "min" (number, price per 20 kg), "max" (number, price per 20 kg)}; otherwise []. Never guess numbers,
"image_prompt": ONE concrete English sentence (max 35 words) describing the REAL-WORLD scene this exact story is about, as a photorealistic documentary photograph taken on location in rural/small-town Saurashtra, Gujarat, India (Indian village streets, Indian farmers/villagers, Gujarat farmland, Indian vehicles, Indian government offices/schools/hospitals/temples, Saurashtra dryland cotton/groundnut fields, Indian monsoon/summer/winter sunlight; specific place type, objects, vehicles, crops, animals, weather, time of day - matching the facts of the story, not generic). People only from behind, in silhouette or far away, ordinary Gujarati villagers; NEVER officials, politicians or named persons. No text, signs, number plates, logos, brand names, thermometers, Fahrenheit or temperature displays. Forbidden: Western/US/European architecture, American suburbs, Western police cars/ambulances, US road signs, English billboards.`;
}

function toSummary(o: any, it: In, provider: Provider, model: string): Summary {
  const tags = (o.hashtags || []).map((h: string) => (String(h).startsWith('#') ? h : `#${h}`).replace(/\s+/g, '')).slice(0, 8);
  if (!o.headline || !o.summary) throw new Error('AI JSON missing headline/summary');
  const kh = acceptKickerHook(o.kicker, o.hook, sanitizeHeadline(o.headline)) || splitHeadline(sanitizeHeadline(o.headline));
  return {
    headline: sanitizeHeadline(o.headline),
    kicker: sanitizeHeadline(kh.kicker), hook: sanitizeHeadline(kh.hook),
    summary: sanitizePosterText(o.summary),
    keywords: (o.keywords || []).map(String).slice(0, 8),
    hashtags: tags,
    category: CATEGORIES.includes(o.category) ? o.category : it.category,
    score: Math.max(1, Math.min(10, Math.round(Number(o.score) || 5))),
    caption: sanitizePosterText(o.caption || ''),
    person: !!o.person,
    yard: cleanYard(o.yard),
    imagePrompt: String(o.image_prompt || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    rates: Array.isArray(o.rates) ? o.rates.filter((r: any) => r && r.commodity && Number(r.max) > 0).map((r: any) => ({ commodity: String(r.commodity), min: Number(r.min) || 0, max: Number(r.max) })) : [],
    summarizer: provider,
    model,
  };
}
const parseJson = (text: string) => { const m = text.match(/\{[\s\S]*\}/); if (!m) throw new Error('No JSON in AI response'); return JSON.parse(m[0]); };

class AiError extends Error { constructor(msg: string, public status: number, public retryAfterMs = 0) { super(msg); } }

// ---- Gemini (free tier) with a global throttle ----
const g = globalThis as any;
export async function throttleGemini() {
  const wait = (g.__gnsGeminiLast || 0) + GEMINI_MIN_GAP_MS - Date.now();
  g.__gnsGeminiLast = Date.now() + Math.max(0, wait);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

async function geminiCall(model: string, prompt: string) {
  await throttleGemini();
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': KEY.gemini as string, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: {
      responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 1500,
      responseSchema: {
        type: 'OBJECT', required: ['headline', 'kicker', 'hook', 'summary', 'keywords', 'hashtags', 'category', 'score', 'caption', 'image_prompt'],
        properties: {
          headline: { type: 'STRING' }, kicker: { type: 'STRING' }, hook: { type: 'STRING' }, summary: { type: 'STRING' }, caption: { type: 'STRING' }, category: { type: 'STRING' },
          keywords: { type: 'ARRAY', items: { type: 'STRING' } }, hashtags: { type: 'ARRAY', items: { type: 'STRING' } }, score: { type: 'INTEGER' },
          person: { type: 'BOOLEAN' }, yard: { type: 'STRING' }, image_prompt: { type: 'STRING' },
          rates: { type: 'ARRAY', items: { type: 'OBJECT', properties: { commodity: { type: 'STRING' }, min: { type: 'NUMBER' }, max: { type: 'NUMBER' } } } },
        },
      },
    } }),
    signal: AbortSignal.timeout(45000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    const delay = j?.error?.details?.find((d: any) => d.retryDelay)?.retryDelay;
    throw new AiError(j?.error?.message || `HTTP ${r.status}`, r.status, delay ? parseFloat(delay) * 1000 : 0);
  }
  const text = j.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
  return parseJson(text);
}

async function gemini(it: In, lang: 'en' | 'gu', model: string): Promise<Summary> {
  const prompt = buildPrompt(it, lang);
  const models = [model, ...GEMINI_FALLBACKS.filter((m) => m !== model)];
  let last: any;
  for (const m of [models[0], ...models.slice(0, 3)]) { // first model gets one retry
    try {
      const out = toSummary(await geminiCall(m, prompt), it, 'gemini', m);
      // Guard against stray words in other Indic scripts (seen occasionally in Gujarati output)
      if (lang === 'gu' && /[\u0900-\u0A7F\u0B00-\u0DFF]/.test(`${out.headline} ${out.summary} ${out.caption}`)) throw new Error('Mixed-script Gujarati output');
      return out;
    } catch (e: any) {
      last = e;
      // Retired/unknown model or temporary overload -> try the next model; quota (429) -> stop and back off
      // Malformed JSON (no HTTP status) -> retry with the next model too
      if (!(e.status === 404 || e.status === 503 || !e.status || /no longer available|not found|high demand/i.test(e.message))) break;
    }
  }
  throw last;
}

// ---- Claude (primary Gujarati writer) ----
async function claudeCall(it: In, lang: 'en' | 'gu', model: string): Promise<Summary> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': KEY.claude as string, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 2500, ...(/claude-(3|[a-z]+-4)/.test(model) ? { temperature: 0.3 } : {}), messages: [{ role: 'user', content: buildPrompt(it, lang) + '\nReturn ONLY the JSON object (no markdown fences, no commentary).' }] }),
    signal: AbortSignal.timeout(60000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new AiError(j?.error?.message || `HTTP ${r.status}`, r.status);
  const out = toSummary(parseJson(j.content?.map((c: any) => c.text || '').join('') || ''), it, 'claude', model);
  if (lang === 'gu' && /[\u0900-\u0A7F\u0B00-\u0DFF]/.test(`${out.headline} ${out.summary} ${out.caption}`)) throw new Error('Mixed-script Gujarati output');
  return out;
}
async function claude(it: In, lang: 'en' | 'gu', model: string): Promise<Summary> {
  const first = !model || LEGACY_CLAUDE.test(model) ? CLAUDE_DEFAULT : model;
  let last: any;
  for (const m of [...new Set([first, ...CLAUDE_FALLBACKS])]) {
    try { return await claudeCall(it, lang, m); } catch (e: any) {
      last = e;
      if (e.status === 401 || e.status === 403 || e.status === 429) break; // key / credit / rate problem: back off, Gemini takes over
    }
  }
  throw last;
}

const STOP = new Set(('a an the of in on at to for from by with and or is are was were be been has have had will would can could this that these those it its as into over after before about after near amid says said new news latest live today update updates gujarat\'s than more most also up out not no yes his her their our your we you they he she them who what when where why how per via - — | : ; , . ! ? ’s s ' +
  'છે અને માં ના ની નું નો ને થી પર એ આ તે કે શું હતી હતો હતું છતાં માટે સાથે પણ જ તો રહ્યા રહી રહ્યો બાદ દ્વારા કર્યું કરી કર્યો કરવા થયો થઈ થયા સુધી હવે વધુ').split(/\s+/));

function extractive(it: In, lang: 'en' | 'gu'): Summary {
  const clean = sanitizeHeadline(it.title).replace(/\s+[-|–]\s+[^-|–]+$/, '').trim();
  // Gujarati portals often write "Headline: sub-headline" — split it for a tighter frame
  const parts = clean.split(/:\s*/);
  const split = parts.length >= 2 && parts[0].length >= 15 && parts.slice(1).join(': ').length >= 15;
  const head = split ? parts[0] : clean;
  const headline = head.length > 95 ? head.slice(0, 92).replace(/\s+\S*$/, '') + '…' : head;
  const gu = (x: string) => /[\u0A80-\u0AFF]/.test(x);
  const desc = it.description && gu(it.description) === gu(clean) ? sanitizePosterText(it.description) : '';
  const sentences = desc.split(/(?<=[.!?।])\s+/).map((s) => sanitizePosterText(s.trim()))
    .filter((s) => s.length > 25 && !clean.startsWith(s.slice(0, 30)) && !/follow|read more|click here|subscribe|appeared first|ફોલો કરો|summarized by ai|check important info/i.test(s));
  let summary = [split ? parts.slice(1).join(': ') + '.' : '', ...sentences].filter(Boolean).slice(0, 3).join(' ');
  if (summary.length > 320) summary = summary.slice(0, 317).replace(/\s+\S*$/, '') + '…';
  if (!summary) summary = split ? parts.slice(1).join(': ') : clean;

  const words = `${clean} ${it.description || ''}`.replace(/[“”"'‘’(),.:;!?|–—\-\[\]]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w.toLowerCase()) && !/^\d+$/.test(w));
  const freq = new Map<string, number>();
  words.forEach((w, i) => freq.set(w, (freq.get(w) || 0) + 1 + (i < 12 ? 1 : 0) + (/^[A-Z\u0A80-\u0AFF]/.test(w) ? 0.5 : 0)));
  const kw = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w).filter((w, i, a) => a.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i);
  const base = it.focus === 'agri' ? ['Agriculture', 'Farmers'] : it.focus === 'industry' ? ['Industry', 'Business'] : [];
  const keywords = [...new Set([...kw.slice(0, 6), ...base, 'Gujarat'])].slice(0, 8);
  const tag = (w: string) => '#' + w.replace(/[^\p{L}\p{N}\p{M}]/gu, '');
  const hashtags = [...new Set(['#Gujarat', ...(it.focus === 'agri' ? ['#GujaratFarmers', '#APMC', '#Kheti'] : it.focus === 'industry' ? ['#GujaratIndustry', '#MakeInGujarat'] : []),
    ...(/rajkot|રાજકોટ/i.test(it.title) ? ['#Rajkot'] : []), ...keywords.slice(0, 4).map(tag), '#GujaratNews'])].slice(0, 8);
  const ageH = (Date.now() - it.published_at) / 3600e3;
  const score = Math.max(1, Math.min(10, Math.round(3 + it.priority * 0.45 + (ageH < 3 ? 1 : ageH > 24 ? -1 : 0))));
  const caption = lang === 'gu'
    ? `${headline}\n\n${summary}\n\nવધુ ગુજરાત સમાચાર માટે ફોલો કરો 🔔`
    : `${headline}\n\n${summary}\n\nFollow for live Gujarat agri & industry updates 🔔`;
  const person = /(નિમણૂક|નિયુક્ત|સન્માન|એવોર્ડ|શ્રદ્ધાંજલિ|અવસાન|બેસણું|જન્મદિવસ|appointed|award|honou?red|passes away|obituary|felicitat)/i.test(clean);
  const kh = splitHeadline(headline);
  return { headline, summary, keywords, hashtags, category: it.category, score, caption: headline, summarizer: 'extractive', kicker: kh.kicker, hook: kh.hook, person, yard: '', rates: [] };
}

// Publisher names that must never appear in Instagram output (frames, reels, captions, hashtags)
const KNOWN_SOURCES = ['Divya Bhaskar', 'DivyaBhaskar', 'Bhaskar English', 'Bhaskar', 'Sandesh', 'Gujarat Samachar', 'GujaratSamachar', 'Times of India', 'TOI', 'DeshGujarat', 'Desh Gujarat', 'Indian Express', 'TV9 Gujarati', 'TV9', 'GSTV', 'BBC Gujarati', 'BBC', 'ABP Asmita', 'News18', 'Zee 24 Kalak', 'VTV', 'Gujarat First', 'Google News', 'Google સમાચાર', 'દિવ્ય ભાસ્કર', 'ગુજરાત સમાચાર', 'DD News', 'ANI', 'PTI', 'Rakhewal Daily', 'Rakhewal', 'રખેવાળ', 'Abtak', 'AbtakMedia', 'અબતક', 'AajkaalDaily', 'Aajkaal', 'આજકાલ', 'Spark Today News', 'HiND News', 'S9 News', 'BS9 News', 'Khaas Khabar', 'Connect Gujarat', 'Western Times', 'Ahmedabad Mirror', 'NDTV'];
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function scrubSource(sm: Summary, publisher: string): Summary {
  const names = [...new Set([(publisher || '').replace(/[\s\-–|]+$/, ''), ...KNOWN_SOURCES].filter((n) => n && n.trim().length > 1))].sort((a, b) => b.length - a.length);
  const alt = names.map(esc).join('|');
  const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…' };
  const decode = (t: string) => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
  const clean = (t: string) => decode(t || '')
    .replace(/(તમને ગમતા વીડિયો અને મ્યુઝિકનો આનંદ માણો[^.।]*[.।]?|Enjoy the videos and music you love[^.]*\.?)/gi, '') // YouTube page boilerplate
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(new RegExp(`[(\\[]?\\s*(via|source|reported by|courtesy|સ્રોત|સૌજન્ય)\\s*[:\\-]?\\s*(${alt})\\s*[)\\]]?\\.?`, 'gi'), '')
    .replace(new RegExp(`(?<![\\p{L}\\p{M}])(${alt})(?![\\p{L}\\p{M}])`, 'giu'), '')
    .replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').replace(/\(\s*\)|\[\s*\]/g, '').replace(/[ \t]*[-–|:][ \t]*$/gm, '').trim();
  const flat = names.map((n) => n.replace(/\s+/g, '').toLowerCase());
  const isSource = (t: string) => flat.some((n) => t.replace(/[#\s]/g, '').toLowerCase().includes(n));
  return {
    ...sm,
    headline: sanitizeHeadline(clean(sm.headline)), summary: sanitizePosterText(clean(sm.summary)), caption: sanitizePosterText(clean(sm.caption)),
    ...(sm.kicker !== undefined || sm.hook !== undefined ? { kicker: sanitizeHeadline(clean(sm.kicker || '')), hook: sanitizeHeadline(clean(sm.hook || '')) } : {}),
    keywords: sm.keywords.filter((k) => !isSource(k)).map(clean).map(sanitizePosterText).filter(Boolean),
    hashtags: sm.hashtags.filter((h) => !isSource(h)),
  };
}

/** Provider chain (auto): Claude (primary) -> Gemini Paid Tier -> extractive. Never throws. */
// Claude budget guard (pipeline default): Claude writes the keyword-watch stories (Kalavad desk, it.tag set) up to CLAUDE_DAILY_MAX calls per
// UTC day; everything else, and anything over the cap, goes to Gemini Paid Tier. CLAUDE_ALL=1 lets Claude write every story.
const CLAUDE_DAILY_MAX = Number(process.env.CLAUDE_DAILY_MAX || 60);
export function claudeUnderCap(): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const [d, n] = String(kvGet('claude_day_count') || '').split(':');
  return (d === day ? Number(n) || 0 : 0) < CLAUDE_DAILY_MAX;
}
function claudeAllowed(it: In): boolean {
  if (!(it as any).tag && process.env.CLAUDE_ALL !== '1') return false;
  const day = new Date().toISOString().slice(0, 10);
  const [d, n] = String(kvGet('claude_day_count') || '').split(':');
  return (d === day ? Number(n) || 0 : 0) < CLAUDE_DAILY_MAX;
}
export function countClaude() {
  const day = new Date().toISOString().slice(0, 10);
  const [d, n] = String(kvGet('claude_day_count') || '').split(':');
  kvSet('claude_day_count', `${day}:${(d === day ? Number(n) || 0 : 0) + 1}`);
}

export async function summarize(it: In, lang: 'en' | 'gu', cfg: AiConfig, wsId: number): Promise<Summary> {
  // Non-Kalavad Gujarat stories stay extractive: Claude writes Kalavad, Gemini prepaid credits are not spent on the general portal.
  if (!(it as any).tag) return scrubSource(extractive(it, lang), it.publisher);
  for (const p of chain(cfg.provider)) {
    if (p === 'extractive') break;
    if (!provStatus(p).available) continue;
    if (p === 'claude' && cfg.provider !== 'claude' && !claudeAllowed(it)) continue;
    if (p === 'claude') countClaude();
    try {
      const s = p === 'gemini' ? await gemini(it, lang, cfg.geminiModel || GEMINI_DEFAULT) : await claude(it, lang, cfg.claudeModel);
      kvSet(`${p}_last_ok`, String(Date.now()));
      kvSet(`${p}_last_error`, '');
      return scrubSource(s, it.publisher);
    } catch (e: any) {
      const msg = String(e?.message || e).slice(0, 200);
      kvSet(`${p}_last_error`, msg);
      // Back off: 429 -> server retryDelay (min 60s); auth/billing/model errors -> 15 min
      const ms = e?.status === 429 ? Math.max(60e3, e.retryAfterMs || 0) : [400, 401, 402, 403, 404].includes(e?.status) ? 15 * 60e3 : e?.status === 503 ? 60e3 : 0;
      if (ms) kvSet(`${p}_down_until`, String(Date.now() + ms));
      log(wsId, 'warn', `${p === 'gemini' ? 'Gemini' : 'Claude'} unavailable (${msg})${ms ? ` → backing off ${Math.round(ms / 60e3)} min` : ''}`);
    }
  }
  return scrubSource(extractive(it, lang), it.publisher);
}

/** Keep only short, real yard names; drop model explanations. */
export function cleanYard(v: unknown): string {
  let y = String(v || '').trim().split(/[,(\-–—.]/)[0].trim();
  if (!y || y.length > 32 || y.split(/\s+/).length > 4) return '';
  if (/(નથી|ખાલી|લાગુ|empty|none|n\/a)/i.test(y)) return '';
  if (!/(યાર્ડ|apmc|એપીએમસી|yard|મંડી)/i.test(y)) return '';
  y = y.replace(/(યાર્ડ)\S+/, '$1').replace(/યાર્ડુ$/, 'યાર્ડ');
  return y;
}
