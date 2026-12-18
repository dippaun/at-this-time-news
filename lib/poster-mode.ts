/**
 * POSTER_MODE feature flag (Dec 2026 poster refactor).
 *   'template'      (DEFAULT): free-first photo chain (article lead/og:image -> Unsplash/Pexels/Wikimedia Commons ->
 *                   optional FLUX on fal.ai / Cloudflare Workers AI) + code-rendered poster template. ZERO Gemini image calls.
 *   'legacy_gemini' : the previous behaviour, Gemini image generation (gemini-3.1-flash-image / gemini-3-pro-image)
 *                   first, exactly as before. Flip POSTER_MODE=legacy_gemini to roll back without code changes.
 * Any other / empty value means 'template'.
 */
export type PosterMode = 'template' | 'legacy_gemini';
export function posterMode(env: Record<string, string | undefined> = process.env): PosterMode {
  return String(env.POSTER_MODE || 'template').trim().toLowerCase() === 'legacy_gemini' ? 'legacy_gemini' : 'template';
}
/** True only when the legacy Gemini image models may be called. */
export const legacyGeminiImages = () => posterMode() === 'legacy_gemini';
