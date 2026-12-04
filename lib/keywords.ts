import fs from 'fs';
import path from 'path';
import { remoteConfig } from './remote';

export type Keyword = { key: string; label: string; gu?: string; aliases: string[]; region?: string; exclude?: string[]; weak?: string[]; weakUnless?: string };

export const slugKey = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'kw';

/** Watched keywords: config/keywords.json (Kalavad first) + extras from env WATCH_KEYWORDS_EXTRA="Village A, Village B". */
export function loadKeywords(): Keyword[] {
  let list: Keyword[] = [];
  try {
    const j = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'config', 'keywords.json'), 'utf8'));
    list = (j.keywords || []).map((k: any) => ({ ...k, aliases: [...new Set([k.label, k.gu, ...(k.aliases || [])].filter(Boolean))] }));
  } catch { /* none */ }
  for (const raw of (process.env.WATCH_KEYWORDS_EXTRA || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const key = slugKey(raw);
    if (!list.some((k) => k.key === key)) list.push({ key, label: raw, aliases: [raw] });
  }
  // Extra watch keywords added in the admin panel (Supabase -> data/remote-config.json)
  for (const w of remoteConfig()?.watch || []) {
    const key = slugKey(w.en);
    if (!list.some((k) => k.key === key)) list.push({ key, label: w.en, gu: w.gu || undefined, aliases: [w.en, w.gu].filter(Boolean) as string[] });
  }
  return list;
}

/** Keyword by page key; any unknown key still works as an ad-hoc search term (server mode). */
export const keywordByKey = (key: string): Keyword =>
  loadKeywords().find((k) => k.key === key.toLowerCase()) || { key, label: decodeURIComponent(key).replace(/-/g, ' '), aliases: [decodeURIComponent(key).replace(/-/g, ' ')] };

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Does the text mention the keyword (Latin aliases on word boundaries, Indic aliases as substrings)? */
export function mentions(text: string, k: Keyword): boolean {
  let t = (text || '').toLowerCase();
  // e.g. Rajkot's "Kalavad Road" is a street, not the Kalavad village/taluka: ignore weak mentions unless the text also places it in Jamnagar/taluka/village.
  if (k.weak?.length && !new RegExp(k.weakUnless || '$^', 'i').test(t)) for (const w of k.weak) t = t.split(w.toLowerCase()).join(' ');
  return k.aliases.some((a) => {
    const l = a.toLowerCase();
    return /^[a-z0-9 ]+$/.test(l) ? new RegExp(`(?<![a-z0-9])${esc(l)}(?![a-z0-9])`).test(t) : t.includes(l);
  });
}
export const isNoise = (text: string, k: Keyword) => (k.exclude || []).some((r) => new RegExp(r, 'i').test(text));
