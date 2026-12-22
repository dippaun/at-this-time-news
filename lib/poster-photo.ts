/**
 * Free-first background photo resolver for the code-rendered poster template (POSTER_MODE=template).
 *   Primary   (Rs 0): the real article lead / og:image photo (no YouTube thumbnails, no tiny/broken images, no watermarked stock).
 *   Fallback 1 (Rs 0): royalty-free photo searched with image_keywords:
 *                      Unsplash (UNSPLASH_ACCESS_KEY) -> Pexels (PEXELS_API_KEY) -> Wikimedia Commons (no key needed).
 *   Fallback 2 (optional, only if configured): clean text-free visual from FLUX.1 [schnell] on fal.ai (FAL_KEY) or
 *                      Cloudflare Workers AI (CF_API_TOKEN + CF_ACCOUNT_ID). The prompt always forbids text/letters/watermarks.
 *   Else: null -> the template draws the branded AT THIS TIME MEDIA editorial background.
 * Never calls any Gemini image model. Never logs keys.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { englishVisualQueries, visualQueriesFromEnglish } from './photo-translate';
import { indiaAiPrompt, indiaAnchorQueries, indiaAnchorQuery, rankStockMeta, westernStockReject } from './india-photo';

export type PhotoVia = 'article' | 'unsplash' | 'pexels' | 'commons' | 'fal-flux' | 'cloudflare-flux';
export type ResolvedPhoto = { bytes: Buffer; via: PhotoVia; detail: string; credit?: string };
export type ArticlePhotoInput = {
  /** Candidate URLs or local file paths, best first (stored publisher image, image_orig, og:image ...). */
  candidates: (string | null | undefined)[];
  /** Page URL used as Referer for CDNs that block bare clients. */
  referer?: string;
  /** image_src of the stored image; AI / card images are never treated as the article photo. */
  imageSrc?: string | null;
};

const UA = 'AtThisTimeNewsBot/1.0 (https://dippaun.github.io/at-this-time-news/; local news portal) node-fetch';
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const isYt = (u: string) => /(^|\/\/)([a-z0-9-]+\.)?(ytimg\.com|img\.youtube\.com)\//i.test(u) || /youtube\.com\/vi\//i.test(u);
const AI_SRC = new Set(['gemini', 'pollinations', 'generated', 'ai', 'card', 'youtube']);
const BAD_URL = /logo|icon|avatar|placeholder|default[-_]?(image|thumb)|sprite|banner[-_]?ad|1x1|pixel\./i;

async function get(url: string, ms: number, headers: Record<string, string> = {}): Promise<Response | null> {
  try { return await fetch(url, { headers, signal: AbortSignal.timeout(ms), redirect: 'follow' }); } catch { return null; }
}

/** Pixel size from JPEG / PNG / WebP headers (no native deps). */
export function imageSize(b: Buffer): { w: number; h: number; type: string } | null {
  if (b.length < 30) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: 'png' };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const c = b.toString('ascii', 12, 16);
    if (c === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3), type: 'webp' };
    if (c === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, type: 'webp' };
    if (c === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff), type: 'webp' }; }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7), type: 'jpeg' };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Usable as a full-bleed poster background: big enough, sensible aspect ratio. */
export function usablePhoto(b: Buffer, minW = 600, minH = 380): { ok: boolean; reason: string; w: number; h: number } {
  const s = imageSize(b);
  if (!s) return { ok: false, reason: 'not an image', w: 0, h: 0 };
  const ar = s.w / s.h;
  if (s.w < minW || s.h < minH) return { ok: false, reason: `too small ${s.w}x${s.h}`, w: s.w, h: s.h };
  if (ar < 0.5 || ar > 2.6) return { ok: false, reason: `odd aspect ${ar.toFixed(2)}`, w: s.w, h: s.h };
  return { ok: true, reason: '', w: s.w, h: s.h };
}

async function download(u: string, referer = ''): Promise<Buffer | null> {
  if (/^data:image\//.test(u)) { try { return Buffer.from(u.split(',')[1], 'base64'); } catch { return null; } }
  if (!/^https?:\/\//i.test(u)) { try { return fs.existsSync(u) ? fs.readFileSync(u) : null; } catch { return null; } }
  for (const h of [{ 'user-agent': UA, accept: 'image/*' }, { 'user-agent': BROWSER_UA, accept: 'image/avif,image/webp,image/*,*/*', ...(referer ? { referer } : {}) }]) {
    const r = await get(u, 20000, h);
    // Some CDNs serve photos as application/octet-stream: accept by magic bytes (JPEG / PNG / WebP), not only by content-type.
    if (r && r.ok) { const b = Buffer.from(await r.arrayBuffer()); if (b.length > 4000 && imageSize(b)) return b; }
    else await r?.body?.cancel().catch(() => {});
  }
  return null;
}

/** Watermark / publisher-overlay check via the repo's OCR detector when tesseract is installed (best effort). */
async function watermarked(b: Buffer): Promise<boolean> {
  try {
    const wm: any = await import('./watermark');
    if (!wm.ocrAvailable?.()) return false;
    const f = path.join(os.tmpdir(), `pp-${crypto.randomBytes(6).toString('hex')}.img`);
    fs.writeFileSync(f, b);
    try { return !!wm.watermarkCheck(f)?.flagged; } finally { fs.rmSync(f, { force: true }); }
  } catch { return false; }
}

/** Primary: the article's own photo. */
export async function articlePhoto(inp: ArticlePhotoInput, log: string[] = []): Promise<ResolvedPhoto | null> {
  if (inp.imageSrc && AI_SRC.has(String(inp.imageSrc))) log.push(`stored image is ${inp.imageSrc}, not an article photo`);
  for (const raw of inp.candidates) {
    const u = String(raw || '').trim();
    if (!u) continue;
    if (inp.imageSrc && AI_SRC.has(String(inp.imageSrc)) && !/^https?:/.test(u)) continue; // local AI/card file
    if (isYt(u)) { log.push('skip YouTube thumbnail'); continue; }
    if (/news\.google\./.test(u) || BAD_URL.test(u)) { log.push(`skip non-photo ${u.slice(0, 80)}`); continue; }
    const b = await download(u, inp.referer);
    if (!b) { log.push(`download failed ${u.slice(0, 90)}`); continue; }
    const ok = usablePhoto(b);
    if (!ok.ok) { log.push(`unusable (${ok.reason}) ${u.slice(0, 90)}`); continue; }
    if (await watermarked(b)) { log.push(`watermark/overlay detected ${u.slice(0, 90)}`); continue; }
    return { bytes: b, via: 'article', detail: u };
  }
  return null;
}

/** og:image / twitter:image of the article page (when the stored image is missing). */
export async function pageOgImage(link: string): Promise<string | null> {
  if (!link || !/^https?:/.test(link) || /news\.google\.|youtube\.com|youtu\.be|instagram\.com|facebook\.com/.test(link)) return null;
  const r = await get(link, 10000, { 'user-agent': BROWSER_UA, accept: 'text/html' });
  if (!r || !r.ok) return null;
  const html = (await r.text()).slice(0, 400000);
  const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]*content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/i);
  if (!m) return null;
  try { return new URL(m[1].replace(/&amp;/g, '&'), link).href; } catch { return null; }
}

const cleanKw = (s: string) => String(s || '').replace(/[^\p{L}\p{N}\s,-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const BAD_TITLE = /map|flag|logo|symbol|diagram|chart|icon|emblem|stamp|coat of arms|seal|poster|signature|screenshot|\.pdf|\.svg|cover|plan\b|watermark/i;
/** Aerial / satellite / map / cityscape / lake photos: rejected unless the story itself is about flood, city, lake ... */
export const AERIAL_TITLE = /aerial|satellite|skyline|cityscape|view of|\bmap\b|\blake\b|panorama|from above|bird.?s eye/i;
export const badTitle = (title: string, geo = true) => BAD_TITLE.test(title) || (!geo && AERIAL_TITLE.test(title));
const GOOD_LIC = /^(CC0|Public domain|PD[- ]|CC BY(-SA)?[ -]\d|CC BY(-SA)? \d|Attribution|GFDL|OGL)/i;

const unsplashMeta = (p: any) => ({
  text: `${p.alt_description || ''} ${p.description || ''} ${(p.tags || []).map((t: any) => t.title || t).join(' ')} ${p.location?.title || ''} ${p.location?.name || ''} ${p.user?.location || ''}`,
  country: String(p.location?.country || ''),
});
async function unsplash(q: string, geo = true): Promise<ResolvedPhoto | null> {
  const key = process.env.UNSPLASH_ACCESS_KEY; if (!key) return null;
  const r = await get(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=8&orientation=portrait&content_filter=high`, 15000,
    { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' });
  if (!r || !r.ok) return null;
  const j: any = await r.json();
  for (const p of rankStockMeta(j.results || [], unsplashMeta)) {
    const meta = unsplashMeta(p);
    if (badTitle(meta.text, geo) || westernStockReject(meta.text, meta.country)) continue;
    const u = p.urls?.regular || p.urls?.full; if (!u) continue;
    const b = await download(u); if (b && usablePhoto(b).ok && !(await watermarked(b))) return { bytes: b, via: 'unsplash', detail: `unsplash:${p.id} "${q}"`, credit: p.user?.name };
  }
  return null;
}
async function pexels(q: string, geo = true): Promise<ResolvedPhoto | null> {
  const key = process.env.PEXELS_API_KEY; if (!key) return null;
  const r = await get(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=8&orientation=portrait`, 15000, { Authorization: key });
  if (!r || !r.ok) return null;
  const j: any = await r.json();
  for (const p of rankStockMeta(j.photos || [], (x: any) => ({ text: String(x.alt || ''), country: '' }))) {
    if (badTitle(String(p.alt || ''), geo) || westernStockReject(String(p.alt || ''))) continue;
    const u = p.src?.large2x || p.src?.large; if (!u) continue;
    const b = await download(u); if (b && usablePhoto(b).ok && !(await watermarked(b))) return { bytes: b, via: 'pexels', detail: `pexels:${p.id} "${q}"`, credit: p.photographer };
  }
  return null;
}
/** Wikimedia Commons search (keyless). Free licences only, JPEG/PNG, >= 800px wide, no maps/logos/diagrams. */
export async function commonsSearch(q: string, geo = true): Promise<ResolvedPhoto | null> {
  let j: any = null;
  for (let attempt = 0; attempt < 3 && !j; attempt++) { // Commons search occasionally answers "cirrussearch-too-busy": retry politely
    if (attempt) await new Promise((res) => setTimeout(res, 2500 * attempt));
    const r = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=15&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1400`, 15000,
      { 'user-agent': UA, accept: 'application/json' });
    if (!r || !r.ok) continue;
    const x: any = await r.json().catch(() => null);
    if (x && !x.error) j = x;
  }
  if (!j) return null;
  const pages = rankStockMeta(
    (Object.values(j.query?.pages || {}) as any[]).sort((a, b) => (a.index || 0) - (b.index || 0)),
    (p) => {
      const ii = p.imageinfo?.[0] || {};
      return { text: `${p.title || ''} ${String(ii.extmetadata?.ImageDescription?.value || '').replace(/<[^>]+>/g, '')} ${String(ii.extmetadata?.Categories?.value || '')}`, country: '' };
    },
  );
  for (const p of pages) {
    const ii = p.imageinfo?.[0]; if (!ii || !['image/jpeg', 'image/png'].includes(ii.mime) || ii.width < 800 || ii.height < 500) continue;
    const lic = String(ii.extmetadata?.LicenseShortName?.value || ''); const title = String(p.title || '');
    const desc = `${title} ${String(ii.extmetadata?.ImageDescription?.value || '').replace(/<[^>]+>/g, '')} ${String(ii.extmetadata?.Categories?.value || '')}`;
    if (!GOOD_LIC.test(lic) || badTitle(title, geo) || westernStockReject(desc)) continue;
    const b = await download(ii.thumburl || ii.url); if (!b || !usablePhoto(b).ok || (await watermarked(b))) continue;
    const by = String(ii.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim().slice(0, 60);
    return { bytes: b, via: 'commons', detail: `commons: ${title} "${q}"`, credit: `${by ? by + ' | ' : ''}${lic}` };
  }
  return null;
}

/** Fallback 1: royalty-free photo. Tries the full keyword phrase, then shorter variants. */
export async function stockPhoto(keywords: string, log: string[] = [], geo?: boolean): Promise<ResolvedPhoto | null> {
  const kw = cleanKw(keywords); if (!kw) return null;
  const words = kw.split(/[\s,]+/).filter(Boolean);
  const queries = indiaAnchorQueries([...new Set([kw, words.slice(0, 3).join(' '), words.slice(0, 2).join(' ')])].filter((q) => q.length > 2));
  return stockPhotoQueries(queries, log, geo);
}

/** Try each cleaned visual query (best first) on Unsplash -> Pexels -> Wikimedia Commons. */
export async function stockPhotoQueries(queries: string[], log: string[] = [], geo?: boolean): Promise<ResolvedPhoto | null> {
  for (const q of indiaAnchorQueries([...new Set(queries.map((x) => cleanKw(x)))].filter((x) => x.length > 2)).slice(0, 6)) {
    const g = geo ?? visualQueriesFromEnglish(q).geo;
    for (const [name, fn] of [['unsplash', unsplash], ['pexels', pexels], ['commons', commonsSearch]] as const) {
      const r = await fn(q, g).catch(() => null);
      if (r) { log.push(`${name} hit for "${q}"`); return r; }
    }
    log.push(`no stock photo for "${q}"`);
  }
  return null;
}

/** Fallback 2 (optional): FLUX.1 [schnell], only when FAL_KEY or CF_API_TOKEN+CF_ACCOUNT_ID is configured. */
export async function fluxPhoto(prompt: string, log: string[] = []): Promise<ResolvedPhoto | null> {
  const p = indiaAiPrompt(cleanKw(prompt) || indiaAnchorQuery('rural Gujarat landscape'));
  if (process.env.FAL_KEY) {
    try {
      const r = await fetch('https://fal.run/fal-ai/flux/schnell', { method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { authorization: `Key ${process.env.FAL_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: p, image_size: { width: 1080, height: 1350 }, num_images: 1, num_inference_steps: 4, enable_safety_checker: true }) });
      if (r.ok) { const j: any = await r.json(); const u = j.images?.[0]?.url; const b = u ? await download(u) : null; if (b) return { bytes: b, via: 'fal-flux', detail: 'fal-ai/flux/schnell' }; }
      log.push(`fal ${r.status}`);
    } catch (e: any) { log.push(`fal ${String(e?.name || e)}`); }
  }
  if (process.env.CF_API_TOKEN && process.env.CF_ACCOUNT_ID) {
    try {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`, { method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { authorization: `Bearer ${process.env.CF_API_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p, steps: 4 }) });
      if (r.ok) { const j: any = await r.json(); if (j.result?.image) return { bytes: Buffer.from(j.result.image, 'base64'), via: 'cloudflare-flux', detail: 'flux-1-schnell' }; }
      log.push(`cloudflare ${r.status}`);
    } catch (e: any) { log.push(`cloudflare ${String(e?.name || e)}`); }
  }
  return null;
}

/** Full chain. Returns null when nothing usable is found (template then uses the branded background).
 *  Stock step: Deep's rule - translate the Gujarati headline to English first, then search with cleaned visual keywords
 *  (specific place names + news filler stripped) ALWAYS anchored to rural Gujarat / India. Western / Fahrenheit stock is rejected.
 *  If no Indian-context stock photo matches, optional Flux uses an explicit Gujarat prompt; otherwise the branded frame. */
export async function resolvePosterPhoto(o: { article: ArticlePhotoInput; link?: string; keywords: string; allowFlux?: boolean; headline?: string; summary?: string }, log: string[] = []): Promise<ResolvedPhoto | null> {
  const cands = [...o.article.candidates];
  if (o.link) { const og = await pageOgImage(o.link); if (og && !cands.includes(og)) cands.push(og); }
  const a = await articlePhoto({ ...o.article, candidates: cands }, log);
  if (a) return a;
  let queries: string[] = []; let geo: boolean | undefined;
  if (o.headline) {
    const v = await englishVisualQueries(o.headline, o.summary || '').catch(() => null);
    if (v) { queries = v.queries; geo = v.geo; log.push(`translated (${v.via}): "${v.english}" -> ${JSON.stringify(v.queries)}`); }
  }
  if (o.keywords) { const k = visualQueriesFromEnglish(o.keywords); queries = [...queries, ...k.queries]; if (geo === undefined) geo = k.geo; else geo = geo || k.geo; }
  const s = queries.length ? await stockPhotoQueries(queries, log, geo) : await stockPhoto(o.keywords, log);
  if (s) return s;
  if (o.allowFlux !== false) { const f = await fluxPhoto(queries[0] || o.keywords, log); if (f) return f; }
  return null;
}
