/**
 * Mandi (APMC) rate share creatives: pure layout + data helpers, shared by Node (satori + resvg) and the admin panel (satori in the browser).
 * Look = the v3 "crimson poster": crimson low-poly background, yellow kicker over a huge white hook (Baloo Bhai 2 ExtraBold),
 * the data sits in a rounded white-bordered card, AT THIS TIME badge, handle + date.
 * ACCURACY: rows come only from real fetched rates (public.mandi_rates / SQLite mandi_rates); the real rate date is always printed,
 * and a "last available" notice replaces "today" when the yard has no rates for today. Nothing is invented, and no data source is ever printed.
 * Formats: 'post' 1080x1350, 'story' 1080x1920 (bottom 340px kept free for the Instagram UI), 'endcard' 1080x1920 (reel end card).
 */
export const W = 1080;
export const FMT = {
  post: { w: 1080, h: 1350, hdrTop: 36, hdrH: 330, cardX: 24, cardY: 392, cardW: 1032, cardH: 934, maxRows: 8 },
  story: { w: 1080, h: 1920, hdrTop: 150, hdrH: 380, cardX: 24, cardY: 560, cardW: 1032, cardH: 1000, maxRows: 9 },
  endcard: { w: 1080, h: 1920, hdrTop: 150, hdrH: 380, cardX: 24, cardY: 560, cardW: 1032, cardH: 1000, maxRows: 7 },
};
export const YELLOW = '#FFD60A';
const GU = 'Baloo Bhai 2, Hind Vadodara, Noto Sans';
const HV = 'Hind Vadodara, Baloo Bhai 2, Noto Sans';
const LATIN = 'Noto Sans, Baloo Bhai 2';
const MONTHS = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];

export const inr = (n) => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
export const dmy = (iso) => String(iso).split('-').reverse().join('/');
export const longDate = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; };
export const istToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

// Main Saurashtra crops, in the order farmers look for them. Everything else follows by arrival volume.
const PRIORITY = [/કપાસ/, /મગફળી/, /ઘઉં/, /જીરૂ|જીરું/, /તલ/, /ચણા/, /સોયાબીન/, /એરંડા/, /ડુંગળી/, /લસણ/, /ધાણા|ધાણી/, /અડદ/, /તુવેર/, /બાજરી/, /મગ\b/, /જુવાર/, /રાયડો/, /મેથી/, /વરીયાળી|વરિયાળી/, /મરચા/, /બટેટા|બટાટા/, /ટમેટા|ટામેટા/];
const prio = (n) => { const i = PRIORITY.findIndex((re) => re.test(n)); return i < 0 ? 99 : i; };
/**
 * rows: [{yard,date,commodity,min_price,max_price,arrival,modal_price?,unit}] for ONE yard (any dates).
 * Returns the newest date's rows + per-crop change of the max rate vs the previous available date. null when the yard has no rates.
 * pick: optional array of commodity names (order kept), limit: max rows.
 */
export function prepareShare(rows, { yard, date, pick, limit = 8, today = istToday() } = {}) {
  const mine = (rows || []).filter((r) => (!yard || r.yard === yard) && Number(r.max_price) > 0);
  if (!mine.length) return null;
  const dates = [...new Set(mine.map((r) => String(r.date).slice(0, 10)))].sort().reverse();
  const d0 = date && dates.includes(date) ? date : dates[0];
  const prevDate = dates.find((d) => d < d0) || null;
  const cur = mine.filter((r) => String(r.date).slice(0, 10) === d0);
  const prev = prevDate ? mine.filter((r) => String(r.date).slice(0, 10) === prevDate) : [];
  const prevBy = new Map(prev.map((r) => [r.commodity, r]));
  let list = cur.map((r) => {
    const p = prevBy.get(r.commodity);
    const max = Number(r.max_price), min = Number(r.min_price) || 0;
    const delta = p ? Math.round(max - Number(p.max_price)) : null;
    return { name: r.commodity, min, max, modal: r.modal_price != null && Number(r.modal_price) > 0 ? Number(r.modal_price) : null, arrival: Number(r.arrival) > 0 ? String(r.arrival).trim() : '', delta, dir: delta == null ? '' : delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat' };
  });
  if (Array.isArray(pick) && pick.length) { const order = new Map(pick.map((n, i) => [n, i])); list = list.filter((x) => order.has(x.name)).sort((a, b) => order.get(a.name) - order.get(b.name)); }
  else list.sort((a, b) => prio(a.name) - prio(b.name) || (Number(b.arrival) || 0) - (Number(a.arrival) || 0) || b.max - a.max); // main Saurashtra crops first
  const all = list.length;
  list = list.slice(0, limit);
  const hasModal = list.some((x) => x.modal != null);
  return { yard: mine[0].yard, date: d0, prevDate, today, isToday: d0 === today, rows: list, total: all, third: hasModal ? 'modal' : null, showChange: list.some((x) => x.delta != null), unit: (cur[0] && cur[0].unit) || '20 કિલો' };
}

// -------------------------------------------------------------- caption
export function mandiCaption(sh, { handle = '@at_this_time_kalavad' } = {}) {
  const top = sh.rows.slice(0, 6);
  const lines = top.map((r) => '▪️ ' + r.name + ': ' + inr(r.min) + ' – ' + inr(r.max) + (r.dir === 'up' ? ' 🔼' + inr(Math.abs(r.delta)) : r.dir === 'down' ? ' 🔽' + inr(Math.abs(r.delta)) : ''));
  const head = sh.isToday ? '🌾 આજના બજાર ભાવ – ' + sh.yard + ' યાર્ડ' : '🌾 ' + sh.yard + ' યાર્ડના બજાર ભાવ (' + dmy(sh.date) + ')';
  const note = sh.isToday ? '' : '\nℹ️ ' + dmy(sh.date) + ' ના છેલ્લા ઉપલબ્ધ ભાવ.';
  const tags = ['#બજારભાવ', '#' + sh.yard.replace(/\s/g, '') + 'યાર્ડ', '#APMC', '#MandiBhav', '#ખેડૂત', '#ખેતી', '#કપાસ', '#મગફળી', '#ગુજરાત', '#કાલાવડ', '#જામનગર', '#રાજકોટ', '#સૌરાષ્ટ્ર', '#AtThisTime'];
  return head + '\n📅 ' + longDate(sh.date) + '\n\n' + lines.join('\n') + '\n\n💰 ભાવ ₹ પ્રતિ ' + sh.unit + ' (એક મણ)' + note + '\n\n📲 રોજના બજાર ભાવ માટે ' + handle + ' ને ફોલો કરો.\n📍 કાલાવડ, જામનગર\n\n' + tags.join(' ');
}
export const mandiHashtags = (sh) => ['#બજારભાવ', '#' + sh.yard.replace(/\s/g, '') + 'યાર્ડ', '#APMC', '#MandiBhav', '#ખેડૂત', '#ખેતી', '#ગુજરાત', '#કાલાવડ', '#જામનગર', '#રાજકોટ', '#સૌરાષ્ટ્ર', '#AtThisTime'];

// -------------------------------------------------------------- element helpers (satori element objects, no JSX)
const h = (type, style, children, props) => ({ type, props: { ...(props || {}), style: type === 'div' || type === 'span' ? { display: 'flex', boxSizing: 'border-box', ...style } : style, children } });
const div = (style, children) => h('div', style, children);
const text = (style, s) => div({ whiteSpace: 'nowrap', ...style }, s);

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shards(w, hh, seed) {
  const rnd = mulberry(seed); const cols = 6, cw = w / cols, rows = Math.ceil(hh / (cw * 0.92)), ch = hh / rows; const pts = [];
  for (let r = 0; r <= rows; r++) { pts[r] = []; for (let c = 0; c <= cols; c++) { const edge = c === 0 || c === cols || r === 0 || r === rows;
    pts[r][c] = [c * cw + (edge && (c === 0 || c === cols) ? 0 : (rnd() - 0.5) * cw * 0.7), r * ch + (edge && (r === 0 || r === rows) ? 0 : (rnd() - 0.5) * ch * 0.7)]; } }
  const tris = []; const add = (a, b, c) => { const dark = rnd() < 0.68; const op = dark ? 0.06 + rnd() * 0.3 : 0.03 + rnd() * 0.1;
    tris.push({ type: 'polygon', props: { points: a[0].toFixed(1) + ',' + a[1].toFixed(1) + ' ' + b[0].toFixed(1) + ',' + b[1].toFixed(1) + ' ' + c[0].toFixed(1) + ',' + c[1].toFixed(1), fill: dark ? (rnd() < 0.5 ? '#5C070C' : '#7E0A10') : '#FF4D52', fillOpacity: op } }); };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = pts[r][c], b = pts[r][c + 1], d = pts[r + 1][c], e = pts[r + 1][c + 1]; if (rnd() < 0.5) { add(a, b, d); add(b, e, d); } else { add(a, b, e); add(a, e, d); } }
  return { type: 'svg', props: { width: w, height: hh, viewBox: '0 0 ' + w + ' ' + hh, style: { position: 'absolute', left: 0, top: 0 }, children: tris } };
}
const seedOf = (s) => { let x = 2166136261; for (const c of String(s)) { x ^= c.codePointAt(0); x = Math.imul(x, 16777619); } return x >>> 0; };
export function background(w, hh, seed) {
  return div({ position: 'absolute', left: 0, top: 0, width: w, height: hh, background: 'linear-gradient(172deg, #F2292F 0%, #E31E24 38%, #B8111A 78%, #96090F 100%)' }, [
    shards(w, hh, seed),
    div({ position: 'absolute', left: 0, top: 0, width: w, height: hh, background: 'radial-gradient(circle at 50% 22%, rgba(255,120,110,0.20) 0%, rgba(255,120,110,0) 55%)' }, ''),
  ]);
}
/** Logo badge: white-bordered red square with the megaphone mark and the brand name (same look as the v3 posts). */
export function badge(size, brand = 'AT THIS TIME', tag = 'KALAVAD') {
  if (tag) {
    const mega0 = { type: 'svg', props: { width: Math.round(size * 0.32), height: Math.round(size * 0.32), viewBox: '0 0 24 24', fill: 'none', stroke: '#fff', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round',
      children: [{ type: 'path', props: { d: 'm3 11 18-5v12L3 14v-3z' } }, { type: 'path', props: { d: 'M11.6 16.8a3 3 0 1 1-5.8-1.6' } }] } };
    return div({ flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: Math.round(size * 0.2), background: '#E31E24', border: Math.max(4, Math.round(size * 0.05)) + 'px solid #FFFFFF', boxShadow: '0 8px 22px rgba(0,0,0,0.38)' }, [
      mega0, text({ marginTop: Math.round(size * 0.04), fontFamily: LATIN, fontWeight: 900, fontSize: Math.round(size * 0.098), color: '#fff', letterSpacing: 0.3, lineHeight: 1.05 }, String(brand).toUpperCase()),
      text({ marginTop: Math.round(size * 0.015), fontFamily: LATIN, fontWeight: 900, fontSize: Math.round(size * 0.17), color: '#FFD84D', letterSpacing: 0.6, lineHeight: 1.05 }, String(tag).toUpperCase())]);
  }
  const words = String(brand).toUpperCase().split(/\s+/).filter(Boolean); const mid = Math.ceil(words.length / 2);
  const l1 = words.slice(0, mid).join(' '), l2 = words.slice(mid).join(' '); const f = Math.round(size * (l1.length > 8 ? 0.135 : 0.16));
  const mega = { type: 'svg', props: { width: Math.round(size * 0.42), height: Math.round(size * 0.42), viewBox: '0 0 24 24', fill: 'none', stroke: '#fff', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round',
    children: [{ type: 'path', props: { d: 'm3 11 18-5v12L3 14v-3z' } }, { type: 'path', props: { d: 'M11.6 16.8a3 3 0 1 1-5.8-1.6' } }] } };
  return div({ flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: Math.round(size * 0.2), background: '#E31E24', border: Math.max(4, Math.round(size * 0.05)) + 'px solid #FFFFFF', boxShadow: '0 8px 22px rgba(0,0,0,0.38)' }, [
    mega, text({ marginTop: Math.round(size * 0.05), fontFamily: LATIN, fontWeight: 900, fontSize: f, color: '#fff', letterSpacing: 0.5, lineHeight: 1.05 }, l1), l2 ? text({ fontFamily: LATIN, fontWeight: 900, fontSize: f, color: '#fff', letterSpacing: 0.5, lineHeight: 1.05 }, l2) : '']);
}

// -------------------------------------------------------------- table
const COL = { green: '#0E8A3E', red: '#D1121B', ink: '#2B0A0C', mute: '#7A5A5C', line: '#F0D9D9', head: '#B8111A' };
function rowH(F, n, header) { const avail = F.cardH - 150 - header - 92; return Math.max(64, Math.min(112, Math.floor(avail / Math.max(n, 1)))); }
function colWidths(sh, innerW) { const third = sh.third ? 210 : 0; const chg = sh.showChange ? (sh.third ? 200 : 260) : 0; const num = sh.third ? 190 : sh.showChange ? 190 : 270; const name = innerW - third - chg - num * 2 - 28; return { name, num, third, chg }; }
function fitName(nm, w, size) { return nm; }
export function tableRow(sh, r, i, F, rh, innerW, opt = {}) {
  const c = colWidths(sh, innerW); const fs = rh >= 96 ? 42 : rh >= 80 ? 38 : 34; const zebra = i % 2 === 0;
  const dirTxt = r.dir === 'up' ? '▲ ' + inr(Math.abs(r.delta)) : r.dir === 'down' ? '▼ ' + inr(Math.abs(r.delta)) : r.dir === 'flat' ? '– સ્થિર' : '—';
  const dirCol = r.dir === 'up' ? COL.green : r.dir === 'down' ? COL.red : COL.mute;
  const third = sh.third === 'modal' ? (r.modal != null ? inr(r.modal) : '—') : '';
  const nameSize = r.name.length > 14 ? fs - 8 : r.name.length > 10 ? fs - 4 : fs;
  return div({ width: innerW, height: rh, alignItems: 'center', background: zebra ? '#FFF4F2' : '#FFFFFF', borderRadius: 14, padding: '0 14px', ...(opt.style || {}) }, [
    div({ width: c.name, alignItems: 'center', height: rh, overflow: 'hidden' }, text({ fontFamily: GU, fontWeight: 800, fontSize: nameSize, color: COL.ink, lineHeight: 1.2 }, r.name)),
    div({ width: c.num, justifyContent: 'flex-end' }, text({ fontFamily: HV, fontWeight: 600, fontSize: fs - 2, color: COL.ink }, inr(r.min))),
    div({ width: c.num, justifyContent: 'flex-end' }, text({ fontFamily: HV, fontWeight: 700, fontSize: fs, color: COL.head }, inr(r.max))),
    c.third ? div({ width: c.third, justifyContent: 'flex-end' }, text({ fontFamily: HV, fontWeight: 600, fontSize: fs - 2, color: COL.ink }, third)) : '',
    c.chg ? div({ width: c.chg, justifyContent: 'flex-end' }, text({ fontFamily: LATIN, fontWeight: 700, fontSize: fs - 12 > 24 ? fs - 12 : 24, color: dirCol }, dirTxt)) : '',
  ]);
}
function tableHead(sh, innerW) {
  const c = colWidths(sh, innerW); const st = { fontFamily: HV, fontWeight: 700, fontSize: 28, color: COL.mute, lineHeight: 1.2 };
  return div({ width: innerW, height: 56, alignItems: 'center', padding: '0 14px', borderBottom: '3px solid ' + COL.head }, [
    div({ width: c.name }, text(st, 'પાક')), div({ width: c.num, justifyContent: 'flex-end' }, text(st, 'ઓછો')), div({ width: c.num, justifyContent: 'flex-end' }, text(st, 'વધુ')),
    c.third ? div({ width: c.third, justifyContent: 'flex-end' }, text(st, 'મોડલ')) : '',
    c.chg ? div({ width: c.chg, justifyContent: 'flex-end' }, text(st, 'વધ-ઘટ')) : '',
  ]);
}
const foot = (sh, F, handle) => div({ position: 'absolute', left: 30, right: 30, bottom: 18, height: 52, alignItems: 'center', justifyContent: 'space-between' }, [
  text({ fontFamily: LATIN, fontWeight: 700, fontSize: 28, color: COL.head }, handle),
  text({ fontFamily: HV, fontWeight: 600, fontSize: 28, color: COL.mute, lineHeight: 1.3 }, 'ભાવ ₹ પ્રતિ ' + sh.unit + (sh.prevDate ? ' · વધ-ઘટ ' + dmy(sh.prevDate) + ' સામે' : '')),
]);

/** Header text plan: yellow kicker (yard) + white hook, sizes fixed (inputs are short, known strings). */
function header(sh, F) {
  const hook = sh.isToday ? 'આજના બજાર ભાવ' : 'બજાર ભાવ';
  const kick = sh.yard + ' યાર્ડ';
  const hs = F.h > 1500 ? 128 : 118, ks = F.h > 1500 ? 70 : 64;
  const dateTxt = sh.isToday ? longDate(sh.date) : 'છેલ્લા ઉપલબ્ધ ભાવ · ' + longDate(sh.date);
  return div({ position: 'absolute', left: 0, top: F.hdrTop, width: F.w, height: F.hdrH, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }, [
    text({ fontFamily: GU, fontWeight: 800, fontSize: ks, lineHeight: 1.2, color: YELLOW, textShadow: '0 3px 8px rgba(70,0,0,0.5)' }, kick),
    text({ fontFamily: GU, fontWeight: 800, fontSize: hs, lineHeight: 1.12, color: '#FFFFFF', textShadow: '0 5px 14px rgba(60,0,0,0.55)' }, hook),
    div({ marginTop: 14, height: 54, alignItems: 'center', borderRadius: 54, padding: '0 28px', background: sh.isToday ? 'rgba(255,255,255,0.18)' : YELLOW, border: sh.isToday ? '2px solid rgba(255,255,255,0.55)' : '2px solid #fff' },
      text({ fontFamily: HV, fontWeight: 700, fontSize: 32, lineHeight: 1.3, color: sh.isToday ? '#FFFFFF' : '#5C070C' }, dateTxt)),
  ]);
}

/** Geometry of the table card for this many rows (card height follows the content and is centred in the zone the format allows). */
export function geom(kind, sh) {
  const F = FMT[kind]; const rows = sh.rows.slice(0, F.maxRows); const n = Math.max(rows.length, 1);
  const innerW = F.cardW - 2 * 22; const topPad = 78, head = 56, gap = 10, rowGap = 6, bottom = 84;
  const avail = F.cardH - topPad - head - gap - bottom; const cap = n <= 4 ? 140 : 112;
  const rh = Math.max(64, Math.min(cap, Math.floor((avail + rowGap) / n) - rowGap));
  const cardH = Math.min(F.cardH, topPad + head + gap + n * (rh + rowGap) - rowGap + bottom + 6);
  const cardTop = F.cardY + Math.max(0, Math.round((F.cardH - cardH) / 2));
  const rowsTop = cardTop + 5 + topPad + head + gap; // absolute y of the first row (card border 5px)
  return { F, rows, n, innerW, rh, rowGap, cardH, cardTop, rowsTop, rowX: F.cardX + 5 + 17 };
}
/** Full creative. kind: 'post' | 'story' | 'endcard'. opts.noRows: card shell + header only (rows are animated on top in the reel end card). */
export function shareTree(kind, sh, brand = {}, opts = {}) {
  const g = geom(kind, sh); const F = g.F; const handle = brand.handle || '@at_this_time_kalavad';
  const body = div({ flexDirection: 'column', gap: g.rowGap, width: g.innerW }, opts.noRows ? '' : g.rows.map((r, i) => tableRow(sh, r, i, F, g.rh, g.innerW)));
  const card = div({ position: 'absolute', left: F.cardX, top: g.cardTop, width: F.cardW, height: g.cardH, borderRadius: 30, background: '#FFFFFF', border: '5px solid #FFFFFF', boxShadow: '0 14px 34px rgba(60,0,0,0.45)', flexDirection: 'column', padding: '78px 17px 0', alignItems: 'center' }, [
    tableHead(sh, g.innerW), div({ height: 10 }, ''), body, foot(sh, F, handle),
  ]);
  const tab = div({ position: 'absolute', left: F.cardX + 28, top: g.cardTop - 28, height: 56, alignItems: 'center', borderRadius: 56, background: '#FFFFFF', padding: '0 26px 0 20px', gap: 12, boxShadow: '0 6px 16px rgba(60,0,0,0.38)' }, [
    div({ width: 16, height: 16, borderRadius: 16, background: '#E31E24' }, ''), text({ fontFamily: HV, fontWeight: 700, fontSize: 34, color: COL.head, lineHeight: 1.25 }, 'APMC · ' + sh.yard)]);
  const bd = div({ position: 'absolute', right: F.cardX + 22, top: g.cardTop - 44 }, badge(F.h > 1500 ? 136 : 128, brand.brandName, brand.brandTag === undefined ? 'KALAVAD' : brand.brandTag));
  return div({ position: 'relative', width: F.w, height: F.h, overflow: 'hidden', background: '#B8111A' }, [background(F.w, F.h, seedOf('mandi' + sh.date + sh.yard)), header(sh, F), card, tab, bd]);
}
/** One table row as its own transparent image (reel end card animation). Size: g.innerW x g.rh. */
export function rowTree(kind, sh, i) {
  const g = geom(kind, sh);
  return div({ width: g.innerW, height: g.rh }, tableRow(sh, g.rows[i], i, g.F, g.rh, g.innerW));
}

/** The yard to feature by default: the newest rates win; Kalavad is preferred when its rates are within 2 days of the newest available. */
export function pickDefaultYard(rows) {
  const last = {}; for (const r of rows || []) { const d = String(r.date).slice(0, 10); if (!last[r.yard] || d > last[r.yard]) last[r.yard] = d; }
  const yards = Object.keys(last); if (!yards.length) return null;
  const newest = Object.values(last).sort().pop(); const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400e3;
  const kal = yards.find((y) => /કાલાવડ/.test(y)); if (kal && days(last[kal], newest) <= 2) return kal;
  return yards.sort((a, b) => last[b].localeCompare(last[a]) || (a === 'રાજકોટ' ? -1 : 1))[0];
}

// Fonts the renderers must register (names match the families above).
// Admin copies in public/admin/mfonts MUST be the full public/fonts files (not glyph subsets):
// subsetted Baloo/Hind/Noto lacked U+2026 and drew missing-glyph tofu boxes on Gujarati posters.
export const FONT_FILES = [
  { name: 'Baloo Bhai 2', file: 'BalooBhai2-ExtraBold.ttf', weight: 800 },
  { name: 'Hind Vadodara', file: 'HindVadodara-SemiBold.ttf', weight: 600 },
  { name: 'Hind Vadodara', file: 'HindVadodara-Bold.ttf', weight: 700 },
  { name: 'Noto Sans', file: 'NotoSans-Bold.ttf', weight: 700 },
  { name: 'Noto Sans', file: 'NotoSans-Black.ttf', weight: 900 },
];
