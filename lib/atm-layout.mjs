// AT THIS TIME MEDIA post templates (Deep's official frames, Dec 2026): ONE layout shared by the server renderer
// (lib/render-v3.tsx, Node satori) and the admin live preview (admin-src/poster-frame.js, browser satori) => portal parity by construction.
//   1080x1350 feed post: grey/red split background, white rounded card, AT THIS TIME MEDIA pill logo (top-left) + date (top-right),
//   red accent bar, photo window with a dark border, location chip + headline, red app-download strip, promotion band at the bottom.
// Plain satori element objects (no JSX) so both bundlers take it as is. Fonts used: Baloo Bhai 2 800, Hind Vadodara 600/700, Noto Sans 700/900.
// NEVER render the news source here.
import { sanitizeHeadline, sanitizePosterText } from './gujarati-text.mjs';
import { SLIDE2_FOOTER, SLIDE2_KICKER, SWIPE_CUE } from './slide2.mjs';
export const ATM = {
  W: 1080, H: 1350, GREY: '#D9D9D9', RED: '#DF0909', ACCENT: '#DC0A0B', INK: '#161616', BORDER: '#545454',
  CARD_X: 46, CARD_W: 988, CARD_TOP: 84, RADIUS: 40, BAR_X: 79, BAR_W: 5, IN_X: 105, IN_W: 890,
  CTA_H: 72, BAND_H: 270, LOGO_H: 56, LOGO_AR: 2007 / 256, HEAD_H: 290, SPLIT_Y: 610, STYLE: 'atm1',
};
const GU = 'Baloo Bhai 2, Hind Vadodara, Noto Sans';
const HV = 'Hind Vadodara, Baloo Bhai 2, Noto Sans';
const LATIN = 'Noto Sans, Baloo Bhai 2';
const el = (style, children) => ({ type: 'div', props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: children ?? '' } });
const img = (src, w, h, style = {}) => ({ type: 'img', props: { src, width: w, height: h, style: { width: w, height: h, ...style } } });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GU_DAYS = ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'];
/** Template date: "Dec 09 , 2026 બુધવાર" (IST). */
export function atmDate(ts) {
  const d = new Date(ts); if (isNaN(d.getTime())) return '';
  const x = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'short' }).formatToParts(d).map((q) => [q.type, q.value]));
  return MONTHS[Number(x.month) - 1] + ' ' + x.day + ' , ' + x.year + ' ' + GU_DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(x.weekday)];
}
/** Promotion band height for a band image of w x h (full width 1080), clamped so the card always keeps room. */
export const bandHeight = (w, h) => (w > 0 && h > 0 ? Math.max(120, Math.min(300, Math.round((ATM.W * h) / w))) : ATM.BAND_H);
/** Headline size by length (deterministic on both sides; satori wraps, lineClamp never overflows). */
export function headStyle(text) {
  const n = [...sanitizeHeadline(text)].length;
  return n <= 42 ? { size: 66, lines: 3 } : n <= 75 ? { size: 57, lines: 3 } : n <= 110 ? { size: 49, lines: 3 } : { size: 43, lines: 4 };
}
/** Vertical plan: band at the bottom, CTA strip above it, card above that. */
export function atmPlan(bandH) {
  const band = bandH ? Math.round(bandH) : 0;
  const ctaTop = band ? ATM.H - band - ATM.CTA_H - 6 : ATM.H - ATM.CTA_H - 30;
  const cardBottom = ctaTop - (band ? 8 : 26);
  return { band, ctaTop, cardBottom, contentTop: 236, contentBottom: cardBottom - 58 };
}
function chrome({ date, logo, cta, band, bandH, handle }, inner) {
  date = date ? sanitizePosterText(date) : date;
  handle = handle ? sanitizePosterText(handle) : handle;
  const P = atmPlan(band ? bandH || ATM.BAND_H : 0);
  return el({ position: 'relative', width: ATM.W, height: ATM.H, overflow: 'hidden', background: ATM.RED }, [
    el({ position: 'absolute', left: 0, top: 0, width: ATM.W, height: ATM.SPLIT_Y, background: ATM.GREY }),
    el({ position: 'absolute', left: ATM.CARD_X, top: ATM.CARD_TOP, width: ATM.CARD_W, height: P.cardBottom - ATM.CARD_TOP, borderRadius: ATM.RADIUS,
      background: 'linear-gradient(180deg, #FDFDFD 0%, #FFFFFF 55%, #F7F7F7 100%)', boxShadow: '0 10px 30px rgba(0,0,0,0.18)' }),
    logo ? img(logo, Math.round(ATM.LOGO_H * ATM.LOGO_AR), ATM.LOGO_H, { position: 'absolute', left: 84, top: 124 }) : null,
    date ? el({ position: 'absolute', right: 1080 - 1000, top: 126, height: 52, alignItems: 'center', fontFamily: LATIN + ', Hind Vadodara', fontWeight: 900, fontSize: 31, color: '#0B0B0B', whiteSpace: 'nowrap' }, date) : null,
    el({ position: 'absolute', left: ATM.BAR_X, top: P.contentTop, width: ATM.BAR_W, height: P.contentBottom - P.contentTop, background: ATM.ACCENT }),
    inner(P),
    handle ? el({ position: 'absolute', right: 1080 - 996, top: P.cardBottom - 48, fontFamily: LATIN, fontWeight: 700, fontSize: 22, color: '#8A8A8A', letterSpacing: 0.3 }, handle) : null,
    cta ? img(cta, ATM.W, ATM.CTA_H, { position: 'absolute', left: 0, top: P.ctaTop }) : null,
    band ? img(band, ATM.W, P.band, { position: 'absolute', left: 0, top: ATM.H - P.band, objectFit: 'cover', objectPosition: '50% 50%' }) : null,
  ].filter(Boolean));
}
const chip = (text) => el({ alignItems: 'center', height: 50, borderRadius: 50, background: ATM.ACCENT, padding: '0 24px 0 18px', gap: 10 }, [
  el({ width: 14, height: 14, borderRadius: 14, background: '#FFFFFF' }),
  el({ fontFamily: HV, fontWeight: 700, fontSize: 30, color: '#FFFFFF', lineHeight: 1.2, whiteSpace: 'nowrap' }, sanitizePosterText(text)),
]);
/** Vector arrow: Gujarati poster fonts often lack → / ›, so the swipe cue never depends on those glyphs. */
const swipeArrow = () => ({
  type: 'svg',
  props: {
    width: 22, height: 22, viewBox: '0 0 24 24',
    children: [{ type: 'path', props: { d: 'M5 12h12.5M13.2 6.4 19.6 12l-6.4 5.6', fill: 'none', stroke: '#5C070C', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' } }],
  },
});
/** Slide 1 cue, bottom-right of the photo window: clear of the headline, logo, location chip and promo band. */
const swipeCue = () => el({
  position: 'absolute', right: 16, bottom: 16, alignItems: 'center', gap: 8, height: 46, borderRadius: 46,
  padding: '0 14px 0 18px', background: 'rgba(255,214,10,0.96)', boxShadow: '0 6px 16px rgba(0,0,0,0.28)',
}, [
  el({ fontFamily: HV, fontWeight: 700, fontSize: 24, color: '#5C070C', lineHeight: 1.2, whiteSpace: 'nowrap' }, SWIPE_CUE),
  swipeArrow(),
]);
const cover = { objectFit: 'cover', objectPosition: '50% 38%' };
/** Photo window: 1 image fills it; 2 sit side by side; 3 use one large + two stacked. */
function photoWindow(photos, ph) {
  const list = (photos || []).filter(Boolean).slice(0, 3);
  const innerW = ATM.IN_W - 12, innerH = ph - 12, gap = 8;
  let inner = null;
  if (list.length <= 1) inner = list[0] ? img(list[0], innerW, innerH, cover) : null;
  else if (list.length === 2) {
    const w = Math.floor((innerW - gap) / 2);
    inner = el({ width: innerW, height: innerH, gap }, [
      img(list[0], w, innerH, cover),
      img(list[1], innerW - gap - w, innerH, cover),
    ]);
  } else {
    const leftW = Math.round(innerW * 0.58), rightW = innerW - gap - leftW, h2 = Math.floor((innerH - gap) / 2);
    inner = el({ width: innerW, height: innerH, gap }, [
      img(list[0], leftW, innerH, cover),
      el({ flexDirection: 'column', width: rightW, height: innerH, gap }, [
        img(list[1], rightW, h2, cover),
        img(list[2], rightW, innerH - gap - h2, cover),
      ]),
    ]);
  }
  return el({ position: 'relative', width: ATM.IN_W, height: ph, borderRadius: 24, border: '6px solid ' + ATM.BORDER, overflow: 'hidden', background: '#EDEDED' }, [
    inner, swipeCue(),
  ].filter(Boolean));
}
/**
 * Slide 1 (photo poster). o = { photo (src), photos[] (optional 1-3), headline, location, date, logo, cta, band (src|null), bandH, handle }.
 * Every image is a data: URI or same-origin URL the caller already resolved.
 */
export function atmPostTree(o) {
  const headline = sanitizeHeadline(o.headline);
  const hs = headStyle(headline);
  const photos = (o.photos && o.photos.length ? o.photos : [o.photo]).filter(Boolean);
  return chrome(o, (P) => {
    const ph = Math.max(300, P.contentBottom - P.contentTop - ATM.HEAD_H);
    return el({ position: 'absolute', left: ATM.IN_X, top: P.contentTop, width: ATM.IN_W, height: P.contentBottom - P.contentTop, flexDirection: 'column' }, [
      photoWindow(photos, ph),
      el({ flexDirection: 'column', width: ATM.IN_W, height: P.contentBottom - P.contentTop - ph, justifyContent: 'center', paddingTop: 10 }, [
        o.location ? el({ marginBottom: 12 }, [chip(o.location)]) : null,
        el({ display: 'block', width: ATM.IN_W, fontFamily: GU, fontWeight: 800, fontSize: hs.size, lineHeight: 1.22, color: ATM.INK, lineClamp: hs.lines, textOverflow: 'ellipsis', overflow: 'hidden' }, headline),
      ].filter(Boolean)),
    ]);
  });
}
/** Slide 2 (detailed content card). o = { headline, points[], chips[], kicker?, footer?, location, date, logo, cta, band, bandH, handle }. */
export function atmDetailTree(o) {
  const head = sanitizeHeadline(o.headline), pts = (o.points || []).map((p) => sanitizePosterText(p)).filter(Boolean);
  const chips = (o.chips || []).map((c) => sanitizePosterText(c)).filter(Boolean);
  const kicker = sanitizePosterText(o.kicker) || SLIDE2_KICKER;
  const footer = sanitizePosterText(o.footer) || SLIDE2_FOOTER;
  const total = pts.join('').length;
  const hsz = head.length <= 40 ? 50 : head.length <= 75 ? 44 : head.length <= 110 ? 39 : 35;
  const ps = total > 620 ? 27 : total > 460 ? 30 : total > 300 ? 33 : total > 180 ? 36 : 40;
  return chrome(o, (P) => el({ position: 'absolute', left: ATM.IN_X, top: P.contentTop, width: ATM.IN_W, height: P.contentBottom - P.contentTop, flexDirection: 'column', overflow: 'hidden' }, [
    el({ alignItems: 'center', gap: 14 }, [
      o.location ? chip(o.location) : null,
      el({ fontFamily: GU, fontWeight: 800, fontSize: 34, color: ATM.ACCENT, lineHeight: 1.2 }, kicker),
    ].filter(Boolean)),
    el({ display: 'block', marginTop: 16, width: ATM.IN_W, fontFamily: GU, fontWeight: 800, fontSize: hsz, lineHeight: 1.2, color: ATM.INK, lineClamp: 3, textOverflow: 'ellipsis', overflow: 'hidden' }, head),
    el({ width: ATM.IN_W, height: 2, marginTop: 18, marginBottom: 8, background: 'rgba(220,10,11,0.25)' }),
    ...pts.map((p, i) => el({ alignItems: 'flex-start', gap: 16, marginTop: i ? 14 : 8 }, [
      el({ alignItems: 'center', justifyContent: 'center', flexShrink: 0, width: 40, height: 40, marginTop: Math.round(ps * 0.14), borderRadius: 40, background: ATM.ACCENT, fontFamily: LATIN, fontWeight: 900, fontSize: 22, color: '#fff' }, String(i + 1)),
      el({ width: ATM.IN_W - 56, fontFamily: HV, fontWeight: 600, fontSize: ps, lineHeight: 1.4, color: '#24110F' }, p),
    ])),
    el({ flexGrow: 1 }),
    chips.length ? el({ flexWrap: 'wrap', gap: 10, marginTop: 12 }, chips.map((c) => el({ alignItems: 'center', height: 44, borderRadius: 44, padding: '0 18px', background: '#FDE8E8', fontFamily: HV, fontWeight: 700, fontSize: 25, color: '#B8111A', lineHeight: 1.3 }, c))) : null,
    el({ justifyContent: 'center', marginTop: 12, paddingTop: 12, borderTop: '2px dashed rgba(220,10,11,0.3)', fontFamily: HV, fontWeight: 700, fontSize: 26, color: '#B8111A', lineHeight: 1.3 }, footer),
  ].filter(Boolean)));
}
