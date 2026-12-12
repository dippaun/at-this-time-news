/**
 * Caption core: prompts, faithfulness guards, composer and the Gemini call for rich Instagram captions (Gujarati).
 * Pure + dependency-free so the SAME file runs in the Node pipeline (lib/caption.ts) and in the Supabase Edge Function
 * (supabase/functions/caption-ai/core.ts is an identical copy: run `node scripts/sync-caption-core.mjs` after editing).
 * No secrets live here; the API key is always passed in by the caller and never logged.
 */
export const IG_LIMIT = 2200;
const SAFE_LIMIT = 2150; // keep a little under Instagram's hard cap
export type CaptionParts = { hook: string; body: string[]; points: string[]; cta: string; hashtags: string[] };
export type Rate = { commodity: string; min: number; max: number };
export type CapInput = {
  title: string; text: string; focus?: string; place?: string; handle?: string; location?: string;
  rates?: Rate[]; ratesDate?: string; yard?: string; seed?: number; publisher?: string;
};
export type Mode = 'generate' | 'expand' | 'shorter' | 'formal' | 'hashtags' | 'translate';

export const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
const DEFAULT_HANDLE = '@at_this_time_kalavad';
const DEFAULT_LOC = '📍 કાલાવડ, જામનગર';

// ---------- text helpers ----------
const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
export const asciiDigits = (s: string) => String(s || '').replace(/[૦-૯]/g, (d) => String(GU_DIGITS.indexOf(d)));
export const len = (s: string) => [...s].length;
const OTHER_INDIC = /[\u0600-\u06FF\u0900-\u0A7F\u0B00-\u0DFF]/; // Devanagari, Gurmukhi, Odia, Tamil, Telugu, Kannada, Malayalam, Sinhala (not Gujarati U+0A80-0AFF)
const oneLine = (s: string) => String(s || '').replace(/\s+/g, ' ').trim();
const stripMd = (s: string) => oneLine(String(s || '').replace(/[*_`#>]+/g, (m) => (m.includes('#') ? '#' : '')).replace(/^[-•\u2022\s]+/, ''));

function numbersIn(s: string): string[] {
  return (asciiDigits(s).match(/\d[\d,.]*\d|\d/g) || []).map((n) => n.replace(/,/g, '').replace(/\.$/, ''));
}
/** Every figure the model writes must exist in the source text/headline (no invented numbers). */
export function numbersOk(candidate: string, sourceHaystack: string): boolean {
  const hay = asciiDigits(sourceHaystack).replace(/,/g, '');
  return numbersIn(candidate).every((n) => hay.includes(n));
}
/** Quoted speech must be verbatim from the source. */
export function quotesOk(candidate: string, sourceHaystack: string): boolean {
  const hay = oneLine(sourceHaystack);
  for (const m of candidate.matchAll(/[“"„]([^”"“]{4,})[”"]/g)) if (!hay.includes(oneLine(m[1]))) return false;
  return true;
}
/** Scraped pages end with promo lines and unrelated "related headlines": cut the text at the first boilerplate marker so only the story itself is used. */
export function cleanSource(t: string): string {
  const s = String(t || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n');
  const m = s.search(/સબસ્ક્રાઇબ|સબસ્ક્રાઈબ|subscribe|વોટ્સએપ ગ્રૂ|વોટ્સએપ ચેનલ|whatsapp (group|channel)|જોડાઓ અમારા|follow us|વધુ વાંચો|આ પણ વાંચો|also read|related (news|stories)|download (our )?app|YOUTUBE\s*-/i);
  return (m >= 120 ? s.slice(0, m) : s).trim();
}
const scriptOk = (s: string) => !OTHER_INDIC.test(s);

const NAMES = ['Divya Bhaskar', 'DivyaBhaskar', 'Bhaskar', 'Sandesh', 'Gujarat Samachar', 'Times of India', 'DeshGujarat', 'Indian Express', 'TV9', 'GSTV', 'BBC', 'ABP', 'News18', 'Zee 24', 'VTV', 'Google News', 'દિવ્ય ભાસ્કર', 'ગુજરાત સમાચાર', 'સંદેશ', 'ગુજરાત સમાચાર', 'NDTV', 'PTI', 'ANI', 'Facebook', 'Instagram', 'YouTube'];
const reEsc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Remove any mention of the publisher / known outlets / URLs (posts are published under our own brand). */
export function scrubText(t: string, publisher = ''): string {
  const names = [...new Set([publisher.replace(/[\s\-–|]+$/, ''), ...NAMES].filter((n) => n && n.trim().length > 1))].sort((a, b) => b.length - a.length).map(reEsc);
  const alt = names.join('|');
  return String(t || '').replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(new RegExp(`[(\\[]?\\s*(via|source|reported by|courtesy|સ્રોત|સૌજન્ય)\\s*[:\\-]?\\s*(${alt})\\s*[)\\]]?\\.?`, 'gi'), '')
    .replace(new RegExp(`(?<![\\p{L}\\p{M}])(${alt})(?![\\p{L}\\p{M}])`, 'giu'), '')
    .replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}

// ---------- hashtags ----------
const BASE_TAGS = ['#atthistime', '#viralpost', '#NewsUpdate', '#Kalavad', '#કાલાવડ', '#Jamnagar', '#જામનગર', '#Gujarat', '#ગુજરાત', '#GujaratNews', '#ગુજરાતીસમાચાર', '#Saurashtra', '#સૌરાષ્ટ્ર', '#LocalNews', '#KalavadNews'];
const AGRI_TAGS = ['#Farmers', '#ખેડૂત', '#APMC', '#MandiBhav', '#મંડીભાવ', '#Agriculture', '#કૃષિ', '#GujaratFarmers'];
export function cleanTag(h: string): string {
  const t = String(h || '').trim().replace(/^#+/, '').replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
  return t && t.length <= 40 && !/^\d+$/.test(t) && scriptOk(t) ? `#${t}` : '';
}
export function buildHashtags(model: string[], opts: { focus?: string; publisher?: string; max?: number; min?: number } = {}): string[] {
  const max = opts.max ?? 25, min = opts.min ?? 15;
  const bad = (t: string) => scrubText(t, opts.publisher) !== t || NAMES.some((n) => t.toLowerCase().includes(n.replace(/\s+/g, '').toLowerCase()));
  const seen = new Set<string>(), out: string[] = [];
  const add = (h: string) => { const c = cleanTag(h); const k = c.toLowerCase(); if (c && !seen.has(k) && !bad(c)) { seen.add(k); out.push(c); } };
  ['#atthistime', '#viralpost', '#કાલાવડ', '#જામનગર', '#ગુજરાત', '#ગુજરાતીસમાચાર'].forEach(add); // brand + Gujarati-script reach tags always present
  (model || []).forEach((h) => { if (out.length < max - 3) add(h); });
  const pool = [...BASE_TAGS, ...(opts.focus === 'agri' ? AGRI_TAGS : [])];
  for (const h of pool) { if (out.length >= max) break; if (out.length < min || out.length < 18) add(h); }
  return out.slice(0, max);
}

// ---------- composer ----------
const CTAS = (h: string) => [
  `🔔 રોજ તાજા સ્થાનિક સમાચાર માટે ${h} ને ફોલો કરો\n💬 તમારો અભિપ્રાય કોમેન્ટમાં જણાવો\n📤 મિત્રો અને પરિવાર સાથે શેર કરો`,
  `👉 ${h} ને ફોલો કરો અને કાલાવડના દરેક સમાચાર સૌથી પહેલા મેળવો\n💬 આ અંગે તમે શું માનો છો? કોમેન્ટ કરો\n📲 વધુમાં વધુ શેર કરો`,
  `📣 કાલાવડની દરેક ખબર માટે ${h} સાથે જોડાયેલા રહો\n💬 કોમેન્ટમાં તમારો પ્રતિભાવ લખો\n🔁 શેર કરીને બીજાને જણાવો`,
];
export const defaultCta = (handle = DEFAULT_HANDLE, seed = 0) => CTAS(handle)[Math.abs(seed) % 3];

export function mandiBlock(rates?: Rate[], date?: string, yard?: string): string {
  const rows = (rates || []).filter((r) => r && r.commodity && Number(r.max) > 0).slice(0, 6);
  if (!rows.length) return '';
  const f = (n: number) => `₹${Math.round(Number(n)).toLocaleString('en-IN')}`;
  return `🌾 ${yard || 'કાલાવડ યાર્ડ'} બજાર ભાવ (૨૦ કિલો${date ? ` • ${date.split('-').reverse().join('-')}` : ''})\n` + rows.map((r) => `• ${r.commodity}: ${Number(r.min) > 0 && r.min !== r.max ? `${f(r.min)} – ${f(r.max)}` : f(r.max)}`).join('\n');
}

export function composeCaption(p: CaptionParts, o: { rates?: Rate[]; ratesDate?: string; yard?: string; location?: string; handle?: string; seed?: number; withMandi?: boolean; limit?: number }): string {
  const limit = o.limit ?? SAFE_LIMIT;
  const loc = o.location || DEFAULT_LOC;
  const cta = p.cta || defaultCta(o.handle, o.seed || 0);
  let body = [...p.body], points = [...p.points], tags = [...p.hashtags];
  const mandi = o.withMandi ? mandiBlock(o.rates, o.ratesDate, o.yard) : '';
  const build = () => [
    p.hook, ...body,
    points.length ? `📌 મુખ્ય મુદ્દા\n${points.map((x) => `• ${x}`).join('\n')}` : '',
    mandi, `${cta}\n${loc}`, tags.join(' '),
  ].filter(Boolean).join('\n\n');
  let s = build();
  // Trim to fit: extra hashtags (down to 15) -> extra bullets (down to 3) -> extra paragraphs (down to 2) -> last resort hard cut of body
  while (len(s) > limit && tags.length > 15) { tags.pop(); s = build(); }
  while (len(s) > limit && points.length > 3) { points.pop(); s = build(); }
  while (len(s) > limit && body.length > 2) { body.pop(); s = build(); }
  while (len(s) > limit && tags.length > 8) { tags.pop(); s = build(); }
  while (len(s) > limit && points.length > 1) { points.pop(); s = build(); }
  while (len(s) > limit && body.length > 1) { body.pop(); s = build(); }
  if (len(s) > limit && body.length) { const over = len(s) - limit + 1; body[0] = [...body[0]].slice(0, Math.max(40, len(body[0]) - over)).join('').replace(/\s+\S*$/, '') + '…'; s = build(); }
  return s;
}

/** Split a caption back into parts so edited/old captions can be re-used (best effort). */
export function parseCaption(caption: string): { text: string; tags: string[] } {
  const m = String(caption || '').match(/\n\s*\n((?:#[^\s#]+\s*)+)\s*$/);
  const tags = m ? (m[1].match(/#[^\s#]+/g) || []) : [];
  return { text: m ? caption.slice(0, m.index).trim() : String(caption || '').trim(), tags };
}

// ---------- prompts ----------
export function richness(text: string): 'rich' | 'medium' | 'thin' {
  const n = len(cleanSource(text));
  return n >= 900 ? 'rich' : n >= 350 ? 'medium' : 'thin';
}
const SCHEMA_PARTS = {
  type: 'OBJECT', required: ['hook', 'body', 'points', 'hashtags'],
  properties: { hook: { type: 'STRING' }, body: { type: 'ARRAY', items: { type: 'STRING' } }, points: { type: 'ARRAY', items: { type: 'STRING' } }, hashtags: { type: 'ARRAY', items: { type: 'STRING' } } },
};
const SCHEMA_TAGS = { type: 'OBJECT', required: ['hashtags'], properties: { hashtags: { type: 'ARRAY', items: { type: 'STRING' } } } };
const SCHEMA_EN = { type: 'OBJECT', required: ['english'], properties: { english: { type: 'STRING' } } };

const RULES = `HARD RULES
1. FACTS ONLY: use exclusively facts written in the SOURCE TEXT / HEADLINE below. Never invent or guess numbers, names, places, dates, causes, quotes, outcomes or "impact". If something is not in the source, leave it out. If the source is thin, write LESS (fewer, shorter paragraphs) rather than padding.
2. Every number, name, place and date you write must appear in the source exactly as given (Gujarati digits may stay Gujarati or be written as normal digits). No quotation marks unless the exact words are in the source.
3. NEVER mention, credit or hint at the news source, newspaper, channel, website, publisher, reporter agency, "via", "according to", "as reported" or any URL.
4. Language: Gujarati (ગુજરાતી script) only, with English only for hashtags and widely used English words. Never use Hindi/Devanagari or any other Indian script.
5. Instagram-native tone: short lines, warm and local, easy words, a few fitting emojis (not on every line). No clickbait that the story does not support. Never name an accused or victim unless the headline itself does; no communal or inflammatory language.
6. Do not repeat the same sentence in the paragraphs and the key points; key points are crisp facts/numbers.`;

export function buildPrompt(mode: Mode, i: CapInput, current = ''): { prompt: string; schema: any } {
  const rich = richness(i.text);
  const place = i.place || 'કાલાવડ';
  const ctx = `STORY HEADLINE: ${i.title}\nPLACE FOCUS: ${place} (Kalavad taluka, Jamnagar district, Gujarat)\nCATEGORY HINT: ${i.focus || 'local news'}\nSOURCE TEXT (the only allowed facts):\n"""\n${cleanSource(i.text).slice(0, 5500)}\n"""`;
  const agri = i.focus === 'agri' ? 'This is an agriculture story: explain what it means for farmers (khedut) of Kalavad/Jamnagar ONLY if the source supports it.' : '';
  const shape = {
    rich: 'hook: ONE scroll-stopping line starting with a fitting emoji; body: 4-5 short paragraphs (2-3 sentences each) telling the full story: who, what, where, when, why, and what it means for Kalavad and local people (only what the source supports); points: 4-6 bullets with the key facts and numbers; hashtags: 18-25 (at least 8 in Gujarati script, all directly about this story, its place, topic or Kalavad/Jamnagar; no invented tag words).',
    medium: 'hook: ONE scroll-stopping line starting with a fitting emoji; body: 3 short paragraphs (who, what, where, when, why; local impact only if the source supports it); points: 3-4 bullets with key facts/numbers; hashtags: 16-22.',
    thin: 'The source is thin. hook: ONE line starting with a fitting emoji; body: 1-2 short paragraphs restating ONLY the known facts (do not pad); points: 2-3 bullets of the known facts; hashtags: 15-18.',
  }[rich];
  const head = `You write Instagram captions for "At This Time", a local news page for Kalavad (Jamnagar, Gujarat). Audience: Kalavad people, farmers and families. Output a JSON object only.\n\n${RULES}\n${agri}\n\n${ctx}\n`;
  if (mode === 'hashtags') return { prompt: `${head}\nTASK: Give 20-25 relevant hashtags (at least 8 in Gujarati script, the rest English, no spaces, each starting with #) for this story: place (Kalavad, Jamnagar), topic, and reach tags. Do not use the news source or any outlet name. JSON: {"hashtags": [...]}`, schema: SCHEMA_TAGS };
  if (mode === 'translate') return { prompt: `You translate Gujarati news headlines into natural, concise English (max 16 words) without adding facts, names or numbers that are not in the Gujarati text. Do not mention any news outlet.\nGujarati heading: ${i.title}\nJSON: {"english": "..."}`, schema: SCHEMA_EN };
  const cur = current ? `\nCURRENT CAPTION (for reference; keep it faithful to the SOURCE TEXT):\n"""\n${current.slice(0, 3500)}\n"""\n` : '';
  const task: Record<string, string> = {
    generate: `TASK: Write the caption parts. ${shape}`,
    expand: `TASK: EXPAND the current caption with more detail drawn ONLY from the source text (more facts, context, local impact if supported). ${rich === 'thin' ? 'The source is thin so add little or nothing new; never pad.' : 'Aim for 4-5 fuller paragraphs and 5-7 key points.'} hashtags: 18-25. hook starts with an emoji.`,
    shorter: 'TASK: Rewrite the current caption SHORTER and punchier: hook (emoji) + max 2 short paragraphs + 3 key points + 12-15 hashtags. Keep only the most important facts.',
    formal: `TASK: Rewrite the caption in a formal, neutral newsroom tone (no slang, minimal emojis: only the hook may have one, bullets start plainly). Keep every fact faithful to the source. ${shape}`,
  };
  return { prompt: `${head}${cur}\n${task[mode] || task.generate}\nJSON: {"hook": "...", "body": ["para1", "para2", ...], "points": ["...", ...], "hashtags": ["#...", ...]}`, schema: SCHEMA_PARTS };
}

// ---------- Gemini ----------
export class GeminiError extends Error { constructor(msg: string, public status = 0) { super(msg); } }
export async function geminiJson(o: { key: string; prompt: string; schema: any; models?: string[]; temperature?: number; maxTokens?: number; before?: () => Promise<void>; timeoutMs?: number }): Promise<{ json: any; model: string }> {
  let last: any;
  const models = (o.models && o.models.length ? o.models : MODELS);
  for (const model of [...new Set(models)]) {
    try {
      if (o.before) await o.before();
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': o.key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: o.prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: o.temperature ?? 0.35, maxOutputTokens: o.maxTokens ?? 3000, responseSchema: o.schema } }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 50000),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new GeminiError(String(j?.error?.message || `HTTP ${r.status}`).slice(0, 200), r.status);
      const text = (j.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
      const m = text.match(/\{[\s\S]*\}/); if (!m) throw new GeminiError('no JSON in response', 0);
      return { json: JSON.parse(m[0]), model };
    } catch (e: any) {
      last = e;
      const st = e.status || 0;
      if (st === 401 || st === 403) break; // bad/blocked key: stop
      // 429 = free-tier quota is per model, so the next model may still have room; 404/5xx/bad JSON also fall through to the next model
      if (!(st === 429 || st === 404 || st === 503 || st === 500 || !st)) break;
    }
  }
  throw last;
}

// ---------- validation of model output ----------
export type Built = { parts: CaptionParts; caption: string; notes: string[] };
export function sanitizeParts(raw: any, i: CapInput, o: { headline?: string } = {}): { parts: CaptionParts; notes: string[] } | null {
  const notes: string[] = [];
  const hay = `${i.title}\n${cleanSource(i.text)}\n${o.headline || ''}`;
  const pub = i.publisher || '';
  const okLine = (s: string) => !!s && scriptOk(s) && numbersOk(s, hay) && quotesOk(s, hay) && !/https?:|www\./i.test(s);
  const fix = (s: any) => scrubText(stripMd(String(s || '')), pub);
  let hook = fix(raw?.hook);
  if (!okLine(hook)) { notes.push('hook dropped'); hook = ''; }
  const body = (Array.isArray(raw?.body) ? raw.body : []).map(fix).filter((s: string) => { const ok = len(s) >= 15 && okLine(s); if (!ok && s) notes.push('paragraph dropped'); return ok; });
  const points = (Array.isArray(raw?.points) ? raw.points : []).map(fix).filter((s: string) => { const ok = len(s) >= 6 && okLine(s); if (!ok && s) notes.push('point dropped'); return ok; });
  // de-duplicate bullets that merely repeat a paragraph sentence
  const uniq = points.filter((p: string, idx: number, a: string[]) => a.findIndex((x) => x === p) === idx).slice(0, 7);
  if (!body.length && !uniq.length) return null;
  if (!hook) hook = `📰 ${oneLine(o.headline || i.title)}`;
  const tags = buildHashtags(Array.isArray(raw?.hashtags) ? raw.hashtags : [], { focus: i.focus, publisher: pub });
  return { parts: { hook, body: body.slice(0, 6), points: uniq, cta: '', hashtags: tags }, notes };
}

export function wantsMandi(i: CapInput) { return !!(i.rates && i.rates.length) && /(યાર્ડ|એપીએમસી|મંડી|બજાર ભાવ|બજારભાવ|જણસી|કપાસ|મગફળી|જીરું|ઘઉં|apmc|mandi|market yard)/i.test(`${i.title} ${(i.text || '').slice(0, 800)}`); }

export function finish(parts: CaptionParts, i: CapInput): Built {
  parts.cta = defaultCta(i.handle, i.seed || 0);
  const caption = composeCaption(parts, { rates: i.rates, ratesDate: i.ratesDate, yard: i.yard, location: i.location, handle: i.handle, seed: i.seed, withMandi: wantsMandi(i) });
  return { parts, caption, notes: [] };
}

/** Thin-source fallback: no AI, only what the story already says. */
export function thinCaption(i: CapInput, headline: string, summary: string): Built {
  const h = oneLine(headline || i.title), sm = oneLine(summary);
  const body = sm && sm !== h ? [scrubText(sm, i.publisher)] : [];
  const parts: CaptionParts = { hook: `📰 ${scrubText(h, i.publisher)}`, body, points: [], cta: '', hashtags: buildHashtags([], { focus: i.focus, publisher: i.publisher, min: 15 }) };
  return finish(parts, i);
}
