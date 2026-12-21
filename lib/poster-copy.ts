/**
 * Poster copy (text only) for the code-rendered poster template.
 * Gemini Flash Lite (gemini-3.5-flash-lite, text model, responseMimeType application/json) returns structured JSON:
 *   { category, headline, summary, source, image_keywords }
 * No AI model is ever asked to draw text inside an image. `source` is kept for internal / admin metadata only and is
 * NEVER printed on the poster. Falls back to the pipeline's existing Gujarati headline/summary when the LLM is unavailable.
 */
export type PosterCopy = { category: string; headline: string; summary: string; source: string; image_keywords: string; by: 'gemini' | 'existing' };
export type CopyInput = { title: string; headline?: string; summary?: string; body?: string; category?: string; source?: string; place?: string };

const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
const noEmoji = (s: string) => String(s || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();

export const CATEGORY_GU: Record<string, string> = {
  Agriculture: 'કૃષિ', agri: 'કૃષિ', Crime: 'ક્રાઇમ', Weather: 'હવામાન', Education: 'શિક્ષણ', Health: 'આરોગ્ય', Politics: 'રાજકારણ',
  Sports: 'રમતગમત', Business: 'બિઝનેસ', industry: 'ઉદ્યોગ', Gujarat: 'સમાચાર', Local: 'સ્થાનિક', Festival: 'સાંસ્કૃતિક',
};
export const categoryGu = (c?: string) => { const t = noEmoji(c || ''); return /[\u0A80-\u0AFF]/.test(t) ? t : CATEGORY_GU[t] || 'સમાચાર'; };

/** First sentence of a summary, trimmed to a poster-sized line. */
export function shortSummary(s: string, max = 120): string {
  const t = noEmoji(s);
  const first = t.split(/(?<=[।.!?])\s+/)[0] || t;
  const pick = first.length >= 30 ? first : t;
  if (pick.length <= max) return pick;
  const cut = pick.slice(0, max); return cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).trim() + '…';
}

export function existingCopy(it: CopyInput): PosterCopy {
  return { category: categoryGu(it.category), headline: noEmoji(it.headline || it.title), summary: shortSummary(it.summary || it.body || ''),
    source: noEmoji(it.source || ''), image_keywords: '', by: 'existing' };
}

export async function posterCopy(it: CopyInput): Promise<PosterCopy> {
  const base = existingCopy(it);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return base;
  const prompt = `You write the text for a Gujarati local-news Instagram poster of "AT THIS TIME MEDIA Kalavad". Return ONLY JSON with keys:
"category": short Gujarati category label (e.g. કૃષિ, ક્રાઇમ, હવામાન, શિક્ષણ, આરોગ્ય, રાજકારણ, રમતગમત, સ્થાનિક, સાંસ્કૃતિક),
"headline": punchy Gujarati headline, max 85 characters, faithful to the facts, no emojis, no hashtags, no news-source names,
"summary": ONE short Gujarati sentence (max 110 characters) with the key fact, no source names,
"source": the original publisher name (internal metadata only),
"image_keywords": 2-5 ENGLISH keywords for a relevant background photo that ALWAYS include Indian / rural Gujarat context (e.g. "unseasonal rain farm field Gujarat India", "Indian farmer cotton field"). NEVER generic "temperature" or "thermometer". No names of people.
Use Gujarati script for category/headline/summary.

Title: ${noEmoji(it.title)}
Existing headline: ${noEmoji(it.headline || '')}
Summary: ${noEmoji(it.summary || '')}
Article: ${noEmoji(it.body || '').slice(0, 1800)}
Category: ${it.category || ''}
Publisher: ${it.source || ''}`;
  for (const m of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: AbortSignal.timeout(30000),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 800,
            responseSchema: { type: 'OBJECT', properties: { category: { type: 'STRING' }, headline: { type: 'STRING' }, summary: { type: 'STRING' }, source: { type: 'STRING' }, image_keywords: { type: 'STRING' } }, required: ['category', 'headline', 'summary', 'source', 'image_keywords'] } } }) });
      if (!r.ok) continue;
      const j: any = await r.json();
      const o = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
      const head = noEmoji(o.headline), sum = noEmoji(o.summary);
      if (!head || !/[\u0A80-\u0AFF]/.test(head)) continue;
      return { category: categoryGu(o.category || it.category), headline: head.slice(0, 140), summary: shortSummary(sum || base.summary),
        source: noEmoji(o.source || it.source || ''), image_keywords: String(o.image_keywords || '').replace(/[^a-zA-Z ,-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100), by: 'gemini' };
    } catch { /* next model */ }
  }
  return base;
}
