import fs from 'fs';
import path from 'path';
/**
 * REAL mandi (APMC) rates — no sample data.
 *  Primary: official Rajkot APMC daily rates (apmcrajkot.com), already ₹ per 20 kg, arrivals in quintals.
 *  Optional: data.gov.in Agmarknet daily prices (resource 9ef84268-…) for other Saurashtra yards when DATA_GOV_API_KEY
 *            works (per quintal → ÷5 for 20 kg). The public sample key is usually rate-limited, so this is best-effort.
 * Cached in mandi_rates and refreshed every few hours; when a day has no data the latest real date is shown.
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import { db, kvGet, kvSet, log } from './db';
import { fetchWithTimeout } from './fetcher';
const execFileP = promisify(execFile);

const RAJKOT_URL = 'https://www.apmcrajkot.com/home/get_daily_rates';
export const RAJKOT_PAGE = 'https://www.apmcrajkot.com/home/daily_rates';
const REFRESH_MS = Number(process.env.MANDI_REFRESH_HOURS || 3) * 3600e3;

const istDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d); // YYYY-MM-DD
const ddmmyyyy = (iso: string) => iso.split('-').reverse().join('/');

type Row = { commodity: string; min: number; max: number; arrival: string; modal?: number | null };
type SetIn = { yard: string; date: string; unit: string; source: string; rows: Row[] };

function store(sets: SetIn[]) {
  const d = db();
  const wsIds = (d.prepare('SELECT id FROM workspaces').all() as any[]).map((w) => w.id);
  const del = d.prepare('DELETE FROM mandi_rates WHERE ws_id=? AND yard=? AND date=? AND source=?');
  const ins = d.prepare('INSERT INTO mandi_rates (ws_id, yard, date, commodity, min_price, max_price, unit, sample, source, arrival, created_at, modal_price) VALUES (?,?,?,?,?,?,?,0,?,?,?,?)');
  d.transaction(() => {
    for (const s of sets) for (const ws of wsIds) {
      del.run(ws, s.yard, s.date, s.source);
      for (const r of s.rows) ins.run(ws, s.yard, s.date, r.commodity, r.min, r.max, s.unit, s.source, r.arrival, Date.now(), r.modal ?? null);
    }
    d.prepare('DELETE FROM mandi_rates WHERE date < ?').run(istDate(new Date(Date.now() - 15 * 86400e3)));
  })();
}

async function rajkot(): Promise<SetIn | null> {
  for (let back = 0; back < 8; back++) {
    const day = istDate(new Date(Date.now() - back * 86400e3));
    try {
      const r = await fetchWithTimeout(RAJKOT_URL, 20000, {
        method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', accept: 'application/json' },
        body: back ? `date=${encodeURIComponent(ddmmyyyy(day))}` : 'date=',
      });
      if (!r.ok) continue;
      const j: any = await r.json();
      const rows: Row[] = (j.data || []).filter((x: any) => Number(x.highrate) > 0 && x.jansi_gujarati_name)
        .map((x: any) => ({ commodity: String(x.jansi_gujarati_name).trim(), min: Number(x.lowrate) || 0, max: Number(x.highrate), arrival: String(x.arrival || '').trim(), date: x.date }));
      if (rows.length) return { yard: 'રાજકોટ', date: String((j.data[0] || {}).date || day), unit: '20 કિલો', source: `APMC Rajkot (official daily rates)|${RAJKOT_PAGE}`, rows };
    } catch { /* try previous day */ }
  }
  return null;
}

// data.gov.in (Agmarknet) — optional, for other Saurashtra yards
const MARKETS: Record<string, string> = { Kalawad: 'કાલાવડ', Gondal: 'ગોંડલ', Jasdan: 'જસદણ', Morbi: 'મોરબી', Junagadh: 'જુનાગઢ', Amreli: 'અમરેલી', Jamnagar: 'જામનગર', Dhoraji: 'ધોરાજી', Jetpur: 'જેતપુર', Upleta: 'ઉપલેટા', Savarkundla: 'સાવરકુંડલા', Bhavnagar: 'ભાવનગર', Botad: 'બોટાદ', Rajkot: 'રાજકોટ' };
const COMMOD: [RegExp, string][] = [[/cotton|kapas/i, 'કપાસ'], [/ground ?nut/i, 'મગફળી'], [/wheat/i, 'ઘઉં'], [/cumin|cummin|jeera/i, 'જીરું'], [/bengal gram|chana|\bgram\(?whole|^gram/i, 'ચણા'],
  [/sesam|gingelly|\btil\b/i, 'તલ'], [/onion/i, 'ડુંગળી'], [/garlic/i, 'લસણ'], [/castor/i, 'એરંડા'], [/soya/i, 'સોયાબીન'], [/bajra|pearl millet/i, 'બાજરી'], [/moong|green gram/i, 'મગ'],
  [/urd|black gram/i, 'અડદ'], [/coriander|dhania/i, 'ધાણા'], [/maize/i, 'મકાઈ'], [/jowar|sorghum/i, 'જુવાર'], [/mustard|rapeseed/i, 'રાયડો'], [/isab|psyllium/i, 'ઇસબગુલ'],
  [/methi|fenugreek/i, 'મેથી'], [/arhar|\btur\b|red gram/i, 'તુવેર'], [/potato/i, 'બટાટા'], [/tomato/i, 'ટામેટા'], [/paddy/i, 'ડાંગર'], [/^rice/i, 'ચોખા'], [/fennel|saunf/i, 'વરિયાળી'], [/ajwan|ajwain/i, 'અજમો'], [/lemon/i, 'લીંબુ'], [/dry chill/i, 'સૂકા મરચાં'], [/cumin|jeera/i, 'જીરું'], [/linseed|flax/i, 'અળસી'], [/guar/i, 'ગુવાર'], [/rapeseed/i, 'રાયડો'], [/bhindi|ladies/i, 'ભીંડા']];
const guName = (c: string) => COMMOD.find(([re]) => re.test(c))?.[1] || '';
async function dataGov(): Promise<SetIn[]> {
  const key = process.env.DATA_GOV_API_KEY || '579b464db66ec23bdd000001cdd3946e44ce4aad7209ff7b23ac571b';
  try {
    const r = await fetchWithTimeout(`https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070?api-key=${key}&format=json&limit=1000&filters%5Bstate.keyword%5D=Gujarat`, 20000);
    if (!r.ok) return [];
    const j: any = await r.json();
    const by: Record<string, SetIn> = {};
    for (const x of j.records || []) {
      const m = Object.keys(MARKETS).find((k) => String(x.market || '').toLowerCase().startsWith(k.toLowerCase()));
      if (!m || m === 'Rajkot') continue; // Rajkot comes from the official yard feed
      const [dd, mm, yy] = String(x.arrival_date || '').split('/');
      if (!yy) continue;
      const date = `${yy}-${mm}-${dd}`;
      const k = `${m}|${date}`;
      by[k] = by[k] || { yard: MARKETS[m], date, unit: '20 કિલો', source: 'Agmarknet via data.gov.in (₹/quintal ÷ 5)|https://www.data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi', rows: [] };
      const name = guName(String(x.commodity || ''));
      const max = Math.round(Number(x.max_price) / 5), min = Math.round(Number(x.min_price) / 5), modal = Number(x.modal_price) > 0 ? Math.round(Number(x.modal_price) / 5) : null;
      if (!name || !(max > 0)) continue;
      const ex = by[k].rows.find((r) => r.commodity === name); // several varieties -> one min–max range (modal only kept when there is a single variety)
      if (ex) { ex.min = Math.min(ex.min, min); ex.max = Math.max(ex.max, max); ex.modal = null; } else by[k].rows.push({ commodity: name, min, max, arrival: '', modal });
    }
    return Object.values(by).filter((s) => s.rows.length >= 2);
  } catch {
    return [];
  }
}

/** Kalavad APMC — Agmarknet lists the market as "Kalawad APMC" (Jamnagar). Dedicated fetch first (the all-Gujarat dump often omits it; the public key also rate-limits a second call). */
const KAL_MARKETS = /kalawad|kalavad/i;
function parseKalawad(records: any[]): SetIn[] {
  const by: Record<string, SetIn> = {};
  for (const x of records || []) {
    if (!KAL_MARKETS.test(String(x.market || '')) || /road/i.test(String(x.market || ''))) continue;
    const parts = String(x.arrival_date || '').split(/[/-]/);
    if (parts.length !== 3) continue;
    const [dd, mm, yy] = parts[0].length === 4 ? [parts[2], parts[1], parts[0]] : parts;
    const date = `${yy.padStart(4, '20')}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    by[date] = by[date] || { yard: 'કાલાવડ', date, unit: '20 કિલો', source: 'Agmarknet via data.gov.in (₹/quintal ÷ 5)|https://www.data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi', rows: [] };
    const name = guName(String(x.commodity || '')) || String(x.commodity || '').replace(/\(.*?\)/g, '').trim();
    const max = Math.round(Number(x.max_price) / 5), min = Math.round(Number(x.min_price) / 5), modal = Number(x.modal_price) > 0 ? Math.round(Number(x.modal_price) / 5) : null;
    if (!name || !(max > 0)) continue;
    const ex = by[date].rows.find((q) => q.commodity === name);
    if (ex) { ex.min = Math.min(ex.min, min); ex.max = Math.max(ex.max, max); ex.modal = null; } else by[date].rows.push({ commodity: name, min, max, arrival: '', modal });
  }
  return Object.values(by).filter((s) => s.rows.length >= 1);
}
async function kalawad(): Promise<SetIn[]> {
  const key = process.env.DATA_GOV_API_KEY || '579b464db66ec23bdd000001cdd3946e44ce4aad7209ff7b23ac571b';
  const base = `https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070?api-key=${key}&format=json&limit=200`;
  // Market name in Agmarknet is "Kalawad APMC". The unfiltered market=Kalawad query is more reliable than state.keyword + market together.
  const urls = [
    `${base}&filters%5Bmarket%5D=Kalawad`,
    `${base}&filters%5Bmarket%5D=${encodeURIComponent('Kalawad APMC')}`,
    `${base}&filters%5Bstate.keyword%5D=Gujarat&filters%5Bmarket%5D=Kalawad`,
  ];
  let last = 'no-call';
  for (const url of urls) {
    const j = await govJson(url);
    if (j.error) { last = j.error; if (j.error.includes('429')) await new Promise((x) => setTimeout(x, 2000)); continue; }
    const sets = parseKalawad(j.records || []);
    if (sets.length) return sets;
    last = `${j.via || 'ok'}, ${(j.records || []).length} records, 0 Kalawad after filter`;
  }
  // data.gov.in is often unreachable from GitHub-hosted runners (geo/network). Use the last official snapshot in the repo, never invented numbers.
  try {
    const snap = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'config/kalawad-agmarknet.json'), 'utf8'));
    const sets = parseKalawad(snap.records || []);
    if (sets.length) {
      log(null, 'info', `Kalavad mandi: using official Agmarknet snapshot (${sets.map((x) => `${x.date} ${x.rows.length} rows`).join(', ')}; live fetch: ${last})`);
      return sets;
    }
  } catch { /* no snapshot */ }
  log(null, 'warn', `Kalavad mandi: no official Kalawad APMC rows (${last})`);
  return [];
}

/** data.gov.in often fails under Node fetch (undici "fetch failed") on GitHub runners; curl is reliable there. Never log the key. */
async function govJson(url: string): Promise<any> {
  try {
    const r = await fetchWithTimeout(url, 20000);
    if (r.ok) return { ...(await r.json()), via: `fetch HTTP ${r.status}` };
    if (r.status !== 429) { /* fall through to curl */ } else return { error: `HTTP 429` };
  } catch (e: any) { /* fall through to curl */ }
  try {
    const { stdout, stderr } = await execFileP('curl', ['-sS', '-m', '25', '-A', 'Mozilla/5.0', '-H', 'Accept: application/json', url], { maxBuffer: 8_000_000 });
    const j = JSON.parse(String(stdout || '{}'));
    return { ...j, via: 'curl' };
  } catch (e: any) { return { error: `fetch+curl failed: ${String(e.message || e).replace(/api-key=[^&\s]+/g, 'api-key=…').slice(0, 100)}` }; }
}

export async function refreshRates(force = false) {
  const last = Number(kvGet('mandi_last_refresh') || 0);
  const hasKal = !!(db().prepare("SELECT 1 FROM mandi_rates WHERE yard='કાલાવડ' AND sample=0 AND source<>'' AND modal_price IS NOT NULL LIMIT 1").get());
  const skipGeneral = !force && Date.now() - last < REFRESH_MS;
  if (skipGeneral && hasKal) return { skipped: true };
  const sets: SetIn[] = [];
  if (!skipGeneral) {
    kvSet('mandi_last_refresh', String(Date.now()));
    const rk = await rajkot();
    if (rk) sets.push(rk);
  }
  // Kalavad first (small, targeted query) so a large all-Gujarat data.gov.in call cannot spend the public key quota first.
  if (!skipGeneral || !hasKal) {
    const kal = await kalawad();
    if (kal.length) { sets.push(...kal); kvSet('kalawad_rates_last_ok', String(Date.now())); }
  }
  if (!skipGeneral) sets.push(...(await dataGov()));
  if (sets.length) {
    store(sets);
    log(null, 'success', `Mandi rates refreshed: ${sets.map((s) => `${s.yard} ${s.date} (${s.rows.length})`).join(', ')}`);
  } else if (!skipGeneral) {
    kvSet('mandi_last_refresh', String(Date.now() - REFRESH_MS + 20 * 60e3)); // retry in ~20 min
    log(null, 'warn', 'Mandi rates: no official data reachable right now — keeping the latest real rates');
  }
  return { sets: sets.map((s) => ({ yard: s.yard, date: s.date, n: s.rows.length })) };
}
