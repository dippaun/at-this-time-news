// Code-rendered AT THIS TIME MEDIA poster template (POSTER_MODE=template, Dec 2026).
// 1080x1350 Instagram feed poster (option square: 1080x1080), rendered with satori + @resvg/resvg-js and the bundled
// Baloo Bhai 2 / Hind Vadodara / Noto Sans Gujarati fonts => crisp Gujarati shaping, Rs 0, no AI image generation.
//   full-bleed background photo (or branded AT THIS TIME MEDIA editorial background) + dark gradient for contrast
//   official ATM logo top-left + Gujarati date badge top-right, red category pill,
//   bold white headline with automatic font-size fit (measured, never overflows), short summary line,
//   bottom branding strip "@at_this_time_kalavad · કાલાવડ" (NEVER a third-party news source), optional Atur promo band.
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';

export const PT = { W: 1080, H: 1350, SQ: 1080, RED: '#DF0909', ACCENT: '#DC0A0B', INK: '#0B0B0D' };
const GU = 'Baloo Bhai 2, Noto Sans Gujarati, Hind Vadodara';
const BODY = 'Hind Vadodara, Baloo Bhai 2, Noto Sans Gujarati';
const LATIN = 'Noto Sans, Baloo Bhai 2';
const FONT_DIR = () => path.join(process.cwd(), 'public', 'fonts');
let _fonts = null;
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
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-Bold.ttf'), weight: 700 },
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-ExtraBold.ttf'), weight: 800 },
    ].map((x) => ({ ...x, style: 'normal' }));
  }
  return _fonts;
}
const el = (style, children) => ({ type: 'div', props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: children ?? '' } });
const img = (src, style = {}) => ({ type: 'img', props: { src, style } });

const GU_MONTHS = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
const GU_DAYS = ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'];
const guDigits = (s) => String(s).replace(/[0-9]/g, (d) => '૦૧૨૩૪૫૬૭૮૯'[Number(d)]);
/** "૧૮ ડિસેમ્બર ૨૦૨૬ · શુક્રવાર" (IST, Gujarati digits). */
export function posterDate(ts) {
  const d = new Date(ts); if (isNaN(d.getTime())) return '';
  const x = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric', weekday: 'short' }).formatToParts(d).map((q) => [q.type, q.value]));
  return guDigits(`${x.day} ${GU_MONTHS[Number(x.month) - 1]} ${x.year}`) + ' · ' + GU_DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(x.weekday)];
}

const asset = (n) => { const f = path.join(process.cwd(), 'public', 'brand', n); return fs.existsSync(f) ? 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') : null; };

/** Normalise any photo (jpeg/png/webp/jfif) to a JPEG data URI, scaled to cover the canvas (ffmpeg, no native node deps). */
export function photoDataUri(input, W = PT.W, H = PT.H) {
  if (!input) return null;
  let buf = Buffer.isBuffer(input) ? input : null;
  if (!buf && typeof input === 'string') {
    if (input.startsWith('data:')) buf = Buffer.from(input.split(',')[1], 'base64');
    else if (fs.existsSync(input)) buf = fs.readFileSync(input);
  }
  if (!buf) return null;
  const id = crypto.randomBytes(6).toString('hex');
  const a = path.join(os.tmpdir(), `pt-${id}.bin`), b = path.join(os.tmpdir(), `pt-${id}.jpg`);
  try {
    fs.writeFileSync(a, buf);
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', a, '-vf', `scale=${W * 1.2}:${H * 1.2}:force_original_aspect_ratio=increase:flags=lanczos`, '-frames:v', '1', '-q:v', '2', b], { timeout: 30000 });
    if (r.status !== 0 || !fs.existsSync(b)) return null;
    return 'data:image/jpeg;base64,' + fs.readFileSync(b).toString('base64');
  } finally { fs.rmSync(a, { force: true }); fs.rmSync(b, { force: true }); }
}

async function render(tree, W, H) {
  const svg = await satori(tree, { width: W, height: H, fonts: fonts() });
  return { svg, png: new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: false } }).render().asPng() };
}

/** Measure a text block: render it alone at `size` in a box of width `w`; returns the inked height and width. */
async function measure(text, size, w, family, weight, lineHeight) {
  const tree = el({ width: w + 4, padding: 0 }, [el({ display: 'block', width: w, fontFamily: family, fontWeight: weight, fontSize: size, lineHeight }, text)]);
  const svg = await satori(tree, { width: w + 4, height: Math.ceil(size * lineHeight * 12) + 40, fonts: fonts() });
  const bb = new Resvg(svg, { font: { loadSystemFonts: false } }).getBBox();
  return bb ? { h: bb.y + bb.height, w: bb.width } : { h: size * lineHeight, w };
}

/** Largest headline size whose wrapped block fits in maxLines lines (and maxH px). */
export async function fitHeadline(text, w, maxLines = 4, maxSize = 84, minSize = 44) {
  const lh = 1.24;
  for (let size = maxSize; size >= minSize; size -= 2) {
    const m = await measure(text, size, w, GU, 800, lh);
    const lines = Math.round((m.h + size * 0.1) / (size * lh));
    if (lines <= maxLines) return { size, lines, height: Math.ceil(lines * size * lh) };
  }
  return { size: minSize, lines: maxLines, height: Math.ceil(maxLines * minSize * lh) };
}
async function fitSummary(text, w, maxLines = 2, maxSize = 38, minSize = 28) {
  const lh = 1.38;
  for (let size = maxSize; size >= minSize; size -= 2) {
    const m = await measure(text, size, w, BODY, 600, lh);
    const lines = Math.round((m.h + size * 0.1) / (size * lh));
    if (lines <= maxLines) return { size, lines, height: Math.ceil(lines * size * lh) };
  }
  return { size: minSize, lines: maxLines, height: Math.ceil(maxLines * minSize * lh) };
}

const pngSize = (uri) => { try { const b = Buffer.from(String(uri).split(',')[1].slice(0, 44), 'base64'); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; } catch { return null; } };

/**
 * Render a poster PNG.
 * o = { photo (Buffer | path | data URI | null), category, headline, summary, date (ts or string), square?, band? (data URI of promo band),
 *       handle?, place?, logo? }
 * Returns { png, meta: { headlineSize, headlineLines, summarySize, W, H, bandH } }.
 */
export async function renderPosterTemplate(o) {
  const W = PT.W, H = o.square ? PT.SQ : PT.H;
  const PAD = 64, TW = W - PAD * 2;
  const band = o.band || null;
  const bs = band ? pngSize(band) : null;
  const bandH = band ? Math.max(110, Math.min(280, bs ? Math.round((W * bs.h) / bs.w) : 270)) : 0;
  const stripH = 84;
  const logo = o.logo === undefined ? asset('atm-logo.png') : o.logo;
  const date = typeof o.date === 'string' ? o.date : posterDate(o.date || Date.now());
  const headline = String(o.headline || '').trim();
  const summary = String(o.summary || '').trim();
  const category = String(o.category || '').trim();
  const photo = photoDataUri(o.photo, W, H);

  const hs = await fitHeadline(headline, TW, o.square ? 3 : 4, o.square ? 74 : 84, 42);
  const ss = summary ? await fitSummary(summary, TW, 2, o.square ? 34 : 38, 26) : { size: 0, lines: 0, height: 0 };
  const pillH = category ? 62 : 0;
  const blockH = pillH + (pillH ? 22 : 0) + hs.height + (summary ? 18 + ss.height : 0);
  const blockBottom = H - bandH - stripH - 40;

  const children = [];
  // background
  if (photo) {
    children.push(img(photo, { position: 'absolute', left: 0, top: 0, width: W, height: H, objectFit: 'cover', objectPosition: '50% 32%' }));
  } else {
    // branded editorial background: deep charcoal with red diagonal glow and the ATM red accent
    children.push(el({ position: 'absolute', left: 0, top: 0, width: W, height: H, background: 'linear-gradient(160deg, #2A2B31 0%, #15161A 48%, #3A0708 100%)' }));
    children.push(el({ position: 'absolute', left: -260, top: 180, width: 1100, height: 1100, borderRadius: 1100, background: 'radial-gradient(circle, rgba(223,9,9,0.38) 0%, rgba(223,9,9,0) 70%)' }));
    if (logo) children.push(img(logo, { position: 'absolute', left: 140, top: Math.round(H * 0.3), width: 800, height: Math.round(800 * 256 / 2007), opacity: 0.1 }));
  }
  // contrast gradients: light top scrim for the header, strong bottom gradient behind the text
  children.push(el({ position: 'absolute', left: 0, top: 0, width: W, height: 300, background: 'linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.28) 55%, rgba(0,0,0,0) 100%)' }));
  const gradTop = Math.max(260, blockBottom - blockH - 300);
  children.push(el({ position: 'absolute', left: 0, top: gradTop, width: W, height: H - gradTop, background: `linear-gradient(180deg, rgba(6,6,8,0) 0%, rgba(6,6,8,0.62) ${Math.round(((blockBottom - blockH - gradTop) / (H - gradTop)) * 100)}%, rgba(6,6,8,0.9) 78%, rgba(6,6,8,0.96) 100%)` }));

  // header: white logo plate top-left, date badge top-right
  if (logo) {
    const lh = 54, lw = Math.round(lh * 2007 / 256);
    children.push(el({ position: 'absolute', left: PAD - 10, top: 50, padding: '10px 18px', borderRadius: 18, background: 'rgba(255,255,255,0.96)', boxShadow: '0 6px 18px rgba(0,0,0,0.35)' }, [
      img(logo, { width: lw, height: lh }),
    ]));
  }
  if (date) children.push(el({ position: 'absolute', right: PAD - 10, top: 56, height: 62, alignItems: 'center', padding: '0 24px', borderRadius: 62, background: 'rgba(10,10,12,0.72)', border: '2px solid rgba(255,255,255,0.35)', fontFamily: GU, fontWeight: 700, fontSize: 30, color: '#FFFFFF', whiteSpace: 'nowrap' }, date));

  // text block
  const block = [];
  if (category) block.push(el({ alignItems: 'center', alignSelf: 'flex-start', height: pillH, borderRadius: pillH, padding: '0 30px 0 22px', gap: 12, background: PT.ACCENT, boxShadow: '0 4px 14px rgba(0,0,0,0.35)' }, [
    el({ width: 14, height: 14, borderRadius: 14, background: '#FFFFFF' }),
    el({ fontFamily: GU, fontWeight: 800, fontSize: 34, color: '#FFFFFF', lineHeight: 1.1, whiteSpace: 'nowrap' }, category),
  ]));
  block.push(el({ display: 'block', width: TW, marginTop: pillH ? 22 : 0, fontFamily: GU, fontWeight: 800, fontSize: hs.size, lineHeight: 1.24, color: '#FFFFFF', textShadow: '0 3px 14px rgba(0,0,0,0.75)' }, headline));
  if (summary) block.push(el({ display: 'block', width: TW, marginTop: 18, fontFamily: BODY, fontWeight: 600, fontSize: ss.size, lineHeight: 1.38, color: '#F1F1F1', textShadow: '0 2px 10px rgba(0,0,0,0.8)' }, summary));
  children.push(el({ position: 'absolute', left: PAD, top: blockBottom - blockH, width: TW, height: blockH, flexDirection: 'column', justifyContent: 'flex-end' }, block));

  // bottom branding strip (our own branding only)
  const stripTop = H - bandH - stripH;
  children.push(el({ position: 'absolute', left: 0, top: stripTop, width: W, height: stripH, alignItems: 'center', justifyContent: 'space-between', padding: `0 ${PAD}px`, background: PT.RED, borderTop: '3px solid rgba(255,255,255,0.22)' }, [
    el({ fontFamily: LATIN, fontWeight: 900, fontSize: 32, color: '#FFFFFF', letterSpacing: 0.4 }, o.handle || '@at_this_time_kalavad'),
    el({ alignItems: 'center', gap: 14 }, [
      el({ width: 10, height: 10, borderRadius: 10, background: '#FFFFFF' }),
      el({ fontFamily: GU, fontWeight: 800, fontSize: 34, color: '#FFFFFF' }, o.place || 'કાલાવડ'),
    ]),
  ]));
  if (band) children.push(img(band, { position: 'absolute', left: 0, top: H - bandH, width: W, height: bandH, objectFit: 'cover' }));

  const tree = el({ position: 'relative', width: W, height: H, overflow: 'hidden', background: PT.INK }, children);
  const out = await render(tree, W, H);
  return { png: out.png, meta: { headlineSize: hs.size, headlineLines: hs.lines, summarySize: ss.size, W, H, bandH, photo: !!photo } };
}
