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
  avoid?: string[]; variant?: number; // previous outputs the model must not repeat; click counter (fresh variant per click)
};
export type Mode = 'generate' | 'expand' | 'shorter' | 'formal' | 'hashtags' | 'translate';

export const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest']; // Gemini Paid Tier 1 text models (fallback writer)
const DEFAULT_HANDLE = '@at_this_time_kalavad';
const DEFAULT_LOC = '📍 કાલાવડ, જામનગર';

// ---------- text helpers ----------
const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
export const asciiDigits = (s: string) => String(s || '').replace(/[૦-૯]/g, (d) => String(GU_DIGITS.indexOf(d)));
export const len = (s: string) => [...s].length;
const OTHER_INDIC = /[\u0600-\u06FF\u0900-\u0A7F\u0B00-\u0DFF]/; // Devanagari, Gurmukhi, Odia, Tamil, Telugu, Kannada, Malayalam, Sinhala (not Gujarati U+0A80-0AFF)
const oneLine = (s: string) => String(s || '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
  .replace(/[\u00A0\u2000-\u200A\u202F\u3000]/g, ' ')
  .replace(/\u2026/g, '...').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, '-').replace(/[\u0964\u0965]/g, '.')
  .replace(/\s+/g, ' ').trim();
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
1. FACTS ONLY: use exclusively facts written in the SOURCE TEXT / HEADLINE below. Never invent or guess numbers, names, places, dates, causes, quotes, outcomes or "impact". If something is not in the source, leave it out. Never pad with invented facts. When a task asks for a longer caption and the source is thin, add length ONLY by structure (paragraph breaks, key points, a short intro/closing line that restates the known facts in other words, neutral questions to the reader) and by rephrasing - never by new facts. Do not claim popularity, success, discussion, records, quality grades or reactions of people unless the source says so.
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
  const avoid = (i.avoid || []).filter(Boolean).slice(-3);
  const v = Math.abs(Number(i.variant || 0));
  const noRepeat = avoid.length ? `\nDO NOT REPEAT: the editor already saw the outputs below. Write a clearly DIFFERENT version: a new hook, different wording and sentence order, a different structure. Do not copy sentences from them.\n${avoid.map((a, k) => `--- previous output ${k + 1} ---\n${a.slice(0, 2500)}\n`).join('\n')}\n` : '';
  const angles = ['open with the place and what happened', 'open with the most striking detail of the story', 'open with a question to the reader about the story (no new facts)', 'open with who it matters to (only as the source supports)', 'open with a short scene-setting line built only from the known facts'];
  const variation = mode === 'formal' ? `\nVARIATION #${v + 1}: use a different formal headline style and paragraph order than before.\n` : `\nVARIATION #${v + 1}: ${angles[v % angles.length]}.\n`;
  if (mode === 'hashtags') return { prompt: `${head}\nTASK: Give 20-25 relevant hashtags (at least 8 in Gujarati script, the rest English, no spaces, each starting with #) for this story: place (Kalavad, Jamnagar), topic, and reach tags. Do not use the news source or any outlet name.${current ? `\nCURRENT HASHTAGS: ${current.slice(0, 800)}\nReturn a DIFFERENT mix: keep the brand/place tags, replace at least half of the other tags with other relevant ones (topic synonyms, Gujarati-script variants, related local tags).` : ''}${avoid.length ? `\nALREADY USED SETS (make a new mix unlike these):\n${avoid.join('\n').slice(0, 2000)}` : ''}\nJSON: {"hashtags": [...]}`, schema: SCHEMA_TAGS };
  if (mode === 'translate') return { prompt: `You translate Gujarati news headlines into natural, concise English (max 16 words) without adding facts, names or numbers that are not in the Gujarati text. Do not mention any news outlet.\nGujarati heading: ${i.title}\n${avoid.length ? `Previous translations (give a different natural wording, e.g. another headline style, without changing the meaning):\n${avoid.join('\n')}\n` : ''}JSON: {"english": "..."}`, schema: SCHEMA_EN };
  const cur = current ? `\nCURRENT CAPTION (the text in the editor now; rewrite it as the task says, stay faithful to the SOURCE TEXT):\n"""\n${current.slice(0, 3500)}\n"""\n` : '';
  const thinNote = rich === 'thin' ? ' The source is thin: use ONLY the known facts; get the requested length from structure and rephrasing, never from new facts.' : '';
  const task: Record<string, string> = {
    generate: `TASK: Write a DETAILED, well-structured caption. hook: ONE scroll-stopping line starting with a fitting emoji; body: ${rich === 'rich' ? '4-5' : '3-4'} paragraphs, each with a clear role: (1) what happened, (2) where / who, (3) the details the source gives, (4) a closing line for local readers that adds no new facts; points: ${rich === 'rich' ? '4-6' : '3-5'} bullets with the key facts; hashtags: 18-25 (at least 8 in Gujarati script).${thinNote}`,
    expand: `TASK: EXPAND: write a LONGER and more structured caption than the CURRENT CAPTION. hook: ONE line starting with a fitting emoji; body: 4-5 paragraphs organised as: what happened, where and who, the details from the source, why it matters locally (only if supported), a closing line; points: 5-7 bullets (key facts, each phrased differently from the paragraphs); hashtags: 20-25. It must be clearly longer than the current caption.${thinNote}`,
    shorter: 'TASK: Make it SHORT. The result must be clearly shorter than the CURRENT CAPTION (aim for about half its length). hook: ONE short line (emoji allowed); body: exactly ONE short paragraph of 1-2 sentences with the single most important fact; points: none (empty array); hashtags: at most 10. Do not copy the current caption.',
    formal: `TASK: Rewrite in a formal NEWSROOM tone: neutral, factual, third-person news-report Gujarati as a newspaper would print it; no slang, no casual phrases, no emojis anywhere (not even in the hook), no exclamation marks, no questions to the reader; hook is a plain formal headline line. Keep every fact faithful to the source. body: 2-3 paragraphs; points: 3-4 plain bullets; hashtags: 15-20. The tone must be clearly different from the current caption.`,
  };
  return { prompt: `${head}${cur}${noRepeat}${variation}\n${task[mode] || task.generate}\nJSON: {"hook": "...", "body": ["para1", "para2", ...], "points": ["...", ...], "hashtags": ["#...", ...]}`, schema: SCHEMA_PARTS };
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

// ---------- Claude (primary Gujarati writer when an Anthropic key is configured) ----------
// Newest live Sonnet first (checked against /v1/models on 2026-12-18), then the previous Sonnet, then Haiku. Gemini is the automatic fallback.
export const CLAUDE_MODELS = ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001'];
export async function claudeJson(o: { key: string; prompt: string; models?: string[]; temperature?: number; maxTokens?: number; timeoutMs?: number }): Promise<{ json: any; model: string }> {
  let last: any;
  for (const model of (o.models && o.models.length ? o.models : CLAUDE_MODELS)) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': o.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: Math.min(8000, Math.max(1500, (o.maxTokens ?? 2000) * 2)), ...(/claude-(3|[a-z]+-4)/.test(model) ? { temperature: Math.min(1, o.temperature ?? 0.35) } : {}), // Claude 5.x rejects temperature
          messages: [{ role: 'user', content: o.prompt + '\nReturn ONLY the JSON object (no markdown fences, no commentary).' }] }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 60000),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new GeminiError(String(j?.error?.message || `HTTP ${r.status}`).slice(0, 200), r.status);
      const text = (j.content || []).map((c: any) => c.text || '').join('');
      const m = text.match(/\{[\s\S]*\}/); if (!m) throw new GeminiError('no JSON in response', 0);
      return { json: JSON.parse(m[0]), model };
    } catch (e: any) {
      last = e;
      if (e.status === 401 || e.status === 403) break; // bad key / no credit: stop, the caller falls back to Gemini
    }
  }
  throw last;
}
/** Claude first (if claudeKey), then Gemini (if key). Same return shape as geminiJson. */
export async function aiJson(o: { claudeKey?: string; key?: string; prompt: string; schema: any; models?: string[]; temperature?: number; maxTokens?: number; before?: () => Promise<void>; timeoutMs?: number }): Promise<{ json: any; model: string }> {
  if (o.claudeKey) {
    try { return await claudeJson({ key: o.claudeKey, prompt: o.prompt, temperature: o.temperature, maxTokens: o.maxTokens, timeoutMs: o.timeoutMs }); }
    catch (e) { if (!o.key) throw e; }
  }
  if (!o.key) throw new GeminiError('no AI key configured', 0);
  return geminiJson({ ...o, key: o.key });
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
  parts.cta = parts.cta || defaultCta(i.handle, i.variant ?? i.seed ?? 0);
  const caption = composeCaption(parts, { rates: i.rates, ratesDate: i.ratesDate, yard: i.yard, location: i.location, handle: i.handle, seed: i.seed, withMandi: wantsMandi(i) });
  return { parts, caption, notes: [] };
}


// ---------- source selection ----------
const JUNK = /^\s*(તમને ગમતા વીડિયો|enjoy the videos and music you love|your description\s*$|divyabhaskar\s*$)/i;
/** Pick the real story text: scraped bodies are sometimes platform boilerplate (a YouTube default description, the outlet name, only hashtags).
 *  Then the story title / summary carry the facts, so they are used instead. Always include title + summary when the body is thin. */
export function pickSource(p: { body?: string | null; excerpt?: string | null; title?: string | null; summary?: string | null; headline?: string | null }): string {
  const clean = (x: any) => cleanSource(String(x || '').trim());
  const useful = (x: string) => !!x && !JUNK.test(x) && x.replace(/#[^\s#]+/g, '').replace(/\.\.\./g, '').trim().length >= 25;
  let body = clean(p.body), ex = clean(p.excerpt);
  if (!useful(body)) body = '';
  if (!useful(ex)) ex = '';
  let text = body.length >= ex.length ? body : ex;
  const extra = [clean(p.title), clean(p.summary)].filter((x) => x && !text.includes(x));
  if (len(text) < 350) text = [text, ...extra].filter(Boolean).join('\n');
  if (!text) text = [clean(p.headline), clean(p.summary)].filter(Boolean).join('\n');
  return text.trim();
}

/** Word-overlap similarity of the prose part of two captions (hashtags ignored), 0..1. */
export function similarity(a: string, b: string): number {
  const words = (s: string) => new Set(parseCaption(s).text.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1));
  const A = words(a), Bs = words(b);
  if (!A.size || !Bs.size) return 0;
  let n = 0; for (const w of A) if (Bs.has(w)) n++;
  return n / Math.min(A.size, Bs.size);
}
const EMOJI = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;
const FORMAL_CTAS = (h: string) => [
  `કાલાવડના તાજા સમાચાર માટે ${h} ને ફોલો કરો.\nતમારો અભિપ્રાય કોમેન્ટ વિભાગમાં જણાવો. સમાચાર શેર કરો.`,
  `સ્થાનિક સમાચારની નિયમિત માહિતી માટે ${h} સાથે જોડાયેલા રહો.\nઆ સમાચાર અંગેનો પ્રતિભાવ કોમેન્ટમાં આપો.`,
];
/** Mode-specific shaping after the fact guards: length/structure per button, tone, fresh CTA per click. */
export function shapeForMode(parts: CaptionParts, mode: Mode, i: CapInput): CaptionParts {
  const v = Math.abs(Number(i.variant ?? i.seed ?? 0));
  const p: CaptionParts = { ...parts, body: [...parts.body], points: [...parts.points], hashtags: [...parts.hashtags] };
  if (mode === 'shorter') {
    p.body = p.body.slice(0, 1);
    if (p.body[0] && len(p.body[0]) > 260) { const cut = [...p.body[0]].slice(0, 260).join(''); const m = cut.search(/[।.!?][^।.!?]*$/); p.body[0] = (m > 60 ? cut.slice(0, m + 1) : cut.replace(/\s+\S*$/, '')).trim(); }
    p.points = p.points.slice(0, 2).map((x) => ([...x].length > 90 ? [...x].slice(0, 90).join('').replace(/\s+\S*$/, '') + '…' : x));
    if (p.points.length && len(p.body.join('')) > 160) p.points = [];
    p.hashtags = p.hashtags.slice(0, 10);
  } else if (mode === 'formal') {
    const strip = (s: string) => s.replace(EMOJI, '').replace(/!+/g, '.').replace(/\s{2,}/g, ' ').trim();
    p.hook = strip(p.hook); p.body = p.body.map(strip); p.points = p.points.map(strip);
    p.cta = FORMAL_CTAS(i.handle || DEFAULT_HANDLE)[v % 2];
  }
  if (!p.cta) p.cta = defaultCta(i.handle, v);
  return p;
}

/** Thin-source fallback: no AI, only what the story already says. */
export function thinCaption(i: CapInput, headline: string, summary: string): Built {
  const h = oneLine(headline || i.title), sm = oneLine(summary);
  const body = sm && sm !== h ? [scrubText(sm, i.publisher)] : [];
  const parts: CaptionParts = { hook: `📰 ${scrubText(h, i.publisher)}`, body, points: [], cta: '', hashtags: buildHashtags([], { focus: i.focus, publisher: i.publisher, min: 15 }) };
  return finish(parts, i);
}
