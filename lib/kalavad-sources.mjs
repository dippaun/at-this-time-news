import { htmlToNewsText, decodeNewsText } from './html-entities.mjs';
// Expanded, verified Kalavad/Jamnagar Gujarati news sources + resilient article fetching
// for the AT THIS TIME Kalavad automated pipeline.
//
// Why: overnight runs only saw ~9-12 Google News RSS items, and Divya Bhaskar article pages return
// HTTP 403 to the desktop Chrome UA (so the body stayed a headline stub -> 'missing_article_body').
// A mobile browser UA gets HTTP 200 from Divya Bhaskar, and the publisher listing/sitemap pages expose
// direct article URLs (no Google News redirect resolution, which can be rate-limited with HTTP 429).

export const DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
export const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const gn = (q, hl = 'gu') =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=IN&ceid=IN:${hl}`;

// Google News queries (strict when:1d) — Kalavad + taluka villages + publisher-scoped searches.
export const GOOGLE_NEWS_FEEDS = [
  { name: 'Google News Kalavad GU', url: gn('કાલાવડ when:1d'), priority: 100 },
  { name: 'Google News Kalavad Taluka GU', url: gn('કાલાવડ તાલુકા when:1d'), priority: 95 },
  { name: 'Google News Kalavad Jamnagar GU', url: gn('કાલાવડ જામનગર when:1d'), priority: 90 },
  {
    name: 'Google News Kalavad Villages GU',
    url: gn('(નિકાવા OR મોટા વડાળા OR છતર OR સતીયા OR બાલંભડી OR શીતળા) કાલાવડ when:1d'),
    priority: 88,
  },
  {
    name: 'Google News Kalavad Police/Weather',
    url: gn('કાલાવડ (પોલીસ OR અકસ્માત OR વરસાદ OR યાર્ડ) when:1d'),
    priority: 85,
  },
  { name: 'Google News Jamnagar GU (village filter downstream)', url: gn('જામનગર when:1d'), priority: 70 },
  { name: 'Google News Kalavad EN', url: gn('Kalavad Jamnagar when:1d', 'en'), priority: 60 },
  { name: 'Google News Kalawad EN', url: gn('Kalawad when:1d', 'en'), priority: 58 },
  { name: 'Google News Divya Bhaskar Kalavad', url: gn('site:divyabhaskar.co.in કાલાવડ when:2d'), priority: 80 },
  { name: 'Google News Gujarat Samachar Kalavad', url: gn('site:gujaratsamachar.com કાલાવડ when:2d'), priority: 80 },
  { name: 'Google News Sandesh Kalavad', url: gn('site:sandesh.com કાલાવડ when:2d'), priority: 75 },
  { name: 'Google News Akila Kalavad', url: gn('site:akilanews.com કાલાવડ when:2d'), priority: 75 },
  { name: 'Google News TV9 Kalavad', url: gn('site:tv9gujarati.com કાલાવડ when:2d'), priority: 72 },
  { name: 'Google News GSTV Kalavad', url: gn('site:gstv.in કાલાવડ when:2d'), priority: 72 },
  { name: 'Google News ABP Asmita Kalavad', url: gn('site:abplive.com કાલાવડ when:2d'), priority: 70 },
  { name: 'Google News News18 Gujarati Kalavad', url: gn('site:news18.com કાલાવડ when:2d'), priority: 70 },
  {
    name: 'Google News Kalavad Villages Jamnagar GU',
    url: gn('(દુધાળા OR ખરેડી OR હરીપર OR નાગપુર OR ખંઢેરા OR મોટી વાવડી OR મેવાસા OR આરલા) જામનગર when:1d'),
    priority: 82,
  },
];

// Publisher RSS feeds (broad Gujarat/Saurashtra) — filtered downstream by the Kalavad taluka gate.
export const PUBLISHER_RSS_FEEDS = [
  { name: 'TV9 Gujarati', url: 'https://tv9gujarati.com/gujarat/feed', priority: 55, broadScope: true },
  { name: 'GSTV', url: 'https://www.gstv.in/feed', priority: 55, broadScope: true },
  { name: 'News18 Gujarati', url: 'https://gujarati.news18.com/commonfeeds/v1/guj/rss/gujarat.xml', priority: 55, broadScope: true },
  { name: 'ABP Asmita', url: 'https://gujarati.abplive.com/news/gujarat/feed', priority: 55, broadScope: true },
];

// Publisher listing / sitemap pages that expose direct article URLs.
export const LISTING_SOURCES = [
  { name: 'Divya Bhaskar Kalavad section', url: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/kalavad/', kind: 'divya-listing', publisher: 'Divya Bhaskar', priority: 92 },
  { name: 'Divya Bhaskar Jamnagar section', url: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/', kind: 'divya-listing', publisher: 'Divya Bhaskar', priority: 78 },
  { name: 'Divya Bhaskar Google News sitemap 1', url: 'https://www.divyabhaskar.co.in/sitemaps-v1--sitemap-google-news-1.xml', kind: 'news-sitemap', publisher: 'Divya Bhaskar', priority: 76 },
  { name: 'Divya Bhaskar Google News sitemap 2', url: 'https://www.divyabhaskar.co.in/sitemaps-v1--sitemap-google-news-2.xml', kind: 'news-sitemap', publisher: 'Divya Bhaskar', priority: 76 },
  { name: 'Gujarat Samachar news sitemap', url: 'https://www.gujaratsamachar.com/news-sitemap.xml', kind: 'news-sitemap', publisher: 'Gujarat Samachar', priority: 76 },
  { name: 'Gujarat Samachar Jamnagar sitemap', url: 'https://www.gujaratsamachar.com/category/gujarat/jamnagar/1/sitemap.xml', kind: 'url-sitemap', publisher: 'Gujarat Samachar', priority: 74 },
];

function decodeEntities(s) {
  return htmlToNewsText(s || '');
}

/** Parse Divya Bhaskar listing HTML: embedded JSON story objects with shortUrl / publishTime / title. */
export function parseDivyaListing(html, source) {
  const s = String(html || '').replace(/\\u002F/g, '/');
  const out = [];
  const seen = new Set();
  for (const m of s.matchAll(/"shortUrl":"([^"]+)"/g)) {
    const path = m[1];
    if (!/\.html$/.test(path) || seen.has(path)) continue;
    const seg = s.slice(m.index, m.index + 2500);
    const pt = seg.match(/"publishTime":"([^"]+)"/)?.[1];
    const title = seg.match(/"header":\{"title":"([^"]+)"/)?.[1] || seg.match(/"title":"([^"]+)"/)?.[1];
    const pubMs = Date.parse(pt || '');
    if (!title || !Number.isFinite(pubMs)) continue;
    seen.add(path);
    const link = path.startsWith('http') ? path : `https://www.divyabhaskar.co.in${path.startsWith('/') ? '' : '/'}${path}`;
    out.push({
      title: decodeEntities(title.replace(/\\"/g, '"')),
      link,
      publishedMs: pubMs,
      publishedIso: new Date(pubMs).toISOString(),
      excerpt: '',
      publisher: decodeNewsText(source.publisher),
      priority: source.priority,
      imageCandidates: [],
    });
  }
  return out;
}

/** Parse a Google-News-style sitemap (<news:title>, <news:publication_date>). */
export function parseNewsSitemap(xml, source) {
  const out = [];
  for (const u of String(xml || '').matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = u[1];
    const loc = block.match(/<loc>(.*?)<\/loc>/)?.[1]?.trim();
    const title = decodeEntities(block.match(/<news:title>([\s\S]*?)<\/news:title>/)?.[1] || '');
    const d = block.match(/<news:publication_date>(.*?)<\/news:publication_date>/)?.[1] || block.match(/<lastmod>(.*?)<\/lastmod>/)?.[1];
    const pubMs = Date.parse(d || '');
    if (!loc || !title || !Number.isFinite(pubMs)) continue;
    out.push({
      title,
      link: decodeEntities(loc),
      publishedMs: pubMs,
      publishedIso: new Date(pubMs).toISOString(),
      excerpt: '',
      publisher: decodeNewsText(source.publisher),
      priority: source.priority,
      imageCandidates: [],
    });
  }
  return out;
}

/** Parse a plain URL sitemap (loc + lastmod). Title is unknown until the article page is fetched. */
export function parseUrlSitemap(xml, source) {
  const out = [];
  for (const u of String(xml || '').matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = u[1];
    const loc = block.match(/<loc>(.*?)<\/loc>/)?.[1]?.trim();
    const d = block.match(/<lastmod>(.*?)<\/lastmod>/)?.[1];
    const pubMs = Date.parse(d || '');
    if (!loc || !Number.isFinite(pubMs)) continue;
    out.push({
      title: '',
      titleFromPage: true,
      link: decodeEntities(loc),
      publishedMs: pubMs,
      publishedIso: new Date(pubMs).toISOString(),
      excerpt: '',
      publisher: decodeNewsText(source.publisher),
      priority: source.priority,
      imageCandidates: [],
    });
  }
  return out;
}

export function browserHeaders(ua = DESKTOP_UA) {
  return {
    'user-agent': ua,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'gu-IN,gu;q=0.9,en-IN;q=0.8,en;q=0.7',
    'upgrade-insecure-requests': '1',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'none',
  };
}

/**
 * Fetch an article page with browser-like headers; on 401/403/429/503 retry with a mobile browser UA
 * (Divya Bhaskar returns 403 to the desktop UA but 200 to mobile).
 */
// Hosts that timed out twice in this process are skipped for the rest of the run.
// A dead publisher (GSTV article pages hanging until the 12s abort) otherwise costs ~24s per item.
const hostTimeouts = new Map();
const HOST_TIMEOUT_LIMIT = 2;

function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

export function resetHostTimeouts() { hostTimeouts.clear(); }

export async function fetchArticleHtml(url, { timeoutMs = 12000, fetchFn = globalThis.fetch } = {}) {
  const host = hostOf(url);
  if (host && (hostTimeouts.get(host) || 0) >= HOST_TIMEOUT_LIMIT) {
    return { ok: false, status: 0, html: '', url, error: 'host_timeout_circuit_open', skipped: true };
  }
  const attempts = [DESKTOP_UA, MOBILE_UA];
  let last = { ok: false, status: 0, html: '', url };
  for (const ua of attempts) {
    try {
      const res = await fetchFn(url, { headers: browserHeaders(ua), redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      const finalUrl = res.url && /^https?:\/\//i.test(res.url) ? res.url : url;
      if (res.ok) {
        const html = await res.text();
        return { ok: true, status: res.status, html, url: finalUrl, ua: ua === MOBILE_UA ? 'mobile' : 'desktop' };
      }
      last = { ok: false, status: res.status, html: '', url: finalUrl };
      if (![401, 403, 406, 429, 503].includes(res.status)) break;
    } catch (e) {
      last = { ok: false, status: 0, html: '', url, error: String(e?.message || e) };
      const msg = String(e?.name || '') + ' ' + String(e?.message || e);
      if (/timeout|abort|timed out/i.test(msg)) {
        if (host) hostTimeouts.set(host, (hostTimeouts.get(host) || 0) + 1);
        // A timeout is not a user-agent block; do not spend another full timeout on the mobile UA.
        break;
      }
    }
  }
  return last;
}

/** Pull article paragraphs, including <br>-separated blocks inside one <p> and JSON templateContent paragraphs. */
/** Keep only the main article container when the page has one, and drop navigation blocks
 *  (previous/next article links, related stories, sidebars) so other stories' headlines never
 *  become this article's body or location. */
export function scopeToArticleContainer(html) {
  let s = String(html || '');
  s = s.replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ').replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ');
  const starts = [
    /<div[^>]+class=["'][^"']*\btd-post-content\b[^"']*["'][^>]*>/i,
    /<div[^>]+class=["'][^"']*\b(?:entry-content|article-content|post-content|story-content|articleBody|article-body|news-content|story-details|detail-content)\b[^"']*["'][^>]*>/i,
    /<[^>]+itemprop=["']articleBody["'][^>]*>/i,
    /<article\b[^>]*>/i,
  ];
  for (const re of starts) {
    const m = re.exec(s);
    if (!m) continue;
    let block = s.slice(m.index + m[0].length);
    const end = block.search(/class=["'][^"']*(?:next-prev|related|td-related|yarpp|jp-relatedposts|comments-area|sidebar)[^"']*["']|<footer\b|<\/article>/i);
    if (end > 0) block = block.slice(0, end);
    const text = block.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    if (text.length >= 200) return block;
  }
  return s;
}

export function extractArticleParagraphs(html, clean = (t) => t) {
  const s = scopeToArticleContainer(html);
  const out = [];
  for (const m of s.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p\s*>/gi)) {
    const chunks = m[1].split(/<br\s*\/?>/i);
    for (const c of chunks) {
      const t = clean(decodeEntities(c));
      if (t && t.length >= 30 && /[\u0A80-\u0AFF]/.test(t)) out.push(t);
    }
  }
  if (out.join(' ').length < 200) {
    for (const m of s.matchAll(/"type":"paragraph","text":"((?:[^"\\]|\\.)*)"/g)) {
      let raw = m[1];
      try { raw = JSON.parse(`"${raw}"`); } catch { /* keep raw */ }
      const t = clean(decodeEntities(raw));
      if (t && t.length >= 30 && /[\u0A80-\u0AFF]/.test(t)) out.push(t);
    }
  }
  const seen = new Set();
  return out.filter((t) => {
    if (/copyright|DNPA|તાજા સમાચાર સીધા/i.test(t)) return false;
    const k = t.slice(0, 80);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function extractPageTitle(html) {
  const s = String(html || '');
  const og = s.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
  const h1 = s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  let t = decodeEntities(og || h1 || '');
  t = t.replace(/\s+-\s+(Jamnagar News|Kalavad News|[A-Za-z ]+News)\s*(\|.*)?$/i, '').trim();
  t = t.replace(/\s*\|\s*Gujarat Samachar\s*$/i, '').trim();
  return t;
}

export function extractPagePublishedMs(html) {
  const s = String(html || '');
  const d =
    s.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    s.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
  const ms = Date.parse(d || '');
  return Number.isFinite(ms) ? ms : null;
}

/** Cheap Kalavad pre-filter for broad publisher listings (the strict taluka gate still runs later). */
export function looksKalavadRelated(item, terms = []) {
  const hay = `${item.title || ''} ${decodeURIComponentSafe(item.link || '')}`.toLowerCase();
  if (/kalavad|kalawad/.test(hay)) return true;
  return terms.some((t) => t && hay.includes(String(t).toLowerCase()));
}
function decodeURIComponentSafe(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}
