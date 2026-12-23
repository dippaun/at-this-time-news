/**
 * An image for every story.
 *   1. Publisher image (og:image / feed) cached locally.
 *   2. Gemini Paid Tier image generation (gemini-3.1-flash-image, then gemini-3-pro-image) — ONLY when POSTER_MODE=legacy_gemini.
 *      Default POSTER_MODE=template: no Gemini image call; free stock photo (Unsplash/Pexels/Wikimedia Commons by keywords),
 *      then optional FLUX (fal.ai / Cloudflare) when configured, else the clean branded frame (see lib/poster-photo.ts).
 *      Pollinations is only used in POSTER_MODE=legacy_gemini.
 *   3. Pollinations.ai (free, keyless) — bottom watermark strip is cropped.
 *   4. Branded gradient (rendered by the UI / frames) as the very last resort.
 * Generated once per story, cached in data/media/gen-<itemId>.jpg, and items.image_url is pointed at /api/media/<file>.
 */
import fs from 'fs';
import path from 'path';
import { db, kvGet, kvSet, log } from './db';
import { MEDIA_DIR, LOCAL_PREFIX, ensureMedia, isLocal, writeJpeg } from './media';
import { photoGate } from './photogate';
import { fetchWithTimeout, sha } from './fetcher';
import { throttleGemini, GEMINI_DEFAULT, resetBackoffsOnKeyChange } from './summarize';
import { legacyGeminiImages } from './poster-mode';
import { stockPhoto, stockPhotoQueries, fluxPhoto } from './poster-photo';
import { englishVisualQueries, visualQueriesFromEnglish } from './photo-translate';
import { indiaAiPrompt } from './india-photo';
import { applyKalavadRefPhoto, automatedPhotoSkipReason, generateKalavadRefPhoto, isPrimaryKalavadItem } from './kalavad-photo';

const g = globalThis as any;
// Gemini Paid Tier 1: gemini-3.1-flash-image (fast + crisp) first, gemini-3-pro-image fallback.
const GEMINI_IMAGE_MODELS = (process.env.GEMINI_IMAGE_MODELS || 'gemini-3.1-flash-image,gemini-3-pro-image').split(',').map((s) => s.trim()).filter(Boolean);
const FALLBACK_SCENES: Record<string, string> = {
  agri: 'Wide shot of a farm field in Saurashtra, Gujarat with crops and a farmer seen from behind',
  industry: 'Interior of a busy factory floor in a Gujarat industrial estate with machines and workers seen from a distance',
  Weather: 'Dramatic monsoon clouds over a village road in Gujarat',
  Crime: 'Police vehicle with flashing lights parked on an Indian city street at dusk, no people',
  Politics: 'Government administrative building in Gujarat with flags, wide angle',
  Education: 'Empty classroom with wooden desks in an Indian school, daylight',
  Health: 'Corridor of an Indian government hospital, clean and bright, no people',
  Sports: 'Cricket ground in Gujarat at golden hour, players far in the distance',
  Business: 'Busy wholesale market street in Rajkot with shops and goods, people far away',
  Gujarat: 'Street scene in Rajkot city, Gujarat, everyday life, wide angle',
};
// Keyword → scene, so stories get a relevant picture even when the AI prompt writer is unavailable.
const KEYWORD_SCENES: [RegExp, string][] = [
  [/કપાસ|cotton/i, 'White cotton bolls ready for harvest in a cotton field in Saurashtra, Gujarat'],
  [/મગફળી|groundnut|peanut/i, 'Freshly harvested groundnut heaps on a farm in Saurashtra, Gujarat'],
  [/જીરું|જીરા|cumin|jeera/i, 'Heap of cumin seeds at an agricultural market yard in Gujarat'],
  [/ડુંગળી|onion/i, 'Red onions piled in jute sacks at an Indian agricultural market yard'],
  [/લસણ|garlic/i, 'Heaps of garlic bulbs at an Indian wholesale market'],
  [/બટાટા|બટેટા|potato/i, 'Freshly harvested potatoes in a field in Gujarat'],
  [/ઘઉં|wheat/i, 'Golden wheat field in Gujarat at sunrise'],
  [/તલ|sesame/i, 'Sesame crop drying on a farm in Gujarat'],
  [/યાર્ડ|apmc|એપીએમસી|મંડી|mandi|હરાજી/i, 'Sacks of farm produce stacked at a busy APMC market yard in Saurashtra, Gujarat, traders far in the distance'],
  [/વરસાદ|માવઠ|rain|monsoon|વાવાઝોડ|cyclone/i, 'Dark rain clouds and rain falling over farmland in Gujarat'],
  [/ઠંડી|cold wave|શિયાળ/i, 'Foggy winter morning over fields in a Gujarat village'],
  [/ખેડૂત|ખેતી|farmer|farm|પાક|crop|સિંચાઈ|irrigation/i, 'Farmer seen from behind walking through green crop fields in Gujarat'],
  [/પશુ|ગાય|cattle|dairy|દૂધ|milk|અમૂલ/i, 'Cows at a dairy farm in a Gujarat village'],
  [/ખાતર|fertili[sz]er|યુરિયા/i, 'Fertilizer sacks stacked in a rural warehouse in Gujarat'],
  [/અકસ્માત|accident|collision|ટક્કર/i, 'Damaged car on a highway shoulder in Gujarat with police cones, no people'],
  [/હત્યા|murder|પોલીસ|police|ધરપકડ|arrest|ચોરી|theft|crime|ગુનો/i, 'Police jeep with flashing lights on an Indian street at night, no people'],
  [/આગ|fire|blaze/i, 'Fire brigade truck spraying water at a burning building at night in an Indian city'],
  [/કોર્ટ|court|હાઇકોર્ટ|ચુકાદ|tribunal|itat/i, 'Exterior of an Indian court building with stone pillars, daylight'],
  [/ટેક્સ|tax|gst|આવકવેરા/i, 'Calculator, ledger books and documents on an office desk in India'],
  [/ફેક્ટરી|factory|ઉદ્યોગ|industry|plant|ઔદ્યોગિક|gidc|મોરબી|ceramic|સિરામિક/i, 'Busy factory floor with machines in a Gujarat industrial estate, workers far away'],
  [/બંદર|port|જહાજ|ship/i, 'Cargo containers and cranes at a port in Gujarat'],
  [/રેલ|railway|train|ટ્રેન/i, 'Indian passenger train at a railway station platform in Gujarat'],
  [/રોડ|road|હાઇવે|highway|બ્રિજ|bridge/i, 'Highway with traffic and a flyover in Gujarat'],
  [/શાળા|school|પરીક્ષા|exam|વિદ્યાર્થી|student|યુનિવર્સિટી|university/i, 'Indian students seen from behind in a classroom'],
  [/હોસ્પિટલ|hospital|આરોગ્ય|health|ડોક્ટર|doctor/i, 'Bright corridor of an Indian hospital'],
  [/મંદિર|temple|તહેવાર|festival|ઉત્સવ|ગરબા|garba/i, 'Decorated Hindu temple in Gujarat lit with lamps during a festival'],
  [/ક્રિકેટ|cricket|મેચ|match|sport/i, 'Cricket stadium in Gujarat under floodlights, players far away'],
  [/કોર્પોરેશન|મહાનગરપાલિકા|બેઠક|meeting|સરકાર|government|ભાજપ|કોંગ્રેસ|ચૂંટણી|election|ધારાસભ્ય/i, 'Empty government meeting hall with rows of chairs and a podium in Gujarat'],
  [/પાણી|water|ડેમ|dam/i, 'Reservoir dam with flowing water in Saurashtra, Gujarat'],
  [/સોનું|gold|ચાંદી|silver|બજાર|market|શેર|stock|ભાવ|price|મોંઘવારી|inflation/i, 'Busy wholesale market street in Rajkot with shops and goods, people far away'],
];
const GENERIC_SET = new Set<string>([...Object.values(FALLBACK_SCENES), ...KEYWORD_SCENES.map((k) => k[1])]);
/** True for the stock "category scene" prompts (and vague street/field scenes): such images look the same for many stories. */
export const isGenericPrompt = (p?: string | null) => !!p && (GENERIC_SET.has(p.trim()) || /\b(street scene|everyday life|dusty street|small town in saurashtra)\b/i.test(p));
/** Boilerplate that feed readers / YouTube put in descriptions. It says nothing about the story and derails the image prompt (post 3096). */
const BOILERPLATE = /youtube|યુટ્યુબ|ઑરિજિનલ કન્ટેન્ટ|enjoy the videos|subscribe|સબસ્ક્રાઇબ|comprehensive, up-to-date news|google news|all rights reserved|cookie|javascript/i;
export const cleanContext = (s?: string | null) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return !t || BOILERPLATE.test(t) ? '' : t; };
/** Cheap relevance check (no model call): an AI image is only allowed when the story has a depictable subject — either the prompt writer
 *  produced a story-specific prompt, or the headline/body names something concrete (crop, market, court, road, school ...). */
export const aiRelevant = (storyText: string, specificPrompt: boolean) => specificPrompt || KEYWORD_SCENES.some(([re]) => re.test(cleanContext(storyText) || storyText));
export const fallbackScene = (focus?: string, category?: string, text = '') =>
  KEYWORD_SCENES.find(([re]) => re.test(text))?.[1] || FALLBACK_SCENES[category || ''] || FALLBACK_SCENES[focus || ''] || FALLBACK_SCENES.Gujarat;

let lastPoll = 0;
async function gap(ms: number, key: 'poll') {
  const wait = lastPoll + ms - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (key === 'poll') lastPoll = Date.now();
}

async function geminiImage(prompt: string): Promise<Buffer | null> {
  // Feature flag: Gemini image models are only reachable in legacy mode (rollback switch). Default 'template' => never called.
  if (!legacyGeminiImages()) return null;
  const key = process.env.GEMINI_API_KEY;
  resetBackoffsOnKeyChange();
  if (!key || Date.now() < Number(kvGet('gemini_image_down_until') || 0)) return null;
  for (const model of GEMINI_IMAGE_MODELS) {
    try {
      await throttleGemini();
      const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, 60000, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `${indiaAiPrompt(prompt)} Landscape 16:10.` }] }], generationConfig: { responseModalities: ['IMAGE'] } }),
      });
      if (!r.ok) { kvSet('gemini_image_last_error', `${model}: HTTP ${r.status}`); continue; }
      const j: any = await r.json();
      const part = (j.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data);
      if (part) { kvSet('gemini_image_last_ok', String(Date.now())); return Buffer.from(part.inlineData.data, 'base64'); }
    } catch (e: any) { kvSet('gemini_image_last_error', `${model}: ${String(e?.message || e).slice(0, 80)}`); }
  }
  // Every image model failed (quota / outage): back off for 30 min (Paid Tier 1; the free tier needed 6 h) instead of hammering it.
  kvSet('gemini_image_down_until', String(Date.now() + 30 * 60e3));
  return null;
}

async function pollinations(prompt: string, seed: number): Promise<Buffer | null> {
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(indiaAiPrompt(prompt, true).slice(0, 700))}?width=1152&height=1024&nologo=true&model=flux&seed=${seed}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    await gap(attempt ? 12000 : 5000, 'poll');
    try {
      const r = await fetchWithTimeout(url, 90000, { headers: { accept: 'image/*' } });
      const ct = r.headers.get('content-type') || '';
      if (r.ok && ct.startsWith('image/')) {
        const b = Buffer.from(await r.arrayBuffer());
        if (b.length > 8000) return b;
      }
      kvSet('pollinations_last_error', `HTTP ${r.status}`);
    } catch (e: any) { kvSet('pollinations_last_error', String(e?.message || e).slice(0, 80)); }
  }
  return null;
}

/** Generate (once) an illustrative image for a story. Returns the local URL or null.
 *  Free images (Gemini / Pollinations Flux) must pass the photo quality gate (size + sharpness); a failing one is thrown away and one more seed is tried.
 *  opts.text + opts.specific switch on the relevance check (no depictable subject => no AI image, the branded card is used instead). */
export async function generateImage(itemId: number, prompt: string, title = '', salt = '', opts: { text?: string; specific?: boolean } = {}): Promise<{ url: string; via: string } | null> {
  if (opts.text !== undefined && !aiRelevant(opts.text, !!opts.specific)) return null;
  // Name includes a hash of the story title so a reset DB (reused ids) can never pick up another story's image; 'q2' = gate-checked generation.
  const file = `gen-${itemId}-${sha((title || prompt) + salt + 'q2').slice(0, 10)}.jpg`;
  const out = path.join(MEDIA_DIR, file);
  if (fs.existsSync(out) && fs.statSync(out).size > 2000 && photoGate(out, 'ai').ok) return { url: LOCAL_PREFIX + file, via: 'cache' };
  fs.rmSync(out, { force: true });
  const gem = await geminiImage(prompt);
  if (gem && (await writeJpeg(gem, out))) { if (photoGate(out, 'ai').ok) return { url: LOCAL_PREFIX + file, via: 'gemini' }; fs.rmSync(out, { force: true }); }
  if (!legacyGeminiImages()) {
    // POSTER_MODE=template (default): free royalty-free photo for the prompt's keywords, then optional low-cost FLUX (only if configured).
    // Deep's rule: translate the Gujarati story to English first, then search stock with cleaned visual keywords
    // ALWAYS anchored to rural Gujarat / India. Western / Fahrenheit stock is rejected; Flux fallback is an Indian photo.
    const story = `${title || ''} ${opts.text || ''}`.trim();
    const tq = /[\u0A80-\u0AFF]/.test(story) ? await englishVisualQueries(title || opts.text || '', opts.text && title ? opts.text : '').catch(() => null) : null;
    const pq = visualQueriesFromEnglish(prompt);
    const queries = [...new Set([...(tq?.queries || []), ...pq.queries])];
    const geo = !!(tq?.geo || pq.geo);
    const stock = queries.length ? await stockPhotoQueries(queries, [], geo).catch(() => null) : await stockPhoto(prompt).catch(() => null);
    if (stock && (await writeJpeg(stock.bytes, out))) { if (photoGate(out, 'real').ok) return { url: LOCAL_PREFIX + file, via: stock.via }; fs.rmSync(out, { force: true }); }
    const flux = await fluxPhoto(queries[0] || prompt).catch(() => null);
    if (flux && (await writeJpeg(flux.bytes, out))) { if (photoGate(out, 'ai').ok) return { url: LOCAL_PREFIX + file, via: flux.via }; fs.rmSync(out, { force: true }); }
  }
  // Pollinations only in legacy mode: POSTER_MODE=template (default) ends here with null, and the caller uses the clean branded frame.
  for (let attempt = 0; legacyGeminiImages() && attempt < 2; attempt++) {
    const pol = await pollinations(prompt, itemId + attempt * 7919);
    if (pol && (await writeJpeg(pol, out, 0.075))) {
      if (photoGate(out, 'ai').ok) return { url: LOCAL_PREFIX + file, via: 'pollinations' };
      fs.rmSync(out, { force: true }); // blurry / too small: try another seed, else the caller falls through to the branded card
    } else break;
  }
  return null;
}

/** Ensure the item has a verified local image (publisher first, else generated). Updates items.image_url.
 *  Kalavad items never take a publisher photo: callers should use generateKalavadRefPhoto instead. */
export async function ensureItemImage(it: { id: number; image_url?: string; ws_id?: number; title?: string; headline?: string; tag?: string }, prompt: string, specific = false): Promise<{ url: string; via: string } | null> {
  const d = db();
  if (it.tag === 'kalavad') return null;
  if (isLocal(it.image_url)) { const lf = await ensureMedia(it.image_url!); if (lf && photoGate(lf, 'real').ok) return { url: it.image_url!, via: 'local' }; }
  if (it.image_url && !/news\.google\./.test(it.image_url)) {
    const f = await ensureMedia(it.image_url);
    if (f && photoGate(f, 'real').ok) {
      const url = LOCAL_PREFIX + path.basename(f);
      d.prepare('UPDATE items SET image_orig=COALESCE(NULLIF(image_orig,\'\'), image_url), image_url=?, image_src=? WHERE id=?').run(url, 'publisher', it.id);
      it.image_url = url;
      return { url, via: 'publisher' };
    }
  }
  const gen = await generateImage(it.id, prompt, it.title || '', '', { text: `${it.headline || ''} ${it.title || ''}`, specific });
  if (!gen) return null;
  d.prepare('UPDATE items SET image_orig=COALESCE(NULLIF(image_orig,\'\'), image_url), image_url=?, image_src=?, image_prompt=? WHERE id=?')
    .run(gen.url, gen.via === 'cache' ? (d.prepare('SELECT image_src FROM items WHERE id=?').get(it.id) as any)?.image_src || 'generated' : gen.via, prompt, it.id);
  it.image_url = gen.url;
  return gen;
}

/** One Gemini text call → English photo prompts for a batch of headlines (for portal items that have no post yet). */
export async function batchPrompts(items: { id: number; title: string; focus: string; category: string; text?: string }[]): Promise<Record<number, string>> {
  const key = process.env.GEMINI_API_KEY;
  const out: Record<number, string> = {};
  if (!key || !items.length || Date.now() < Number(kvGet('gemini_down_until') || 0)) return out;
  try {
    await throttleGemini();
    const list = items.map((x) => `${x.id}: ${x.title}${x.text ? ` — ${x.text.replace(/\s+/g, ' ').slice(0, 380)}` : ''}`).join('\n');
    const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_DEFAULT)}:generateContent`, 30000, {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `For each Gujarat news headline below (id: headline), write ONE English sentence (max 30 words) describing a photorealistic news photograph of the SPECIFIC subject of THAT story (the exact crop, product, vehicle, building, place or event named), set in authentic rural Gujarat / Saurashtra, India: Indian village streets, Indian farmers or villagers, Gujarat farmland, Indian vehicles, Indian government offices schools hospitals or temples, Saurashtra dryland cotton or groundnut fields, Indian monsoon summer or winter sunlight. Never a generic street or field scene. Forbidden: Western US or European architecture, American suburbs, Western police cars or ambulances, US road signs, English billboards, Fahrenheit, thermometers, or any temperature display. No text, signs, logos, watermarks or identifiable faces (people only from behind or far away). Return a JSON array of {"id": number, "prompt": string}.\n\n${list}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 2500 } }),
    });
    if (!r.ok) return out;
    const j: any = await r.json();
    const arr = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '[]');
    for (const x of Array.isArray(arr) ? arr : []) if (x && Number(x.id) && x.prompt) out[Number(x.id)] = String(x.prompt).slice(0, 300);
  } catch { /* fall back to category scenes */ }
  return out;
}

/** Backfill: posts first, then the stories the portal is most likely to show. Throttled + capped per call. */
export async function backfillImages(wsId: number, cap = Number(process.env.IMAGE_BACKFILL_PER_RUN || 20)) {
  if (g.__gnsImgBusy) return { skipped: true };
  g.__gnsImgBusy = true;
  const d = db();
  let done = 0, gen = 0, pub = 0, failed = 0;
  try {
    // Self-heal: if a cached/generated file was lost (fresh disk / cache miss), fall back to the original URL and redo it.
    for (const r of d.prepare(`SELECT id, image_url FROM items WHERE ws_id=? AND image_url LIKE '${LOCAL_PREFIX}%'`).all(wsId) as any[]) {
      if (!fs.existsSync(path.join(MEDIA_DIR, path.basename(r.image_url)))) d.prepare("UPDATE items SET image_url=COALESCE(NULLIF(image_orig,''), ''), image_fail=0 WHERE id=?").run(r.id);
    }
    const rows = d.prepare(`SELECT i.id, i.ws_id, i.title, i.focus, i.category, i.image_url, i.image_orig, i.image_src, i.tag, i.kprimary, i.published_at, i.description, i.body, p.id post_id, p.flags, p.headline, p.summary FROM items i LEFT JOIN posts p ON p.item_id=i.id
      WHERE i.ws_id=? AND i.processed != 3 AND (i.image_url IS NULL OR i.image_url NOT LIKE '${LOCAL_PREFIX}%') AND COALESCE(i.image_fail,0) < 2
      AND ((p.id IS NOT NULL AND p.status != 'rejected') OR (p.id IS NULL AND NOT EXISTS (SELECT 1 FROM posts px WHERE px.item_id=i.id AND px.status='rejected')))
      ORDER BY (p.id IS NOT NULL) DESC, (i.priority + CASE WHEN i.published_at > ? THEN 3 ELSE 0 END) DESC, i.published_at DESC LIMIT ?`).all(wsId, Date.now() - 12 * 3600e3, cap) as any[];
    if (!rows.length) return { done: 0 };
    const prompts = {} as Record<number, string>; // Gemini photo-prompt batching is disabled: non-Kalavad stories must not spend prepaid credits
    for (const r of rows) {
      if (r.tag === 'kalavad') {
        if (!isPrimaryKalavadItem(r) || automatedPhotoSkipReason(r)) continue;
        const ref = await generateKalavadRefPhoto({ headline: r.headline || r.title, summary: r.summary || r.description || '', body: r.body || r.description || '', postId: r.post_id, publishedAt: r.published_at, kalavad: true, item: r });
        if (ref) { applyKalavadRefPhoto(r, ref); done++; gen++; if (r.post_id) d.prepare('UPDATE posts SET rev=rev+1, image_path=NULL WHERE id=?').run(r.post_id); }
        else { failed++; d.prepare('UPDATE items SET image_fail=COALESCE(image_fail,0)+1 WHERE id=?').run(r.id); }
        continue;
      }
      const prompt = JSON.parse(r.flags || '{}').imagePrompt || prompts[r.id] || fallbackScene(r.focus, r.category, `${r.headline || ''} ${r.title}`);
      const res = await ensureItemImage(r, prompt, !!(JSON.parse(r.flags || '{}').imagePrompt || prompts[r.id]));
      if (res) { done++; if (res.via === 'publisher') pub++; else gen++; if (r.post_id) d.prepare('UPDATE posts SET rev=rev+1, image_path=NULL WHERE id=?').run(r.post_id); }
      else { failed++; d.prepare('UPDATE items SET image_fail=COALESCE(image_fail,0)+1 WHERE id=?').run(r.id); }
    }
    if (done || failed) log(wsId, failed ? 'warn' : 'success', `Images: ${pub} publisher photos cached, ${gen} AI-generated${failed ? `, ${failed} failed (retry later)` : ''}`);
    return { done, gen, pub, failed };
  } finally {
    g.__gnsImgBusy = false;
  }
}
