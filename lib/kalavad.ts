/**
 * Kalavad edition: strict relevance ("is Kalavad the PRIMARY subject?"), village list, and portal sections.
 * Pure heuristic + optional Gemini yes/no check (cached on the item). No secrets are logged.
 */
import fs from 'fs';
import path from 'path';
import { kvGet } from './db';
import { throttleGemini, GEMINI_DEFAULT, resetBackoffsOnKeyChange } from './summarize';
import { loadKeywords, mentions, type Keyword } from './keywords';
import { remoteConfig } from './remote';

export type Village = { en: string; gu: string };
type KwFull = Keyword & { villages?: Village[]; sections?: Record<string, string[]>; queries?: string[] };
const kw = (): KwFull => (loadKeywords().find((k) => k.key === 'kalavad') || { key: 'kalavad', label: 'Kalavad', aliases: ['Kalavad', 'કાલાવડ'] }) as KwFull;
let rawCfg: any = null;
const cfg = (): any => (rawCfg ||= (() => { try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'config', 'keywords.json'), 'utf8')).keywords.find((k: any) => k.key === 'kalavad') || {}; } catch { return {}; } })());
let rcCache: { at: number; v: ReturnType<typeof remoteConfig> } | null = null;
const rc = () => (rcCache && Date.now() - rcCache.at < 30000 ? rcCache.v : (rcCache = { at: Date.now(), v: remoteConfig() }).v);
/** Taluka villages: the admin panel's list (config + admin-added, minus disabled) once synced, else config/keywords.json. */
export const villages = (): Village[] => { const r = rc(); return r?.villages?.length ? r.villages.map((v) => ({ en: v.en, gu: v.gu })) : cfg().villages || []; };
/** Extra search queries: config + one per village an admin added in the panel. */
export const kalavadQueries = (): string[] => [...(cfg().queries || []), ...(rc()?.villages || []).filter((v) => v.origin === 'admin').map((v) => `${v.gu || v.en} કાલાવડ`)];

const ALIASES = ['કાલાવડ', 'કાલાવાડ', 'kalavad', 'kalawad', 'कालावड'];
/** Other places whose news a "Kalavad" headline may merely be listing (district-wide roundups). Jamnagar itself is neutral (it is the district). */
const OTHERS = ['જામજોધપુર', 'લાલપુર', 'ધ્રોલ', 'જોડિયા', 'ખંભાળિયા', 'દ્વારકા', 'ભાણવડ', 'કલ્યાણપુર', 'વેરાડ', 'રાજકોટ', 'ગોંડલ', 'જેતપુર', 'મોરબી', 'પોરબંદર', 'અમરેલી', 'જુનાગઢ', 'ઉપલેટા', 'લોધિકા', 'પડધરી', 'બોટાદ', 'સુરેન્દ્રનગર', 'કચ્છ', 'અમદાવાદ', 'સુરત', 'વડોદરા', 'ગાંધીનગર', 'ધોરાજી',
  'jamjodhpur', 'lalpur', 'dhrol', 'jodiya', 'khambhalia', 'dwarka', 'bhanvad', 'kalyanpur', 'verad', 'rajkot', 'gondal', 'jetpur', 'morbi', 'porbandar', 'amreli', 'junagadh', 'upleta', 'lodhika', 'paddhari', 'botad', 'surendranagar', 'kutch', 'ahmedabad', 'surat', 'vadodara', 'gandhinagar', 'dhoraji'];
const ROAD = /(જામનગર|રાજકોટ|ધોરાજી|જેતપુર|ગોંડલ|પોરબંદર|porbandar|jamnagar|rajkot|dhoraji)\s*[-–—]\s*(કાલાવડ|kalavad|kalawad)\s*(રોડ|હા[ઇઈ]વે|highway|road|બાયપાસ|nh[- ]?\d*)|(કાલાવડ|kalavad|kalawad)\s*[-–—]\s*(જામનગર|રાજકોટ|ધોરાજી|જેતપુર|ગોંડલ|જામજોધપુર|porbandar|પોરબંદર|jamnagar|rajkot|dhoraji)\s*(રોડ|હા[ઇઈ]વે|highway|road|nh[- ]?\d*)/i;

/** "Kalavad Road" / "Kalavad Naka" / "Kalavad Chokdi" inside Rajkot / Jamnagar city = a street name, not Kalavad news (e.g. "Rajkot's Mota Mava, Kalavad Main Road"). */
const STREET = /(કાલાવડ|કાલાવાડ|કલાવડ|kalavad|kalawad)\s*(મે[ઈઇ]ન\s*|main\s*)?(રોડ|road|નાકા|naka|ચોકડી|chokdi|સર્કલ|circle)(?![a-zA-Z\u0A80-\u0AFF])/i;

const norm = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ');
const stripVillages = (t: string) => { let x = t; for (const v of [...villages()].sort((a, b) => b.gu.length - a.gu.length)) x = x.split(v.gu.toLowerCase()).join(' ').split(v.en.toLowerCase()).join(' '); return x; };

/** Taluka villages mentioned in the text (needs a Kalavad/Jamnagar co-mention: names like Nagpur or Navagam exist elsewhere too). */
export function villagesIn(text: string): Village[] {
  const t = norm(text);
  const ctx = /કાલાવડ|kalavad|kalawad|જામનગર|jamnagar/.test(t);
  if (!ctx) return [];
  return villages().filter((v) => (/^[a-z ]+$/.test(v.en.toLowerCase()) && new RegExp(`(?<![a-z])${v.en.toLowerCase()}(?![a-z])`).test(t)) || t.includes(v.gu.toLowerCase()));
}

export type Heur = { score: number; roundup: boolean; road: boolean; inTitle: boolean; villages: Village[]; others: string[]; place: string };
/** 0-100 relevance of a story to Kalavad: keyword in the headline / lead, taluka villages, minus roundup / road-name penalties. */
export function kalavadHeuristic(title: string, lead = ''): Heur {
  const k = kw();
  const T = norm(title), L = norm(lead).slice(0, 400);
  const road = ROAD.test(T) || STREET.test(T);
  let tt = T; let ll = L;
  if (k.weak?.length && !new RegExp(k.weakUnless || '$^', 'i').test(T + ' ' + L)) for (const w of k.weak) { tt = tt.split(w.toLowerCase()).join(' '); ll = ll.split(w.toLowerCase()).join(' '); }
  const has = (s: string) => ALIASES.some((a) => (/^[a-z]+$/.test(a) ? new RegExp(`(?<![a-z])${a}(?![a-z])`).test(s) : s.includes(a)));
  const inTitle = has(tt), inLead = has(ll);
  const vt = villagesIn(tt + ' ' + (inLead ? ll : ''));
  const vTitle = villagesIn(tt);
  const idx = Math.min(...ALIASES.map((a) => tt.indexOf(a)).filter((i) => i >= 0), 999);
  const stripped = stripVillages(tt);
  const others = [...new Set(OTHERS.filter((o) => (/^[a-z]+$/.test(o) ? new RegExp(`(?<![a-z])${o}(?![a-z])`).test(stripped) : stripped.includes(o))))];
  const roundup = (inTitle || vTitle.length > 0) && others.length >= 2;
  let score = 0;
  if (inTitle) score += 50 + (idx < 30 ? 10 : 0);
  if (vTitle.length) score += inTitle ? 10 : 50;
  if (inLead) score += inTitle ? 10 : 30;
  if (vt.length && !vTitle.length && inLead) score += 10;
  if (/કાલાવડ\s*(માર્કેટિંગ યાર્ડ|યાર્ડ|નગરપાલિકા|પોલીસ|તાલુકા|મામલતદાર|કોર્ટ)|kalavad\s*(apmc|market|police|taluka|nagarpalika)/i.test(tt)) score += 10;
  if (roundup) score -= 45;
  if (road) score -= 30;
  const place = !inTitle && !vTitle.length && others[0] ? others[0] : (/જામનગર|jamnagar/.test(tt) && !inTitle ? 'જામનગર' : '');
  return { score: Math.max(0, Math.min(100, score)), roundup, road, inTitle, villages: vt, others, place };
}

/** Portal section for a primary Kalavad story. Villages first (Gaam), then topic. */
export const SECTIONS = [
  { key: 'gaam', gu: 'ગામડાં', en: 'Villages' },
  { key: 'civic', gu: 'નગરપાલિકા અને તંત્ર', en: 'Civic' },
  { key: 'krushi', gu: 'કૃષિ અને યાર્ડ', en: 'Krushi & Yard' },
  { key: 'crime', gu: 'ક્રાઇમ અને પોલીસ', en: 'Crime & Police' },
  { key: 'events', gu: 'ઉત્સવ અને ધર્મ', en: 'Events & Religion' },
] as const;
export function sectionOf(text: string): { section: string; villages: Village[] } {
  const t = norm(text), s = cfg().sections || {};
  const vs = villagesIn(t);
  const hit = (key: string) => (s[key] || []).some((w: string) => t.includes(w.toLowerCase()));
  const topical = hit('crime') ? 'crime' : hit('events') ? 'events' : hit('krushi') ? 'krushi' : hit('civic') ? 'civic' : '';
  const nonTownVillage = vs.filter((v) => !/kalavad/.test(v.en.toLowerCase()));
  return { section: nonTownVillage.length ? 'gaam' : topical || 'general', villages: nonTownVillage };
}

// ---------------- Gemini yes/no (cached by the caller on the item) ----------------
export type Verdict = { primary: boolean; place: string; reason: string; by: 'gemini' | 'heuristic' };
export async function geminiVerdict(title: string, lead: string): Promise<Verdict | null> {
  const key = process.env.GEMINI_API_KEY;
  resetBackoffsOnKeyChange();
  if (!key || Date.now() < Number(kvGet('gemini_down_until') || 0)) return null;
  const prompt = `You decide whether a news item belongs on the portal of KALAVAD (Kalavad town and the villages of Kalavad taluka, Jamnagar district, Gujarat, India: e.g. Nikava, Kharedi, Nagpur, Mota Vadala, Nana Vadala, Khandhera, Haripar, Beraja, Jashapar, Bamangam; plus the Kalavad marketing yard / APMC, Kalavad nagarpalika, Kalavad police, Kalavad court and mamlatdar office).
primary = true ONLY IF the main subject of the story (its headline or opening paragraph) is an event, person, place or institution of Kalavad town or a Kalavad-taluka village.
primary = false for: district-wide or multi-town roundups that only list Kalavad among other places; stories mainly about Jamnagar city or another town/taluka; roads or highways merely named after Kalavad (Rajkot's "Kalavad Road", "Jamnagar-Kalavad road" junction news); generic pages (vehicle prices, IFSC, pincode, directories); stories where Kalavad is only a side mention.
Headline: ${title}
Opening text: ${lead.slice(0, 700) || '(not available)'}
Answer as JSON: {"primary": boolean, "place": "Gujarati name (one or two words) of the place the story is mainly about", "reason": "max 20 words, English"}`;
  for (const model of [GEMINI_DEFAULT, 'gemini-flash-lite-latest']) {
    try {
      await throttleGemini();
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 300,
          responseSchema: { type: 'OBJECT', required: ['primary', 'place', 'reason'], properties: { primary: { type: 'BOOLEAN' }, place: { type: 'STRING' }, reason: { type: 'STRING' } } } } }),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) continue;
      const j: any = await r.json();
      const o = JSON.parse(String(j.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '{}').match(/\{[\s\S]*\}/)?.[0] || '{}');
      if (typeof o.primary === 'boolean') return { primary: o.primary, place: String(o.place || '').slice(0, 40), reason: String(o.reason || '').slice(0, 160), by: 'gemini' };
    } catch { /* next model */ }
  }
  return null;
}

/** Final decision: Gemini yes/no when available (never overrides a title that is a pure roundup), else the heuristic. */
const guOnly = (p: string) => (/^[\u0A80-\u0AFF\s]{2,30}$/.test(p || '') ? p.trim() : ''); // Gemini sometimes returns other scripts
export async function judge(title: string, lead: string): Promise<{ primary: boolean; score: number; place: string; reason: string; by: string }> {
  const h = kalavadHeuristic(title, lead);
  const base = { score: h.score, place: guOnly(h.place) };
  if (h.score < 20) return { ...base, primary: false, reason: 'Kalavad not in headline/lead', by: 'heuristic' };
  // A highway / road named after Kalavad (Jamnagar-Kalavad road, Kalavad-Rajkot highway) is not Kalavad news unless a taluka village is named.
  if (h.road && !h.villages.some((v) => !/kalavad/i.test(v.en))) return { ...base, primary: false, reason: 'Kalavad only appears in a road/highway name', by: 'heuristic' };
  const g = await geminiVerdict(title, lead);
  if (g) return { ...base, primary: g.primary && !h.roundup, place: g.primary ? '' : guOnly(g.place) || base.place, reason: g.primary && h.roundup ? `roundup of several places; ${g.reason}` : g.reason, by: 'gemini' };
  const why = h.roundup ? `roundup listing ${h.others.slice(0, 3).join(', ')}` : h.road ? 'Kalavad only in a road name' : h.inTitle ? 'Kalavad in headline' : h.villages.length ? `village ${h.villages[0].gu}` : 'weak mention';
  return { ...base, primary: h.score >= 50 && !h.roundup, reason: why, by: 'heuristic' };
}
