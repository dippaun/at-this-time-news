/** Shared Kalavad news recency window. See lib/news-age.mjs. */
// @ts-ignore plain ESM module shared with Node scripts and Edge Function copies
export {
  MAX_NEWS_AGE_HOURS,
  MAX_NEWS_AGE_MS,
  FUTURE_SKEW_MS,
  publishedMs,
  newsAgeStatus,
  isFreshNews,
  skipReason,
} from './news-age.mjs';
