/**
 * Brand constants. The pipeline, Instagram posts, reels, mandi/ad cards and the /kalavad/ portal are all the
 * "AT THIS TIME KALAVAD" edition. The main portal (/) keeps its original Jasdan brand through JASDAN_PORTAL.
 */
export const KALAVAD_BRAND = {
  brandName: 'AT THIS TIME',
  brandTag: 'KALAVAD',
  handle: '@at_this_time_kalavad',
  tagline: 'કાલાવડ · જામનગર · ગુજરાત',
  location: 'કાલાવડ',
  cityTag: '#Kalavad',
  appLine: 'વિગતવાર સમાચાર મેળવવા માટે AT THIS TIME KALAVAD એપ ડાઉનલોડ કરો',
  newspaperName: 'એટ ધીસ ટાઈમ કાલાવડ',
  newspaperTagline: 'AT THIS TIME KALAVAD (DAILY)',
} as const;

export const KALAVAD_HANDLE = KALAVAD_BRAND.handle;

/** Brand fields the main (Jasdan) portal at / keeps showing. */
export const JASDAN_PORTAL = {
  brandTag: 'MEDIA',
  handle: '@at_this_time_jasdan',
  location: 'જસદણ',
  appLine: 'વિગતવાર સમાચાર મેળવવા માટે AT THIS TIME NEWS એપ ડાઉનલોડ કરો',
} as const;
