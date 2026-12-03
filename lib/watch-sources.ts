/**
 * Free public sources scanned for a keyword (no API keys). Pure fetchers, no DB access.
 * Working: Google News RSS (gu/en/hi), Bing News RSS, GDELT (global), YouTube search, Bluesky search, Mastodon hashtag, Reddit (when not blocked).
 * Not available for free: X/Twitter (API is paid, public Nitter mirrors are offline) — skipped.
 */
import { XMLParser } from 'fast-xml-parser';
import { mentions, isNoise, type Keyword } from './keywords';

export type Mention = { via: string; title: string; link: string; description: string; publisher: string; image: string; published: number };
export type SourceReport = { source: string; ok: boolean; found: number; error?: string };

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const MAX_AGE_MS = Number(process.env.WATCH_MAX_AGE_DAYS || 45) * 86400e3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', processEntities: true, htmlEntities: true });
const txt = (v: any): string => (v == null ? '' : typeof v === 'object' ? String(Array.isArray(v) ? txt(v[0]) : v['#text'] ?? '') : String(v));
const strip = (s: string) => (s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

async function get(url: string, ms = 20000, headers: Record<string, string> = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { signal: ac.signal, redirect: 'follow', headers: { 'user-agent': UA, accept: '*/*', ...headers } }); } finally { clearTimeout(t); }
}
const items = (x: string): any[] => { const j = xml.parse(x); const i = j?.rss?.channel?.item || []; return Array.isArray(i) ? i : [i]; };

async function rss(url: string, via: string, defaultPublisher = ''): Promise<Mention[]> {
  const r = await get(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = await r.text();
  if (!body.includes('<rss')) throw new Error('not RSS');
  return items(body).map((it) => {
    let title = strip(txt(it.title)); const publisher = txt(it.source) || txt(it['News:Source']) || defaultPublisher;
    if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -(publisher.length + 3)).trim();
    let link = txt(it.link).trim();
    const bing = link.match(/[?&]url=([^&]+)/); if (via === 'bing' && bing) link = decodeURIComponent(bing[1]);
    const gn = link.includes('news.google.com');
    return { via, title, link, description: gn ? '' : strip(txt(it.description)).slice(0, 1200), publisher, image: '', published: Date.parse(txt(it.pubDate)) || 0 };
  });
}

const GN: [string, string, string][] = [['gu-IN', 'IN', 'gu'], ['en-IN', 'IN', 'en'], ['hi-IN', 'IN', 'hi']];
async function googleNews(aliases: string[]): Promise<Mention[]> {
  const out: Mention[] = [];
  for (const a of aliases) for (const [hl, gl, l] of GN) {
    try { out.push(...(await rss(`https://news.google.com/rss/search?q=${encodeURIComponent(`${a} when:45d`)}&hl=${hl}&gl=${gl}&ceid=${gl}:${l}`, 'google-news'))); } catch { /* next */ }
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
      const r = await get(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`"${a}"`)}&mode=artlist&format=json&maxrecords=25&sort=datedesc&timespan=1month`);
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
    const r = await get(`https://www.reddit.com/search.json?q=${encodeURIComponent(a)}&sort=new&t=month&limit=25`, 20000, { 'user-agent': 'web:gujarat-news-studio:v1 (keyword watcher)' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    for (const c of (await r.json()).data?.children || []) {
      const d = c.data; out.push({ via: 'reddit', title: strip(d.title), link: `https://www.reddit.com${d.permalink}`, description: strip(d.selftext || '').slice(0, 800), publisher: `r/${d.subreddit}`,
        image: /^https?:.*\.(jpe?g|png|webp)/i.test(d.url || '') ? d.url : '', published: (d.created_utc || 0) * 1000 });
    }
    await sleep(1200);
  }
  return out;
}

const SOURCES: [string, (a: string[]) => Promise<Mention[]>][] = [
  ['google-news', googleNews], ['bing', bingNews], ['gdelt', gdelt], ['youtube', youtube], ['bluesky', bluesky], ['mastodon', mastodon], ['reddit', reddit],
];

/** Scan every source for a keyword; keep only recent, relevant, non-noise mentions. */
export async function scanKeyword(k: Keyword, only?: string[]): Promise<{ mentions: Mention[]; report: SourceReport[] }> {
  const aliases = k.aliases.filter((a) => a.length > 2);
  const latin = aliases.filter((a) => /^[A-Za-z ]+$/.test(a)).slice(0, 2);
  const indic = aliases.filter((a) => !/^[A-Za-z ]+$/.test(a)).slice(0, 2);
  const q = [...latin.slice(0, 1), ...indic.slice(0, 1), ...latin.slice(1)];
  const report: SourceReport[] = []; const all: Mention[] = [];
  await Promise.all(SOURCES.filter(([n]) => !only || only.includes(n)).map(async ([name, fn]) => {
    try {
      const list = await fn(q);
      const keep = list.filter((m) => m.title && m.link && m.published && Date.now() - m.published < MAX_AGE_MS && m.published < Date.now() + 86400e3
        && mentions(`${m.title} ${m.description}`, k) && !isNoise(`${m.title} ${m.description} ${m.link}`, k));
      report.push({ source: name, ok: true, found: keep.length }); all.push(...keep);
    } catch (e: any) { report.push({ source: name, ok: false, found: 0, error: String(e?.message || e).slice(0, 80) }); }
  }));
  return { mentions: all, report };
}
