#!/usr/bin/env node
// Recency helper: 24h window, future-dated and invalid timestamps rejected.
import { MAX_NEWS_AGE_HOURS, MAX_NEWS_AGE_MS, isFreshNews, newsAgeStatus, skipReason } from '../lib/news-age.mjs';

let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };

const now = Date.parse('2026-12-22T12:00:00.000Z');
check(MAX_NEWS_AGE_HOURS === 24, 'MAX_NEWS_AGE_HOURS is 24');
check(MAX_NEWS_AGE_MS === 24 * 60 * 60 * 1000, 'MAX_NEWS_AGE_MS is 24 hours in ms');
check(isFreshNews(now - 60 * 60 * 1000, now), '1h-old story is fresh');
check(isFreshNews(now - MAX_NEWS_AGE_MS, now), 'exactly 24h-old story is kept (published_at >= now - 24h)');
check(!isFreshNews(now - MAX_NEWS_AGE_MS - 1, now), 'story 1ms older than 24h is dropped');
check(newsAgeStatus(now + 10 * 60 * 1000, now) === 'future', 'timestamp 10 minutes in the future is rejected');
check(isFreshNews(now + 60 * 1000, now), '1 minute of clock skew is allowed');
check(newsAgeStatus(null, now) === 'invalid', 'missing timestamp is invalid');
check(newsAgeStatus('not-a-date', now) === 'invalid', 'unparseable timestamp is invalid');
check(newsAgeStatus(0, now) === 'invalid', 'zero timestamp is invalid');
check(skipReason(now - 48 * 3600e3, now).includes('older than 24h'), 'stale skip reason names the 24h window');

if (fail) { console.error(fail + ' check(s) failed'); process.exit(1); }
console.log('all news-age checks passed');
