/** Kicker + hook split for the v3 (crimson) template.
 *  kicker = short yellow context line (about 60px), hook = the huge white payoff (about 110px). Pure functions, no deps.
 *  Used (a) to validate what the Gemini rewrite returns and (b) as the fallback when there is no AI rewrite. */

const FUNC = /^(છે|હતા|હતી|હતો|હતું|અને|માટે|સાથે|થી|ના|ની|નો|નું|માં|પર|એ|કે|તો|પણ|જ|પછી|બાદ|દ્વારા|થયા|થયો|થઈ|કરાયું|કરાઈ|કરાયો|કરાયા)$/;
const clean = (s: string) => String(s || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').replace(/^[\s\-–—:|,.]+|[\s\-–—:|]+$/g, '').trim();
const len = (s: string) => [...s].length;

export const KICKER_MAX = 60;  // characters (Gujarati code points incl. matras); longer kickers wrap to 2 lines
export const HOOK_MAX = 34;

/** Split one headline into { kicker, hook }. kicker may be '' for very short headlines. */
export function splitHeadline(headline: string): { kicker: string; hook: string } {
  const t = clean(headline);
  if (!t) return { kicker: '', hook: '' };
  const words = t.split(' ');
  if (words.length <= 3 || len(t) <= 22) return { kicker: '', hook: t };
  // 1. explicit "context: payoff" structure
  const m = t.match(/^(.{10,}?)\s*[:–—|]\s*(.{8,})$/);
  if (m && len(clean(m[2])) <= 44) return { kicker: clean(m[1]), hook: clean(m[2]) };
  // 2. last 2-4 words become the hook (aim for ~18 chars, never start the hook with a function word, keep numbers with it)
  let best = -1, bestScore = 1e9;
  for (let n = 2; n <= Math.min(4, words.length - 1); n++) {
    const hook = words.slice(-n).join(' ');
    if (FUNC.test(words[words.length - n])) continue;
    const L = len(hook); if (L > HOOK_MAX) continue;
    const score = Math.abs(L - 18) + (/[0-9૦-૯]/.test(words[words.length - n - 1] || '') ? 8 : 0);
    if (score < bestScore) { bestScore = score; best = n; }
  }
  if (best < 0) best = Math.min(3, words.length - 1);
  return { kicker: clean(words.slice(0, -best).join(' ')), hook: clean(words.slice(-best).join(' ')) };
}

/** Accept the AI's kicker/hook only when they look right; else null so the caller falls back to splitHeadline.
 *  With `headline` given, kicker+hook must be the headline's own words in order (a subsequence keeping >= 75% of them):
 *  rejects reworded, reordered, repeated or invented words so the poster never says more than the post. */
export function acceptKickerHook(kicker: unknown, hook: unknown, headline?: string): { kicker: string; hook: string } | null {
  const k = clean(String(kicker || '')), h = clean(String(hook || ''));
  if (!h || len(h) < 4 || len(h) > HOOK_MAX + 8) return null;
  if (len(k) > KICKER_MAX + 25) return null;
  if (/https?:|www\./i.test(k + h)) return null;
  if (headline) {
    const norm = (t: string) => clean(t).split(' ').filter(Boolean);
    const src = norm(headline), got = [...norm(k), ...norm(h)];
    let j = 0; for (const w of got) { while (j < src.length && src[j] !== w) j++; if (j >= src.length) return null; j++; }
    if (got.length < src.length * 0.75) return null;
  }
  return { kicker: k, hook: h };
}
