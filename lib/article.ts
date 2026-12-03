/**
 * Read a story's FULL page (not just the RSS snippet): article text, original photos and embedded video.
 * Free + public only: plain HTTP GET of the public URL, JSON-LD / og: meta / <article> markup. No logins.
 */
import { fetchWithTimeout } from './fetcher';

export type Article = { text: string; title: string; images: string[]; videos: string[]; ok: boolean };
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const dec = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const clean = (s: string) => dec(s.replace(/<(script|style|noscript|svg|figure|aside|nav|footer|form)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const abs = (u: string, base: string) => { try { return new URL(dec(u), base).toString(); } catch { return ''; } };
const meta = (html: string, p: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)["']`, 'i'))?.[1] || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${p}["']`, 'i'))?.[1] || '';
const BOILER = /^(also read|read more|follow us|subscribe|advertisement|copyright|©|સંબંધિત|વધુ વાંચો|ફોલો)|એપ ડાઉનલોડ|કૉપી લિંક|ગુજરાત વર્લ્ડ નેશનલ|ક્લિક કરો|ડાઉનલોડ કરો|Join our|WhatsApp (?:channel|group)|ફોલો કરો|Sign in|Log ?in/i;
const BADIMG = /logo|icon|sprite|avatar|favicon|placeholder|blank|pixel|1x1|banner|ads?[-_/]|googleusercontent\.com\/a\/|\.svg|gravatar|emoji|facebook\.com\/tr|share|button/i;

function ld(html: string): any[] {
  const out: any[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1].trim()); const walk = (o: any) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { out.push(o); if (o['@graph']) walk(o['@graph']); } }; walk(j); } catch { /* skip */ }
  }
  return out;
}
const ytId = (u: string) => u.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|v\/)|youtu\.be\/)([\w-]{11})/)?.[1];

export async function readArticle(link: string): Promise<Article> {
  const empty: Article = { text: '', title: '', images: [], videos: [], ok: false };
  if (!link || link.includes('news.google.com')) return empty;
  try {
    const r = await fetchWithTimeout(link, 12000, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'gu-IN,gu;q=0.9,en-IN;q=0.8,en;q=0.7' } });
    if (!r.ok) return empty;
    const ct = r.headers.get('content-type') || '';
    if (!/html|xml/.test(ct)) return empty;
    const final = r.url || link;
    const html = (await r.text()).slice(0, 900000);
    const images: string[] = [], videos: string[] = [];
    const addImg = (u?: string) => { const a = u ? abs(u, final) : ''; if (a && /^https?:/.test(a) && !BADIMG.test(a) && !images.includes(a)) images.push(a); };
    const addVid = (u?: string) => { const a = u ? abs(u, final) : ''; if (!a || !/^https?:/.test(a)) return; const id = ytId(a); const v = id ? `https://www.youtube.com/watch?v=${id}` : a; if (!videos.includes(v)) videos.push(v); };

    // 1) structured data
    let text = '', title = '';
    for (const o of ld(html)) {
      const t = [].concat(o['@type'] || []).join(',');
      if (/Article|NewsArticle|Report|BlogPosting|WebPage/i.test(t)) {
        if (typeof o.articleBody === 'string' && o.articleBody.length > text.length) text = clean(o.articleBody);
        if (!title && o.headline) title = clean(String(o.headline));
        for (const im of [].concat(o.image || [])) addImg(typeof im === 'string' ? im : im?.url);
      }
      if (/VideoObject/i.test(t)) addVid(o.embedUrl || o.contentUrl);
      if (o.video) for (const v of [].concat(o.video)) addVid(v?.embedUrl || v?.contentUrl);
    }
    // 2) og / twitter meta
    addImg(meta(html, 'og:image')); addImg(meta(html, 'twitter:image'));
    addVid(meta(html, 'og:video:url') || meta(html, 'og:video') || meta(html, 'og:video:secure_url'));
    if (!title) title = clean(meta(html, 'og:title'));
    // 3) article markup: paragraphs
    const body = html.match(/<article[\s\S]*?<\/article>/i)?.[0] || html.match(/<(?:div|section)[^>]+(?:class|id)=["'][^"']*(?:article|story|content|post|entry|detail)[^"']*["'][\s\S]*/i)?.[0] || html;
    if (text.length < 300) {
      const paras = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => clean(m[1])).filter((p) => p.length > 35 && !BOILER.test(p));
      const joined = paras.join('\n');
      if (joined.length > text.length) text = joined;
    }
    for (const m of body.matchAll(/<img[^>]+>/gi)) {
      const tag = m[0]; const w = Number(tag.match(/\bwidth=["']?(\d+)/i)?.[1] || 0);
      const src = tag.match(/\b(?:data-src|data-original|data-lazy-src|src)=["']([^"']+)["']/i)?.[1]; const ss = tag.match(/srcset=["']([^"']+)["']/i)?.[1];
      const best = ss ? ss.split(',').map((x) => x.trim().split(/\s+/)).sort((a, b) => parseInt(b[1] || '0') - parseInt(a[1] || '0'))[0]?.[0] : src;
      if ((w === 0 || w >= 300) && images.length < 8) addImg(best || src);
    }
    for (const m of html.matchAll(/<(?:iframe|embed)[^>]+src=["']([^"']+)["']/gi)) if (ytId(m[1])) addVid(m[1]);
    for (const m of body.matchAll(/<(?:video|source)[^>]+src=["']([^"']+\.(?:mp4|m3u8|webm)[^"']*)["']/gi)) addVid(m[1]);
    if (text.length < 120) text = clean(meta(html, 'og:description') || meta(html, 'description'));
    text = text.split('\n').filter((l) => !BOILER.test(l)).join('\n');
    const nonSnippet = text.replace(/[ \t]+/g, ' ').trim();
    return { text: nonSnippet.slice(0, 6000), title, images: images.slice(0, 6), videos: videos.slice(0, 3), ok: nonSnippet.length > 120 || images.length > 0 };
  } catch {
    return empty;
  }
}
export { ytId };
