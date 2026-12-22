// Shared Kalavad news recency window. Every Kalavad fetcher must keep only stories
// published within the last MAX_NEWS_AGE_HOURS hours: published_at >= now - 24h.
// Future-dated and invalid timestamps are rejected. Clock skew of a few minutes is allowed.

export const MAX_NEWS_AGE_HOURS = 24;
export const MAX_NEWS_AGE_MS = MAX_NEWS_AGE_HOURS * 60 * 60 * 1000;
export const FUTURE_SKEW_MS = 5 * 60 * 1000;

/** Parse a published_at value (ms number, ISO string, or Date). Returns null when missing or invalid. */
export function publishedMs(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) && t > 0 ? t : null;
  }
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  const n = Date.parse(String(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** 'ok' | 'invalid' | 'future' | 'stale' */
export function newsAgeStatus(publishedAt, now = Date.now()) {
  const ms = publishedMs(publishedAt);
  if (ms == null) return 'invalid';
  if (ms > now + FUTURE_SKEW_MS) return 'future';
  if (ms < now - MAX_NEWS_AGE_MS) return 'stale';
  return 'ok';
}

export function isFreshNews(publishedAt, now = Date.now()) {
  return newsAgeStatus(publishedAt, now) === 'ok';
}

export function skipReason(publishedAt, now = Date.now()) {
  const status = newsAgeStatus(publishedAt, now);
  if (status === 'ok') return '';
  if (status === 'invalid') return `invalid published_at (MAX_NEWS_AGE_HOURS=${MAX_NEWS_AGE_HOURS})`;
  if (status === 'future') return `future-dated published_at (MAX_NEWS_AGE_HOURS=${MAX_NEWS_AGE_HOURS})`;
  return `older than ${MAX_NEWS_AGE_HOURS}h`;
}
