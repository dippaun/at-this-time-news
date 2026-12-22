/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
/**
 * AT THIS TIME design v3 ("crimson poster"), inspired by Gujarati TV news reels:
 *   full-bleed crimson with a low-poly shard texture, a yellow kicker + huge white hook on top,
 *   the photo/video in a rounded white-bordered frame, the AT THIS TIME logo badge inside the frame (top-right).
 * Feed post 1080x1350 (4:5) and reel 1080x1920 (9:16, empty bottom for the Instagram UI).
 * Gujarati is set in Baloo Bhai 2 ExtraBold (OFL, public/fonts). Satori embeds shaped glyph paths, so conjuncts are correct.
 * NEVER render the news source anywhere. Every frame needs a real image (the caller falls back to design v2 without one).
 */
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';
import path from 'path';
import type { WorkspaceSettings } from './db';
import type { FrameData } from './render';
import { dateLine } from './render';
import { splitHeadline } from './headline';
import { sanitizeHeadline, sanitizePosterText, truncatePosterText } from './gujarati-text';
// @ts-ignore plain ESM module shared with the admin live preview (admin-src/poster-frame.js)
import { atmPostTree, atmDetailTree, atmDate, bandHeight } from './atm-layout.mjs';

// ---------------------------------------------------------------- AT THIS TIME MEDIA templates (Kalavad posts, Dec 2026)
/** The Kalavad edition uses Deep's official AT THIS TIME MEDIA post templates; the main (Jasdan) portal keeps the crimson v3 poster. */
export const useAtm = (s: WorkspaceSettings) => s.brandTag !== 'MEDIA' && process.env.ATM_FRAMES !== '0';
let _atmAssets: { logo: string; cta: string } | null = null;
function atmAssets() {
  if (!_atmAssets) {
    const f = (n: string) => 'data:image/png;base64,' + fs.readFileSync(path.join(process.cwd(), 'public', 'brand', n)).toString('base64');
    _atmAssets = { logo: f('atm-logo.png'), cta: f('cta-strip.png') };
  }
  return _atmAssets;
}
/** Band height from the PNG header of a data: URI band (IHDR width/height), default 270. */
function bandH(uri?: string | null) {
  try { const b = Buffer.from(String(uri).split(',')[1].slice(0, 44), 'base64'); return bandHeight(b.readUInt32BE(16), b.readUInt32BE(20)); } catch { return 270; }
}
const atmBase = (s: WorkspaceSettings, d: FrameData, ad?: string | null) => ({ ...atmAssets(), date: atmDate(d.publishedAt), location: s.location || '', handle: s.handle || '@at_this_time_kalavad', band: ad || null, bandH: ad ? bandH(ad) : 0 });

export const V3 = { W: 1080, POST_H: 1350, REEL_H: 1920, RADIUS: 24, BORDER: 5, YELLOW: '#FFD60A' };
type Geo = { w: number; h: number; hdrTop: number; hdrH: number; fx: number; fy: number; fw: number; fh: number; reel: boolean };
/** Post: header in the top ~29%, frame fills the rest with a 20px margin.
 *  Reel: IG's top UI keeps ~150px, the frame ends at y=1560 so the bottom 360px stay empty for captions/buttons. */
export const POST_GEO: Geo = { w: 1080, h: 1350, hdrTop: 30, hdrH: 366, fx: 20, fy: 410, fw: 1040, fh: 920, reel: false };
export const REEL_GEO: Geo = { w: 1080, h: 1920, hdrTop: 150, hdrH: 410, fx: 20, fy: 600, fw: 1040, fh: 960, reel: true };

// ---------------------------------------------------------------- fonts + measuring
const FONT_DIR = path.join(process.cwd(), 'public', 'fonts');
const GU = 'Baloo Bhai 2, Hind Vadodara, Noto Sans';
const HV = 'Hind Vadodara, Baloo Bhai 2, Noto Sans';
const LATIN = 'Noto Sans, Baloo Bhai 2';
let _fonts: any[] | null = null;
function fonts() {
  if (!_fonts) {
    const f = (n: string) => fs.readFileSync(path.join(FONT_DIR, n));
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
async function png(el: any, w: number, h: number) {
  const svg = await satori(el, { width: w, height: h, fonts: fonts() as any });
  return new Resvg(svg, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: false }, background: 'rgba(0,0,0,0)' }).render().asPng();
}

/** Ink width (px) of `text` set at 100px in Baloo ExtraBold: Satori shapes it, resvg measures the shaped paths. Widths scale linearly. */
const _mw = new Map<string, number>();
async function width100(text: string, weight = 800): Promise<number> {
  const key = `${weight}|${text}`; const hit = _mw.get(key); if (hit !== undefined) return hit;
  const svg = await satori(<div style={{ display: 'flex' }}><div style={{ display: 'flex', fontFamily: GU, fontWeight: weight, fontSize: 100, whiteSpace: 'nowrap', color: '#000' }}>{text}</div></div>,
    { width: 6000, height: 260, fonts: fonts() as any });
  const bb = new Resvg(svg, { font: { loadSystemFonts: false } }).getBBox();
  const w = bb ? bb.width : text.length * 55; _mw.set(key, w); return w;
}
let _space: number | null = null;
async function spaceW() { if (_space === null) _space = Math.max(18, (await width100('અ અ')) - (await width100('અઅ'))); return _space; }

/** Balanced split of `words` into n lines: minimises the widest line (DP over measured word widths at 100px). */
async function wrap(text: string, n: number, weight = 800): Promise<{ lines: string[]; w100: number }> {
  const words = text.split(' ').filter(Boolean); const sp = await spaceW();
  if (n <= 1 || words.length <= 1) return { lines: [words.join(' ')], w100: await width100(words.join(' '), weight) };
  const wd = await Promise.all(words.map((x) => width100(x, weight)));
  const pre = [0]; wd.forEach((x, i) => pre.push(pre[i] + x));
  const seg = (a: number, b: number) => pre[b] - pre[a] + sp * (b - a - 1);
  const N = words.length, k = Math.min(n, N);
  const dp: number[][] = Array.from({ length: k + 1 }, () => Array(N + 1).fill(Infinity)); const cut: number[][] = Array.from({ length: k + 1 }, () => Array(N + 1).fill(0));
  dp[0][0] = 0;
  for (let j = 1; j <= k; j++) for (let i = j; i <= N; i++) for (let m = j - 1; m < i; m++) {
    const v = Math.max(dp[j - 1][m], seg(m, i)); if (v < dp[j][i]) { dp[j][i] = v; cut[j][i] = m; }
  }
  const lines: string[] = []; let i = N;
  for (let j = k; j >= 1; j--) { const m = cut[j][i]; lines.unshift(words.slice(m, i).join(' ')); i = m; }
  return { lines, w100: dp[k][N] };
}

export type HeaderPlan = { kicker: { lines: string[]; size: number }; hook: { lines: string[]; size: number }; height: number };
/** Pick font sizes/line breaks so kicker (~60px, yellow) and hook (~110px, white) fit maxW x maxH. Never overflows. */
export async function planHeader(kicker: string, hook: string, maxW: number, maxH: number): Promise<HeaderPlan> {
  const KLH = 1.22, HLH = 1.14, GAP = 4;
  const plan = async (text: string, maxSize: number, minOne: number, minTwo: number, maxLines: number) => {
    if (!text) return { lines: [] as string[], size: 0 };
    for (let n = 1; n <= maxLines; n++) {
      const { lines, w100 } = await wrap(text, n);
      const size = Math.min(maxSize, Math.floor((maxW * 100) / (w100 * 1.015)));
      if (lines.length < n && n > 1) break;
      if (size >= (n === 1 ? minOne : n === 2 ? minTwo : 0) || n === maxLines) return { lines, size: Math.max(size, 30) };
    }
    const r = await wrap(text, maxLines); return { lines: r.lines, size: Math.max(30, Math.floor((maxW * 100) / (r.w100 * 1.015))) };
  };
  let k = await plan(kicker, 60, 50, 38, 2);
  let h = await plan(hook, 112, 92, 66, 3);
  const heightOf = () => k.lines.length * k.size * KLH + (k.lines.length && h.lines.length ? GAP : 0) + h.lines.length * h.size * HLH;
  // shrink (hook first, then kicker) until the block fits the header zone
  for (let guard = 0; guard < 60 && heightOf() > maxH; guard++) {
    if (h.size >= 58 && h.size * HLH * h.lines.length > k.size * KLH * k.lines.length) h = { ...h, size: h.size - 3 }; else if (k.size > 34) k = { ...k, size: k.size - 2 }; else h = { ...h, size: h.size - 3 };
  }
  return { kicker: k, hook: h, height: heightOf() };
}

// ---------------------------------------------------------------- background
function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); } return h >>> 0; };
/** Low-poly shard field: jittered grid, two triangles per cell, dark and light reds at low opacity. Deterministic per post. */
function Shards({ w, h, seed }: { w: number; h: number; seed: number }) {
  const rnd = mulberry(seed); const cols = 6, cw = w / cols, rows = Math.ceil(h / (cw * 0.92)), ch = h / rows;
  const pts: [number, number][][] = [];
  for (let r = 0; r <= rows; r++) { pts[r] = []; for (let c = 0; c <= cols; c++) {
    const edge = c === 0 || c === cols || r === 0 || r === rows;
    pts[r][c] = [c * cw + (edge && (c === 0 || c === cols) ? 0 : (rnd() - 0.5) * cw * 0.7), r * ch + (edge && (r === 0 || r === rows) ? 0 : (rnd() - 0.5) * ch * 0.7)]; } }
  const tris: any[] = []; let k = 0;
  const add = (a: number[], b: number[], c: number[]) => {
    const dark = rnd() < 0.68; const op = dark ? 0.06 + rnd() * 0.3 : 0.03 + rnd() * 0.1;
    tris.push(<polygon key={k++} points={`${a[0].toFixed(1)},${a[1].toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)} ${c[0].toFixed(1)},${c[1].toFixed(1)}`} fill={dark ? (rnd() < 0.5 ? '#5C070C' : '#7E0A10') : '#FF4D52'} fillOpacity={op} />);
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = pts[r][c], b = pts[r][c + 1], d = pts[r + 1][c], e = pts[r + 1][c + 1];
    if (rnd() < 0.5) { add(a, b, d); add(b, e, d); } else { add(a, b, e); add(a, e, d); }
  }
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', left: 0, top: 0 }}>{tris}</svg>;
}
function Background({ g, s, seed }: { g: Geo; s: WorkspaceSettings; seed: number }) {
  return (
    <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: g.w, height: g.h, background: `linear-gradient(172deg, #F2292F 0%, ${s.primary || '#E31E24'} 38%, #B8111A 78%, #96090F 100%)` }}>
      <Shards w={g.w} h={g.h} seed={seed} />
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: g.w, height: g.h, background: 'radial-gradient(circle at 50% 22%, rgba(255,120,110,0.20) 0%, rgba(255,120,110,0) 55%)' }} />
    </div>
  );
}

// ---------------------------------------------------------------- pieces
const Megaphone = ({ size, color = '#fff' }: { size: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></svg>
);
/** Our logo badge: white-bordered red square with the megaphone mark and the brand name (settings.logoUrl overrides the mark). */
export function LogoBadge({ s, size }: { s: WorkspaceSettings; size: number }) {
  const words = String(s.brandName || 'AT THIS TIME').toUpperCase().split(/\s+/).filter(Boolean); const mid = Math.ceil(words.length / 2);
  const l1 = words.slice(0, mid).join(' '), l2 = words.slice(mid).join(' ');
  const fs1 = Math.round(size * (l1.length > 8 ? 0.135 : 0.16));
  const tag = String(s.brandTag || '').toUpperCase(); const kal = !!tag && tag !== 'MEDIA';   // Kalavad edition: megaphone / AT THIS TIME / KALAVAD (yellow)
  if (kal && !s.logoUrl) return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: Math.round(size * 0.2), background: s.primary || '#E31E24', border: `${Math.max(4, Math.round(size * 0.05))}px solid #FFFFFF`, boxShadow: '0 8px 22px rgba(0,0,0,0.38)' }}>
      <Megaphone size={Math.round(size * 0.32)} />
      <div style={{ display: 'flex', marginTop: Math.round(size * 0.04), fontFamily: LATIN, fontWeight: 900, fontSize: Math.round(size * 0.098), color: '#fff', letterSpacing: 0.3, lineHeight: 1.05 }}>{words.join(' ')}</div>
      <div style={{ display: 'flex', marginTop: Math.round(size * 0.015), fontFamily: LATIN, fontWeight: 900, fontSize: Math.round(size * (tag.length > 7 ? 0.15 : 0.17)), color: '#FFD84D', letterSpacing: 0.6, lineHeight: 1.05 }}>{tag}</div>
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: Math.round(size * 0.2), background: s.primary || '#E31E24', border: `${Math.max(4, Math.round(size * 0.05))}px solid #FFFFFF`, boxShadow: '0 8px 22px rgba(0,0,0,0.38)' }}>
      {s.logoUrl ? <img src={s.logoUrl} width={Math.round(size * 0.8)} height={Math.round(size * 0.8)} style={{ objectFit: 'contain' }} />
        : <>
          <Megaphone size={Math.round(size * 0.42)} />
          <div style={{ display: 'flex', marginTop: Math.round(size * 0.05), fontFamily: LATIN, fontWeight: 900, fontSize: fs1, color: '#fff', letterSpacing: 0.5, lineHeight: 1.05 }}>{l1}</div>
          {l2 ? <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 900, fontSize: fs1, color: '#fff', letterSpacing: 0.5, lineHeight: 1.05 }}>{l2}</div> : null}
        </>}
    </div>
  );
}
function HeaderBlock({ g, plan }: { g: Geo; plan: HeaderPlan }) {
  const top = g.hdrTop + Math.max(0, (g.hdrH - plan.height) / 2);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'absolute', left: 0, top, width: g.w }}>
      {plan.kicker.lines.map((l, i) => (
        <div key={`k${i}`} style={{ display: 'flex', justifyContent: 'center', fontFamily: GU, fontWeight: 800, fontSize: plan.kicker.size, lineHeight: 1.22, color: V3.YELLOW, whiteSpace: 'nowrap', textShadow: '0 3px 8px rgba(70,0,0,0.5)' }}>{l}</div>
      ))}
      <div style={{ display: 'flex', height: plan.kicker.lines.length ? 4 : 0 }} />
      {plan.hook.lines.map((l, i) => (
        <div key={`h${i}`} style={{ display: 'flex', justifyContent: 'center', fontFamily: GU, fontWeight: 800, fontSize: plan.hook.size, lineHeight: 1.14, color: '#FFFFFF', whiteSpace: 'nowrap', textShadow: '0 5px 14px rgba(60,0,0,0.55)' }}>{l}</div>
      ))}
    </div>
  );
}
const innerW = (g: Geo) => g.fw - 2 * V3.BORDER;
const innerH = (g: Geo) => g.fh - 2 * V3.BORDER;
/** Overlay inside the frame: location pill (top-left), logo badge (top-right), bottom scrim with handle + date. */
function FrameFx({ g, s, d, swipe }: { g: Geo; s: WorkspaceSettings; d: FrameData; swipe?: boolean }) {
  const iw = innerW(g), ih = innerH(g), badge = g.reel ? 138 : 128;
  return (
    <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: iw, height: ih }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, bottom: 0, width: iw, height: 190, background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.62) 100%)' }} />
      <div style={{ display: 'flex', position: 'absolute', right: 20, top: 20 }}><LogoBadge s={s} size={badge} /></div>
      <div style={{ display: 'flex', position: 'absolute', left: 26, bottom: 20, width: iw - 52, justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 700, fontSize: 28, color: '#fff', letterSpacing: 0.4 }}>{s.handle || '@at_this_time_kalavad'}</div>
        {swipe ? <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 48, borderRadius: 48, padding: '0 22px', background: V3.YELLOW, fontFamily: HV, fontWeight: 700, fontSize: 28, color: '#5C070C', lineHeight: 1.3 }}>સ્વાઇપ કરો ›</div>
          : <div style={{ display: 'flex', fontFamily: HV, fontWeight: 600, fontSize: 28, color: 'rgba(255,255,255,0.92)', lineHeight: 1.3 }}>{dateLine(d.publishedAt)}</div>}
      </div>
    </div>
  );
}
/** Location tab sitting on the frame's top-left edge (never covers the photo, so publisher watermarks stay clear of it). */
function LocPill({ g, s }: { g: Geo; s: WorkspaceSettings }) {
  if (!s.location) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', position: 'absolute', left: g.fx + 28, top: g.fy - 28, height: 56, borderRadius: 56, background: '#FFFFFF', padding: '0 26px 0 20px', gap: 12, boxShadow: '0 6px 16px rgba(60,0,0,0.38)' }}>
      <div style={{ display: 'flex', width: 16, height: 16, borderRadius: 16, background: s.primary || '#E31E24' }} />
      <div style={{ display: 'flex', fontFamily: HV, fontWeight: 700, fontSize: 34, color: '#B8111A', lineHeight: 1.25 }}>{s.location}</div>
    </div>
  );
}
function PhotoFrame({ g, children, photo }: { g: Geo; children?: any; photo?: string | null }) {
  const iw = innerW(g), ih = innerH(g);
  return (
    <div style={{ display: 'flex', position: 'absolute', left: g.fx, top: g.fy, width: g.fw, height: g.fh, borderRadius: V3.RADIUS, border: `${V3.BORDER}px solid #FFFFFF`, background: '#FFFFFF', overflow: 'hidden', boxShadow: '0 14px 40px rgba(60,0,0,0.45)' }}>
      {photo ? <img src={photo} width={iw} height={ih} style={{ position: 'absolute', left: 0, top: 0, width: iw, height: ih, objectFit: 'cover', objectPosition: '50% 38%' }} /> : null}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- public API
export function headerText(d: FrameData & { kicker?: string; hook?: string }) {
  const k = sanitizeHeadline(d.kicker || ''), h = sanitizeHeadline(d.hook || '');
  return h ? { kicker: k, hook: h } : splitHeadline(sanitizeHeadline(d.headline));
}
const pad = (g: Geo) => g.w - 2 * 52;
async function planFor(g: Geo, d: any) { const t = headerText(d); return planHeader(t.kicker, t.hook, pad(g), g.hdrH); }
const seedOf = (d: FrameData) => hash(`${d.headline}|${d.publishedAt}`);

export const hasRealImage = (d: FrameData) => !!d.image || (Number(d.photoCount) || 0) > 1;

/** Post geometry adapts to the header: the frame starts 50px below (room for the location tab) the header block (min header 270px) and fills the rest. */
/** Ads footer band on a post: full-width PNG (1080x170, card 20..1060 x 0..150 + 20px transparent bottom margin) at y=1180. */
export const AD_POST = { h: 170, gap: 16 } as const;
function adapt(g: Geo, plan: HeaderPlan, ad = false): Geo {
  if (g.reel) return g;
  const hdrH = Math.min(g.hdrH, Math.max(270, Math.ceil(plan.height)) - (ad ? 20 : 0));
  const fy = g.hdrTop + hdrH + 50;
  return { ...g, hdrH, fy, fh: (ad ? g.h - AD_POST.h - AD_POST.gap : g.h - 20) - fy };
}
async function renderFull(g0: Geo, s: WorkspaceSettings, d: FrameData, opt: { swipe?: boolean; ad?: string | null } = {}) {
  const ad = !g0.reel && opt.ad ? opt.ad : null;
  if (!g0.reel && useAtm(s)) return png(atmPostTree({ ...atmBase(s, d, ad), photo: d.image, photos: d.photos, photoCount: d.photoCount, headline: sanitizeHeadline(d.headline) }), 1080, 1350);
  const plan = await planFor(g0, d); const g = adapt(g0, plan, !!ad);
  return png(
    <div style={{ display: 'flex', position: 'relative', width: g.w, height: g.h, overflow: 'hidden', background: '#B8111A' }}>
      <Background g={g} s={s} seed={seedOf(d)} />
      <HeaderBlock g={g} plan={plan} />
      <PhotoFrame g={g} photo={d.image}><FrameFx g={g} s={s} d={d} swipe={opt.swipe} /></PhotoFrame>
      <LocPill g={g} s={s} />
      {ad ? <img src={ad} width={g.w} height={AD_POST.h} style={{ position: 'absolute', left: 0, top: g.h - AD_POST.h, width: g.w, height: AD_POST.h }} /> : null}
    </div>, g.w, g.h);
}
/** 4:5 feed post. */
export const renderPostV3 = (s: WorkspaceSettings, d: FrameData, opt: { swipe?: boolean; ad?: string | null } = {}) => renderFull(POST_GEO, s, d, opt);
/** 9:16 reel still (also the poster / cover frame). */
export const renderReelV3 = (s: WorkspaceSettings, d: FrameData) => renderFull(REEL_GEO, s, d);

/** Layers for compositing a playing video/Ken-Burns photo into the frame with ffmpeg:
 *  base = background + fixed header + white frame (opaque), fx = transparent logo/pill/scrim/handle, mask = rounded window (white).
 *  Window geometry = (x, y, w, h) of the area inside the white border. */
export async function renderReelV3Layers(s: WorkspaceSettings, d: FrameData) {
  const g = REEL_GEO, plan = await planFor(g, d), iw = innerW(g), ih = innerH(g), r = V3.RADIUS - V3.BORDER;
  const base = await png(
    <div style={{ display: 'flex', position: 'relative', width: g.w, height: g.h, overflow: 'hidden', background: '#B8111A' }}>
      <Background g={g} s={s} seed={seedOf(d)} /><HeaderBlock g={g} plan={plan} /><PhotoFrame g={g} />
    </div>, g.w, g.h);
  const fx = await png(
    <div style={{ display: 'flex', position: 'relative', width: g.w, height: g.h }}>
      <div style={{ display: 'flex', position: 'absolute', left: g.fx + V3.BORDER, top: g.fy + V3.BORDER, width: iw, height: ih, borderRadius: r, overflow: 'hidden' }}><FrameFx g={g} s={s} d={d} /></div>
      <LocPill g={g} s={s} />
    </div>, g.w, g.h);
  const mask = await png(<div style={{ display: 'flex', width: iw, height: ih, background: '#000' }}><div style={{ display: 'flex', width: iw, height: ih, borderRadius: r, background: '#fff' }} /></div>, iw, ih);
  return { base, fx, mask, window: { x: g.fx + V3.BORDER, y: g.fy + V3.BORDER, w: iw, h: ih }, plan };
}

/** Points for the detail slide: AI caption points (flags.cap.points) else summary sentences. Never the news source. */
export function detailPoints(d: FrameData & { points?: string[]; body?: string[] }): string[] {
  const clean = (x: string) => sanitizePosterText(String(x || '').replace(/^[\s•\-*✅▪️◾●]+/, '').replace(/#\S+/g, ''));
  const sentences = (t: string) => String(t || '').split(/(?<=[.!?।])\s+|\n+/).map(clean).filter((x) => x.length > 6);
  const pts = (d.points || []).map(clean).filter((x) => x.length > 6);
  const key = (x: string) => x.replace(/[^\u0A80-\u0AFF\w]/g, '').slice(0, 24);
  for (const x of [...sentences(d.summary), ...(d.body || []).flatMap(sentences)]) { if (pts.length >= 4) break; if (!pts.some((p) => key(p) === key(x))) pts.push(x); }
  return pts.slice(0, 5).map((x) => (x.length > 150 ? truncatePosterText(x, 150) : x));
}
/** Slide 2 of the 2-slide Instagram post: the detailed content card (Gujarati headline + key points) in the v3 crimson branding. */
export async function renderDetailV3(s: WorkspaceSettings, d: FrameData & { points?: string[]; body?: string[] }, opt: { ad?: string | null } = {}) {
  const g = POST_GEO, head = sanitizeHeadline(d.headline), pts = detailPoints(d);
  if (useAtm(s)) {
    const chipsA = [...new Set([d.tag, ...(d.keywords || [])].map((x) => String(x || '').replace(/^#/, '').trim()).filter((x) => x && x.length <= 18 && /[\u0A80-\u0AFF]/.test(x)))].slice(0, pts.length <= 3 ? 4 : 0);
    return png(atmDetailTree({ ...atmBase(s, d, opt.ad), headline: head, points: pts, chips: chipsA }), 1080, 1350);
  }
  const hs = head.length <= 38 ? 66 : head.length <= 64 ? 58 : head.length <= 95 ? 50 : 44;
  const total = pts.join('').length;
  const chips = [...new Set([d.tag, ...(d.keywords || [])].map((x) => String(x || '').replace(/^#/, '').trim()).filter((x) => x && x.length <= 18 && /[\u0A80-\u0AFF]/.test(x)))].slice(0, pts.length <= 3 ? 4 : 0);
  const ps = total > 620 ? 30 : total > 460 ? 33 : total > 300 ? 36 : total > 180 ? 40 : pts.length <= 2 ? 46 : 44;
  return png(
    <div style={{ display: 'flex', position: 'relative', width: g.w, height: g.h, overflow: 'hidden', background: '#B8111A' }}>
      <Background g={g} s={s} seed={seedOf(d) ^ 0x5bd1} />
      <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', left: 48, top: 44, width: g.w - 96, height: g.h - 44 - 34 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
            <LogoBadge s={s} size={112} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontFamily: GU, fontWeight: 800, fontSize: 40, color: V3.YELLOW, lineHeight: 1.2, textShadow: '0 3px 8px rgba(70,0,0,0.5)' }}>વિગતવાર સમાચાર</div>
              <div style={{ display: 'flex', fontFamily: HV, fontWeight: 600, fontSize: 28, color: 'rgba(255,255,255,0.92)', lineHeight: 1.3 }}>{dateLine(d.publishedAt)}</div>
            </div>
          </div>
          {s.location ? <div style={{ display: 'flex', alignItems: 'center', height: 56, borderRadius: 56, background: '#FFFFFF', padding: '0 26px 0 20px', gap: 12, boxShadow: '0 6px 16px rgba(60,0,0,0.38)' }}>
            <div style={{ display: 'flex', width: 16, height: 16, borderRadius: 16, background: s.primary || '#E31E24' }} />
            <div style={{ display: 'flex', fontFamily: HV, fontWeight: 700, fontSize: 32, color: '#B8111A', lineHeight: 1.25 }}>{s.location}</div>
          </div> : null}
        </div>
        <div style={{ display: 'flex', marginTop: 34, fontFamily: GU, fontWeight: 800, fontSize: hs, lineHeight: 1.18, color: '#FFFFFF', textShadow: '0 5px 14px rgba(60,0,0,0.55)' }}>{head}</div>
        <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, marginTop: 30, borderRadius: V3.RADIUS, border: `${V3.BORDER}px solid #FFFFFF`, background: '#FFFDF8', padding: '30px 34px 26px', overflow: 'hidden', boxShadow: '0 14px 40px rgba(60,0,0,0.45)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', width: 10, height: 34, borderRadius: 6, background: s.primary || '#E31E24' }} />
            <div style={{ display: 'flex', fontFamily: GU, fontWeight: 800, fontSize: 34, color: '#B8111A', lineHeight: 1.2 }}>મુખ્ય મુદ્દા</div>
          </div>
          {pts.map((p, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 18, marginTop: i ? 16 : 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, width: 44, height: 44, marginTop: Math.round(ps * 0.12), borderRadius: 44, background: s.primary || '#E31E24', fontFamily: LATIN, fontWeight: 900, fontSize: 24, color: '#fff' }}>{i + 1}</div>
              <div style={{ display: 'flex', width: g.w - 96 - 78 - 62, fontFamily: HV, fontWeight: 600, fontSize: ps, lineHeight: 1.42, color: '#24110F' }}>{p}</div>
            </div>
          ))}
          <div style={{ display: 'flex', flexGrow: 1 }} />
          {chips.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 18 }}>{chips.map((c, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', height: 50, borderRadius: 50, padding: '0 22px', background: '#FDE8E8', fontFamily: HV, fontWeight: 700, fontSize: 28, color: '#B8111A', lineHeight: 1.3 }}>{c}</div>
          ))}</div> : null}
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14, paddingTop: 14, borderTop: '2px dashed rgba(184,17,26,0.25)', fontFamily: HV, fontWeight: 700, fontSize: 28, color: '#B8111A', lineHeight: 1.3 }}>સંપૂર્ણ વિગત કૅપ્શનમાં વાંચો</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 22 }}>
          <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 700, fontSize: 28, color: '#fff', letterSpacing: 0.4 }}>{s.handle || '@at_this_time_kalavad'}</div>
          <div style={{ display: 'flex', alignItems: 'center', height: 46, borderRadius: 46, padding: '0 20px', background: V3.YELLOW, fontFamily: LATIN, fontWeight: 900, fontSize: 26, color: '#5C070C' }}>2/2</div>
        </div>
      </div>
    </div>, g.w, g.h);
}
