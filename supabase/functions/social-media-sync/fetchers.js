// Public social-media fetchers shared by the social-media-sync Edge Function (Deno) and scripts/social-scan.mjs (GitHub Actions, Node 20).
// Only PUBLIC pages, no login, no cookies, no API keys. Never invents posts: every item has the platform's own id + permalink.
// Instagram: the public profile embed (/<user>/embed/) lists the latest posts (image/video, caption, time); fallback web_profile_info.
// YouTube: public search results (sorted by upload date) and channel pages, parsed from ytInitialData.
// X / Facebook / Instagram hashtag search need a signed-in session or a paid API: reported as 'needs_login', never scraped behind a login.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const IG_UAS = ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', UA];
const decodeJsonString = (s) => JSON.parse('"' + s + '"');

export function normalizeHandle(platform, raw) {
  let h = String(raw || '').trim();
  const m = h.match(/(?:instagram\.com|x\.com|twitter\.com|facebook\.com|youtube\.com|threads\.net)\/(@?[A-Za-z0-9._-]+)/i);
  if (m) h = m[1];
  h = h.replace(/^@/, '').replace(/[/?#].*$/, '');
  return platform === 'youtube' ? h : h.toLowerCase();
}
export const profileUrl = (platform, h) => ({ instagram: 'https://www.instagram.com/' + h, x: 'https://x.com/' + h, facebook: 'https://www.facebook.com/' + h, youtube: 'https://www.youtube.com/@' + h, threads: 'https://www.threads.net/@' + h }[platform] || null);

async function get(url, headers = {}, ms = 25000, tries = 2) {
  for (let k = 1; ; k++) { try { return await get1(url, headers, ms); } catch (e) { if (k >= tries) throw e; await new Promise((ok) => setTimeout(ok, 800 * k)); } }
}
async function get1(url, headers, ms) {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9,gu;q=0.8', ...headers }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  return { status: r.status, text: await r.text() };
}

/** Latest public posts of an Instagram account. -> { status: 'ok'|'blocked'|'not_found'|'error', items, note } */
export async function instagramAccount(handle) {
  const items = [];
  try {
    // Instagram gates the desktop-browser embed for some IPs; the mobile Safari / link-preview variants still carry the public post list.
    let r = { status: 0, text: '' }, m = null;
    for (const ua of IG_UAS) { r = await get('https://www.instagram.com/' + encodeURIComponent(handle) + '/embed/', { 'user-agent': ua }); m = r.text.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/); if (m || r.status === 404) break; }
    if (m) {
      const ctx = JSON.parse(decodeJsonString(m[1])).context || {};
      for (const g of ctx.graphql_media || []) {
        const x = g.shortcode_media || {}; if (!x.shortcode) continue;
        const cap = ((x.edge_media_to_caption || {}).edges || [])[0]?.node?.text || '';
        const typ = x.__typename === 'GraphVideo' || x.is_video ? 'video' : x.__typename === 'GraphSidecar' ? 'carousel' : 'image';
        items.push({ platform: 'instagram', handle, author: ctx.full_name || handle, external_id: x.shortcode, permalink: 'https://www.instagram.com/p/' + x.shortcode + '/',
          caption: cap, media_type: typ, media_url: x.video_url || x.display_url || null, thumb_url: x.display_url || null,
          posted_at: x.taken_at_timestamp ? new Date(x.taken_at_timestamp * 1000).toISOString() : null });
      }
      return { status: 'ok', items, note: 'profile embed: ' + items.length + ' latest posts (followers ' + (ctx.followers_count ?? '?') + ')' };
    }
    if (r.status === 404) return { status: 'not_found', items, note: 'profile not found' };
  } catch (e) { /* try the JSON endpoint */ }
  try {
    const r = await get('https://www.instagram.com/api/v1/users/web_profile_info/?username=' + encodeURIComponent(handle), { 'x-ig-app-id': '936619743392459', accept: 'application/json' });
    if (r.status === 200 && r.text.startsWith('{')) {
      const u = JSON.parse(r.text)?.data?.user; const edges = u?.edge_owner_to_timeline_media?.edges || [];
      for (const e of edges.slice(0, 12)) { const x = e.node; const cap = ((x.edge_media_to_caption || {}).edges || [])[0]?.node?.text || '';
        items.push({ platform: 'instagram', handle, author: u.full_name || handle, external_id: x.shortcode, permalink: 'https://www.instagram.com/p/' + x.shortcode + '/', caption: cap,
          media_type: x.is_video ? 'video' : x.__typename === 'GraphSidecar' ? 'carousel' : 'image', media_url: x.video_url || x.display_url, thumb_url: x.display_url,
          posted_at: x.taken_at_timestamp ? new Date(x.taken_at_timestamp * 1000).toISOString() : null }); }
      return { status: 'ok', items, note: 'web profile api: ' + items.length + ' posts' };
    }
    return { status: 'blocked', items, note: 'Instagram answered HTTP ' + r.status + ' (rate limit / login wall for this server IP)' };
  } catch (e) { return { status: 'error', items, note: String(e.message || e).slice(0, 160) }; }
}

function ytInitial(html) {
  const i = html.indexOf('var ytInitialData = '); if (i < 0) return null;
  const s = html.indexOf('{', i), e = html.indexOf(';<\/script>', s); if (s < 0 || e < 0) return null;
  try { return JSON.parse(html.slice(s, e)); } catch { return null; }
}
function* walk(o) { if (o && typeof o === 'object') { yield o; for (const k in o) yield* walk(o[k]); } }
const txt = (r) => (r?.simpleText || (r?.runs || []).map((x) => x.text).join('') || '').trim();
/** "3 hours ago" / "2 days ago" -> ISO (approximate, as YouTube shows it) */
function ago(s) {
  const m = String(s || '').match(/(\d+)\s*(second|minute|hour|day|week|month|year)/i); if (!m) return null;
  const mul = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 }[m[2].toLowerCase()];
  return new Date(Date.now() - Number(m[1]) * mul * 1000).toISOString();
}
function ytVideos(data, handle) {
  const out = [], seen = new Set();
  for (const o of walk(data)) {
    const v = o.videoRenderer || o.gridVideoRenderer; if (!v || !v.videoId || seen.has(v.videoId)) continue; seen.add(v.videoId);
    const desc = (v.detailedMetadataSnippets || [])[0]?.snippetText ? txt(v.detailedMetadataSnippets[0].snippetText) : txt(v.descriptionSnippet);
    out.push({ platform: 'youtube', handle: handle || txt(v.ownerText) || txt(v.shortBylineText) || '', author: txt(v.ownerText) || txt(v.shortBylineText) || '', external_id: v.videoId,
      permalink: 'https://www.youtube.com/watch?v=' + v.videoId, caption: (txt(v.title) + (desc ? '\n' + desc : '')).slice(0, 2000), media_type: 'video',
      media_url: 'https://www.youtube.com/watch?v=' + v.videoId, thumb_url: 'https://i.ytimg.com/vi/' + v.videoId + '/hqdefault.jpg', posted_at: ago(txt(v.publishedTimeText)) });
  }
  return out;
}
/** Newest YouTube videos for a keyword (search sorted by upload date). */
export async function youtubeSearch(word) {
  try {
    const r = await get('https://www.youtube.com/results?search_query=' + encodeURIComponent(word) + '&sp=CAI%253D');
    const d = ytInitial(r.text); if (!d) return { status: r.status === 200 ? 'error' : 'blocked', items: [], note: 'YouTube HTTP ' + r.status + ' (no data)' };
    const items = ytVideos(d).slice(0, 15); return { status: 'ok', items, note: items.length + ' newest videos' };
  } catch (e) { return { status: 'error', items: [], note: String(e.message || e).slice(0, 160) }; }
}
/** Latest videos of a YouTube channel handle. */
export async function youtubeAccount(handle) {
  try {
    const r = await get('https://www.youtube.com/@' + encodeURIComponent(handle) + '/videos');
    if (r.status === 404) return { status: 'not_found', items: [], note: 'channel not found' };
    const d = ytInitial(r.text); if (!d) return { status: 'error', items: [], note: 'YouTube HTTP ' + r.status + ' (no data)' };
    const items = ytVideos(d, handle).slice(0, 12); return { status: 'ok', items, note: items.length + ' latest videos' };
  } catch (e) { return { status: 'error', items: [], note: String(e.message || e).slice(0, 160) }; }
}
/** Platforms we do not scrape behind a login. */
export const needsLogin = (platform) => ({ status: 'needs_login', items: [], note: platform + ' shows posts only to signed-in users / paid API: connect an official API key to track it' });

/** Keyword matching (case-insensitive, Gujarati as is). */
export function matchWords(text, words) {
  const t = String(text || '').toLowerCase();
  return words.filter((w) => w && t.includes(String(w).toLowerCase()));
}
/** Simple newsworthiness score 0-100 (Gemini refines it in the Edge Function when a key is set). */
const NEWSY = /(અકસ્માત|આગ|પોલીસ|ધરપકડ|હત્યા|ચોરી|વરસાદ|ખેડૂત|સરકાર|કલેક્ટર|ધારાસભ્ય|મંત્રી|નગરપાલિકા|પંચાયત|શાળા|હોસ્પિટલ|ઉદ્ઘાટન|કાર્યક્રમ|મેળો|સન્માન|જાહેર|ભાવ|યાર્ડ|ચૂંટણી|accident|fire|police|arrest|rain|farmer|collector|mla|minister|hospital|school|inaugurat|festival|election|market)/i;
const PROMO = /(sale|offer|discount|admission open|call now|order now|whatsapp now|book now|limited seats|ઓફર|ડિસ્કાઉન્ટ|એડમિશન|સંપર્ક કરો|બુકિંગ)/i;
export function heuristicScore(it, matched) {
  let s = 20 + Math.min(30, matched.length * 15);
  if (NEWSY.test(it.caption)) s += 25;
  if (PROMO.test(it.caption)) s -= 30;
  if ((it.caption || '').length < 25) s -= 10;
  if (it.posted_at && Date.now() - Date.parse(it.posted_at) < 3 * 86400e3) s += 10;
  return Math.max(0, Math.min(100, s));
}
