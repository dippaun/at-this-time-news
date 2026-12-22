/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';
import path from 'path';
import type { WorkspaceSettings, RateSet } from './db';
import { sanitizeHeadline, sanitizePosterText } from './gujarati-text';

/**
 * AT THIS TIME MEDIA brand system ((Kalavad edition: AT THIS TIME | KALAVAD, @at_this_time_kalavad)).
 * Posts 1080x1350 (4:5), reels 1080x1920 (9:16). NEVER render the news source anywhere.
 */
export const W = 1080, H = 1350, RH = 1920;
export const RED = '#E31E24', GREY = '#4A4A4A', NAVY = '#1B2A5C', CREAM = '#F5F0E6', WHITE = '#FFFFFF';
export const TEMPLATES = [
  { id: 'news', name: 'News cover', desc: 'Full-bleed photo, dark scrim, bold headline; auto agri (green) and breaking variants' },
  { id: 'story', name: 'Editorial card', desc: 'Photo band, headline and summary on a clean paper card' },
  { id: 'mandi', name: 'APMC market rates', desc: 'Dark card with commodity min/max table' },
] as const;
export const REEL_BAND = { top: 0, height: 1920 }; // reel photo is full-bleed 9:16

const FONT_DIR = path.join(process.cwd(), 'public', 'fonts');
let fonts: any[] | null = null;
function getFonts() {
  if (!fonts) {
    const f = (n: string) => fs.readFileSync(path.join(FONT_DIR, n));
    fonts = [
      { name: 'Noto Sans', data: f('NotoSans-Regular.ttf'), weight: 400 },
      { name: 'Noto Sans', data: f('NotoSans-Bold.ttf'), weight: 700 },
      { name: 'Noto Sans', data: f('NotoSans-Black.ttf'), weight: 900 },
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-Regular.ttf'), weight: 400 },
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-Bold.ttf'), weight: 700 },
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-ExtraBold.ttf'), weight: 800 },
      { name: 'Noto Sans Gujarati', data: f('NotoSansGujarati-Black.ttf'), weight: 900 },
      { name: 'Noto Serif Gujarati', data: f('NotoSerifGujarati-Bold.ttf'), weight: 700 },
      { name: 'Noto Serif Gujarati', data: f('NotoSerifGujarati-Black.ttf'), weight: 900 },
      { name: 'Noto Serif', data: f('NotoSerif-Bold.ttf'), weight: 700 },
      { name: 'Hind Vadodara', data: f('HindVadodara-Regular.ttf'), weight: 400 },
      { name: 'Hind Vadodara', data: f('HindVadodara-Medium.ttf'), weight: 500 },
      { name: 'Hind Vadodara', data: f('HindVadodara-SemiBold.ttf'), weight: 600 },
      { name: 'Hind Vadodara', data: f('HindVadodara-Bold.ttf'), weight: 700 },
    ].map((x) => ({ ...x, style: 'normal' }));
  }
  return fonts;
}

export type FrameData = {
  headline: string; summary: string; keywords: string[]; category: string; focus: string;
  publishedAt: number; image: string | null; lang: string; rajkot: boolean; reporter?: string; rates?: RateSet | null;
  photos?: ({ src: string; fx?: number; fy?: number; zoom?: number } | null)[]; photoCount?: number;
  kicker?: string; hook?: string; // v3: short yellow kicker + punchy white hook (AI split of the headline)
  breaking?: boolean; tag?: string; // tag: place/keyword label (e.g. કાલાવડ) shown in the pill
  photos?: (string | null)[]; // custom posts: 1-3 Slide 1 photos
};
export type DigestStory = { headline: string; summary: string; image: string | null; category: string };

const SANS = 'Noto Sans Gujarati, Noto Sans';
const SERIF = 'Noto Serif Gujarati, Noto Serif, Noto Sans Gujarati, Noto Sans';
const cleanFrame = (d: FrameData): FrameData => ({ ...d, headline: sanitizeHeadline(d.headline), summary: sanitizePosterText(d.summary), kicker: d.kicker ? sanitizeHeadline(d.kicker) : d.kicker, hook: d.hook ? sanitizeHeadline(d.hook) : d.hook, tag: d.tag ? sanitizePosterText(d.tag) : d.tag });
const GU_DAYS = ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'];
export function istParts(ts: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'short' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { date: `${p.day}/${p.month}/${p.year}`, day: GU_DAYS[wd] };
}
export const dateLine = (ts: number) => { const x = istParts(ts); return `${x.date} ${x.day}`; };
export const fmtIST = (ts: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts)) + ' IST';
const isGu = (s: string) => /[\u0A80-\u0AFF]/.test(s);
const fit = (h: string, sizes: [number, number][]) => { const n = h.length * (isGu(h) ? 1 : 0.92); for (const [max, sz] of sizes) if (n <= max) return sz; return sizes[sizes.length - 1][1]; };

// ---------- icons (inline SVG, no external assets) ----------
const Megaphone = ({ size = 30, color = WHITE }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
  </svg>
);
const Pin = ({ size = 26, color = RED }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color}><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>
);
const WhatsApp = ({ size = 34 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="12" fill="#25D366" />
    <path fill="#fff" d="M17.5 14.4c-.3-.1-1.7-.8-1.9-.9-.3-.1-.5-.1-.6.1-.2.3-.7.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.4-2.2-1.4-.8-.7-1.4-1.6-1.5-1.9-.2-.3 0-.4.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.1c-.2-.5-.5-.5-.6-.5h-.5c-.2 0-.5.1-.7.3-.3.3-1 .9-1 2.3s1 2.7 1.2 2.9c.1.2 2 3.1 4.9 4.3 2.4.9 2.9.8 3.4.7.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.5-.3zM12 21.8c-1.7 0-3.4-.5-4.9-1.3l-.4-.2-3.6.9 1-3.5-.2-.4A9.8 9.8 0 1 1 12 21.8z" />
  </svg>
);

// ---------- shared brand blocks ----------
export function BrandPill({ s, scale = 1 }: { s: WorkspaceSettings; scale?: number }) {
  const h = 58 * scale;
  return (
    <div style={{ display: 'flex', alignItems: 'center', height: h, borderRadius: h, border: `${3 * scale}px solid ${s.primary}`, background: WHITE, padding: 3 * scale, gap: 4 * scale }}>
      <div style={{ display: 'flex', alignItems: 'center', height: h - 12 * scale, borderRadius: h, background: s.primary, padding: `0 ${22 * scale}px 0 ${6 * scale}px`, gap: 10 * scale }}>
        {s.logoUrl ? <img src={s.logoUrl} width={h - 20 * scale} height={h - 20 * scale} style={{ borderRadius: 999, objectFit: 'cover' }} />
          : <div style={{ display: 'flex', width: h - 20 * scale, height: h - 20 * scale, borderRadius: 999, background: s.accent, alignItems: 'center', justifyContent: 'center' }}><Megaphone size={22 * scale} /></div>}
        <div style={{ display: 'flex', color: WHITE, fontSize: 26 * scale, fontWeight: 900, letterSpacing: 0.5, fontFamily: 'Noto Sans', whiteSpace: 'nowrap' }}>{s.brandName}</div>
      </div>
      {s.brandTag ? <div style={{ display: 'flex', alignItems: 'center', height: h - 12 * scale, borderRadius: h, background: s.primary, padding: `0 ${20 * scale}px`, color: WHITE, fontSize: 26 * scale, fontWeight: 900, fontFamily: 'Noto Sans' }}>{s.brandTag}</div> : null}
    </div>
  );
}

// =====================================================================================
//  2026 template system: full-bleed photo cover, editorial slides, APMC rates, 9:16 reel.
//  Fonts: Hind Vadodara (Gujarati display + text), Noto Sans (Latin brand mark).
//  NEVER render the news source / publisher anywhere on a frame.
// =====================================================================================
const HV = 'Hind Vadodara, Noto Sans Gujarati, Noto Sans';
const LATIN = 'Noto Sans, Hind Vadodara';
export const GREEN = '#16A34A';
const INK = '#0A0D14';
type Variant = 'news' | 'agri' | 'breaking';
export const variantOf = (d: FrameData): Variant => (d.breaking ? 'breaking' : d.focus === 'agri' ? 'agri' : 'news');
const accentOf = (v: Variant, s: WorkspaceSettings) => (v === 'agri' ? GREEN : s.primary || RED);
const GU_MONTHS = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
export function guDate(ts: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric', weekday: 'short' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return `${p.day} ${GU_MONTHS[Number(p.month) - 1]} ${p.year} · ${GU_DAYS[wd]}`;
}
export function tagLabel(d: FrameData) {
  if (d.tag) return d.tag;
  if (d.focus === 'agri') return 'ખેતી';
  if (d.focus === 'industry') return 'ઉદ્યોગ';
  if (d.rajkot) return 'રાજકોટ';
  return 'ગુજરાત';
}

/** Estimate wrapped line count (Hind Vadodara: ~0.36em per Gujarati code point, ~0.58em per Latin char). */
function lineCount(text: string, size: number, width: number, bold = true) {
  const gu = (c: string) => /[\u0A80-\u0AFF]/.test(c);
  const wChar = (c: string) => (gu(c) ? 0.37 : c === ' ' ? 0.24 : /[0-9]/.test(c) ? 0.56 : /[A-Z]/.test(c) ? 0.66 : 0.52) * (bold ? 1 : 0.97);
  let lines = 1, cur = 0;
  for (const w of text.split(/\s+/)) {
    const ww = [...w].reduce((a, c) => a + wChar(c), 0) * size * 1.05;
    const sp = 0.24 * size;
    if (cur && cur + sp + ww > width) { lines++; cur = ww; } else cur += (cur ? sp : 0) + ww;
    while (cur > width) { lines++; cur -= width; }
  }
  return lines;
}
/** Largest font size (from the list, descending) whose estimated line count fits maxLines. */
function autoSize(text: string, width: number, maxLines: number, sizes: number[], bold = true) {
  for (const sz of sizes) if (lineCount(text, sz, width, bold) <= maxLines) return sz;
  return sizes[sizes.length - 1];
}

function ArrowRight({ size = 28, color = WHITE }: { size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>;
}

/** Small elegant brand mark: logo/megaphone tile + AT THIS TIME wordmark (red accent). */
function BrandMark({ s, scale = 1, dark = false }: { s: WorkspaceSettings; scale?: number; dark?: boolean }) {
  const t = 62 * scale, red = s.primary || RED;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 * scale }}>
      {s.logoUrl ? <img src={s.logoUrl} width={t} height={t} style={{ borderRadius: 999, objectFit: 'cover', border: `${3 * scale}px solid ${WHITE}` }} />
        : <div style={{ display: 'flex', width: t, height: t, borderRadius: 18 * scale, background: red, alignItems: 'center', justifyContent: 'center' }}><Megaphone size={32 * scale} /></div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 * scale }}>
        <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 900, fontSize: 30 * scale, letterSpacing: 2.2 * scale, color: dark ? INK : WHITE, lineHeight: 1 }}>{s.brandName}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 * scale }}>
          <div style={{ display: 'flex', width: 26 * scale, height: 4 * scale, borderRadius: 4, background: red }} />
          <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 700, fontSize: 16 * scale, letterSpacing: 7 * scale, color: dark ? '#4b5160' : 'rgba(255,255,255,0.78)', lineHeight: 1 }}>{s.brandTag || 'MEDIA'}</div>
        </div>
      </div>
    </div>
  );
}

function LocationPill({ text, scale = 1, dark = false }: { text: string; scale?: number; dark?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 * scale, padding: `${9 * scale}px ${24 * scale}px ${9 * scale}px ${16 * scale}px`, borderRadius: 999,
      background: dark ? 'rgba(10,13,20,0.06)' : 'rgba(255,255,255,0.16)', border: `${2 * scale}px solid ${dark ? 'rgba(10,13,20,0.16)' : 'rgba(255,255,255,0.34)'}` }}>
      <Pin size={26 * scale} color={dark ? RED : WHITE} />
      <div style={{ display: 'flex', fontFamily: HV, fontWeight: 600, fontSize: 28 * scale, color: dark ? INK : WHITE, lineHeight: 1.25 }}>{text}</div>
    </div>
  );
}

/** Category / keyword pill; breaking variant adds a solid BREAKING chip. */
function TagRow({ s, d, v, scale = 1 }: { s: WorkspaceSettings; d: FrameData; v: Variant; scale?: number }) {
  const acc = accentOf(v, s);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 * scale }}>
      {v === 'breaking' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 * scale, background: s.primary || RED, borderRadius: 10 * scale, padding: `${6 * scale}px ${22 * scale}px ${6 * scale}px ${16 * scale}px` }}>
          <div style={{ display: 'flex', width: 16 * scale, height: 16 * scale, borderRadius: 999, background: WHITE }} />
          <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 900, fontSize: 27 * scale, letterSpacing: 4 * scale, color: WHITE, lineHeight: 1.2 }}>BREAKING</div>
        </div>
      ) : null}
      <div style={{ display: 'flex', alignItems: 'center', background: v === 'breaking' ? 'rgba(255,255,255,0.16)' : acc, border: v === 'breaking' ? `${2 * scale}px solid rgba(255,255,255,0.4)` : 'none',
        borderRadius: 10 * scale, padding: `${6 * scale}px ${24 * scale}px`, fontFamily: HV, fontWeight: 700, fontSize: 30 * scale, color: WHITE, lineHeight: 1.25 }}>{v === 'breaking' && !d.tag ? 'તાજા સમાચાર' : tagLabel(d)}</div>
    </div>
  );
}

function SponsorStrip({ s, h: h0 }: { s: WorkspaceSettings; h?: number }) {
  if (!s.sponsorUrl) return null;
  const h = h0 ?? s.sponsorH ?? 110;
  return <div style={{ display: 'flex', width: W, height: h, overflow: 'hidden', background: INK }}><img src={s.sponsorUrl} width={W} height={h} style={{ objectFit: 'cover' }} /></div>;
}

/** Full-bleed photo; branded gradient placeholder only when a story has no picture at all. */
function FullPhoto({ d, s, w, h, v }: { d: FrameData; s: WorkspaceSettings; w: number; h: number; v: Variant }) {
  if (d.image) return <img src={d.image} width={w} height={h} style={{ position: 'absolute', top: 0, left: 0, objectFit: 'cover' }} />;
  const word = tagLabel(d);
  return (
    <div style={{ display: 'flex', position: 'absolute', top: 0, left: 0, width: w, height: h, overflow: 'hidden', alignItems: 'flex-start', justifyContent: 'flex-end',
      background: v === 'agri' ? 'linear-gradient(150deg, #052e16 0%, #166534 55%, #ca8a04 120%)' : `linear-gradient(150deg, ${INK} 0%, #1e2a5a 55%, ${s.primary || RED} 130%)` }}>
      <div style={{ display: 'flex', fontFamily: HV, fontWeight: 700, fontSize: Math.min(360, h * 0.2), color: 'rgba(255,255,255,0.1)', padding: '170px 40px 0 0' }}>{word}</div>
    </div>
  );
}

// ---------- 1. Cover (4:5 post, 9:16 reel/story share this layout) ----------
function Cover({ s, d, h = H, reel = false, transparent = false, hint = '' }: { s: WorkspaceSettings; d: FrameData; h?: number; reel?: boolean; transparent?: boolean; hint?: string }) {
  const v = variantOf(d), acc = accentOf(v, s);
  const pad = reel ? 64 : 60, tw = W - pad * 2;
  const sponsor = !reel && !!s.sponsorUrl;
  const size = autoSize(d.headline, tw, reel ? 6 : 4, reel ? [96, 88, 80, 72, 66, 60, 54, 50] : [88, 82, 76, 70, 64, 58, 53, 49]);
  const topY = reel ? 130 : 54, botY = reel ? 360 : 0;
  return (
    <div style={{ position: 'relative', width: W, height: h, display: 'flex', flexDirection: 'column', background: transparent ? 'rgba(0,0,0,0)' : INK, fontFamily: HV, overflow: 'hidden' }}>
      {transparent ? null : <FullPhoto d={d} s={s} w={W} h={h} v={v} />}
      {/* scrims: soft top for the brand, long bottom gradient for the headline */}
      <div style={{ display: 'flex', position: 'absolute', top: 0, left: 0, width: W, height: reel ? 420 : 300, background: 'linear-gradient(to bottom, rgba(6,8,14,0.72) 0%, rgba(6,8,14,0.32) 55%, rgba(6,8,14,0) 100%)' }} />
      <div style={{ display: 'flex', position: 'absolute', bottom: 0, left: 0, width: W, height: reel ? 1250 : 860, background: reel ? 'linear-gradient(to bottom, rgba(6,8,14,0) 0%, rgba(6,8,14,0.5) 40%, rgba(6,8,14,0.86) 70%, rgba(6,8,14,0.88) 100%)' : 'linear-gradient(to bottom, rgba(6,8,14,0) 0%, rgba(6,8,14,0.55) 38%, rgba(6,8,14,0.9) 72%, rgba(6,8,14,0.97) 100%)' }} />
      {v === 'breaking' ? <div style={{ display: 'flex', position: 'absolute', top: 0, left: 0, width: W, height: 14, background: s.primary || RED }} /> : null}
      {/* top bar */}
      <div style={{ display: 'flex', position: 'absolute', top: topY, left: pad, right: pad, justifyContent: 'space-between', alignItems: 'center' }}>
        <BrandMark s={s} scale={reel ? 1.08 : 1} />
        {s.location ? <LocationPill text={s.location} scale={reel ? 1.05 : 1} /> : null}
      </div>
      {/* headline block */}
      <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', left: pad, right: pad, bottom: (sponsor ? (s.sponsorH ?? 110) : 0) + (reel ? 0 : 12 + 54) + botY, gap: 0 }}>
        <TagRow s={s} d={d} v={v} scale={reel ? 1.1 : 1} />
        <div style={{ display: 'block', marginTop: 26, fontSize: size, fontWeight: 700, lineHeight: 1.22, color: WHITE, lineClamp: reel ? 6 : 4, textShadow: '0 3px 28px rgba(0,0,0,0.5)', letterSpacing: -0.5 }}>{d.headline}</div>
        <div style={{ display: 'flex', marginTop: 30, height: 2, width: tw, background: 'rgba(255,255,255,0.2)' }} />
        <div style={{ display: 'flex', marginTop: 22, justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', width: 8, height: 30, borderRadius: 4, background: acc }} />
            <div style={{ display: 'flex', fontFamily: HV, fontWeight: 500, fontSize: 27, color: 'rgba(255,255,255,0.78)', lineHeight: 1.3 }}>{`${guDate(d.publishedAt)}${d.reporter ? ` · ${d.reporter}` : ''}`}</div>
          </div>
          {hint ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(255,255,255,0.16)', border: '2px solid rgba(255,255,255,0.3)', borderRadius: 999, padding: '6px 20px 6px 24px', fontFamily: HV, fontWeight: 600, fontSize: 26, color: WHITE, lineHeight: 1.3 }}>
              <div style={{ display: 'flex' }}>{hint}</div><ArrowRight size={26} />
            </div>
          ) : <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 700, fontSize: 24, color: 'rgba(255,255,255,0.7)', letterSpacing: 0.5 }}>{s.handle}</div>}
        </div>
      </div>
      {/* bottom: optional sponsor strip, accent bar */}
      {reel ? null : (
        <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', left: 0, bottom: 0, width: W }}>
          <SponsorStrip s={s} />
          <div style={{ display: 'flex', width: W, height: 12, background: acc }} />
        </div>
      )}
    </div>
  );
}

// ---------- 2. Editorial summary card (slide 2; also the 'story' template) ----------
function SlideChrome({ s, d, v, n, total, dark, children }: { s: WorkspaceSettings; d: FrameData; v: Variant; n: number; total: number; dark: boolean; children: any }) {
  const acc = accentOf(v, s);
  return (
    <div style={{ position: 'relative', width: W, height: H, display: 'flex', flexDirection: 'column', background: dark ? INK : '#F6F2EA', fontFamily: HV, overflow: 'hidden' }}>
      <div style={{ display: 'flex', width: W, height: 14, background: acc }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '44px 64px 0' }}>
        <BrandMark s={s} dark={!dark} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: LATIN, fontWeight: 700, fontSize: 26, letterSpacing: 2, color: dark ? 'rgba(255,255,255,0.7)' : '#5b6070' }}>
          <div style={{ display: 'flex', color: dark ? WHITE : INK, fontWeight: 900 }}>{String(n).padStart(2, '0')}</div><div style={{ display: 'flex' }}>{`/ ${String(total).padStart(2, '0')}`}</div>
        </div>
      </div>
      {children}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 64px 38px' }}>
          <div style={{ display: 'flex', fontFamily: HV, fontWeight: 500, fontSize: 26, color: dark ? 'rgba(255,255,255,0.65)' : '#5b6070' }}>{guDate(d.publishedAt)}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: LATIN, fontWeight: 700, fontSize: 24, color: dark ? 'rgba(255,255,255,0.8)' : INK }}>
            {n < total ? <div style={{ display: 'flex', fontFamily: HV, fontWeight: 600, fontSize: 26 }}>આગળ</div> : <div style={{ display: 'flex' }}>{s.handle}</div>}
            {n < total ? <ArrowRight size={26} color={dark ? WHITE : INK} /> : null}
          </div>
        </div>
        <SponsorStrip s={s} />
        <div style={{ display: 'flex', width: W, height: 12, background: acc }} />
      </div>
    </div>
  );
}

function SummaryCard({ s, d, n = 2, total = 3, withPhoto = false }: { s: WorkspaceSettings; d: FrameData; n?: number; total?: number; withPhoto?: boolean }) {
  const v = variantOf(d), acc = accentOf(v, s);
  const tw = W - 128;
  const hs = autoSize(d.headline, tw, 3, [68, 64, 60, 56, 52, 48, 44, 40]);
  const photoH = withPhoto && d.image ? 380 : 0;
  const bodyMax = 1350 - 14 - 106 - 40 - (photoH ? photoH + 30 : 0) - 90 - Math.ceil(lineCount(d.headline, hs, tw) * hs * 1.25) - 70 - 150;
  const summary = (d.summary || '').trim();
  let bs = 30;
  for (const sz of [56, 52, 48, 45, 42, 39, 36, 33, 30]) { bs = sz; if (lineCount(summary, sz, tw, false) * sz * 1.6 <= bodyMax) break; }
  const maxLines = Math.max(4, Math.floor(bodyMax / (bs * 1.6)));
  
  return (
    <SlideChrome s={s} d={d} v={v} n={n} total={total} dark={false}>
      <div style={{ display: 'flex', flexDirection: 'column', padding: '40px 64px 0', gap: 0 }}>
        {photoH ? <div style={{ display: 'flex', width: tw, height: photoH, borderRadius: 28, overflow: 'hidden', marginBottom: 30 }}><img src={d.image!} width={tw} height={photoH} style={{ objectFit: 'cover' }} /></div> : null}
        <TagRow s={s} d={d} v={v === 'breaking' ? 'news' : v} />
        <div style={{ display: 'block', marginTop: 24, fontSize: hs, fontWeight: 700, lineHeight: 1.25, color: INK, lineClamp: 3 }}>{d.headline}</div>
        <div style={{ display: 'flex', marginTop: 26, width: 120, height: 8, borderRadius: 4, background: acc }} />
        <div style={{ display: 'block', marginTop: 28, fontSize: bs, fontWeight: 500, lineHeight: 1.6, color: '#262a33', lineClamp: maxLines }}>{summary}</div>
      </div>
    </SlideChrome>
  );
}

// ---------- 3a. APMC rates (slide 3 for agri stories, and the 'mandi' template) ----------
function RatesBlock({ s, d, rows }: { s: WorkspaceSettings; d: FrameData; rows: number }) {
  const r = d.rates!;
  const list = r.rows.slice(0, rows);
  const fmt = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-IN') : '-');
  const rowH = Math.min(84, Math.floor(880 / (list.length + 1)));
  const fs = rowH > 70 ? 38 : rowH > 58 ? 34 : 30;
  const cell = { display: 'flex', alignItems: 'center', fontFamily: HV, lineHeight: 1.2 } as const;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', margin: '26px 64px 0', borderRadius: 28, border: '2px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.04)', overflow: 'hidden' }}>
      <div style={{ display: 'flex', height: rowH, alignItems: 'center', background: 'rgba(22,163,74,0.18)', padding: '0 30px' }}>
        <div style={{ ...cell, flexGrow: 1, fontWeight: 700, fontSize: fs - 4, color: '#86efac' }}>જણસી</div>
        <div style={{ ...cell, width: 200, justifyContent: 'flex-end', fontWeight: 700, fontSize: fs - 4, color: '#86efac' }}>નીચો</div>
        <div style={{ ...cell, width: 220, justifyContent: 'flex-end', fontWeight: 700, fontSize: fs - 4, color: '#86efac' }}>ઊંચો</div>
      </div>
      {list.map((x, i) => (
        <div key={i} style={{ display: 'flex', height: rowH, alignItems: 'center', padding: '0 30px', background: i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0)' }}>
          <div style={{ ...cell, flexGrow: 1, fontWeight: 600, fontSize: fs, color: WHITE }}>{x.commodity}</div>
          <div style={{ ...cell, width: 200, justifyContent: 'flex-end', fontWeight: 500, fontSize: fs, color: 'rgba(255,255,255,0.78)', fontFamily: LATIN }}>{fmt(x.min)}</div>
          <div style={{ ...cell, width: 220, justifyContent: 'flex-end', fontWeight: 700, fontSize: fs + 2, color: '#4ade80', fontFamily: LATIN }}>{fmt(x.max)}</div>
        </div>
      ))}
    </div>
  );
}

function RatesCard({ s, d, n = 1, total = 1 }: { s: WorkspaceSettings; d: FrameData; n?: number; total?: number }) {
  const r = d.rates;
  const day = r ? Date.parse(r.date + 'T12:00:00+05:30') : d.publishedAt;
  const yard = (r?.yard || s.location || '').trim();
  return (
    <SlideChrome s={s} d={{ ...d, publishedAt: day, focus: 'agri' }} v="agri" n={n} total={total} dark>
      <div style={{ display: 'flex', flexDirection: 'column', padding: '34px 64px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ display: 'flex', background: GREEN, borderRadius: 10, padding: '6px 24px', fontFamily: HV, fontWeight: 700, fontSize: 30, color: WHITE, lineHeight: 1.25 }}>APMC ભાવ</div>
          <div style={{ display: 'flex', fontFamily: HV, fontWeight: 500, fontSize: 28, color: 'rgba(255,255,255,0.7)' }}>{`બજાર ભાવ · ${r?.unit || '20 કિલો'}`}</div>
        </div>
        <div style={{ display: 'block', marginTop: 20, fontSize: autoSize(`${yard} આજના ભાવ`, W - 128, 2, [68, 62, 56, 50]), fontWeight: 700, lineHeight: 1.22, color: WHITE, lineClamp: 2 }}>{`${yard} આજના ભાવ`}</div>
      </div>
      {r && r.rows.length ? <RatesBlock s={s} d={d} rows={12} /> : <div style={{ display: 'flex', margin: '60px 64px', fontFamily: HV, fontSize: 34, color: 'rgba(255,255,255,0.6)' }}>ભાવ ઉપલબ્ધ નથી</div>}
    </SlideChrome>
  );
}

// ---------- 3b. Key points + follow card (slide 3 for non-rate stories) ----------
function PointsCard({ s, d, n = 3, total = 3 }: { s: WorkspaceSettings; d: FrameData; n?: number; total?: number }) {
  const v = variantOf(d), acc = accentOf(v, s), tw = W - 128;
  const pts = keyPoints(d);
  const show = pts.length >= 3;
  return (
    <SlideChrome s={s} d={d} v={v} n={n} total={total} dark>
      <div style={{ display: 'flex', flexDirection: 'column', padding: '40px 64px 0', gap: 0 }}>
        <div style={{ display: 'flex', fontFamily: HV, fontWeight: 700, fontSize: 56, color: WHITE, lineHeight: 1.25 }}>{show ? 'મુખ્ય મુદ્દા' : 'ટૂંકમાં'}</div>
        <div style={{ display: 'flex', marginTop: 14, width: 120, height: 8, borderRadius: 4, background: acc }} />
        {show ? pts.map((p, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 24, marginTop: 34 }}>
            <div style={{ display: 'flex', width: 58, height: 58, borderRadius: 999, flexShrink: 0, background: acc, alignItems: 'center', justifyContent: 'center', fontFamily: LATIN, fontWeight: 900, fontSize: 28, color: WHITE }}>{String(i + 1)}</div>
            <div style={{ display: 'block', fontSize: autoSize(p, tw - 90, 3, [38, 35, 32, 30], false), fontWeight: 500, lineHeight: 1.5, color: 'rgba(255,255,255,0.92)', lineClamp: 3, width: tw - 82 }}>{p}</div>
          </div>
        )) : (
          <div style={{ display: 'block', marginTop: 36, fontSize: autoSize(d.headline, tw, 4, [52, 48, 44, 40]), fontWeight: 600, lineHeight: 1.35, color: 'rgba(255,255,255,0.92)', lineClamp: 4 }}>{d.headline}</div>
        )}
        {d.keywords.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 44 }}>
            {d.keywords.slice(0, 5).map((k, i) => <div key={i} style={{ display: 'flex', border: '2px solid rgba(255,255,255,0.28)', borderRadius: 999, padding: '4px 24px', fontFamily: HV, fontWeight: 500, fontSize: 28, color: 'rgba(255,255,255,0.88)', lineHeight: 1.3 }}>{`#${k.replace(/\s+/g, '')}`}</div>)}
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 48, padding: '26px 34px', borderRadius: 26, background: 'rgba(255,255,255,0.06)', border: '2px solid rgba(255,255,255,0.12)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', fontFamily: HV, fontWeight: 700, fontSize: 36, color: WHITE, lineHeight: 1.3 }}>વધુ સમાચાર માટે ફોલો કરો</div>
            <div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 700, fontSize: 28, color: '#fca5a5' }}>{s.handle}</div>
          </div>
          {s.whatsapp ? <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><WhatsApp size={44} /><div style={{ display: 'flex', fontFamily: LATIN, fontWeight: 900, fontSize: 30, color: WHITE }}>{s.whatsapp}</div></div> : null}
        </div>
      </div>
    </SlideChrome>
  );
}

/** Carousel size: cover + summary (+ rates / key points). Single image when the story has no summary text. */
export const keyPoints = (d: FrameData) => (d.summary || '').split(/(?<=[.!?।])\s+/).map((x) => x.trim()).filter((x) => x.length > 14).slice(0, 4);
export const slideCount = (d: FrameData) => ((d.summary || '').trim().length <= 40 ? 1 : d.rates?.rows.length || keyPoints(d).length >= 3 ? 3 : 2);


// ---------- 4. E-paper daily digest cover ----------
function Epaper({ s, stories, ts }: { s: WorkspaceSettings; stories: DigestStory[]; ts: number }) {
  const [lead, ...rest] = stories;
  const side = rest.slice(0, 2), bottom = rest.slice(2, 5);
  const rule = { display: 'flex', height: 3, background: '#111', width: '100%' } as const;
  return (
    <div style={{ width: W, height: H, display: 'flex', flexDirection: 'column', background: '#FBFAF6', fontFamily: SERIF, color: '#111', padding: '26px 34px', boxSizing: 'border-box', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', fontSize: s.newspaperName.length > 10 ? 92 : 120, fontWeight: 900, letterSpacing: -1, lineHeight: 1.1, flexShrink: 1 }}>{s.newspaperName}</div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10, flexShrink: 0 }}>
          <BrandPill s={s} scale={0.72} />
          <div style={{ display: 'flex', fontSize: 22, fontWeight: 700, fontFamily: SANS }}>{`${s.location} · ${dateLine(ts)}`}</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '4px solid #111', borderBottom: '2px solid #111', padding: '6px 0', marginTop: 6, fontFamily: SANS, fontSize: 20, fontWeight: 700 }}>
        <div style={{ display: 'flex', color: s.primary, fontWeight: 900 }}>{s.newspaperTagline}</div>
        <div style={{ display: 'flex' }}>{`વોટ્સએપ: ${s.whatsapp}`}</div>
        <div style={{ display: 'flex' }}>{dateLine(ts)}</div>
      </div>
      {lead ? <div style={{ display: 'flex', fontSize: 52, fontWeight: 900, lineHeight: 1.2, margin: '12px 0 10px', color: s.primary, lineClamp: 2 }}>{lead.headline}</div> : null}
      <div style={{ display: 'flex', gap: 22 }}>
        <div style={{ display: 'flex', flexDirection: 'column', width: 640, flexShrink: 0, gap: 10 }}>
          {lead ? <div style={{ display: 'flex', width: 640, height: 330, overflow: 'hidden', border: '2px solid #111' }}>{lead.image ? <img src={lead.image} width={640} height={330} style={{ objectFit: 'cover' }} /> : <div style={{ display: 'flex', width: 640, height: 330, background: `linear-gradient(140deg, ${NAVY}, ${RED})` }} />}</div> : null}
          {lead ? <div style={{ display: 'flex', fontSize: 21, lineHeight: 1.45, fontFamily: SANS, textAlign: 'justify', lineClamp: 3 }}>{lead.summary}</div> : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', width: 340, flexShrink: 0, gap: 14, borderLeft: '2px solid #111', paddingLeft: 18 }}>
          {side.map((x, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 12, borderBottom: i === 0 ? '2px solid #111' : 'none' }}>
              {x.image ? <img src={x.image} width={320} height={110} style={{ objectFit: 'cover' }} /> : null}
              <div style={{ display: 'block', fontSize: 26, fontWeight: 900, lineHeight: 1.25, lineClamp: 2, maxHeight: 66, overflow: 'hidden' }}>{x.headline}</div>
              <div style={{ display: 'block', fontSize: 18, lineHeight: 1.4, fontFamily: SANS, lineClamp: 3, maxHeight: 76, overflow: 'hidden' }}>{x.summary}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ ...rule, marginTop: 14 }} />
      <div style={{ display: 'flex', gap: 20, marginTop: 12, flexGrow: 1 }}>
        {bottom.map((x, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', width: 320, flexShrink: 0, gap: 6, borderLeft: i ? '2px solid #111' : 'none', paddingLeft: i ? 18 : 0 }}>
            {x.image ? <img src={x.image} width={i ? 302 : 320} height={105} style={{ objectFit: 'cover' }} /> : null}
            <div style={{ display: 'block', fontSize: 25, fontWeight: 900, lineHeight: 1.25, lineClamp: 2, maxHeight: 63, overflow: 'hidden' }}>{x.headline}</div>
            <div style={{ display: 'block', fontSize: 18, lineHeight: 1.4, fontFamily: SANS, textAlign: 'justify', lineClamp: 3, maxHeight: 76, overflow: 'hidden' }}>{x.summary}</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', background: '#111', color: WHITE, fontFamily: SANS, fontSize: 22, fontWeight: 800, padding: '8px 0', marginTop: 8 }}>{s.appLine}</div>
    </div>
  );
}

async function toPng(el: any, w: number, h: number) {
  const svg = await satori(el, { width: w, height: h, fonts: getFonts() as any });
  return new Resvg(svg, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: false }, background: 'rgba(0,0,0,0)' }).render().asPng();
}


/** Landscape 1280x880 "headline card" used as the item image when no photo can be found or generated: headline over a category background. */
function ImageCard({ s, d }: { s: WorkspaceSettings; d: FrameData }) {
  const v = variantOf(d), acc = accentOf(v, s), w = 1280, h = 880, pad = 72, tw = w - pad * 2;
  const size = autoSize(d.headline, tw, 4, [76, 70, 64, 58, 52, 48, 44]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: w - 2 * pad, height: h - 2 * pad, position: 'relative', overflow: 'hidden', justifyContent: 'space-between', padding: pad,
      background: v === 'agri' ? 'linear-gradient(150deg, #052e16 0%, #166534 58%, #ca8a04 125%)' : `linear-gradient(150deg, ${INK} 0%, #1e2a5a 58%, ${s.primary || RED} 135%)` }}>
      <div style={{ display: 'flex', position: 'absolute', right: 40, top: 30, fontFamily: HV, fontWeight: 700, fontSize: 400, color: 'rgba(255,255,255,0.08)' }}>{tagLabel(d)}</div>
      <div style={{ display: 'flex' }}>
        <div style={{ display: 'flex', background: acc, borderRadius: 12, padding: '8px 28px', fontFamily: HV, fontWeight: 700, fontSize: 34, color: WHITE }}>{tagLabel(d)}</div>
      </div>
      <div style={{ display: 'block', fontFamily: HV, fontWeight: 700, fontSize: size, lineHeight: 1.28, color: WHITE, lineClamp: 4, width: tw, marginBottom: 80 }}>{d.headline}</div>
      <div style={{ display: 'flex', position: 'absolute', left: pad, bottom: 52, width: tw, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', fontFamily: 'Noto Sans', fontWeight: 900, fontSize: 34, letterSpacing: 1, color: WHITE }}>{String(s.brandName || 'AT THIS TIME').toUpperCase()}</div>
        <div style={{ display: 'flex', width: 140, height: 8, borderRadius: 8, background: acc }} />
      </div>
    </div>
  );
}
export async function renderImageCard(s: WorkspaceSettings, d: FrameData): Promise<Buffer> {
  return toPng(<ImageCard s={s} d={cleanFrame(d)} />, 1280, 880);
}

export async function renderFrame(tpl: string, s: WorkspaceSettings, d: FrameData): Promise<Buffer> {
  d = cleanFrame(d);
  const el = tpl === 'mandi' && d.rates ? <RatesCard s={s} d={d} /> : tpl === 'story' ? <SummaryCard s={s} d={d} n={1} total={1} withPhoto /> : <Cover s={s} d={d} />;
  return toPng(el, W, H);
}
/** Carousel slide n (1 = cover with swipe hint, 2 = summary, 3 = APMC rates or key points + follow). */
export async function renderSlide(n: number, s: WorkspaceSettings, d: FrameData): Promise<Buffer> {
  d = cleanFrame(d);
  const total = slideCount(d);
  const el = n <= 1 ? <Cover s={s} d={d} hint={total > 1 ? 'સ્વાઇપ' : ''} /> : n === 2 ? <SummaryCard s={s} d={d} n={2} total={total} />
    : d.rates && d.rates.rows.length ? <RatesCard s={s} d={d} n={3} total={total} /> : <PointsCard s={s} d={d} n={3} total={total} />;
  return toPng(el, W, H);
}
export async function renderReelFrame(s: WorkspaceSettings, d: FrameData, transparentBand = false): Promise<Buffer> {
  return toPng(<Cover s={s} d={cleanFrame(d)} h={RH} reel transparent={transparentBand} />, W, RH);
}
export async function renderEpaper(s: WorkspaceSettings, stories: DigestStory[], ts: number): Promise<Buffer> {
  stories = stories.map((x) => ({ ...x, headline: sanitizeHeadline(x.headline), summary: sanitizePosterText(x.summary) }));
  return toPng(<Epaper s={s} stories={stories} ts={ts} />, W, H);
}
