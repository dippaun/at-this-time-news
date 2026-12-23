// media-ai: reference-grounded Kalavad draft photos ("Deep ફોટો" / Remake Photo) and automated news-to-draft generation.
// Auth: signed-in editor/admin JWT, OR service mode via x-sync-secret (same SHA-256 as pipeline-sync) / service-role bearer.
// 1. Load photo_reference_index.json from private bucket kalavad-photo-refs (service role).
// 2. Match headline + summary + body to a Gujarat beat; fetch 1–2 reference JPEGs as Gemini inlineData style guides only.
// 3. Gemini image (gemini-3.1-flash-image, fallback gemini-3-pro-image) generates a NEW original photo even when POSTER_MODE=template.
// 4. Upload to post-media/ai/ref-<postId>-<ts>.jpg. Never publish a reference photo or a third-party publisher photo.
// Editor calls return a preview URL. apply:true or service mode with post_id persists posts.media_override.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import { Image, decode } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
import { INDEX_PATH, REF_BUCKET, groundingPrompt, matchPhotoRefs, type PhotoIndex } from '../_shared/photo-refs.ts';
import { isFreshNews, skipReason } from '../_shared/news-age.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-sync-secret',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
const LIMITS = { perMinute: 3, perHour: 20, globalPerMinute: 8 };
const TEXT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest']; // Gemini Paid Tier 1 text models
const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-3-pro-image']; // Gemini Paid Tier 1: fast + crisp first, Pro fallback
const STYLE_SHORT = 'Photorealistic documentary photo, authentic rural Gujarat Saurashtra India village, Indian farmers, Indian vehicles, natural Indian sunlight. People from behind or far away. No text, no signs, no logos, no thermometers, no Fahrenheit, no Western architecture, no US police cars, no English billboards.';
const STYLE = 'Photorealistic documentary news photograph, Canon EOS R5 35mm, natural Indian daylight, authentic rural Gujarat / Saurashtra village in India: Indian village streets, Indian farmers and villagers, Gujarat farmland, Indian tractors and two-wheelers, Indian government offices schools hospitals or temples, Saurashtra dryland cotton or groundnut fields, Indian monsoon summer or winter sunlight. Ordinary Indian villagers only from behind or far away, faces not visible. Absolutely no text, letters, numbers, signage, number plates, logos, watermarks, thermometers, or temperature displays. Forbidden: Western US or European architecture, American suburbs, Western police cars or ambulances, US road signs, English billboards, Fahrenheit, snow scenes. Not illustration, not 3D render, not CGI, not stock-photo glossy.';
const WESTERN_STOCK = /\b(usa|u\.s\.a\.?|united states|america|american|fahrenheit|new york|nyc|california|texas|chicago|florida|london|paris|europe|european|canada|canadian|australia|midwest|suburban|nypd|usps|yellow cab|school bus|fire hydrant|stars and stripes|capitol hill|washington dc)\b|°\s*f\b|\b\d+\s*°\s*f\b|\bthermometers?\b|\b(snow|snowy|blizzard|skiing)\b/i;
const INDIA_META = /\b(india|indian|gujarat|gujarati|saurashtra|rajkot|jamnagar|kalavad|bharat|desi|sari|saree|kurta|dhoti|auto[- ]?rickshaw|tuk[- ]?tuk|monsoon)\b/i;
const westernStockReject = (meta: string, country = '') => {
  const blob = `${meta || ''} ${country || ''}`.replace(/\s+/g, ' ').trim();
  if (!blob) return false;
  if (WESTERN_STOCK.test(blob)) return true;
  return /\b(united states|usa|u\.s\.a\.?|canada|united kingdom|england|australia|germany|france)\b/i.test(country);
};
const rewriteUnsafeStockQuery = (q: string) => String(q || '').replace(/\bthermometers?\b/gi, 'summer heat sun').replace(/\btemperatures?\b/gi, 'summer heat').replace(/\bfahrenheit\b/gi, ' ').replace(/\bcelsius\b/gi, ' ').replace(/\s+/g, ' ').trim();
const indiaAnchorQuery = (q: string) => {
  const rewritten = rewriteUnsafeStockQuery(q);
  if (!rewritten || /^(temperature|temperatures|thermometer|thermometers|weather|heat|cold|hot)$/i.test(rewritten)) return 'Indian weather heat sun rural Gujarat village India';
  if (/\b(india|indian|gujarat|saurashtra)\b/i.test(rewritten)) return rewritten;
  return `${rewritten} rural Gujarat village India`;
};
const indiaAnchorQueries = (queries: string[]) => [...new Set(queries.map((q) => indiaAnchorQuery(q)).filter((q) => q.length > 2))];
const indiaAiPrompt = (prompt: string, short = false) => {
  const body = String(prompt || 'rural Gujarat village street with Indian farmers').replace(/\s+/g, ' ').trim();
  const anchored = /\b(gujarat|saurashtra|india|indian)\b/i.test(body) ? body : `${body}, authentic rural Gujarat Saurashtra India`;
  return `${anchored}. ${short ? STYLE_SHORT : STYLE}`;
};
function rankStockMeta<T>(items: T[], metaOf: (item: T) => { text: string; country?: string }): T[] {
  const ok = items.filter((item) => { const m = metaOf(item); return !westernStockReject(m.text, m.country || ''); });
  const indian = ok.filter((item) => INDIA_META.test(metaOf(item).text));
  const rest = ok.filter((item) => !INDIA_META.test(metaOf(item).text));
  return [...indian, ...rest];
}
const clean = (s: string) => String(s || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
const timeout = (ms: number) => AbortSignal.timeout(ms);
let diag: string[] = []; // per-request provider statuses (no secrets), returned on failure
let geoOk = true; // false => reject aerial/satellite/map/cityscape/lake stock photos (story is not about weather/city/flood)
const CREDITS_COOLDOWN_MS = 15 * 60 * 1000;
const AUTO_POST_COOLDOWN_MS = 6 * 60 * 60 * 1000;
let creditsDownUntil = 0;
class GeminiCreditsError extends Error {
  status = 402;
  constructor(message = 'Gemini prepaid credits are depleted') { super(message); }
}
const billingText = (status: number, body: string) => status === 402 || /prepayment credits are depleted|credits are depleted|billing|payment required/i.test(body);
async function readGeminiFailure(r: Response, label: string): Promise<never | void> {
  const body = await r.text().catch(() => '');
  diag.push(`${label} ${r.status}`);
  if (billingText(r.status, body)) {
    creditsDownUntil = Date.now() + CREDITS_COOLDOWN_MS;
    throw new GeminiCreditsError('Your prepayment credits are depleted');
  }
}
function storyFacts(p: any, b: any): string {
  const excerpt = String(p?.excerpt ?? '');
  const body = String(p?.body ?? '');
  const story = body && body.length > excerpt.length ? body : excerpt;
  return clean(`${p?.summary || b?.summary || ''} ${story || b?.body || ''}`);
}
function overrideUrl(p: any): string {
  const mo = p?.media_override;
  if (mo && typeof mo === 'object' && mo.url) return String(mo.url);
  if (typeof mo === 'string') { try { const o = JSON.parse(mo); return String(o?.url || ''); } catch { return ''; } }
  return '';
}
function hasExistingPhoto(p: any): boolean {
  const src = String(p?.media_override?.source || '');
  const url = overrideUrl(p) || String(p?.story_image || '');
  if (src && !['ai', 'ai-ref', ''].includes(src)) return true; // manual upload / editor photo
  return /\/storage\/v1\/object\/public\/post-media\/ai\/ref-/.test(url) || src === 'ai-ref' || src === 'ai';
}
/** Admin red queue: status=rejected + validation.ok=false + no override. */
function isNoContentPost(p: any): boolean {
  if (!p || String(p.status || '') !== 'rejected') return false;
  let v = p.validation;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  return !!(v && v.ok === false && !v.override);
}

const SCENES: Record<string, string> = {
  agri: 'farm field with ripe crops in Saurashtra, Gujarat, a farmer seen from behind', Crime: 'police jeep parked outside a small-town police station in Gujarat at dusk, no faces',
  Weather: 'monsoon clouds over a village road in Saurashtra, Gujarat', Health: 'corridor of a government hospital in a Gujarat town, no faces',
  Education: 'village school classroom with wooden benches in Gujarat', Politics: 'taluka panchayat office building in a Gujarat town', default: 'main bazaar street of a small Saurashtra town in Gujarat, people far away',
};
/** Fallback when Gemini cannot write the prompt: English only (Pollinations does not understand Gujarati). */
function fallbackPrompt(focus: string, category: string) {
  const s = SCENES[focus] || SCENES[category] || SCENES.default;
  return indiaAiPrompt(`Documentary news photograph of a ${s}, Kalavad, Jamnagar district, natural daylight. No text, signs or logos.`);
}
async function aiPrompt(key: string, head: string, text: string, variant: number, allowCooldownBypass = false): Promise<string | null> {
  const ask = `For this Gujarat news headline, write ONE English sentence (max 30 words) describing a photorealistic news photograph of the SPECIFIC subject of THAT story (the exact crop, product, vehicle, building, place or event named), set in authentic rural Gujarat / Saurashtra, India: Indian village streets, Indian farmers or villagers, Gujarat farmland, Indian vehicles, Indian government offices schools hospitals or temples, Saurashtra dryland cotton or groundnut fields, Indian monsoon summer or winter sunlight. Never a generic street or field scene. Forbidden: Western US or European architecture, American suburbs, Western police cars or ambulances, US road signs, English billboards, Fahrenheit, thermometers, or any temperature display. No text, signs, logos, watermarks or identifiable faces (people only from behind or far away). Never show officials, politicians or named persons. ${variant ? `Choose a different camera angle or moment than the obvious one (variant ${variant}).` : ''} Return JSON {"prompt": string}.\n\nHeadline: ${head}\nFacts: ${text.slice(0, 900)}`;
  if (!allowCooldownBypass && Date.now() < creditsDownUntil) throw new GeminiCreditsError();
  for (const m of TEXT_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: timeout(25000),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: ask }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.6, maxOutputTokens: 1200 } }) });
      if (!r.ok) { await readGeminiFailure(r, `text ${m}`); continue; }
      const j: any = await r.json();
      creditsDownUntil = 0;
      const p = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}').prompt;
      if (p && String(p).length > 20) return clean(String(p)).slice(0, 300);
    } catch (e) { if (e instanceof GeminiCreditsError) throw e; /* next model */ }
  }
  return null;
}
// POSTER_MODE=legacy_gemini re-enables the Gemini image models; default 'template' never calls them (Edge Function secret POSTER_MODE).
const legacyGeminiImages = () => String(Deno.env.get('POSTER_MODE') || 'template').trim().toLowerCase() === 'legacy_gemini';
async function geminiImage(key: string, prompt: string, allowCooldownBypass = false): Promise<{ bytes: Uint8Array; type: string; model: string } | null> {
  if (!legacyGeminiImages()) return null;
  if (!allowCooldownBypass && Date.now() < creditsDownUntil) throw new GeminiCreditsError();
  for (const m of IMAGE_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: timeout(45000),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `${indiaAiPrompt(prompt)} Landscape 5:4.` }] }], generationConfig: { responseModalities: ['IMAGE'] } }) });
      if (!r.ok) { await readGeminiFailure(r, `image ${m}`); continue; }
      const j: any = await r.json();
      creditsDownUntil = 0;
      const part = (j.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data);
      if (part) return { bytes: Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0)), type: part.inlineData.mimeType || 'image/png', model: m };
    } catch (e) { if (e instanceof GeminiCreditsError) throw e; /* next */ }
  }
  return null;
}
async function pollinations(prompt: string, seed: number): Promise<{ bytes: Uint8Array; type: string } | null> {
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(indiaAiPrompt(prompt, true).slice(0, 700))}?width=1280&height=1024&nologo=true&model=flux&seed=${seed}`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { accept: 'image/*' }, signal: timeout(45000) });
      const ct = r.headers.get('content-type') || '';
      if (r.ok && ct.startsWith('image/')) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length > 8000) return { bytes: b, type: ct.split(';')[0] }; }
      diag.push(`pollinations ${r.status}`); await r.body?.cancel().catch(() => {});
    } catch (e) { diag.push(`pollinations ${String((e as Error).name)}`); }
    await new Promise((res) => setTimeout(res, 4000 + i * 3000));
  }
  return null;
}


// ---------- Gujarati -> English visual keywords (Deep: "convert it into English first, then find relatable image") ----------
// a) Gemini text keywords (when the key works), b) Claude Haiku if ANTHROPIC_API_KEY is set,
// c) FREE Google Translate (no key): translate_a/t dict-chrome-ex, then clients5, then translate_a/single gtx.
// Then strip specific local place names + news filler, ALWAYS anchor queries to rural Gujarat / India, and rewrite
// generic "temperature" / "thermometer" so stock search cannot return a US Fahrenheit photo.
const GUJ = /[\u0A80-\u0AFF]/;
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
const GEO_TOPIC = /\b(flood|flooding|cyclone|aerial|city|lake|dam|river|coast|beach|map)\b/i;
const AERIAL_TITLE = /aerial|satellite|skyline|cityscape|view of|\bmap\b|\blake\b|panorama|from above|bird.?s eye/i;
function visualQueriesFromEnglish(english: string): { queries: string[]; geo: boolean } {
  const words = String(english || '').toLowerCase().replace(/[^a-z\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean);
  const uniq = [...new Set(words.filter((w) => w.length > 2 && !PLACES.has(w) && !FILLER.has(w)))];
  const cleaned = uniq.join(' ');
  const expansions = TOPIC_EXPANSIONS.filter(([re]) => re.test(cleaned)).flatMap(([, qs]) => qs);
  const queries = indiaAnchorQueries([...new Set([...expansions, cleaned, uniq.slice(0, 3).join(' '), uniq.slice(0, 2).join(' ')].map((q) => q.trim()).filter((q) => q.length > 2))]);
  return { queries, geo: GEO_TOPIC.test(cleaned + ' ' + expansions.join(' ')) };
}
async function getJsonSafe(url: string, ms: number, init: RequestInit = {}): Promise<any | null> {
  try { const r = await fetch(url, { ...init, signal: timeout(ms) }); if (!r.ok) return null; return await r.json(); } catch { return null; }
}
async function googleTranslateGuEn(text: string): Promise<string | null> {
  const q = encodeURIComponent(text.slice(0, 600));
  for (const u of [
    `https://translate.googleapis.com/translate_a/t?client=dict-chrome-ex&sl=gu&tl=en&q=${q}`,
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=gu&tl=en&q=${q}`,
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=gu&tl=en&dt=t&q=${q}`,
  ]) {
    const j = await getJsonSafe(u, 8000, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } });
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
const KW_ASK = (text: string) => 'Translate this Gujarati news headline to English, then give 3-5 concrete English visual subject keywords for a stock photo that matches the story (objects, people types, events, scenes). ALWAYS include Indian / rural Gujarat context such as "rural India", "Gujarat village", "Indian farmer", "India agriculture". NEVER use generic "temperature" or "thermometer" (those return US Fahrenheit stock photos); for heat or weather use "Indian weather heat sun" or "Gujarat village summer". No specific city / village names, no names of people, no news filler words. Return JSON {"english": string, "keywords": string[]}.\n\n' + text;
function parseKw(t: string): { english: string; keywords: string[] } | null {
  try { const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); if (o && (o.english || Array.isArray(o.keywords))) return { english: String(o.english || ''), keywords: (Array.isArray(o.keywords) ? o.keywords : []).map(String) }; } catch { /* ignore */ }
  return null;
}
async function claudeKeywords(text: string) {
  const key = Deno.env.get('ANTHROPIC_API_KEY'); if (!key) return null;
  const j = await getJsonSafe('https://api.anthropic.com/v1/messages', 15000, { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 300, messages: [{ role: 'user', content: KW_ASK(text) }] }) });
  return j ? parseKw(String(j?.content?.[0]?.text || '')) : null;
}
async function geminiKeywords(key: string, text: string) {
  for (const m of ['gemini-3.5-flash-lite', 'gemini-3.5-flash']) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: timeout(15000),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: KW_ASK(text) }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 300 } }) });
      if (!r.ok) { await readGeminiFailure(r, `translate ${m}`); return null; }
      const j: any = await r.json();
      creditsDownUntil = 0;
      const o = parseKw(String(j?.candidates?.[0]?.content?.parts?.[0]?.text || ''));
      if (o) return o;
    } catch (e) { if (e instanceof GeminiCreditsError) throw e; return null; }
  }
  return null;
}
async function englishVisualQueries(key: string | undefined, headline: string, summary = ''): Promise<{ english: string; via: string; queries: string[]; geo: boolean }> {
  const head = clean(headline), snip = clean(summary).slice(0, 200);
  const text = snip && snip !== head ? `${head}. ${snip}` : head;
  let english = '', via = 'none', aiKw: string[] = [];
  if (GUJ.test(text)) {
    const g = key ? await geminiKeywords(key, text) : null;
    const c = !g ? await claudeKeywords(text) : null;
    if (g || c) { const o = (g || c)!; english = [o.english, ...o.keywords].join(' '); aiKw = o.keywords; via = g ? 'gemini' : 'claude'; }
    else { english = (await googleTranslateGuEn(text)) || ''; via = english ? 'google-translate' : 'none'; }
  } else { english = text; via = 'passthrough'; }
  english = english.replace(/[\u0A80-\u0AFF]+/g, ' ').replace(/\s+/g, ' ').trim();
  const v = visualQueriesFromEnglish(english);
  const aiQ = aiKw.length ? visualQueriesFromEnglish(aiKw.join(' ')).queries.slice(0, 2) : [];
  return { english, via, queries: [...new Set([...aiQ, ...v.queries])], geo: v.geo };
}

// ---------- POSTER_MODE=template: free-first photo chain (no Gemini image models, no Pollinations) ----------
// a) Unsplash (UNSPLASH_ACCESS_KEY) -> Pexels (PEXELS_API_KEY) -> Wikimedia Commons (no key)
// b) optional FLUX.1 [schnell] on fal.ai (FAL_KEY) or Cloudflare Workers AI (CF_API_TOKEN + CF_ACCOUNT_ID)
// c) nothing found => error (the editor keeps the current photo / branded frame).
// Keywords come from the Gemini text prompt when available, else from the story headline/category (works with Rs 0 Gemini balance).
type Photo = { bytes: Uint8Array; type: string };
const UA_BOT = 'AtThisTimeNewsBot/1.0 (https://dippaun.github.io/at-this-time-news/; local news portal)';
const BAD_TITLE = /map|flag|logo|symbol|diagram|chart|icon|emblem|stamp|coat of arms|seal|poster|signature|screenshot|\.pdf|\.svg|\.gif|\.tif|cover|plan\b|watermark|banner/i;
const badTitle = (t: string) => BAD_TITLE.test(t) || westernStockReject(t) || (!geoOk && AERIAL_TITLE.test(t));
const GOOD_LIC = /^(CC0|Public domain|PD[- ]|CC BY(-SA)?[ -]?\d|CC BY(-SA)? \d|Attribution|GFDL|OGL)/i;
const STOP = new Set(('a an the of in on at by for with and or to from is are was were be this that these those its their his her documentary news photograph photo image '
  + 'realistic real picture shot view wide close up scene showing shows seen background gujarat gujarati india indian saurashtra kalavad jamnagar district natural daylight day '
  + 'text signs logos watermark people person only behind far away no not').split(' '));
/** Gujarati / English story words -> English stock-search keywords (used when the Gemini text prompt is unavailable). */
const TOPIC_KW: [RegExp, string][] = [
  [/કપાસ|cotton/i, 'cotton field harvest'], [/મગફળી|groundnut|peanut/i, 'groundnut harvest'], [/જીરું|જીરા|cumin/i, 'cumin seeds market'],
  [/ડુંગળી|onion/i, 'onion market sacks'], [/લસણ|garlic/i, 'garlic bulbs market'], [/ઘઉં|wheat/i, 'wheat field'], [/બાજર|millet/i, 'millet crop field'],
  [/યાર્ડ|એપીએમસી|માર્કેટિંગ|apmc|mandi|હરાજી/i, 'agricultural market yard sacks'],
  [/તાપમાન|ગરમી|temperature|heatwave|heat/i, 'Indian weather heat sun Gujarat village'],
  [/વરસાદ|માવઠો|કમોસમી|rain|monsoon/i, 'rain farm field Gujarat'], [/વાવાઝોડ|cyclone/i, 'storm clouds village Gujarat'], [/ઠંડી|cold/i, 'foggy winter morning field Gujarat'],
  [/ખેડૂત|ખેતી|પાક|farmer|farm|crop/i, 'farmer crop field gujarat'], [/પશુ|ગાય|ભેંસ|cattle|dairy|દૂધ/i, 'cattle dairy village gujarat'],
  [/દારૂ|બુટલેગ|liquor|bootleg|દરોડ/i, 'police seized liquor bottles'], [/ચોરી|theft|ચોર/i, 'police investigation india'],
  [/પોલીસ|police|ધરપકડ|arrest|ઝડપા|પકડ/i, 'police vehicle india'], [/અકસ્માત|accident|ટક્કર/i, 'road accident highway india'],
  [/આગ|fire/i, 'fire brigade truck india'], [/કોર્ટ|court|તપાસ|સમિતિ|investigation|committee/i, 'court building india'],
  [/લગ્ન|marriage|wedding/i, 'indian wedding hands'], [/ગરબા|garba|રાસ|raas|મનોરથ/i, 'garba dance gujarat'],
  [/મેળો|મેળા|mela|fair|પ્રદર્શન|exhibition/i, 'fair stalls handicraft india'], [/સન્માન|સમારંભ|કાર્યક્રમ|સ્નેહમિલન|ceremony|award/i, 'award ceremony stage india'],
  [/શાળા|વિદ્યાર્થી|વિદ્યાર્થિની|school|student|પરીક્ષા/i, 'school students classroom india'],
  [/હોસ્પિટલ|આરોગ્ય|hospital|health|આરોગ્ય કેમ્પ/i, 'hospital corridor india'], [/મંદિર|temple|તહેવાર|festival/i, 'temple festival gujarat'],
  [/ક્રિકેટ|રમત|cricket|sport|મેડલ|medal/i, 'cricket ground india'], [/પાણી|ડેમ|water|dam|તળાવ/i, 'dam reservoir gujarat'],
  [/રોડ|હાઇવે|road|highway|બ્રિજ|bridge/i, 'highway road gujarat'], [/વીજ|electricity|power line/i, 'electricity power lines rural india'],
  [/ચૂંટણી|election|સરકાર|government|પંચાયત|panchayat|નગરપાલિકા|municipality/i, 'government office building gujarat'],
  [/બજાર|market|ભાવ|price/i, 'market street india'], [/ગ્રામ|ગામ|village/i, 'village gujarat'],
];
const CAT_KW: Record<string, string> = {
  agri: 'farm field crops gujarat india', Agriculture: 'farm field crops gujarat india', Weather: 'Indian weather heat sun Gujarat village', Crime: 'police vehicle india',
  Education: 'school classroom india', Health: 'hospital india', Politics: 'government building india', Sports: 'sports ground india',
  Business: 'market street india', industry: 'factory india',
};
function topicKeywords(head: string, title: string, focus: string, category: string): string[] {
  const t = `${head} ${title}`;
  const hits = TOPIC_KW.filter(([re]) => re.test(t)).map(([, kw]) => kw);
  const out = [...new Set(hits)];
  const cat = CAT_KW[focus] || CAT_KW[category];
  if (cat && !out.includes(cat)) out.push(cat);
  if (!out.length) out.push('village gujarat india');
  return out;
}
function promptKeywords(prompt: string): string[] {
  const words = String(prompt || '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
  const uniq = [...new Set(words)];
  return uniq.length ? [uniq.slice(0, 4).join(' '), uniq.slice(0, 2).join(' ')].filter((q) => q.length > 2) : [];
}
function imgKind(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 30) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1]; if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
  }
  return null;
}
const mimeOf = (b: Uint8Array) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : '');
function usable(b: Uint8Array): boolean {
  const s = imgKind(b); if (!s || !mimeOf(b) || b.length < 8000) return false;
  const ar = s.w / s.h; return s.w >= 600 && s.h >= 380 && ar >= 0.5 && ar <= 2.6;
}
async function dl(u: string): Promise<Photo | null> {
  try {
    const r = await fetch(u, { headers: { 'user-agent': UA_BOT, accept: 'image/*' }, signal: timeout(20000) });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return null; }
    const b = new Uint8Array(await r.arrayBuffer());
    return usable(b) ? { bytes: b, type: mimeOf(b) } : null;
  } catch { return null; }
}
/** Pick the `variant`-th acceptable candidate (wrapping), preferring landscape photos; repeated Remake clicks get a different photo. */
function pickOrder<T>(list: T[], variant: number): T[] {
  if (!list.length) return [];
  const k = ((variant % list.length) + list.length) % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
}
async function unsplashPhoto(q: string, variant: number): Promise<Photo | null> {
  const key = Deno.env.get('UNSPLASH_ACCESS_KEY'); if (!key) return null;
  try {
    const r = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=15&orientation=landscape&content_filter=high`,
      { headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' }, signal: timeout(15000) });
    if (!r.ok) { diag.push(`unsplash ${r.status}`); return null; }
    const j: any = await r.json();
    const ranked = rankStockMeta(j.results || [], (p: any) => ({ text: `${p.alt_description || ''} ${p.description || ''} ${(p.tags || []).map((t: any) => t.title || t).join(' ')} ${p.location?.title || ''} ${p.user?.location || ''}`, country: String(p.location?.country || '') }));
    for (const p of pickOrder<any>(ranked, variant)) { if (badTitle(`${p.alt_description || ''} ${p.description || ''}`) || westernStockReject(`${p.alt_description || ''} ${p.description || ''}`, String(p.location?.country || ''))) continue; const ph = await dl(p.urls?.regular || p.urls?.full || ''); if (ph) return ph; }
  } catch { diag.push('unsplash error'); }
  return null;
}
async function pexelsPhoto(q: string, variant: number): Promise<Photo | null> {
  const key = Deno.env.get('PEXELS_API_KEY'); if (!key) return null;
  try {
    const r = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=15&orientation=landscape`, { headers: { Authorization: key }, signal: timeout(15000) });
    if (!r.ok) { diag.push(`pexels ${r.status}`); return null; }
    const j: any = await r.json();
    const ranked = rankStockMeta(j.photos || [], (p: any) => ({ text: String(p.alt || ''), country: '' }));
    for (const p of pickOrder<any>(ranked, variant)) { if (badTitle(String(p.alt || ''))) continue; const ph = await dl(p.src?.large2x || p.src?.large || ''); if (ph) return ph; }
  } catch { diag.push('pexels error'); }
  return null;
}
async function commonsPhoto(q: string, variant: number): Promise<Photo | null> {
  let j: any = null;
  for (let a = 0; a < 3 && !j; a++) { // Commons search occasionally answers "cirrussearch-too-busy"
    if (a) await new Promise((res) => setTimeout(res, 1500 * a));
    try {
      const r = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=25&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280`,
        { headers: { 'user-agent': UA_BOT, accept: 'application/json' }, signal: timeout(15000) });
      if (!r.ok) { diag.push(`commons ${r.status}`); continue; }
      const x: any = await r.json();
      if (!x.error) { j = x; continue; }
      diag.push('commons busy');
      // generator=search is busy: plain list=search (worked when generator was busy) + imageinfo by titles
      try {
        const s1 = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=25&srsearch=${encodeURIComponent(`${q} filetype:bitmap`)}`,
          { headers: { 'user-agent': UA_BOT, accept: 'application/json' }, signal: timeout(15000) });
        const y: any = s1.ok ? await s1.json() : null;
        const hits = (y?.query?.search || []) as any[];
        if (hits.length) {
          const s2 = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&titles=${encodeURIComponent(hits.map((h) => h.title).join('|'))}`,
            { headers: { 'user-agent': UA_BOT, accept: 'application/json' }, signal: timeout(15000) });
          const z: any = s2.ok ? await s2.json() : null;
          if (z?.query?.pages) {
            const order = new Map(hits.map((h, i) => [h.title, i]));
            for (const pg of Object.values(z.query.pages) as any[]) pg.index = (order.get(pg.title) ?? 99) + 1;
            j = z; diag.push('commons list=search fallback');
          }
        } else if (y && !y.error) j = { query: { pages: {} } };
      } catch { /* retry generator */ }
    } catch { diag.push('commons error'); }
  }
  if (!j) return null;
  const pages = rankStockMeta(
    (Object.values(j.query?.pages || {}) as any[]).sort((a, b) => (a.index || 0) - (b.index || 0)).filter((p) => {
      const ii = p.imageinfo?.[0]; if (!ii || !['image/jpeg', 'image/png'].includes(ii.mime) || ii.width < 800 || ii.height < 450) return false;
      const desc = `${p.title || ''} ${String(ii.extmetadata?.ImageDescription?.value || '').replace(/<[^>]+>/g, '')}`;
      return GOOD_LIC.test(String(ii.extmetadata?.LicenseShortName?.value || '')) && !badTitle(desc);
    }),
    (p) => ({ text: `${p.title || ''} ${String(p.imageinfo?.[0]?.extmetadata?.ImageDescription?.value || '').replace(/<[^>]+>/g, '')}`, country: '' }),
  );
  const land = pages.filter((p) => p.imageinfo[0].width >= p.imageinfo[0].height), port = pages.filter((p) => p.imageinfo[0].width < p.imageinfo[0].height);
  for (const p of pickOrder([...land, ...port], variant).slice(0, 6)) {
    const ii = p.imageinfo[0];
    const ph = (await dl(ii.thumburl || ii.url)) || (ii.url !== ii.thumburl ? await dl(ii.url) : null);
    if (ph) return ph;
  }
  return null;
}
async function stockPhoto(queries: string[], variant: number): Promise<{ img: Photo; via: string; q: string } | null> {
  for (const q of indiaAnchorQueries([...new Set(queries)].filter((x) => x && x.length > 2))) {
    for (const [via, fn] of [['unsplash', unsplashPhoto], ['pexels', pexelsPhoto], ['commons', commonsPhoto]] as const) {
      const img = await fn(q, variant).catch(() => null);
      if (img) { diag.push(`${via} "${q}"`); return { img, via, q }; }
    }
  }
  return null;
}
const SERVICE_USER = '00000000-0000-0000-0000-000000000000';
const INDEX_TTL_MS = 10 * 60 * 1000;
let indexCache: { at: number; index: PhotoIndex } | null = null;
const refJpegCache = new Map<string, { mime: string; b64: string }>();

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function sameSecret(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}
async function loadPhotoIndex(admin: any): Promise<PhotoIndex | null> {
  if (indexCache && Date.now() - indexCache.at < INDEX_TTL_MS) return indexCache.index;
  const { data, error } = await admin.storage.from(REF_BUCKET).download(INDEX_PATH);
  if (error || !data) { diag.push('ref index missing'); return null; }
  try {
    const index = JSON.parse(await data.text()) as PhotoIndex;
    if (!index?.beats) { diag.push('ref index invalid'); return null; }
    indexCache = { at: Date.now(), index };
    return index;
  } catch { diag.push('ref index parse'); return null; }
}
async function loadRefJpeg(admin: any, path: string): Promise<{ mime: string; b64: string } | null> {
  const hit = refJpegCache.get(path); if (hit) return hit;
  const { data, error } = await admin.storage.from(REF_BUCKET).download(path);
  if (error || !data) { diag.push(`ref miss ${path}`); return null; }
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.length < 2000) return null;
  const mime = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
  const packed = { mime, b64: bytesToB64(bytes) };
  refJpegCache.set(path, packed);
  return packed;
}
async function geminiRefImage(key: string, prompt: string, refs: { mime: string; b64: string }[], allowCooldownBypass = false): Promise<{ bytes: Uint8Array; type: string; model: string } | null> {
  const parts: Record<string, unknown>[] = [{ text: prompt }];
  for (const ref of refs) parts.push({ inlineData: { mimeType: ref.mime, data: ref.b64 } });
  if (!allowCooldownBypass && Date.now() < creditsDownUntil) throw new GeminiCreditsError();
  for (const m of IMAGE_MODELS) {
    for (const modalities of [['IMAGE'], ['TEXT', 'IMAGE']] as const) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: timeout(60000),
          headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: [...modalities] } }) });
        if (!r.ok) { await readGeminiFailure(r, `ref-image ${m}`); continue; }
        const j: any = await r.json();
        creditsDownUntil = 0;
        const part = (j.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data);
        if (part) return { bytes: Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0)), type: part.inlineData.mimeType || 'image/png', model: m };
        diag.push(`ref-image ${m} empty`);
      } catch (e) { if (e instanceof GeminiCreditsError) throw e; diag.push(`ref-image ${m} error`); }
    }
  }
  return null;
}
async function persistOverride(postId: number, url: string) {
  const at = new Date().toISOString();
  await sql`update public.posts set media_override = ${sql.json({ url, kind: 'image', source: 'ai-ref', at })} where id = ${postId}
    and (media_override is null or coalesce(media_override->>'source','') in ('ai', 'ai-ref', ''))`;
  await sql`update public.stories set image_url = ${url}, synced_at = now() where id = (select story_id from public.posts where id = ${postId})`;
}

async function fluxPhoto(prompt: string): Promise<{ img: Photo; via: string } | null> {
  const p = indiaAiPrompt(String(prompt || 'rural Gujarat landscape').slice(0, 300));
  const fal = Deno.env.get('FAL_KEY');
  if (fal) {
    try {
      const r = await fetch('https://fal.run/fal-ai/flux/schnell', { method: 'POST', signal: timeout(60000), headers: { authorization: `Key ${fal}`, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: p, image_size: { width: 1280, height: 1024 }, num_images: 1, num_inference_steps: 4, enable_safety_checker: true }) });
      if (r.ok) { const j: any = await r.json(); const img = j.images?.[0]?.url ? await dl(j.images[0].url) : null; if (img) return { img, via: 'fal-flux' }; }
      diag.push(`fal ${r.status}`);
    } catch { diag.push('fal error'); }
  }
  const cf = Deno.env.get('CF_API_TOKEN'), acc = Deno.env.get('CF_ACCOUNT_ID');
  if (cf && acc) {
    try {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/@cf/black-forest-labs/flux-1-schnell`, { method: 'POST', signal: timeout(60000),
        headers: { authorization: `Bearer ${cf}`, 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p, steps: 4 }) });
      if (r.ok) { const j: any = await r.json(); if (j.result?.image) { const b = Uint8Array.from(atob(j.result.image), (c) => c.charCodeAt(0)); if (b.length > 8000) return { img: { bytes: b, type: mimeOf(b) || 'image/jpeg' }, via: 'cloudflare-flux' }; } }
      diag.push(`cloudflare ${r.status}`);
    } catch { diag.push('cloudflare error'); }
  }
  return null;
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { ...h, ...extra, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const syncHeader = req.headers.get('x-sync-secret') || '';
  let serviceMode = false, actorId = SERVICE_USER, actorEmail = 'pipeline';
  if (syncHeader) {
    const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
    const envSecret = (Deno.env.get('KALAVAD_SYNC_SECRET') || '').trim();
    const hashOk = !!(row && syncHeader.length >= 32 && sameSecret(await sha256(syncHeader), row.sha256));
    const envOk = envSecret.length >= 32 && sameSecret(syncHeader, envSecret);
    if (!hashOk && !envOk) return json({ error: 'unauthorized' }, 401);
    serviceMode = true;
  } else if (token && SERVICE && sameSecret(token, SERVICE)) {
    serviceMode = true;
  } else {
    if (!token) return json({ error: 'not signed in' }, 401);
    const { data: u, error: ue } = await admin.auth.getUser(token);
    if (ue || !u?.user) return json({ error: 'not signed in' }, 401);
    const [me] = await sql`select role, email from public.profiles where id = ${u.user.id}`;
    if (!me || !['editor', 'admin'].includes(me.role)) return json({ error: 'editors and admins only' }, 403);
    actorId = u.user.id; actorEmail = me.email || '';
  }
  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const postId = Number(b.post_id), variant = Math.max(0, Math.min(50, Number(b.variant) || 0));
  const hasPost = Number.isInteger(postId) && postId > 0;
  if (!hasPost && !serviceMode) return json({ error: 'bad request' }, 400);
  if (!hasPost && !clean(b.headline || b.title || '')) return json({ error: 'bad request' }, 400);
  diag = [];

  const rlUser = serviceMode ? SERVICE_USER : actorId;
  const rl = await sql.begin(async (tx: any) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'media-ai:' + rlUser}))`;
    const [r] = await tx`select
        count(*) filter (where user_id = ${rlUser} and at > now() - interval '1 minute')::int as m,
        count(*) filter (where user_id = ${rlUser} and at > now() - interval '1 hour')::int as hr,
        count(*) filter (where at > now() - interval '1 minute')::int as g
      from private.ai_calls where mode = 'image' and at > now() - interval '1 hour'`;
    const perMin = serviceMode ? 12 : LIMITS.perMinute, perHour = serviceMode ? 80 : LIMITS.perHour, globalMin = serviceMode ? 16 : LIMITS.globalPerMinute;
    const blocked = r.m >= perMin || r.hr >= perHour || r.g >= globalMin;
    if (!blocked) await tx`insert into private.ai_calls (user_id, mode) values (${rlUser}, 'image')`;
    return { ...r, blocked };
  });
  if (rl.blocked) { const retry = rl.hr >= (serviceMode ? 80 : LIMITS.perHour) ? 300 : 30; return json({ error: 'rate_limited', message: 'Too many photo remakes, try again shortly', retry_after: retry }, 429, { 'retry-after': String(retry) }); }

  try {
    let p: any = null;
    if (hasPost) {
      try {
        [p] = await sql`select p.id, p.headline, p.summary, p.focus, p.category, p.keyword, p.media_override, p.created_at, p.status, p.validation,
            s.title, s.body, s.excerpt, s.kalavad, s.published_at, s.image_url as story_image, s.tag as story_tag
          from public.posts p left join public.stories s on s.id = p.story_id where p.id = ${postId}`;
      } catch {
        [p] = await sql`select p.id, p.headline, p.summary, p.focus, p.category, p.status, p.validation, s.title, s.body, s.excerpt
          from public.posts p left join public.stories s on s.id = p.story_id where p.id = ${postId}`;
      }
      if (!p && !serviceMode) return json({ error: 'post not found' }, 404);
    }
    // Automated pipeline / service-mode calls: fresh primary Kalavad only, skip posts that already have a photo, per-post cooldown.
    // Manual Admin remakes use the editor/admin JWT and are allowed on any draft Deep clicks.
    // Deep Live Studio (editor click) sends manual:true with the sync secret; that path stays open for no-content items.
    const editorManual = b.manual === true;
    if (serviceMode && !editorManual && isNoContentPost(p)) {
      return json({ error: 'no_content', message: 'Automated photo generation is skipped for no-news-content items; an editor can remake the photo', skipped: true }, 409);
    }
    if (serviceMode && !editorManual) {
      if (Date.now() < creditsDownUntil) {
        return json({ error: 'credits_depleted', message: 'Gemini prepaid credits are depleted. Photo generation is paused.', retry_after: Math.ceil((creditsDownUntil - Date.now()) / 1000) }, 402);
      }
      try {
        const [cd] = await sql`select at from public.audit_log where action = 'media.ai.credits' and at > now() - interval '15 minutes' order by at desc limit 1`;
        if (cd?.at) {
          creditsDownUntil = Date.now() + CREDITS_COOLDOWN_MS;
          return json({ error: 'credits_depleted', message: 'Gemini prepaid credits are depleted. Photo generation is paused.', retry_after: 900 }, 402);
        }
      } catch { /* audit_log unavailable: in-memory cooldown still applies */ }
      const kalavad = p ? (p.kalavad === true || p.kalavad === 't' || p.keyword === 'kalavad' || p.story_tag === 'kalavad') : (b.kalavad !== false);
      if (!kalavad) return json({ error: 'not_kalavad', message: 'Automated photo generation is limited to Kalavad stories', skipped: true }, 409);
      const published = p?.published_at || b.published_at || p?.created_at;
      if (published && !isFreshNews(published)) return json({ error: 'stale', message: `Automated photo generation is limited to Kalavad stories from the last 24 hours (${skipReason(published)})`, skipped: true }, 409);
      if (!published && hasPost && p) return json({ error: 'stale', message: 'Automated photo generation needs a published_at timestamp', skipped: true }, 409);
      if (p && hasExistingPhoto(p)) {
        const url = overrideUrl(p) || String(p.story_image || '');
        if (url) return json({ url, skipped: true, reason: 'already_has_photo', source: p.media_override?.source || 'ai-ref', kind: 'image' });
        return json({ error: 'already_has_photo', message: 'This post already has a generated or manual photo', skipped: true }, 409);
      }
      if (hasPost) {
        try {
          const [recent] = await sql`select at from public.audit_log where action = 'media.ai' and entity_id = ${String(postId)} and actor_email = 'pipeline' and at > now() - interval '6 hours' limit 1`;
          if (recent?.at) return json({ error: 'cooldown', message: 'Automated photo generation already ran for this post recently', skipped: true, retry_after: Math.ceil(AUTO_POST_COOLDOWN_MS / 1000) }, 429);
        } catch { /* ignore */ }
      }
    }
    const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`;
    const key = (kv?.k as string | undefined) || Deno.env.get('GEMINI_API_KEY') || '';
    const head = clean((p?.headline || p?.title || b?.headline || b?.title || ''));
    const facts = storyFacts(p, b);
    if (!head) return json({ error: 'bad request', message: 'headline is required' }, 400);
    if (serviceMode && Date.now() < creditsDownUntil) {
      return json({ error: 'credits_depleted', message: 'Gemini prepaid credits are depleted. Photo generation is paused.' }, 402);
    }
    const t0 = Date.now();
    const allowCooldownBypass = !serviceMode; // manual Admin JWT remakes retry live even if a warm isolate cached a pipeline 402
    const aiP = key ? await aiPrompt(key, head, facts, variant, allowCooldownBypass) : null;
    let prompt = aiP || fallbackPrompt(p?.focus || b.focus || '', p?.category || b.category || '');
    const index = await loadPhotoIndex(admin);
    if (!index) return json({ error: 'image_unavailable', message: 'Photo reference bank is unavailable; use the branded frame', diag, fallback: 'branded-frame' }, 502);
    const match = matchPhotoRefs(index, head, clean(p?.summary || b.summary || ''), facts, 2, variant);
    const refs: { mime: string; b64: string }[] = [];
    for (const path of match.refs) { const ref = await loadRefJpeg(admin, path); if (ref) refs.push(ref); }
    prompt = groundingPrompt(match, head, facts, prompt);
    let img: { bytes: Uint8Array; type: string } | null = null, via = 'gemini-ref', model = '';
    // Reference-grounded Gemini runs even when POSTER_MODE=template. Never Unsplash / Pexels / publisher photos on this path.
    if (key) { const g = await geminiRefImage(key, prompt, refs, allowCooldownBypass); if (g) { img = g; model = g.model; } }
    if (!img) return json({ error: 'image_unavailable', message: 'Reference-grounded photo generation failed; use the branded frame', diag, fallback: 'branded-frame', beat: match.beat, matched_keywords: match.matched_keywords, ref_count: refs.length }, 502);
    try {
      const decoded = await decode(img.bytes) as Image;
      img = { bytes: await decoded.encodeJPEG(88), type: 'image/jpeg' };
    } catch { /* keep original bytes if re-encode fails */ }
    const stamp = Date.now().toString(36);
    const path = `ai/ref-${hasPost ? postId : 'draft'}-${stamp}.jpg`;
    const up = await admin.storage.from('post-media').upload(path, img.bytes, { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw new Error('upload: ' + up.error.message);
    const url = admin.storage.from('post-media').getPublicUrl(path).data.publicUrl;
    const apply = b.apply === true || (serviceMode && hasPost && !!p);
    if (apply && hasPost && p) await persistOverride(postId, url);
    await sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
      values (${serviceMode ? null : actorId}, ${actorEmail}, 'media.ai', 'post', ${String(hasPost ? postId : 'draft')}, ${sql.json({ via, model, ms: Date.now() - t0, path, beat: match.beat, ref_count: refs.length, source: 'ai-ref' } as any)})`.catch(() => {});
    return json({ url, prompt, via, model, beat: match.beat, matched_keywords: match.matched_keywords, ref_count: refs.length, ms: Date.now() - t0, kind: 'image', source: 'ai-ref', diag });
  } catch (e) {
    if (e instanceof GeminiCreditsError) {
      creditsDownUntil = Date.now() + CREDITS_COOLDOWN_MS;
      await sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
        values (${serviceMode ? null : actorId}, ${actorEmail}, 'media.ai.credits', 'gemini', 'credits', ${sql.json({ status: 402, message: 'prepayment credits depleted' } as any)})`.catch(() => {});
      return json({ error: 'credits_depleted', message: 'Gemini prepaid credits are depleted. Photo generation is paused so retries do not spend more calls.', diag, fallback: 'branded-frame', retry_after: 900 }, 402);
    }
    console.error('media-ai error', String((e as Error).message).slice(0, 200));
    return json({ error: 'ai_unavailable', message: 'Photo AI is unavailable right now', fallback: 'branded-frame' }, 502);
  }
});
