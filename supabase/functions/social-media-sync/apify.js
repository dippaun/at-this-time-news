// Apify (paid, Starter plan) fetchers for the Social Media tab: Instagram profiles + hashtags, Facebook pages, X accounts.
// Used by social-media-sync when an Apify token is configured (Supabase Vault 'apify_api_token' or env APIFY_API_TOKEN); every caller falls
// back to the free public fetchers (fetchers.js) when the token is missing, the monthly budget guard trips, or a run fails.
// Cost control (Starter = $19/month of platform usage): one batched actor run per source type per scan, only posts newer than NEWER_THAN,
// a small per-URL / per-tag result cap, a hard per-run charge cap (maxTotalChargeUsd) and a monthly guard read from /v2/users/me/limits.
// The token is sent only in the Authorization header and is never logged or returned.
export const ACTORS = {
  igPosts: 'apify~instagram-scraper',            // profile URLs -> latest posts
  igTags: 'apify~instagram-hashtag-scraper',      // hashtags -> latest posts
  fbPosts: 'apify~facebook-posts-scraper',        // page URLs -> latest posts
  xPosts: 'apidojo~tweet-scraper',                // @handles -> latest tweets
};
let windowHours = 48;
/** Set the look-back window from the last Apify scan (hours). */
export function setWindow(hours) { windowHours = Math.max(3, Math.min(LIMITS.maxWindowHours, Math.ceil(Number(hours) || LIMITS.maxWindowHours))); return windowHours; }
const newerThan = () => windowHours + ' hours';
export const LIMITS = {
  perProfile: 6,          // newest posts per tracked account
  perTag: 5,              // newest posts per tracked keyword (Instagram hashtag)
  maxWindowHours: 48,     // look-back window: since the last Apify scan (+1 h overlap), at least 3 h, at most 48 h, so each post is paid for ~once
  runChargeUsd: 0.12,     // hard cap per actor run
  tagsBelow: 0.8,         // hashtag runs only while the month's usage is under 80% of the plan limit
  allBelow: 0.92,         // above 92% every Apify run is skipped (free public fetchers only)
  timeoutSec: 100,        // synchronous run timeout (the Edge Function has ~150 s)
};

async function api(token, path, body, ms = 115000) {
  const r = await fetch('https://api.apify.com/v2' + path, {
    method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms),
  });
  const t = await r.text();
  if (!r.ok) throw new Error('Apify HTTP ' + r.status + ': ' + t.replace(/\s+/g, ' ').slice(0, 160));
  return JSON.parse(t || 'null');
}

/** Month-to-date usage vs plan limit -> which Apify runs are allowed now. Never throws. */
export async function budget(token) {
  if (!token) return { ok: false, tags: false, note: 'no Apify token' };
  try {
    const d = (await api(token, '/users/me/limits', null, 15000))?.data || {};
    const used = Number(d.current?.monthlyUsageUsd || 0), max = Number(d.limits?.maxMonthlyUsageUsd || 19);
    const share = max > 0 ? used / max : 1;
    return { ok: share < LIMITS.allBelow, tags: share < LIMITS.tagsBelow, used: Math.round(used * 100) / 100, max, note: 'Apify $' + used.toFixed(2) + ' / $' + max + ' this month' };
  } catch (e) { return { ok: false, tags: false, note: 'Apify limits check failed: ' + String(e.message || e).slice(0, 120) }; }
}

async function run(token, actor, input) {
  const q = '?timeout=' + LIMITS.timeoutSec + '&maxTotalChargeUsd=' + LIMITS.runChargeUsd + '&format=json&clean=1';
  const items = await api(token, '/acts/' + actor + '/run-sync-get-dataset-items' + q, input);
  return Array.isArray(items) ? items : [];
}

const iso = (t) => { if (!t) return null; const d = typeof t === 'number' ? new Date(t < 1e12 ? t * 1000 : t) : new Date(t); return isNaN(+d) ? null : d.toISOString(); };
const igType = (t) => /video|reel|clip/i.test(t || '') ? 'video' : /sidecar|carousel/i.test(t || '') ? 'carousel' : 'image';
function igItem(x) {
  const code = x.shortCode || x.code; if (!code || x.error) return null;
  const handle = String(x.ownerUsername || '').toLowerCase();
  return { platform: 'instagram', handle, author: x.ownerFullName || handle, external_id: code, permalink: (x.url && /^https:\/\//.test(x.url) ? x.url : 'https://www.instagram.com/p/' + code + '/'),
    caption: String(x.caption || ''), media_type: igType(x.type || x.productType), media_url: x.videoUrl || x.displayUrl || null, thumb_url: x.displayUrl || (x.images || [])[0] || null, posted_at: iso(x.timestamp) };
}

/** Instagram accounts in ONE run. -> Map(handle -> { status, items, note }) ; throws if the whole run fails (caller falls back). */
export async function instagramProfiles(token, handles) {
  const out = new Map(); if (!handles.length) return out;
  const rows = await run(token, ACTORS.igPosts, { directUrls: handles.map((h) => 'https://www.instagram.com/' + h + '/'), resultsType: 'posts', resultsLimit: LIMITS.perProfile, onlyPostsNewerThan: newerThan(), addParentData: false });
  for (const h of handles) out.set(h, { status: 'ok', items: [], note: '' });
  for (const x of rows) {
    const h = String(x.ownerUsername || (String(x.inputUrl || '').match(/instagram\.com\/([^/?#]+)/i) || [])[1] || '').toLowerCase();
    const slot = out.get(h); if (!slot) continue;
    if (x.error && x.error !== 'no_items') { slot.status = 'error'; slot.note = 'Apify: ' + String(x.errorDescription || x.error).slice(0, 120); continue; }
    const it = igItem(x); if (it) slot.items.push(it);
  }
  for (const [, s] of out) if (s.status === 'ok') s.note = 'Apify Instagram: ' + s.items.length + ' posts in the last ' + newerThan();
  return out;
}

/** Instagram hashtag search for the tracked keywords in ONE run. -> Map(word -> { status, items, note }) */
export const tagOf = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
export async function instagramHashtags(token, words) {
  const out = new Map(); const tags = [...new Set(words.map(tagOf).filter((t) => t.length >= 3))];
  if (!tags.length) return out;
  const rows = await run(token, ACTORS.igTags, { hashtags: tags, resultsType: 'posts', resultsLimit: LIMITS.perTag, onlyPostsNewerThan: newerThan() });
  for (const t of tags) out.set(t, { status: 'ok', items: [], note: '' });
  for (const x of rows) {
    const src = decodeURIComponent(String(x.inputUrl || x.url || '')); const t = tagOf((src.match(/\/tags\/([^/?#]+)/) || [])[1] || '');
    const it = igItem(x); if (!it) continue;
    const slot = out.get(t) || [...out.entries()].find(([k]) => (it.caption || '').toLowerCase().includes(k))?.[1]; if (slot) slot.items.push(it);
  }
  for (const [, s] of out) s.note = 'Apify Instagram #tag: ' + s.items.length + ' posts in the last ' + newerThan();
  return out;
}

/** Facebook pages in ONE run. */
export async function facebookPages(token, handles) {
  const out = new Map(); if (!handles.length) return out;
  const rows = await run(token, ACTORS.fbPosts, { startUrls: handles.map((h) => ({ url: 'https://www.facebook.com/' + h })), resultsLimit: LIMITS.perProfile, onlyPostsNewerThan: newerThan() });
  for (const h of handles) out.set(h, { status: 'ok', items: [], note: '' });
  for (const x of rows) {
    const src = String(x.facebookUrl || x.inputUrl || x.pageUrl || '').toLowerCase();
    const h = handles.find((k) => src.includes('facebook.com/' + k)) || (handles.length === 1 ? handles[0] : null); if (!h) continue;
    const id = String(x.postId || x.id || ''); const url = x.url || x.topLevelUrl; if (!id || !/^https:\/\//.test(url || '')) continue;
    const m = (x.media || [])[0] || {};
    const thumb = m.thumbnail || m.photo_image?.uri || m.image?.uri || null;
    out.get(h).items.push({ platform: 'facebook', handle: h, author: x.pageName || x.user?.name || h, external_id: id, permalink: url, caption: String(x.text || ''),
      media_type: m.__typename === 'Video' || x.isVideo ? 'video' : thumb ? 'image' : 'text', media_url: thumb, thumb_url: thumb, posted_at: iso(x.time || x.timestamp) });
  }
  for (const [, s] of out) s.note = 'Apify Facebook: ' + s.items.length + ' posts in the last ' + newerThan();
  return out;
}

/** X (Twitter) accounts in ONE run. */
export async function xAccounts(token, handles) {
  const out = new Map(); if (!handles.length) return out;
  const since = new Date(Date.now() - windowHours * 3600e3).toISOString().slice(0, 10);
  const rows = await run(token, ACTORS.xPosts, { searchTerms: handles.map((h) => 'from:' + h + ' since:' + since), maxItems: LIMITS.perProfile * handles.length, sort: 'Latest' });
  for (const h of handles) out.set(h, { status: 'ok', items: [], note: '' });
  for (const x of rows) {
    const h = String(x.author?.userName || '').toLowerCase(); const slot = out.get(h); if (!slot || !x.id || !/^https:\/\//.test(x.url || '')) continue;
    const med = (x.extendedEntities?.media || x.media || [])[0] || {}; const thumb = med.media_url_https || (typeof med === 'string' ? med : null) || null;
    slot.items.push({ platform: 'x', handle: h, author: x.author?.name || h, external_id: String(x.id), permalink: x.url, caption: String(x.fullText || x.text || ''),
      media_type: med.type === 'video' ? 'video' : thumb ? 'image' : 'text', media_url: thumb, thumb_url: thumb, posted_at: iso(x.createdAt) });
  }
  for (const [, s] of out) s.note = 'Apify X: ' + s.items.length + ' posts in the last ' + newerThan();
  return out;
}
