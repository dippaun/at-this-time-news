import { decodeNewsText, decodeNewsRecord } from './html-entities.mjs';
// Code-rendered AT THIS TIME MEDIA posters for POSTER_MODE=template (Dec 2026).
// DEFAULT layout = Deep's official AT THIS TIME MEDIA frames from lib/atm-layout.mjs, used as-is (pixel-faithful):
//   Slide 1: atmPostTree  (grey/red split, white rounded card, atm-logo.png + date, red accent bar, framed photo window,
//            red location chip + Baloo Bhai 2 headline, handle, cta-strip.png, promotion band e.g. atur-band-post.png)
//   Slide 2: atmDetailTree ("વિગતવાર સમાચાર" detail card with the summary / key points)
// Slide 1 carries no summary line, so it stays exactly the official layout; the summary goes on Slide 2.
// Optional layout: 'fullbleed' = the earlier dark full-bleed draft (kept for comparison only).
// Fed by lib/poster-copy.ts (text-only JSON) and lib/poster-photo.ts (free-first photo chain). No AI image generation.
// NEVER render a third-party news source.
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { atmPostTree, atmDetailTree, atmDate, bandHeight } from './atm-layout.mjs';
import { sanitizeHeadline, sanitizePosterText, truncatePosterText } from './gujarati-text.mjs';
import { resolveSlide2 } from './slide2.mjs';

export const PT = { W: 1080, H: 1350, SQ: 1080, RED: '#DF0909', ACCENT: '#DC0A0B', INK: '#0B0B0D' };
const GU = 'Baloo Bhai 2, Noto Sans Gujarati, Hind Vadodara';
const BODY = 'Hind Vadodara, Baloo Bhai 2, Noto Sans Gujarati';
const LATIN = 'Noto Sans, Baloo Bhai 2';
const FONT_DIR = () => path.join(process.cwd(), 'public', 'fonts');
let _fonts = null;
// Same font set as lib/render-v3.tsx (the production ATM renderer) so the output is identical to the official frames.
function fonts() {
  if (!_fonts) {
    const f = (n) => fs.readFileSync(path.join(FONT_DIR(), n));
    _fonts = [
      { name: 'Baloo Bhai 2', data: f('BalooBhai2-ExtraBold.ttf'), weight: 800 },
      { name: 'Baloo Bhai 2', data: f('BalooBhai2-Bold.ttf'), weight: 700 },
      { name: 'Hind Vadodara', data: f('HindVadodara-Medium.ttf'), weight: 500 },
      { name: 'Hind Vadodara', data: f('HindVadodara-SemiBold.ttf'), weight: 600 },
      { name: 'Hind Vadodara', data: f('HindVadodara-Bold.ttf'), weight: 700 },
      { name: 'Noto Sans', data: f('NotoSans-Bold.ttf'), weight: 700 },
      { name: 'Noto Sans', data: f('NotoSans-Black.ttf'), weight: 900 },
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-ExtraBold.ttf'), weight: 800 },
    ].map((x) => ({ ...x, style: 'normal' }));
  }
  return _fonts;
}
const el = (style, children) => ({ type: 'div', props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: children ?? '' } });
const img = (src, style = {}) => ({ type: 'img', props: { src, style } });

async function render(tree, W, H) {
  const svg = await satori(tree, { width: W, height: H, fonts: fonts() });
  return new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: false }, background: 'rgba(0,0,0,0)' }).render().asPng();
}
const asset = (n) => { const f = path.join(process.cwd(), 'public', 'brand', n); return fs.existsSync(f) ? 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') : null; };
const toUri = (x) => {
  if (!x) return null;
  if (Buffer.isBuffer(x)) return 'data:image/png;base64,' + x.toString('base64');
  if (typeof x === 'string' && x.startsWith('data:')) return x;
  if (typeof x === 'string' && fs.existsSync(x)) return 'data:image/png;base64,' + fs.readFileSync(x).toString('base64');
  return null;
};
const pngSize = (uri) => { try { const b = Buffer.from(String(uri).split(',')[1].slice(0, 44), 'base64'); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; } catch { return null; } };

/** Normalise any photo (jpeg/png/webp/jfif) to a JPEG data URI (ffmpeg, no native node deps). */
export function photoDataUri(input, W = PT.W, H = PT.H) {
  if (!input) return null;
  let buf = Buffer.isBuffer(input) ? input : (ArrayBuffer.isView(input) ? Buffer.from(input.buffer, input.byteOffset, input.byteLength) : (input instanceof ArrayBuffer ? Buffer.from(input) : null));
  if (!buf && typeof input === 'string') {
    if (input.startsWith('data:')) buf = Buffer.from(input.split(',')[1], 'base64');
    else if (fs.existsSync(input)) buf = fs.readFileSync(input);
  }
  if (!buf) return null;
  const id = crypto.randomBytes(6).toString('hex');
  const a = path.join(os.tmpdir(), `pt-${id}.bin`), b = path.join(os.tmpdir(), `pt-${id}.jpg`);
  try {
    fs.writeFileSync(a, buf);
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', a, '-vf', `scale=${Math.round(W * 1.2)}:${Math.round(H * 1.2)}:force_original_aspect_ratio=increase:flags=lanczos`, '-frames:v', '1', '-q:v', '2', b], { timeout: 30000 });
    if (r.status !== 0 || !fs.existsSync(b)) return null;
    return 'data:image/jpeg;base64,' + fs.readFileSync(b).toString('base64');
  } finally { fs.rmSync(a, { force: true }); fs.rmSync(b, { force: true }); }
}

/** Clean branded fallback shown INSIDE the official photo window when no usable photo exists (no text, no watermark). */
async function brandedFramePhoto() {
  const logo = asset('atm-logo.png');
  const tree = el({ position: 'relative', width: 890, height: 640, background: 'linear-gradient(160deg, #E6E6E6 0%, #D2D2D2 55%, #C9C9C9 100%)', alignItems: 'center', justifyContent: 'center' }, [
    el({ position: 'absolute', left: 0, bottom: 0, width: 890, height: 150, background: 'linear-gradient(180deg, rgba(223,9,9,0) 0%, rgba(223,9,9,0.22) 100%)' }),
    el({ position: 'absolute', left: -120, top: -160, width: 520, height: 520, borderRadius: 520, background: 'radial-gradient(circle, rgba(223,9,9,0.16) 0%, rgba(223,9,9,0) 70%)' }),
    logo ? img(logo, { width: 520, height: Math.round(520 * 256 / 2007), opacity: 0.92 }) : null,
  ].filter(Boolean));
  return 'data:image/png;base64,' + (await render(tree, 890, 640)).toString('base64');
}

/**
 * Official layout options shared by both slides.
 * o.band: undefined => default Atur promotion band (public/brand/atur-band-post.png); null => no band; or a band PNG (path/Buffer/data URI).
 */
function atmOptions(o) {
  const band = o.band === undefined ? asset('atur-band-post.png') : toUri(o.band);
  const bs = band ? pngSize(band) : null;
  return {
    logo: o.logo === undefined ? asset('atm-logo.png') : toUri(o.logo),
    cta: o.cta === undefined ? asset('cta-strip.png') : toUri(o.cta),
    band, bandH: band ? (bs ? bandHeight(bs.w, bs.h) : 270) : 0,
    date: typeof o.date === 'string' ? decodeNewsText(o.date) : atmDate(o.date || Date.now()),
    location: o.location === undefined ? 'કાલાવડ' : (typeof o.location === 'string' ? decodeNewsText(o.location) : o.location),
    handle: decodeNewsText(o.handle || '@at_this_time_kalavad'),
  };
}

/**
 * Slide 1 (official photo poster, 1080x1350). o = { photo, headline, date, location?, handle?, band?, logo?, cta?, layout?: 'atm'|'fullbleed' }
 * Returns { png, meta }.
 */
export async function renderPosterTemplate(o) {
  if (o.layout === 'fullbleed') return renderFullbleed(o);
  const base = atmOptions(o);
  const count = Math.max(1, Math.min(4, Number(o.photoCount) || (Array.isArray(o.photos) ? o.photos.length : 1) || 1));
  const raw = Array.isArray(o.photos) && o.photos.length ? o.photos : [o.photo];
  const photos = [];
  for (let i = 0; i < count; i++) {
    const slot = raw[i];
    // Raw image bytes (Buffer / Uint8Array) are photos themselves, not slot descriptors.
    const isBytes = ArrayBuffer.isView(slot) || slot instanceof ArrayBuffer;
    const src = slot && typeof slot === 'object' && !isBytes ? (slot.src || slot.url || slot.photo) : slot;
    const uri = photoDataUri(src, 890, 700) || (i === 0 && count === 1 ? await brandedFramePhoto() : null);
    photos.push(uri ? { src: uri, fx: slot?.fx, fy: slot?.fy, zoom: slot?.zoom } : null);
  }
  const photo = photos[0]?.src || (await brandedFramePhoto());
  const tree = atmPostTree({ ...base, photo, photos, photoCount: count, headline: sanitizeHeadline(decodeNewsText(o.headline)) });
  return { png: await render(tree, 1080, 1350), meta: { layout: 'atmPostTree', slide: 1, W: 1080, H: 1350, bandH: base.bandH, photo: !!o.photo || photos.some(Boolean), photoCount: count } };
}

/**
 * Slide 2 (official detail card, 1080x1350). o = { headline, points?: string[], summary?: string, chips?: string[], date, ... }
 * points default to the summary sentences (max 5), like the production detail slide.
 */
export async function renderPosterDetail(o) {
  o = { ...o, ...decodeNewsRecord({
    headline: o.headline, summary: o.summary, body: o.body, points: o.points,
    keywords: o.keywords, chips: o.chips, tag: o.tag, slide2: o.slide2,
    caption_parts: o.caption_parts, source: o.source, publisher: o.publisher,
    kicker: o.kicker, footer: o.footer,
  }) };
  const base = atmOptions(o);
  const resolved = resolveSlide2({ headline: o.headline, summary: o.summary, body: o.body, keywords: o.keywords || o.chips, tag: o.tag, slide2: o.slide2, caption_parts: o.caption_parts, points: o.points, source: o.source || o.publisher });
  const pts = resolved.points;
  const customChips = Array.isArray(o.chips) && o.chips.length && !resolved.custom ? o.chips : resolved.chips;
  const chips = customChips.map((x) => sanitizePosterText(String(x || '').replace(/^#/, ''))).filter(Boolean).slice(0, 4);
  const tree = atmDetailTree({ ...base, headline: sanitizeHeadline(resolved.headline || o.headline), points: pts, chips, kicker: o.kicker || resolved.kicker, footer: o.footer || resolved.footer });
  return { png: await render(tree, 1080, 1350), meta: { layout: 'atmDetailTree', slide: 2, W: 1080, H: 1350, bandH: base.bandH, points: pts.length, slide2Points: pts } };
}

// ---------------------------------------------------------------------------------------------------------------
// Optional earlier draft: dark full-bleed poster (layout: 'fullbleed'). Not the default.
const GU_MONTHS = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
const GU_DAYS = ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'];
const guDigits = (s) => String(s).replace(/[0-9]/g, (d) => '૦૧૨૩૪૫૬૭૮૯'[Number(d)]);
export function posterDate(ts) {
  const d = new Date(ts); if (isNaN(d.getTime())) return '';
  const x = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric', weekday: 'short' }).formatToParts(d).map((q) => [q.type, q.value]));
  return guDigits(`${x.day} ${GU_MONTHS[Number(x.month) - 1]} ${x.year}`) + ' · ' + GU_DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(x.weekday)];
}
async function measure(text, size, w, family, weight, lineHeight) {
  const tree = el({ width: w + 4, padding: 0 }, [el({ display: 'block', width: w, fontFamily: family, fontWeight: weight, fontSize: size, lineHeight }, text)]);
  const svg = await satori(tree, { width: w + 4, height: Math.ceil(size * lineHeight * 12) + 40, fonts: fonts() });
  const bb = new Resvg(svg, { font: { loadSystemFonts: false } }).getBBox();
  return bb ? { h: bb.y + bb.height, w: bb.width } : { h: size * lineHeight, w };
}
async function fit(text, w, maxLines, maxSize, minSize, family, weight, lh) {
  for (let size = maxSize; size >= minSize; size -= 2) {
    const m = await measure(text, size, w, family, weight, lh);
    const lines = Math.round((m.h + size * 0.1) / (size * lh));
    if (lines <= maxLines) return { size, lines, height: Math.ceil(lines * size * lh) };
  }
  return { size: minSize, lines: maxLines, height: Math.ceil(maxLines * minSize * lh) };
}
async function renderFullbleed(o) {
  const W = PT.W, H = o.square ? PT.SQ : PT.H;
  const PAD = 64, TW = W - PAD * 2;
  const band = toUri(o.band);
  const bs = band ? pngSize(band) : null;
  const bandH = band ? Math.max(110, Math.min(280, bs ? Math.round((W * bs.h) / bs.w) : 270)) : 0;
  const stripH = 84;
  const logo = o.logo === undefined ? asset('atm-logo.png') : toUri(o.logo);
  const date = typeof o.date === 'string' ? o.date : posterDate(o.date || Date.now());
  const headline = sanitizeHeadline(o.headline), summary = sanitizePosterText(o.summary), category = sanitizePosterText(o.category);
  const photo = photoDataUri(o.photo, W, H);
  const hs = await fit(headline, TW, o.square ? 3 : 4, o.square ? 74 : 84, 42, GU, 800, 1.24);
  const ss = summary ? await fit(summary, TW, 2, o.square ? 34 : 38, 26, BODY, 600, 1.38) : { size: 0, lines: 0, height: 0 };
  const pillH = category ? 62 : 0;
  const blockH = pillH + (pillH ? 22 : 0) + hs.height + (summary ? 18 + ss.height : 0);
  const blockBottom = H - bandH - stripH - 40;
  const children = [];
  if (photo) children.push(img(photo, { position: 'absolute', left: 0, top: 0, width: W, height: H, objectFit: 'cover', objectPosition: '50% 32%' }));
  else {
    children.push(el({ position: 'absolute', left: 0, top: 0, width: W, height: H, background: 'linear-gradient(160deg, #2A2B31 0%, #15161A 48%, #3A0708 100%)' }));
    if (logo) children.push(img(logo, { position: 'absolute', left: 140, top: Math.round(H * 0.3), width: 800, height: Math.round(800 * 256 / 2007), opacity: 0.1 }));
  }
  children.push(el({ position: 'absolute', left: 0, top: 0, width: W, height: 300, background: 'linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.28) 55%, rgba(0,0,0,0) 100%)' }));
  const gradTop = Math.max(260, blockBottom - blockH - 300);
  children.push(el({ position: 'absolute', left: 0, top: gradTop, width: W, height: H - gradTop, background: `linear-gradient(180deg, rgba(6,6,8,0) 0%, rgba(6,6,8,0.62) ${Math.round(((blockBottom - blockH - gradTop) / (H - gradTop)) * 100)}%, rgba(6,6,8,0.9) 78%, rgba(6,6,8,0.96) 100%)` }));
  if (logo) { const lh = 54, lw = Math.round(lh * 2007 / 256); children.push(el({ position: 'absolute', left: PAD - 10, top: 50, padding: '10px 18px', borderRadius: 18, background: 'rgba(255,255,255,0.96)' }, [img(logo, { width: lw, height: lh })])); }
  if (date) children.push(el({ position: 'absolute', right: PAD - 10, top: 56, height: 62, alignItems: 'center', padding: '0 24px', borderRadius: 62, background: 'rgba(10,10,12,0.72)', border: '2px solid rgba(255,255,255,0.35)', fontFamily: GU, fontWeight: 700, fontSize: 30, color: '#FFFFFF', whiteSpace: 'nowrap' }, date));
  const block = [];
  if (category) block.push(el({ alignItems: 'center', alignSelf: 'flex-start', height: pillH, borderRadius: pillH, padding: '0 30px 0 22px', gap: 12, background: PT.ACCENT }, [
    el({ width: 14, height: 14, borderRadius: 14, background: '#FFFFFF' }),
    el({ fontFamily: GU, fontWeight: 800, fontSize: 34, color: '#FFFFFF', lineHeight: 1.1, whiteSpace: 'nowrap' }, category)]));
  block.push(el({ display: 'block', width: TW, marginTop: pillH ? 22 : 0, fontFamily: GU, fontWeight: 800, fontSize: hs.size, lineHeight: 1.24, color: '#FFFFFF' }, headline));
  if (summary) block.push(el({ display: 'block', width: TW, marginTop: 18, fontFamily: BODY, fontWeight: 600, fontSize: ss.size, lineHeight: 1.38, color: '#F1F1F1' }, summary));
  children.push(el({ position: 'absolute', left: PAD, top: blockBottom - blockH, width: TW, height: blockH, flexDirection: 'column', justifyContent: 'flex-end' }, block));
  const stripTop = H - bandH - stripH;
  children.push(el({ position: 'absolute', left: 0, top: stripTop, width: W, height: stripH, alignItems: 'center', justifyContent: 'space-between', padding: `0 ${PAD}px`, background: PT.RED }, [
    el({ fontFamily: LATIN, fontWeight: 900, fontSize: 32, color: '#FFFFFF' }, o.handle || '@at_this_time_kalavad'),
    el({ fontFamily: GU, fontWeight: 800, fontSize: 34, color: '#FFFFFF' }, o.place || 'કાલાવડ')]));
  if (band) children.push(img(band, { position: 'absolute', left: 0, top: H - bandH, width: W, height: bandH, objectFit: 'cover' }));
  const png = await render(el({ position: 'relative', width: W, height: H, overflow: 'hidden', background: PT.INK }, children), W, H);
  return { png, meta: { layout: 'fullbleed', W, H, bandH, photo: !!photo } };
}
