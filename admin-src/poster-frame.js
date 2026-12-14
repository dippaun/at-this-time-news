// Client-side poster framing for the admin preview.
// When an editor swaps a post's photo, the real poster (frame_url) only exists after the pipeline re-renders it and Pages deploys (10-20 min).
// Until then the preview must NEVER show the raw photo: this module puts the new photo into the SAME branded poster frame (AT THIS TIME KALAVAD):
// it takes the last rendered poster of the post (crimson background, headline, location tab, white photo frame), finds the photo window,
// paints the new photo into it (object-fit: cover, 50% 38% like the server render) and redraws the in-frame overlay (scrim, logo badge,
// handle, swipe pill) with satori, using the same badge as the posters. The pipeline's own render replaces this as soon as it is deployed.
import satori, { init } from 'satori/standalone';
import { badge, FONT_FILES } from '../lib/mandi-layout.mjs';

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

/** The in-frame overlay of the v3 post (lib/render-v3.tsx FrameFx, swipe variant): bottom scrim, logo badge top-right, handle + swipe pill. */
function fxTree(iw, ih, brand) {
  return el({ position: 'relative', width: iw, height: ih }, [
    el({ position: 'absolute', left: 0, bottom: 0, width: iw, height: 190, background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.62) 100%)' }, ''),
    el({ position: 'absolute', right: 20, top: 20 }, [badge(128, brand.brandName, brand.brandTag)]),
    el({ position: 'absolute', left: 26, bottom: 20, width: iw - 52, justifyContent: 'space-between', alignItems: 'center' }, [
      el({ fontFamily: LATIN, fontWeight: 700, fontSize: 28, color: '#fff', letterSpacing: 0.4, whiteSpace: 'nowrap' }, brand.handle),
      el({ alignItems: 'center', gap: 10, height: 48, borderRadius: 48, padding: '0 22px', background: YELLOW, fontFamily: HV, fontWeight: 700, fontSize: 28, color: '#5C070C', lineHeight: 1.3, whiteSpace: 'nowrap' }, [
        el({}, 'સ્વાઇપ કરો'),   // the arrow is drawn as a path: the subsetted admin fonts have no U+203A glyph
        { type: 'svg', props: { width: 14, height: 22, viewBox: '0 0 14 22', fill: 'none', stroke: '#5C070C', strokeWidth: 3.6, strokeLinecap: 'round', strokeLinejoin: 'round', children: [{ type: 'path', props: { d: 'M3 3l8 8-8 8' } }] } },
      ]),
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
