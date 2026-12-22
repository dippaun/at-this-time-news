// Deno copy of lib/news-age.mjs. Keep the 24-hour window and skip rules identical.
export const MAX_NEWS_AGE_HOURS = 24;
export const MAX_NEWS_AGE_MS = MAX_NEWS_AGE_HOURS * 60 * 60 * 1000;
export const FUTURE_SKEW_MS = 5 * 60 * 1000;

export function publishedMs(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) && t > 0 ? t : null;
  }
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  const n = Date.parse(String(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function newsAgeStatus(publishedAt: unknown, now = Date.now()): 'ok' | 'invalid' | 'future' | 'stale' {
  const ms = publishedMs(publishedAt);
  if (ms == null) return 'invalid';
  if (ms > now + FUTURE_SKEW_MS) return 'future';
  if (ms < now - MAX_NEWS_AGE_MS) return 'stale';
  return 'ok';
}

export function isFreshNews(publishedAt: unknown, now = Date.now()): boolean {
  return newsAgeStatus(publishedAt, now) === 'ok';
}

export function skipReason(publishedAt: unknown, now = Date.now()): string {
  const status = newsAgeStatus(publishedAt, now);
  if (status === 'ok') return '';
  if (status === 'invalid') return `invalid published_at (MAX_NEWS_AGE_HOURS=${MAX_NEWS_AGE_HOURS})`;
  if (status === 'future') return `future-dated published_at (MAX_NEWS_AGE_HOURS=${MAX_NEWS_AGE_HOURS})`;
  return `older than ${MAX_NEWS_AGE_HOURS}h`;
}
