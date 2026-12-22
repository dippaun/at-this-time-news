// Client-side poster framing for the admin preview.
// When an editor swaps a post's photo, the real poster (frame_url) only exists after the pipeline re-renders it and Pages deploys (10-20 min).
// Until then the preview must NEVER show the raw photo: this module puts the new photo into the SAME branded poster frame (AT THIS TIME KALAVAD):
// it takes the last rendered poster of the post (crimson background, headline, location tab, white photo frame), finds the photo window,
// paints the new photo into it (object-fit: cover, 50% 38% like the server render) and redraws the in-frame overlay (scrim, logo badge,
// handle, date line) with satori, using the same badge as the posters. The pipeline's own render replaces this as soon as it is deployed.
import satori, { init } from 'satori/standalone';
import { badge, background, FONT_FILES } from '../lib/mandi-layout.mjs';
import { splitHeadline } from '../lib/headline.ts';   // same kicker/hook split as the server poster
import { sanitizeHeadline, sanitizePosterText, truncatePosterText } from '../lib/gujarati-text.mjs';

const BASE = new URL('.', import.meta.url).href;
const LATIN = 'Noto Sans, Baloo Bhai 2';
const HV = 'Hind Vadodara, Baloo Bhai 2, Noto Sans';
const W = 1080, H = 1350, FX = 20, BORDER = 5, RADIUS = 24, YELLOW = '#FFD60A';
let booting = null, FONTS = null;
function boot() {
  return (booting ||= (async () => {
    await init(fetch(BASE + 'mfonts/layout.wasm'));
    FONTS = await Promise.all(FONT_FILES.map(async (f) => ({ name: f.name, weight: f.weight, style: 'normal', data: await (await fetch(BASE + 'mfonts/' + f.file)).arrayBuffer() })));
  })().catch((e) => { booting = null; throw e; }));
}
const el = (style, children) => ({ type: 'div', props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children } });

/** The in-frame overlay of the v3 post (lib/render-v3.tsx FrameFx, the frame_url variant): bottom scrim, logo badge top-right, handle + date line. */
function fxTree(iw, ih, brand) {
  return el({ position: 'relative', width: iw, height: ih }, [
    el({ position: 'absolute', left: 0, bottom: 0, width: iw, height: 190, background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.62) 100%)' }, ''),
    el({ position: 'absolute', right: 20, top: 20 }, [badge(128, brand.brandName, brand.brandTag)]),
    el({ position: 'absolute', left: 26, bottom: 20, width: iw - 52, justifyContent: 'space-between', alignItems: 'center' }, [
      el({ fontFamily: LATIN, fontWeight: 700, fontSize: 28, color: '#fff', letterSpacing: 0.4, whiteSpace: 'nowrap' }, brand.handle),
      brand.date ? el({ fontFamily: HV, fontWeight: 600, fontSize: 28, color: 'rgba(255,255,255,0.92)', lineHeight: 1.3, whiteSpace: 'nowrap' }, brand.date) : null,
    ]),
  ]);
}

const white = (d, i) => d[i] > 244 && d[i + 1] > 244 && d[i + 2] > 244;
/** Locate the white-bordered photo window of a rendered v3 post: { top, bottom } = outer edges (bottom exclusive) of the white frame.
 *  The left border column (x = FX + 4) is white from the top to the bottom corner arc, the arc starts ~10 px in at that column (radius 24),
 *  and the top edge is pinned exactly with the centre column. */
function findWindow(ctx) {
  const col = (x) => ctx.getImageData(x, 0, 1, H).data;
  const left = col(FX + BORDER - 1), cx = col(W / 2);
  let best = null, s = -1;
  for (let y = 0; y <= H; y++) { const w = y < H && white(left, y * 4); if (w && s < 0) s = y; if (!w && s >= 0) { if (!best || y - s > best[1] - best[0]) best = [s, y]; s = -1; } }
  if (!best || best[1] - best[0] < 400) return null;
  let top = -1; for (let y = Math.max(0, best[0] - 20); y < best[0] + 10; y++) if (white(cx, y * 4) && white(cx, (y + 1) * 4) && white(cx, (y + 3) * 4)) { top = y; break; }
  if (top < 0) return null;
  const bottom = best[1] + 9;
  if (bottom - top < 500 || bottom > H) return null;
  return { top, bottom };
}
/** The location tab straddles the frame's top-left edge (48, top-28, 56 px high, fully rounded, white). Measure it from the poster itself,
 *  3 px below its top edge where only the white pill is (no dot or text yet), so the pill keeps its real text (the story's place). */
function findPill(ctx, top) {
  const y = top - 25, row = ctx.getImageData(0, y, W, 1).data;
  let s = -1;
  for (let x = 40; x < W / 2; x++) { const w = white(row, x * 4); if (w && s < 0) s = x; if ((!w || x === W / 2 - 1) && s >= 0) { if (x - s >= 20 && s >= 56 && s <= 80) return { x: FX + 28, y: top - 28, w: x + 16 - (FX + 28), h: 56 }; s = -1; } }
  return null;
}
const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };

/** base: loaded <img> of the post's last rendered poster (1080x1350). photo: loaded <img> of the new photo (CORS-clean). Returns a JPEG Blob. */
export async function framePoster({ base, photo, brand }) {
  if (base.naturalWidth !== W || base.naturalHeight !== H) throw new Error('unexpected poster size');
  await boot();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(base, 0, 0);
  const win = findWindow(ctx); if (!win) throw new Error('photo frame not found');
  const pill = findPill(ctx, win.top), pillPx = pill && ctx.getImageData(pill.x, pill.y, pill.w, pill.h);
  const x = FX + BORDER, y = win.top + BORDER, iw = W - 2 * FX - 2 * BORDER, ih = win.bottom - win.top - 2 * BORDER, r = RADIUS - BORDER;
  ctx.save(); rr(ctx, x, y, iw, ih, r); ctx.clip();
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, iw, ih);
  const k = Math.max(iw / photo.naturalWidth, ih / photo.naturalHeight), dw = photo.naturalWidth * k, dh = photo.naturalHeight * k;
  ctx.drawImage(photo, x + (iw - dw) * 0.5, y + (ih - dh) * 0.38, dw, dh);
  const svg = await satori(fxTree(iw, ih, brand), { width: iw, height: ih, fonts: FONTS });
  const fx = new Image(); fx.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await fx.decode();
  ctx.drawImage(fx, x, y, iw, ih);
  ctx.restore();
  if (pill) { const t = document.createElement('canvas'); t.width = pill.w; t.height = pill.h; t.getContext('2d').putImageData(pillPx, 0, 0); ctx.save(); rr(ctx, pill.x + 0.5, pill.y + 0.5, pill.w - 1, pill.h - 1, 27.5); ctx.clip(); ctx.drawImage(t, pill.x, pill.y); ctx.restore(); }   // the pill sits on top of the photo, as in the server render
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.92));
}

// ---------------------------------------------------------------- from scratch (no deployed v3 poster to start from: the post had no photo yet)
// Port of lib/render-v3.tsx (planHeader / Background / HeaderBlock / PhotoFrame / LocPill / adapt) so a post that never had a v3 poster
// (e.g. it sat in "No basic news content" because it had no photo) still previews as the real poster once a photo is chosen.
const GU = 'Baloo Bhai 2, Hind Vadodara, Noto Sans';
let measureCtx = null;
async function measurer() {
  if (measureCtx) return measureCtx;
  const f = FONTS.find((x) => x.name === 'Baloo Bhai 2'); const ff = new FontFace('Baloo Bhai 2', f.data, { weight: '800' }); await ff.load(); document.fonts.add(ff);
  measureCtx = document.createElement('canvas').getContext('2d'); measureCtx.font = "800 100px 'Baloo Bhai 2'"; return measureCtx;
}
const hash = (x) => { let h = 2166136261; for (const c of x) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
async function planHeader(kicker, hook, maxW, maxH) {
  const m = await measurer(); const w100 = (t) => m.measureText(t).width; const sp = Math.max(18, w100('અ અ') - w100('અઅ'));
  const wrap = (text, n) => {
    const words = text.split(' ').filter(Boolean); if (n <= 1 || words.length <= 1) return { lines: [words.join(' ')], w: w100(words.join(' ')) };
    const wd = words.map(w100), pre = [0]; wd.forEach((x, i) => pre.push(pre[i] + x)); const seg = (a, b) => pre[b] - pre[a] + sp * (b - a - 1);
    const N = words.length, k = Math.min(n, N), dp = Array.from({ length: k + 1 }, () => Array(N + 1).fill(Infinity)), cut = Array.from({ length: k + 1 }, () => Array(N + 1).fill(0)); dp[0][0] = 0;
    for (let j = 1; j <= k; j++) for (let i = j; i <= N; i++) for (let q = j - 1; q < i; q++) { const v = Math.max(dp[j - 1][q], seg(q, i)); if (v < dp[j][i]) { dp[j][i] = v; cut[j][i] = q; } }
    const lines = []; let i = N; for (let j = k; j >= 1; j--) { const q = cut[j][i]; lines.unshift(words.slice(q, i).join(' ')); i = q; } return { lines, w: dp[k][N] };
  };
  const plan = (text, maxSize, minOne, minTwo, maxLines) => {
    if (!text) return { lines: [], size: 0 };
    for (let n = 1; n <= maxLines; n++) { const { lines, w } = wrap(text, n); const size = Math.min(maxSize, Math.floor((maxW * 100) / (w * 1.015)));
      if (lines.length < n && n > 1) break; if (size >= (n === 1 ? minOne : n === 2 ? minTwo : 0) || n === maxLines) return { lines, size: Math.max(size, 30) }; }
    const r = wrap(text, maxLines); return { lines: r.lines, size: Math.max(30, Math.floor((maxW * 100) / (r.w * 1.015))) };
  };
  let k = plan(kicker, 60, 50, 38, 2), h = plan(hook, 112, 92, 66, 3);
  const heightOf = () => k.lines.length * k.size * 1.22 + (k.lines.length && h.lines.length ? 4 : 0) + h.lines.length * h.size * 1.14;
  for (let g = 0; g < 60 && heightOf() > maxH; g++) { if (h.size >= 58 && h.size * 1.14 * h.lines.length > k.size * 1.22 * k.lines.length) h = { ...h, size: h.size - 3 }; else if (k.size > 34) k = { ...k, size: k.size - 2 }; else h = { ...h, size: h.size - 3 }; }
  return { kicker: k, hook: h, height: heightOf() };
}
const pillTree = (g, loc) => el({ alignItems: 'center', position: 'absolute', left: g.fx + 28, top: g.fy - 28, height: 56, borderRadius: 56, background: '#FFFFFF', padding: '0 26px 0 20px', gap: 12, boxShadow: '0 6px 16px rgba(60,0,0,0.38)' }, [
  el({ width: 16, height: 16, borderRadius: 16, background: '#E31E24' }, ''), el({ fontFamily: HV, fontWeight: 700, fontSize: 34, color: '#B8111A', lineHeight: 1.25, whiteSpace: 'nowrap' }, loc)]);
const svgImg = async (tree, w, h) => { const svg = await satori(tree, { width: w, height: h, fonts: FONTS }); const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await im.decode(); return im; };

/** The whole 4:5 poster from the post's headline: crimson background, yellow kicker + white hook, white photo frame holding the photo, KALAVAD badge, handle, swipe pill. */
export async function composePoster({ photo, headline, location, brand, seedKey }) {
  await boot();
  const { kicker, hook } = splitHeadline(sanitizeHeadline(headline));
  const plan = await planHeader(kicker, hook, W - 104, 366);
  const hdrTop = 30, hdrH = Math.min(366, Math.max(270, Math.ceil(plan.height))), fy = hdrTop + hdrH + 50, fh = H - 20 - fy, g = { fx: FX, fy, fw: W - 2 * FX, fh };
  const top = hdrTop + Math.max(0, (hdrH - plan.height) / 2), iw = g.fw - 2 * BORDER, ih = fh - 2 * BORDER;
  const line = (t, size, color, lh, shadow) => el({ justifyContent: 'center', fontFamily: GU, fontWeight: 800, fontSize: size, lineHeight: lh, color, whiteSpace: 'nowrap', textShadow: shadow }, t);
  const A = el({ position: 'relative', width: W, height: H, overflow: 'hidden', background: '#B8111A' }, [
    background(W, H, hash(seedKey || headline || '')),
    el({ flexDirection: 'column', alignItems: 'center', position: 'absolute', left: 0, top, width: W }, [
      ...plan.kicker.lines.map((t) => line(t, plan.kicker.size, YELLOW, 1.22, '0 3px 8px rgba(70,0,0,0.5)')), el({ height: plan.kicker.lines.length ? 4 : 0 }, ''),
      ...plan.hook.lines.map((t) => line(t, plan.hook.size, '#FFFFFF', 1.14, '0 5px 14px rgba(60,0,0,0.55)'))]),
    el({ position: 'absolute', left: g.fx, top: g.fy, width: g.fw, height: g.fh, borderRadius: RADIUS, border: BORDER + 'px solid #FFFFFF', background: '#FFFFFF', boxShadow: '0 14px 40px rgba(60,0,0,0.45)' }, ''),
  ]);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d');
  ctx.drawImage(await svgImg(A, W, H), 0, 0);
  const x = FX + BORDER, y = fy + BORDER, r = RADIUS - BORDER;
  ctx.save(); rr(ctx, x, y, iw, ih, r); ctx.clip();
  const k = Math.max(iw / photo.naturalWidth, ih / photo.naturalHeight), dw = photo.naturalWidth * k, dh = photo.naturalHeight * k;
  ctx.drawImage(photo, x + (iw - dw) * 0.5, y + (ih - dh) * 0.38, dw, dh);
  ctx.drawImage(await svgImg(fxTree(iw, ih, brand), iw, ih), x, y, iw, ih);
  ctx.restore();
  ctx.drawImage(await svgImg(el({ position: 'relative', width: W, height: H }, [pillTree(g, location || 'કાલાવડ')]), W, H), 0, 0);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.92));
}


// ---------------------------------------------------------------- AT THIS TIME MEDIA template (live preview, same layout as the server)
// lib/atm-layout.mjs builds the poster tree for BOTH lib/render-v3.tsx (pipeline) and this live preview => the admin shows exactly what the
// pipeline will render: photo + headline + date + location chip + the selected promotion band (or none).
import { atmPostTree, atmDate, bandHeight } from '../lib/atm-layout.mjs';
export { atmDate };
const BRAND = new URL('../brand/', BASE).href;
const dataUrlCache = new Map();
async function urlToData(u) {
  if (dataUrlCache.has(u)) return dataUrlCache.get(u);
  const job = (async () => { const r = await fetch(u, { mode: 'cors', cache: 'force-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u); const b = await r.blob();
    return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('read failed')); fr.readAsDataURL(b); }); })();
  dataUrlCache.set(u, job); job.catch(() => dataUrlCache.delete(u)); return job;
}
const imgSize = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([0, 0]); im.src = src; });
function photoData(photo) {
  const k = Math.min(1, 1200 / Math.max(photo.naturalWidth, 1));
  const c = document.createElement('canvas'); c.width = Math.round(photo.naturalWidth * k); c.height = Math.round(photo.naturalHeight * k);
  c.getContext('2d').drawImage(photo, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}
/** Slide 1 in Deep's AT THIS TIME MEDIA template. photo = loaded HTMLImageElement (CORS-clean); bandUrl = promotion band (null = no promotion).
 *  photos = optional array of loaded images (or { photo, fx, fy, zoom }) for 2/3/4-image collages. */
export async function composeAtm({ photo, photos, photoCount, slots, headline, location, publishedAt, bandUrl, handle }) {
  await boot();
  const [logo, cta, band] = await Promise.all([urlToData(BRAND + 'atm-logo.png'), urlToData(BRAND + 'cta-strip.png'), bandUrl ? urlToData(bandUrl) : null]);
  const [bw, bh] = band ? await imgSize(band) : [0, 0];
  const count = Math.max(1, Math.min(4, Number(photoCount) || (Array.isArray(photos) ? photos.length : 1) || 1));
  const list = [];
  for (let i = 0; i < count; i++) {
    const raw = Array.isArray(photos) ? photos[i] : (i === 0 ? photo : null);
    const im = raw && raw.photo ? raw.photo : raw;
    const slot = (slots && slots[i]) || (raw && typeof raw === 'object' && raw.fx != null ? raw : {});
    if (im && im.naturalWidth) list.push({ src: photoData(im), fx: slot.fx, fy: slot.fy, zoom: slot.zoom });
    else list.push(null);
  }
  if (!list[0]) {
    const slate = photo || await brandSlate(location);
    list[0] = { src: photoData(slate), fx: 50, fy: 38, zoom: 1 };
  }
  const tree = atmPostTree({ photo: list[0]?.src, photos: list, photoCount: count, headline: sanitizeHeadline(headline), location: sanitizePosterText(location) || 'કાલાવડ', date: atmDate(publishedAt), logo, cta,
    band, bandH: band ? bandHeight(bw, bh) : 0, handle: handle || '@at_this_time_kalavad' });
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').drawImage(await svgImg(tree, W, H), 0, 0, W, H);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.92));
}


// ---------------------------------------------------------------- Dynamic slides (admin cards + editor): Slide 2 = detail card, same layout as lib/render-v3.tsx renderDetailV3
import { atmDetailTree } from '../lib/atm-layout.mjs';
const cleanPt = (x) => sanitizePosterText(String(x || '').replace(/^[\s•\-*✅▪️◾●]+/, '').replace(/#\S+/g, ''));
/** The same key points the pipeline prints on the detail card (lib/render-v3.tsx detailPoints). */
export function detailPoints(d) {
  const sentences = (t) => String(t || '').split(/(?<=[.!?।])\s+|\n+/).map(cleanPt).filter((x) => x.length > 6);
  const pts = (d.points || []).map(cleanPt).filter((x) => x.length > 6);
  const key = (x) => x.replace(/[^\u0A80-\u0AFF\w]/g, '').slice(0, 24);
  for (const x of [...sentences(d.summary), ...String(d.body || '').split(/\n+/).flatMap(sentences)]) { if (pts.length >= 4) break; if (!pts.some((p) => key(p) === key(x))) pts.push(x); }
  return pts.slice(0, 5).map((x) => (x.length > 150 ? truncatePosterText(x, 150) : x));
}
export async function composeAtmDetail({ headline, summary, body, keywords, tag, location, publishedAt, bandUrl, handle }) {
  await boot();
  const [logo, cta, band] = await Promise.all([urlToData(BRAND + 'atm-logo.png'), urlToData(BRAND + 'cta-strip.png'), bandUrl ? urlToData(bandUrl) : null]);
  const [bw, bh] = band ? await imgSize(band) : [0, 0];
  const pts = detailPoints({ summary, body });
  const chips = [...new Set([tag, ...(keywords || [])].map((x) => String(x || '').replace(/^#/, '').trim()).filter((x) => x && x.length <= 18 && /[\u0A80-\u0AFF]/.test(x)))].slice(0, pts.length <= 3 ? 4 : 0);
  const tree = atmDetailTree({ headline: sanitizeHeadline(headline), points: pts, chips, location: sanitizePosterText(location) || 'કાલાવડ', date: atmDate(publishedAt), logo, cta,
    band, bandH: band ? bandHeight(bw, bh) : 0, handle: handle || '@at_this_time_kalavad' });
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').drawImage(await svgImg(tree, W, H), 0, 0, W, H);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.9));
}
/** No usable photo: a branded slate (logo on the AT THIS TIME red) instead of an empty photo window. */
async function brandSlate(location) {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 760; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 1200, 760); gr.addColorStop(0, '#DF0909'); gr.addColorStop(1, '#7A0508'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 760);
  try { const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = BRAND + 'atm-logo.png'; });
    const w = 760, h = w * im.naturalHeight / im.naturalWidth; g.fillStyle = '#fff'; g.beginPath(); g.roundRect(600 - w / 2 - 30, 330 - h / 2 - 24, w + 60, h + 48, 40); g.fill(); g.drawImage(im, 600 - w / 2, 330 - h / 2, w, h); } catch { /* text only */ }
  g.fillStyle = '#fff'; g.font = '700 54px "Hind Vadodara", sans-serif'; g.textAlign = 'center'; g.fillText(String(location || 'કાલાવડ'), 600, 560);
  const im = new Image(); im.src = c.toDataURL('image/jpeg', 0.9); await im.decode(); return im;
}
