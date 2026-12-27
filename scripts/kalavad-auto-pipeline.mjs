#!/usr/bin/env node
// Unified, deterministic, zero-error Kalavad automated news pipeline (AT THIS TIME Kalavad).
// Runs end-to-end on GitHub Actions or locally with zero LLM polling dependency:
//   1. Fetches Kalavad taluka feeds within strict 24h window (with retries + backoff).
//   2. Resolves real article URLs + extracts publisher, full body text, and article photo candidates.
//   3. Deduplicates strictly by URL + normalized headline similarity against recent Supabase stories.
//   4. Runs the deterministic News Decision Engine (config/kalavad-news-engine.json) — drops unsourced/non-news/off-zone items.
//   5. Real-photo-first: uses the article's clean, non-watermarked real photo directly (zero AI cost);
//      falls back to the Gujarat reference-grounded AI photo generator ONLY if missing or watermarked.
//   6. Renders Slide 1 + Slide 2 with main news source credited on the last line of Slide 2 ("સ્રોત: <Publisher>").
//   7. Syncs directly to Supabase DB & Storage (via direct Supabase REST API or HMAC atur-bridge).
//   8. Runs official Meta Instagram Graph API carousel auto-publisher (DRY-RUN by default unless IG_AUTOPUBLISH_ENABLED=true).
//
// Usage:
//   node scripts/kalavad-auto-pipeline.mjs [--limit=5] [--dry-run] [--skip-ig]

import { XMLParser } from 'fast-xml-parser';
import { callAturBridge, renderAndUploadPosters, generateKalavadRefPhoto } from './atur-bridge-client.mjs';
import { sanitizeHeadline, sanitizePosterText, stripNewsBoilerplate } from '../lib/gujarati-text.mjs';
import { MAX_NEWS_AGE_HOURS, isFreshNews, skipReason } from '../lib/news-age.mjs';
import { evaluateNewsCandidate, cleanPublisherName } from '../lib/news-engine.mjs';
import { resolveArticlePhoto, defaultFetchPhoto } from '../lib/real-photo.mjs';
import { formatSourceLine } from '../lib/slide2.mjs';
import { isAutoPublishEnabled, publishBatch } from '../lib/ig-autopublish.mjs';
import { isAutoApproveEnabled, decideAutoApproveStatus } from '../lib/auto-approve.mjs';

const args = process.argv.slice(2);
const argNum = (name, def) => {
  const m = args.find((a) => a.startsWith(`--${name}=`));
  return m ? Math.max(1, Number(m.split('=')[1]) || def) : def;
};
const DRY_RUN = args.includes('--dry-run') || String(process.env.PIPELINE_DRY_RUN || '').toLowerCase() === 'true';
const SKIP_IG = args.includes('--skip-ig');
const LIMIT = argNum('limit', Number(process.env.PIPELINE_LIMIT || 5));

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const USE_DIRECT_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const FEEDS = [
  { name: 'Google News Kalavad GU', url: 'https://news.google.com/rss/search?q=%E0%AA%95%E0%AA%BE%E0%AA%B2%E0%AA%BE%E0%AA%B5%E0%AA%A1+when:1d&hl=gu&gl=IN&ceid=IN:gu', priority: 100 },
  { name: 'Google News Kalavad Taluka GU', url: 'https://news.google.com/rss/search?q=%E0%AA%95%E0%AA%BE%E0%AA%B2%E0%AA%BE%E0%AA%B5%E0%AA%A1+%E0%AA%A4%E0%AA%BE%E0%AA%B2%E0%AB%81%E0%AA%95%E0%AA%BE+when:1d&hl=gu&gl=IN&ceid=IN:gu', priority: 95 },
  { name: 'Google News Kalavad Jamnagar GU', url: 'https://news.google.com/rss/search?q=%E0%AA%95%E0%AA%BE%E0%AA%B2%E0%AA%BE%E0%AA%B5%E0%AA%A1+%E0%AA%9C%E0%AA%BE%E0%AA%AE%E0%AA%A8%E0%AA%97%E0%AA%B0+when:1d&hl=gu&gl=IN&ceid=IN:gu', priority: 90 },
  { name: 'Google News Kalavad Villages GU', url: 'https://news.google.com/rss/search?q=(%E0%AA%A8%E0%AA%BF%E0%AA%95%E0%AA%BE%E0%AA%B5%E0%AA%BE+OR+%E0%AA%AE%E0%AB%8B%E0%AA%9F%E0%AA%BE+%E0%AA%B5%E0%AA%A1%E0%AA%BE%E0%AA%B3%E0%AA%BE+OR+%E0%AA%9B%E0%AA%A4%E0%AA%B0+OR+%E0%AA%B8%E0%AA%A4%E0%AB%80%E0%AA%AF%E0%AA%BE+OR+%E0%AA%AC%E0%AA%BE%E0%AA%B2%E0%AA%82%E0%AA%AD%E0%AA%A1%E0%AB%80+OR+%E0%AA%B6%E0%AB%80%E0%AA%A4%E0%AA%B3%E0%AA%BE)+%E0%AA%95%E0%AA%BE%E0%AA%B2%E0%AA%BE%E0%AA%B5%E0%AA%A1+when:1d&hl=gu&gl=IN&ceid=IN:gu', priority: 88 },
  { name: 'Google News Kalavad Police/Weather', url: 'https://news.google.com/rss/search?q=%E0%AA%95%E0%AA%BE%E0%AA%B2%E0%AA%BE%E0%AA%B5%E0%AA%A1+(%E0%AA%AA%E0%AB%8B%E0%AA%B2%E0%AB%80%E0%AA%B8+OR+%E0%AA%85%E0%AA%95%E0%AA%B8%E0%AB%8D%E0%AA%AE%E0%AA%BE%E0%AA%A4+OR+%E0%AA%B5%E0%AA%B0%E0%AA%B8%E0%AA%BE%E0%AA%A6+OR+%E0%AA%AF%E0%AA%BE%E0%AA%B0%E0%AB%8D%E0%AA%A1)+when:1d&hl=gu&gl=IN&ceid=IN:gu', priority: 85 },
];

async function fetchWithRetry(url, init = {}, retries = 2, backoffMs = 1200) {
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs || 12000) });
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) return res;
      lastErr = new Error(`HTTP ${res.status} for ${url}`);
    } catch (e) {
      lastErr = e;
    }
    if (i < retries) await new Promise((r) => setTimeout(r, backoffMs * (i + 1)));
  }
  throw lastErr;
}

function decodeHtml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function stripPublisherSuffix(title, publisher = '') {
  let t = String(title || '').trim();
  if (publisher) {
    const esc = publisher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*[-–—|]\\s*${esc}\\s*$`, 'i'), '').trim();
  }
  t = t.replace(/\s*[-–—|]\s*(?:Divya Bhaskar|Gujarat Samachar|Sandesh|TV9 Gujarati|ABP Asmita|VTV Gujarati|GSTV|Zee 24 Kalak|News18 Gujarati|Akila News|Khabar Gujarat|My Samachar|Abtak Media|Rakhewal Daily|Gujarat Post)[^\n]*$/i, '').trim();
  return t;
}

function normTokens(title) {
  return new Set(
    sanitizeHeadline(title)
      .toLowerCase()
      .replace(/[^\u0A80-\u0AFFa-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  );
}

export function isSimilarHeadline(a, b) {
  const ta = normTokens(a);
  const tb = normTokens(b);
  if (!ta.size || !tb.size) return false;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  const ratio = inter / Math.min(ta.size, tb.size);
  return inter >= 3 && ratio >= 0.55;
}

function extractFeedImages(it) {
  const cands = [];
  const mc = it['media:content'] || it['media:thumbnail'] || it.enclosure;
  const arr = Array.isArray(mc) ? mc : mc ? [mc] : [];
  for (const m of arr) {
    const u = m?.['@_url'] || m?.url;
    if (u && /^https?:\/\//i.test(u)) cands.push(String(u).trim());
  }
  const desc = String(it.description || it.summary || '');
  const m = desc.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (m?.[1] && /^https?:\/\//i.test(m[1])) cands.push(m[1].trim());
  return [...new Set(cands)];
}

async function fetchRssFeed(feed) {
  try {
    const res = await fetchWithRetry(feed.url, {
      headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const parsed = parser.parse(xml);
    const channel = parsed?.rss?.channel || parsed?.feed;
    const rawItems = channel?.item || channel?.entry || [];
    const list = Array.isArray(rawItems) ? rawItems : [rawItems];
    const out = [];
    for (const it of list) {
      if (!it) continue;
      const rawTitle = typeof it.title === 'object' ? (it.title['#text'] || '') : String(it.title || '');
      const rawSource = typeof it.source === 'object' ? String(it.source['#text'] || '') : String(it.source || '');
      const publisher = cleanPublisherName(rawSource);
      const title = sanitizeHeadline(stripPublisherSuffix(decodeHtml(rawTitle), publisher));
      const link = String(typeof it.link === 'object' ? (it.link['@_href'] || it.link['#text'] || '') : (it.link || '')).trim();
      const pubMs = Date.parse(String(it.pubDate || it.published || it.updated || ''));
      if (!title || !link || !Number.isFinite(pubMs)) continue;
      const excerpt = sanitizePosterText(stripNewsBoilerplate(decodeHtml(it.description || it.summary || '')));
      out.push({
        title,
        link,
        publishedMs: pubMs,
        publishedIso: new Date(pubMs).toISOString(),
        excerpt: excerpt && excerpt !== title ? excerpt.slice(0, 700) : '',
        publisher,
        priority: feed.priority,
        imageCandidates: extractFeedImages(it),
      });
    }
    return out;
  } catch (e) {
    console.warn(`[feed] ${feed.name} failed: ${e?.message || e}`);
    return [];
  }
}

/** Resolve a news.google.com/rss/articles/... redirect link to the real publisher article URL. */
async function resolveGoogleNewsUrl(link) {
  try {
    if (!String(link || '').includes('news.google.com')) return link;
    const id = new URL(link).pathname.split('/').pop();
    if (!id) return link;
    const pageRes = await fetchWithRetry(`https://news.google.com/articles/${id}`, {
      headers: { 'user-agent': UA },
      timeoutMs: 8000,
    }, 1);
    if (!pageRes.ok) return link;
    const html = await pageRes.text();
    const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
    const ts = html.match(/data-n-a-ts="([^"]+)"/)?.[1];
    if (!sg || !ts) return link;
    const inner = JSON.stringify(['garturlreq', [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(ts), sg]);
    const body = 'f.req=' + encodeURIComponent(JSON.stringify([[['Fbv4je', inner, null, 'generic']]]));
    const r = await fetchWithRetry('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', 'user-agent': UA },
      timeoutMs: 8000,
    }, 1);
    if (!r.ok) return link;
    const t = await r.text();
    const arr = JSON.parse(t.split('\n\n')[1]);
    const url = JSON.parse(arr[0][2])[1];
    return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : link;
  } catch {
    return link;
  }
}

/** Resolve article page HTML to extract real URL, meta description, body paragraphs, and lead photos. */
async function resolveArticlePage(item) {
  let finalUrl = await resolveGoogleNewsUrl(item.link);
  let body = item.excerpt || '';
  let publisher = item.publisher || '';
  const images = [...(item.imageCandidates || [])];

  try {
    const res = await fetchWithRetry(finalUrl, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      redirect: 'follow',
      timeoutMs: 10000,
    }, 1);
    if (res.url && /^https?:\/\//i.test(res.url)) finalUrl = res.url;
    if (!res.ok) return { ...item, link: finalUrl, body, publisher, imageCandidates: images };
    const html = (await res.text()).slice(0, 250000);

    const meta = (prop) => {
      const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
      const m = html.match(re1) || html.match(re2);
      return m?.[1] ? decodeHtml(m[1]) : '';
    };

    const ogImg = meta('og:image') || meta('twitter:image');
    if (ogImg && /^https?:\/\//i.test(ogImg)) images.unshift(ogImg);

    const siteName = meta('og:site_name');
    if (!publisher && siteName) publisher = cleanPublisherName(siteName);

    // Prefer the fuller of og:description / meta description (og:description is often cut with "…").
    const descCands = [meta('og:description'), meta('description')]
      .map((d) => sanitizePosterText(stripNewsBoilerplate(d)))
      .filter(Boolean)
      .sort((a, b) => b.replace(/[…]+$|\.\.\.$/, '').length - a.replace(/[…]+$|\.\.\.$/, '').length);
    const ogDesc = descCands[0] || '';
    // Extract clean <p> paragraphs from the article. The tag name must be exactly "p":
    // a bare <p[^>]*> also matches SVG <path ...> and swallows the site header/nav text.
    const pMatches = [...html.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p\s*>/gi)]
      .map((m) => sanitizePosterText(stripNewsBoilerplate(decodeHtml(m[1]))))
      .filter((t) => t.length >= 30 && /[\u0A80-\u0AFF]/.test(t));

    const combinedBody = [ogDesc, ...pMatches.slice(0, 6)].filter(Boolean).join('\n');
    if (combinedBody.length > body.length) body = combinedBody.slice(0, 2500);
  } catch {
    // Non-fatal: keep RSS fields
  }

  return {
    ...item,
    link: finalUrl,
    publisher: cleanPublisherName(publisher),
    body,
    imageCandidates: [...new Set(images)],
  };
}

function buildCleanCaption(headline, summary, place, sourceName) {
  const cleanHead = sanitizeHeadline(headline);
  const cleanSum = sanitizePosterText(stripNewsBoilerplate(summary));
  const parts = [cleanHead];
  if (cleanSum && cleanSum.length > 25 && !isSimilarHeadline(cleanHead, cleanSum)) {
    parts.push('', cleanSum.slice(0, 420));
  }
  const srcLine = formatSourceLine(sourceName);
  parts.push(
    '',
    `📍 ${place} | તાજા અને વિશ્વસનીય સમાચાર માટે ફોલો કરો @at_this_time_kalavad`,
    ...(srcLine ? [srcLine] : []),
    '#AtThisTimeKalavad #Kalavad #Jamnagar #Saurashtra #GujaratNews'
  );
  return parts.join('\n');
}

// --- Direct Supabase REST helpers (used when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set) ---
async function supaRest(pathAndQuery, init = {}) {
  const res = await fetchWithRetry(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers: {
      apikey: SUPABASE_KEY,
      authorization: `Bearer ${SUPABASE_KEY}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Supabase REST ${pathAndQuery} HTTP ${res.status}: ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}

async function supaUploadStorage(bucket, objectPath, bytes, contentType) {
  const res = await fetchWithRetry(`${SUPABASE_URL}/storage/v1/object/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      authorization: `Bearer ${SUPABASE_KEY}`,
      'content-type': contentType,
      'x-upsert': 'true',
    },
    body: bytes,
  });
  if (!res.ok) throw new Error(`Supabase Storage upload HTTP ${res.status}`);
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${objectPath}`;
}

async function listRecentStories(limit = 300) {
  if (USE_DIRECT_SUPABASE) {
    return (await supaRest(`stories?select=id,title,link,published_at&order=id.desc&limit=${limit}`)) || [];
  }
  const r = await callAturBridge({ op: 'list_recent_stories', limit });
  return r.stories || [];
}

// Instagram-eligible posts: approved + not yet published (same filters as scripts/ig-autopublish.mjs), further limited to
// Kalavad stories published within the strict 24h window, active posts only, never the protected promo id 7.
const IG_READY_SELECT = 'id,headline,caption,frame_url,slides,status,ig_media_id,ig_published_at,active,stories!inner(published_at,kalavad)';

async function listReadyPostsForIg(limit = 5) {
  if (!USE_DIRECT_SUPABASE) {
    const r = await callAturBridge({ op: 'list_ig_ready_posts', limit });
    return r.posts || [];
  }
  const since = new Date(Date.now() - MAX_NEWS_AGE_HOURS * 3600 * 1000).toISOString();
  const until = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const rows = (await supaRest(
    `posts?select=${IG_READY_SELECT}&status=eq.approved&ig_media_id=is.null&ig_published_at=is.null&id=neq.7&active=not.is.false&stories.kalavad=eq.true&stories.published_at=gte.${encodeURIComponent(since)}&stories.published_at=lte.${encodeURIComponent(until)}&order=id.asc&limit=${limit}`
  )) || [];
  return rows;
}

async function markPostPublished({ postId, ig_media_id, ig_published_at }) {
  if (USE_DIRECT_SUPABASE) {
    await supaRest(`posts?id=eq.${encodeURIComponent(postId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ ig_media_id, ig_published_at }),
    });
  } else {
    await callAturBridge({ op: 'mark_ig_published', post_id: postId, ig_media_id, ig_published_at });
  }
}

async function main() {
  const startedAt = Date.now();
  const summary = {
    started_at: new Date(startedAt).toISOString(),
    dry_run: DRY_RUN,
    ig_live: isAutoPublishEnabled(),
    feeds_scanned: FEEDS.length,
    raw_items: 0,
    dropped: {
      duplicate: 0,
      missing_verified_source: 0,
      outside_24h_window: 0,
      outside_kalavad_taluka: 0,
      missing_article_body: 0,
      below_score: 0,
      other: 0,
    },
    accepted: [],
    ig_publish: null,
    auto_approve_enabled: isAutoApproveEnabled(),
  };

  // 1. Load recent stories from Supabase for strict deduplication
  let existingStories = [];
  if (!DRY_RUN || USE_DIRECT_SUPABASE) {
    try {
      existingStories = await listRecentStories(300);
    } catch (e) {
      if (!DRY_RUN) throw e;
      console.warn('[dedupe] dry-run without Supabase credentials; skipping remote dedupe list');
    }
  }
  const seenLinks = new Set(existingStories.map((s) => String(s.link || '').trim()));
  const seenTitles = existingStories.map((s) => String(s.title || ''));

  // 2. Fetch feeds in parallel
  const batches = await Promise.all(FEEDS.map(fetchRssFeed));
  const rawAll = batches.flat();
  summary.raw_items = rawAll.length;

  // Sort newest-first
  rawAll.sort((a, b) => (b.publishedMs - a.publishedMs) || (b.priority - a.priority));

  // 3. Dedupe + resolve article pages + run News Decision Engine
  const accepted = [];
  for (const raw of rawAll) {
    if (accepted.length >= LIMIT) break;
    if (!isFreshNews(raw.publishedMs, startedAt)) {
      summary.dropped.outside_24h_window++;
      continue;
    }
    if (seenLinks.has(raw.link) || seenTitles.some((t) => isSimilarHeadline(t, raw.title))) {
      summary.dropped.duplicate++;
      continue;
    }

    const item = await resolveArticlePage(raw);
    if (seenLinks.has(item.link)) {
      summary.dropped.duplicate++;
      continue;
    }

    const decision = evaluateNewsCandidate({
      title: item.title,
      summary: item.excerpt,
      body: item.body,
      publisher: item.publisher,
      link: item.link,
      publishedAt: item.publishedMs,
    }, { now: startedAt });

    if (!decision.isNews) {
      const k = decision.hardFailReason || 'below_score';
      if (k in summary.dropped) summary.dropped[k]++;
      else summary.dropped.other++;
      continue;
    }

    seenLinks.add(item.link);
    seenTitles.push(item.title);
    accepted.push({ item, decision });
  }

  // 4. Real-photo-first resolution + Slide 1 & Slide 2 rendering (with source on Slide 2 last line) + Supabase sync
  for (let i = 0; i < accepted.length; i++) {
    const { item, decision } = accepted[i];
    const cleanBody = sanitizePosterText(stripNewsBoilerplate(item.body || item.excerpt || ''), { collapse: false });

    const photoRes = await resolveArticlePhoto({
      candidates: item.imageCandidates,
      isNews: decision.isNews,
      headline: item.title,
      summary: cleanBody.slice(0, 420),
      body: cleanBody,
      publishedAt: item.publishedMs,
      fetchPhoto: defaultFetchPhoto,
      generateAiFallback: DRY_RUN
        ? null
        : ({ headline, summary: sum, body, publishedAt }) =>
            generateKalavadRefPhoto({ headline, summary: sum, body, publishedAt, kalavad: true }),
      dryRun: DRY_RUN,
    });

    const slug = `auto-${Date.now()}-${i + 1}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: item.title,
      summary: cleanBody.slice(0, 500),
      body: cleanBody,
      source: decision.sourceName,
      location: decision.place || 'કાલાવડ',
      publishedAt: item.publishedMs,
      photoBytes: photoRes.bytes || null,
      dryRun: DRY_RUN,
      uploadFn: USE_DIRECT_SUPABASE ? supaUploadStorage : null,
    });

    const caption = buildCleanCaption(item.title, cleanBody, decision.place || 'કાલાવડ', decision.sourceName);

    // Auto-approve ONLY fully verified stories (classifier, Kalavad taluka, 24h, verified source, no boilerplate,
    // clean Slide 1 + Slide 2 uploaded with a real/reference photo). Everything else stays 'draft'.
    const approval = decideAutoApproveStatus({
      decision,
      title: item.title,
      summary: cleanBody.slice(0, 500),
      body: cleanBody,
      caption,
      publisher: item.publisher || decision.sourceName,
      link: item.link,
      publishedAt: item.publishedMs,
      photoMode: photoRes.mode,
      frameUrl: posters.frame_url,
      slide2Url: posters.slide2_url,
      slide1Bytes: posters.bytes1,
      slide2Bytes: posters.bytes2,
      slide2Points: posters.slide2_points,
      renderFailed: !(posters.frame_url && posters.slide2_url),
      dryRun: DRY_RUN,
    }, process.env, startedAt);
    const postStatus = approval.status;

    let dbIds = { story_id: null, post_id: null };
    if (!DRY_RUN) {
      if (USE_DIRECT_SUPABASE) {
        const [stRow] = await supaRest('stories', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            title: item.title,
            excerpt: cleanBody.slice(0, 500),
            body: cleanBody,
            link: item.link,
            publisher: decision.sourceName,
            image_url: photoRes.url,
            published_at: item.publishedIso,
            tag: decision.place || 'કાલાવડ',
            place: decision.place || 'કાલાવડ',
            kalavad: true,
            kscore: decision.score,
            focus: decision.beat,
            category: decision.category,
            via: 'kalavad-auto',
          }),
        });
        const [pRow] = await supaRest('posts', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            story_id: stRow?.id,
            headline: item.title,
            summary: cleanBody.slice(0, 500),
            caption,
            hashtags: ['#AtThisTimeKalavad', '#Kalavad', '#Jamnagar', '#Saurashtra', '#GujaratNews'],
            keywords: [decision.place || 'કાલાવડ', decision.category],
            category: decision.category,
            focus: decision.beat,
            lang: 'gu',
            template: 'atm-v3',
            score: decision.score,
            status: postStatus,
            keyword: decision.place || 'કાલાવડ',
            location: decision.place || 'કાલાવડ',
            frame_url: posters.frame_url,
            slides: [posters.slide2_url],
            summarizer: 'kalavad-auto',
          }),
        });
        dbIds = { story_id: stRow?.id || null, post_id: pRow?.id || null };
      } else {
        const r = await callAturBridge({
          op: 'upsert_story_post',
          story: {
            title: item.title,
            excerpt: cleanBody.slice(0, 500),
            body: cleanBody,
            link: item.link,
            publisher: decision.sourceName,
            image_url: photoRes.url,
            published_at: item.publishedIso,
            tag: decision.place || 'કાલાવડ',
            place: decision.place || 'કાલાવડ',
            kalavad: true,
            kscore: decision.score,
            focus: decision.beat,
            category: decision.category,
            via: 'kalavad-auto',
          },
          post: {
            headline: item.title,
            summary: cleanBody.slice(0, 500),
            caption,
            hashtags: ['#AtThisTimeKalavad', '#Kalavad', '#Jamnagar', '#Saurashtra', '#GujaratNews'],
            keywords: [decision.place || 'કાલાવડ', decision.category],
            category: decision.category,
            focus: decision.beat,
            lang: 'gu',
            template: 'atm-v3',
            score: decision.score,
            status: postStatus,
            keyword: decision.place || 'કાલાવડ',
            location: decision.place || 'કાલાવડ',
            frame_url: posters.frame_url,
            slides: [posters.slide2_url],
            summarizer: 'kalavad-auto',
          },
        });
        dbIds = { story_id: r.story_id || null, post_id: r.post_id || null };
      }
    }

    summary.accepted.push({
      post_id: dbIds.post_id,
      story_id: dbIds.story_id,
      headline: item.title,
      source: decision.sourceName,
      place: decision.place,
      beat: decision.beat,
      score: decision.score,
      photo_mode: photoRes.mode,
      slide2_source_line: formatSourceLine(decision.sourceName),
      frame_url: posters.frame_url,
      slide2_url: posters.slide2_url,
      status: postStatus,
      auto_approve_reasons: approval.reasons,
    });
  }

  // 5. Instagram Graph API Auto-Publisher (strictly DRY-RUN unless IG_AUTOPUBLISH_ENABLED === 'true' + credentials)
  if (!SKIP_IG && !DRY_RUN) {
    const igSource = USE_DIRECT_SUPABASE ? 'supabase-direct' : 'atur-bridge';
    let ready = [];
    let listError = null;
    try {
      ready = await listReadyPostsForIg(Number(process.env.IG_MAX_POSTS_PER_RUN || 3));
    } catch (e) {
      listError = String(e?.message || e).slice(0, 300);
    }
    if (listError) {
      summary.ig_publish = { live: isAutoPublishEnabled(), dryRun: !isAutoPublishEnabled(), source: igSource, attempted: 0, published: 0, skipped: 0, error: listError };
    } else if (ready.length > 0) {
      summary.ig_publish = { source: igSource, ready_post_ids: ready.map((p) => p.id), ...(await publishBatch(ready, { onPublished: markPostPublished })) };
    } else {
      summary.ig_publish = {
        live: isAutoPublishEnabled(), dryRun: !isAutoPublishEnabled(), source: igSource, attempted: 0, published: 0, skipped: 0,
        note: 'No approved, unpublished Kalavad posts within the 24h window were waiting for Instagram.',
      };
    }
  } else {
    summary.ig_publish = { live: false, dryRun: true, skipped_stage: true };
  }

  summary.finished_at = new Date().toISOString();
  summary.duration_ms = Date.now() - startedAt;
  console.log(JSON.stringify(summary, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
    process.exit(1);
  });
}
