/**
 * Authentic Indian / rural Gujarat (Saurashtra) photo rules for every stock search and AI image prompt.
 * A Kalavad village story must never pick a US thermometer, Western street, or Fahrenheit stock photo.
 */

export const INDIA_STOCK_ANCHOR = 'rural Gujarat village India';

/** Shared AI / Flux style: photorealistic rural Gujarat, no Western cues, no baked-in text. */
export const INDIA_AI_STYLE =
  'Photorealistic documentary news photograph, Canon EOS R5 35mm, natural Indian daylight, authentic rural Gujarat / Saurashtra village in India: Indian village streets, Indian farmers and villagers, Gujarat farmland, Indian tractors and two-wheelers, Indian government offices schools hospitals or temples, Saurashtra dryland cotton or groundnut fields, Indian monsoon summer or winter sunlight. Ordinary Indian villagers only from behind or far away, faces not visible. Absolutely no text, letters, numbers, signage, number plates, logos, watermarks, thermometers, or temperature displays. Forbidden: Western US or European architecture, American suburbs, Western police cars or ambulances, US road signs, English billboards, Fahrenheit, snow scenes. Not illustration, not 3D render, not CGI, not stock-photo glossy.';

export const INDIA_AI_STYLE_SHORT =
  'Photorealistic documentary photo, authentic rural Gujarat Saurashtra India village, Indian farmers, Indian vehicles, natural Indian sunlight. People from behind or far away. No text, no signs, no logos, no thermometers, no Fahrenheit, no Western architecture, no US police cars, no English billboards.';

/** Obvious Western / US / Fahrenheit / foreign-signage stock metadata. */
export const WESTERN_STOCK =
  /\b(usa|u\.s\.a\.?|united states|america|american|fahrenheit|new york|nyc|california|texas|chicago|florida|london|paris|europe|european|canada|canadian|australia|midwest|suburban|nypd|usps|yellow cab|school bus|fire hydrant|stars and stripes|capitol hill|washington dc)\b|°\s*f\b|\b\d+\s*°\s*f\b|\bthermometers?\b|\b(snow|snowy|blizzard|skiing)\b/i;

const INDIA_META =
  /\b(india|indian|gujarat|gujarati|saurashtra|rajkot|jamnagar|kalavad|bharat|desi|sari|saree|kurta|dhoti|auto[- ]?rickshaw|tuk[- ]?tuk|monsoon)\b/i;

const GENERIC_UNSAFE_QUERY = /^(temperature|temperatures|thermometer|thermometers|weather|heat|cold|hot)$/i;

/** True when stock alt/title/tags/location look Western, US, Fahrenheit, or otherwise foreign to rural Gujarat. */
export function westernStockReject(meta: string, country = ''): boolean {
  const blob = `${meta || ''} ${country || ''}`.replace(/\s+/g, ' ').trim();
  if (!blob) return false;
  if (WESTERN_STOCK.test(blob)) return true;
  if (/\b(united states|usa|u\.s\.a\.?|canada|united kingdom|england|australia|germany|france)\b/i.test(country)) return true;
  return false;
}

export function indiaStockPreferred(meta: string): boolean {
  return INDIA_META.test(String(meta || ''));
}

/** Rewrite generic temperature/thermometer queries that pull US Fahrenheit stock photos. */
export function rewriteUnsafeStockQuery(q: string): string {
  return String(q || '')
    .replace(/\bthermometers?\b/gi, 'summer heat sun')
    .replace(/\btemperatures?\b/gi, 'summer heat')
    .replace(/\bfahrenheit\b/gi, ' ')
    .replace(/\bcelsius\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every stock query carries Indian / rural Gujarat context. */
export function indiaAnchorQuery(q: string): string {
  const rewritten = rewriteUnsafeStockQuery(q);
  if (!rewritten || GENERIC_UNSAFE_QUERY.test(rewritten)) return `Indian weather heat sun ${INDIA_STOCK_ANCHOR}`;
  if (/\b(india|indian|gujarat|saurashtra)\b/i.test(rewritten)) return rewritten;
  return `${rewritten} ${INDIA_STOCK_ANCHOR}`;
}

export function indiaAnchorQueries(queries: string[]): string[] {
  return [...new Set(queries.map((q) => indiaAnchorQuery(q)).filter((q) => q.length > 2))];
}

/** Wrap any AI / Flux prompt so the model paints rural Gujarat, never a US scene. */
export function indiaAiPrompt(prompt: string, short = false): string {
  const body = String(prompt || 'rural Gujarat village street with Indian farmers').replace(/\s+/g, ' ').trim();
  const anchored = /\b(gujarat|saurashtra|india|indian)\b/i.test(body) ? body : `${body}, authentic rural Gujarat Saurashtra India`;
  return `${anchored}. ${short ? INDIA_AI_STYLE_SHORT : INDIA_AI_STYLE}`;
}

/** Rank stock hits: India-tagged first, then other non-Western hits from an India-anchored search. */
export function rankStockMeta<T>(items: T[], metaOf: (item: T) => { text: string; country?: string }): T[] {
  const ok = items.filter((item) => {
    const m = metaOf(item);
    return !westernStockReject(m.text, m.country || '');
  });
  const indian = ok.filter((item) => indiaStockPreferred(metaOf(item).text));
  const rest = ok.filter((item) => !indiaStockPreferred(metaOf(item).text));
  return [...indian, ...rest];
}
