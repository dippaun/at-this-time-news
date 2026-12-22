/**
 * Free public sources scanned for a keyword (no API keys). Pure fetchers, no DB access.
 * Working: Google News RSS (gu/en/hi), Bing News RSS, GDELT (global), YouTube search, Bluesky search, Mastodon hashtag, Reddit (when not blocked).
 * Not available for free: X/Twitter (API is paid, public Nitter mirrors are offline) — skipped.
 */
import { XMLParser } from 'fast-xml-parser';
import fs from 'fs';
import path from 'path';
import { mentions, isNoise, type Keyword } from './keywords';
import { kalavadQueries } from './kalavad';
import { kvGet, kvSet } from './db';
import { MAX_NEWS_AGE_HOURS, isFreshNews } from './news-age';
import { sanitizeHeadline, sanitizePosterText } from './gujarati-text';

export type Mention = { via: string; title: string; link: string; description: string; publisher: string; image: string; published: number };
export type SourceReport = { source: string; ok: boolean; found: number; error?: string };

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', processEntities: true, htmlEntities: true });
const txt = (v: any): string => (v == null ? '' : typeof v === 'object' ? String(Array.isArray(v) ? txt(v[0]) : v['#text'] ?? '') : String(v));
const strip = (s: string) => sanitizePosterText((s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim());

async function get(url: string, ms = 20000, headers: Record<string, string> = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { signal: ac.signal, redirect: 'follow', headers: { 'user-agent': UA, accept: '*/*', ...headers } }); } finally { clearTimeout(t); }
}
const items = (x: string): any[] => { const j = xml.parse(x); const i = j?.rss?.channel?.item || []; return Array.isArray(i) ? i : [i]; };

/** Full sweep once an hour (or WATCH_ALL=1); the 5-minute passes only rotate through a few queries so Google News never rate-limits the runner. */
export const fullPass = () => process.env.WATCH_ALL === '1' || new Date().getUTCMinutes() < 5;
const gnDown = () => Date.now() < Number(kvGet('gn_down_until') || 0);
async function rss(url: string, via: string, defaultPublisher = ''): Promise<Mention[]> {
  const isGn = url.includes('news.google.com');
  if (isGn && gnDown()) throw new Error('Google News cooling down');
  const r = await get(url);
  if (isGn && (r.status === 503 || r.status === 429)) kvSet('gn_down_until', String(Date.now() + 20 * 60e3)); // circuit breaker
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = await r.text();
  if (!body.includes('<rss')) throw new Error('not RSS');
  return items(body).map((it) => {
    let title = strip(txt(it.title)); const publisher = txt(it.source) || txt(it['News:Source']) || defaultPublisher;
    if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -(publisher.length + 3)).trim();
    let link = txt(it.link).trim();
    const bing = link.match(/[?&]url=([^&]+)/); if (via === 'bing' && bing) link = decodeURIComponent(bing[1]);
    const gn = link.includes('news.google.com');
    return { via, title: sanitizeHeadline(title) || title, link, description: gn ? '' : strip(txt(it.description)).slice(0, 1200), publisher, image: '', published: Date.parse(txt(it.pubDate)) || 0 };
  });
}

const GN: [string, string, string][] = [['gu-IN', 'IN', 'gu'], ['en-IN', 'IN', 'en'], ['hi-IN', 'IN', 'hi']];
async function googleNews(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  const combos = aliases.flatMap((a) => GN.map((g) => [a, ...g] as [string, string, string, string]));
  for (const [a, hl, gl, l] of fullPass() ? combos : rotate(combos, 3)) {
    try { out.push(...(await rss(`https://news.google.com/rss/search?q=${encodeURIComponent(`${a} when:1d`)}&hl=${hl}&gl=${gl}&ceid=${gl}:${l}`, 'google-news'))); } catch { /* next */ }
    await sleep(700);
  }
  return out;
}
async function bingNews(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases) { out.push(...(await rss(`https://www.bing.com/news/search?q=${encodeURIComponent(a)}&format=rss&count=30`, 'bing')));  await sleep(500); }
  return out;
}
async function gdelt(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases.slice(0, 3)) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await sleep(attempt ? 8000 : 6000); // GDELT: one request every 5 s
      const r = await get(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`"${a}"`)}&mode=artlist&format=json&maxrecords=25&sort=datedesc&timespan=1d`);
      const body = await r.text();
      if (r.status === 429 || !body.trim().startsWith('{')) { if (attempt === 2) throw new Error(r.status === 429 ? 'HTTP 429 (rate limited)' : 'non-JSON'); continue; }
      for (const x of (JSON.parse(body).articles || [])) {
        const s = String(x.seendate || ''); const ts = Date.parse(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`);
        out.push({ via: 'gdelt', title: strip(x.title || ''), link: x.url, description: '', publisher: x.domain || '', image: x.socialimage || '', published: ts || 0 });
      }
      break;
    }
  }
  return out;
}
function relAge(t?: string): number { // "3 days ago" -> ms; unknown -> 0
  const m = (t || '').match(/(\d+)\s*(second|minute|hour|day|week|month|year)/i); if (!m) return 0;
  const n = Number(m[1]); const u = m[2].toLowerCase();
  return n * ({ second: 1e3, minute: 60e3, hour: 3600e3, day: 86400e3, week: 7 * 86400e3, month: 30 * 86400e3, year: 365 * 86400e3 } as any)[u];
}
async function youtube(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases.slice(0, 3)) {
    const r = await get(`https://www.youtube.com/results?search_query=${encodeURIComponent(a)}&sp=CAI%253D`, 25000, { 'accept-language': 'en-IN,en;q=0.8' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = (await r.text()).match(/var ytInitialData = (\{.*?\});<\/script>/s); if (!m) throw new Error('no ytInitialData');
    const walk = (o: any, acc: any[]) => { if (Array.isArray(o)) o.forEach((v) => walk(v, acc)); else if (o && typeof o === 'object') { if (o.videoRenderer) acc.push(o.videoRenderer); Object.values(o).forEach((v) => walk(v, acc)); } return acc; };
    for (const v of walk(JSON.parse(m[1]), [])) {
      const age = relAge(v.publishedTimeText?.simpleText); if (!age) continue; // live/unknown
      out.push({ via: 'youtube', title: strip(v.title?.runs?.map((x: any) => x.text).join('') || ''), link: `https://www.youtube.com/watch?v=${v.videoId}`,
        description: strip((v.detailedMetadataSnippets?.[0]?.snippetText?.runs || v.descriptionSnippet?.runs || []).map((x: any) => x.text).join('')), publisher: v.ownerText?.runs?.[0]?.text || 'YouTube',
        image: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`, published: Date.now() - age });
    }
    await sleep(800);
  }
  return out;
}
async function bluesky(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases.slice(0, 4)) {
    const r = await get(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(a)}&sort=latest&limit=25`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    for (const p of (await r.json()).posts || []) {
      const text = String(p.record?.text || '').replace(/\s+/g, ' ').trim(); if (text.length < 25) continue;
      const emb = p.embed || {}; const image = emb.images?.[0]?.fullsize || emb.external?.thumb || emb.media?.images?.[0]?.fullsize || '';
      out.push({ via: 'bluesky', title: text.slice(0, 140), link: `https://bsky.app/profile/${p.author?.handle}/post/${String(p.uri).split('/').pop()}`, description: text, publisher: p.author?.displayName || p.author?.handle || 'Bluesky', image, published: Date.parse(p.record?.createdAt) || 0 });
    }
    await sleep(400);
  }
  return out;
}
async function mastodon(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases.filter((x) => /^[A-Za-z]+$/.test(x)).slice(0, 2)) {
    const r = await get(`https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(a.toLowerCase())}?limit=30`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    for (const s of await r.json()) {
      const text = strip(s.content || ''); if (text.length < 25) continue;
      out.push({ via: 'mastodon', title: text.slice(0, 140), link: s.url, description: text, publisher: s.account?.display_name || s.account?.acct || 'Mastodon', image: s.media_attachments?.find((m: any) => m.type === 'image')?.url || '', published: Date.parse(s.created_at) || 0 });
    }
  }
  return out;
}
async function reddit(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases.slice(0, 2)) {
    const r = await get(`https://www.reddit.com/search.json?q=${encodeURIComponent(a)}&sort=new&t=day&limit=25`, 20000, { 'user-agent': 'web:gujarat-news-studio:v1 (keyword watcher)' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    for (const c of (await r.json()).data?.children || []) {
      const d = c.data; out.push({ via: 'reddit', title: strip(d.title), link: `https://www.reddit.com${d.permalink}`, description: strip(d.selftext || '').slice(0, 800), publisher: `r/${d.subreddit}`,
        image: /^https?:.*\.(jpe?g|png|webp)/i.test(d.url || '') ? d.url : '', published: (d.created_utc || 0) * 1000 });
    }
    await sleep(1200);
  }
  return out;
}

// ---------- social routes (free, public, no login) ----------
type Social = { googleNewsSites?: string[]; youtubeChannels?: { id: string; name?: string }[]; instagram?: string[]; facebook?: string[]; rssBridges?: string[] };
export const socialConfig = (): Social => { try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'config', 'kalavad-social.json'), 'utf8')); } catch { return {}; } };
/** Public Facebook / Instagram posts that Google News indexes: site:facebook.com <place>. */
async function googleNewsSites(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  const sites = CUR?.key === 'kalavad' ? socialConfig().googleNewsSites || [] : [];
  const combos = sites.flatMap((site) => [['gu-IN', 'IN', 'gu', aliases.find((x) => !/^[A-Za-z ]+$/.test(x)) || aliases[0]], ['en-IN', 'IN', 'en', aliases.find((x) => /^[A-Za-z ]+$/.test(x)) || aliases[0]]].map((c) => ({ site, c })));
  for (const { site, c: [hl, gl, l, a] } of fullPass() ? combos : rotate(combos, 2)) {
    try {
      const list = await rss(`https://news.google.com/rss/search?q=${encodeURIComponent(`site:${site} ${a} when:1d`)}&hl=${hl}&gl=${gl}&ceid=${gl}:${l}`, 'google-news');
      out.push(...list.map((m) => ({ ...m, via: site.startsWith('facebook') ? 'facebook' : site.startsWith('instagram') ? 'instagram' : 'google-news' })));
    } catch { /* next */ }
    await sleep(700);
  }
  return out;
}
/** YouTube channel RSS (always works, no key): latest uploads of configured channels. */
async function youtubeChannels(): Promise<Mention[]> {
  const out: Mention[] = [];
  if (CUR?.key !== 'kalavad') return out;
  for (const c of socialConfig().youtubeChannels || []) {
    const r = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(c.id)}`);
    if (!r.ok) continue;
    const j = xml.parse(await r.text());
    for (const e of [].concat(j?.feed?.entry || [])) {
      const id = txt((e as any)['yt:videoId']);
      out.push({ via: 'youtube', title: strip(txt((e as any).title)), link: `https://www.youtube.com/watch?v=${id}`, description: strip(txt((e as any)['media:group']?.['media:description'])).slice(0, 800), publisher: txt((e as any).author?.name) || c.name || 'YouTube',
        image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, published: Date.parse(txt((e as any).published)) || 0 });
    }
    await sleep(300);
  }
  return out;
}
/** Public Instagram / Facebook pages from config/kalavad-social.json through free RSS-Bridge instances (best effort; no login). */
async function socialPages(): Promise<Mention[]> {
  const cfgS = socialConfig(); const out: Mention[] = [];
  if (CUR?.key !== 'kalavad') return out;
  const jobs = [...(cfgS.instagram || []).map((u) => ['instagram', 'InstagramBridge', 'Username', u]), ...(cfgS.facebook || []).map((u) => ['facebook', 'FacebookBridge', 'User', u])];
  if (!jobs.length) return out;
  let lastErr = '';
  for (const [via, bridge, ctx, user] of jobs) {
    for (const base of cfgS.rssBridges || []) {
      try {
        const r = await get(`${base}?action=display&bridge=${bridge}&context=${ctx}&u=${encodeURIComponent(user)}&format=Atom`, 25000);
        if (!r.ok) { lastErr = `HTTP ${r.status}`; continue; }
        const j = xml.parse(await r.text());
        for (const e of [].concat(j?.feed?.entry || [])) {
          const body = strip(txt((e as any).content) || txt((e as any).summary));
          const link = typeof (e as any).link === 'object' ? ((e as any).link['@href'] || (Array.isArray((e as any).link) ? (e as any).link[0]?.['@href'] : '')) : txt((e as any).link);
          const img = (txt((e as any).content).match(/<img[^>]+src=["']([^"']+)/i) || [])[1] || '';
          out.push({ via, title: (strip(txt((e as any).title)) || body).slice(0, 160), link, description: body.slice(0, 1200), publisher: user, image: img, published: Date.parse(txt((e as any).updated) || txt((e as any).published)) || 0 });
        }
        break;
      } catch (e: any) { lastErr = String(e?.message || e); }
    }
  }
  if (!out.length && lastErr) throw new Error(lastErr);
  return out;
}

let CUR: Keyword | null = null;
const rotate = <T,>(l: T[], n: number) => { if (l.length <= n) return l; const b = Math.floor(Date.now() / 300000); return Array.from({ length: n }, (_, i) => l[(b * n + i) % l.length]); };
async function kalavadExtras(aliases: string[], kind: 'gn' | 'bing' | 'yt'): Promise<Mention[]> {
  if (CUR?.key !== 'kalavad') return [];
  const q = rotate(kalavadQueries(), kind === 'yt' ? 2 : 4); // all extra queries are cycled through every ~20 min
  if (!q.length) return [];
  if (kind === 'gn') return googleNews(q);
  if (kind === 'bing') return bingNews(q);
  return youtube(q);
}

const SOURCES: [string, (a: string[]) => Promise<Mention[]>][] = [
  ['google-news', async (a) => [...(await googleNews(a)), ...(await kalavadExtras(a, 'gn'))]], ['bing', async (a) => [...(await bingNews(a)), ...(await kalavadExtras(a, 'bing'))]],
  ['youtube', async (a) => [...(await youtube(a)), ...(await kalavadExtras(a, 'yt')), ...(await youtubeChannels())]],
  ['facebook+instagram (Google News site:)', googleNewsSites], ['rss-bridge pages', () => socialPages()],
  ['gdelt', gdelt], ['bluesky', bluesky], ['mastodon', mastodon], ['reddit', reddit],
];
const SLOW = new Set(['gdelt', 'bluesky', 'mastodon', 'reddit']);

/** Scan every source for a keyword; keep only recent, relevant, non-noise mentions. */
export async function scanKeyword(k: Keyword, only?: string[]): Promise<{ mentions: Mention[]; report: SourceReport[] }> {
  CUR = k;
  const aliases = k.aliases.filter((a) => a.length > 2);
  const latin = aliases.filter((a) => /^[A-Za-z ]+$/.test(a)).slice(0, 2);
  const indic = aliases.filter((a) => !/^[A-Za-z ]+$/.test(a)).slice(0, 2);
  const q = [...latin.slice(0, 1), ...indic.slice(0, 1), ...latin.slice(1)];
  const report: SourceReport[] = []; const all: Mention[] = [];
  const slowNow = process.env.WATCH_ALL === '1' || new Date().getMinutes() < 5; // slow/unreliable sources only on the hourly pass
  await Promise.all(SOURCES.filter(([n]) => (only ? only.includes(n) : slowNow || !SLOW.has(n))).map(async ([name, fn]) => {
    try {
      const list = await fn(q);
      const now = Date.now();
      let skippedAge = 0;
      const keep = list.filter((m) => {
        if (!m.title || !m.link) return false;
        if (!isFreshNews(m.published, now)) {
          skippedAge++;
          return false;
        }
        return mentions(`${m.title} ${m.description}`, k) && !isNoise(`${m.title} ${m.description} ${m.link}`, k);
      });
      if (skippedAge) console.log(`Watch ${k.key}/${name}: skipped ${skippedAge} item(s) outside the ${MAX_NEWS_AGE_HOURS}h window (stale, future-dated, or invalid published_at)`);
      report.push({ source: name, ok: true, found: keep.length }); all.push(...keep);
    } catch (e: any) { report.push({ source: name, ok: false, found: 0, error: String(e?.message || e).slice(0, 80) }); }
  }));
  return { mentions: all, report };
}
