#!/usr/bin/env node
import { decodeNewsText, htmlToNewsText } from '../lib/html-entities.mjs';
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
import { callAturBridge, renderAndUploadPosters, generateKalavadRefPhoto, uploadPhotoBytes } from './atur-bridge-client.mjs';
import { sanitizeHeadline, sanitizePosterText, stripNewsBoilerplate } from '../lib/gujarati-text.mjs';
import { MAX_NEWS_AGE_HOURS, isFreshNews, skipReason } from '../lib/news-age.mjs';
import { evaluateNewsCandidate, cleanPublisherName } from '../lib/news-engine.mjs';
import { resolveArticlePhoto, defaultFetchPhoto } from '../lib/real-photo.mjs';

import { checkSourcePhotoBranding } from '../lib/photo-branding.mjs';
import { generateSubjectPhoto } from '../lib/ai-photo-subject.mjs';
import { summarizeSlide2Bullets, extractMainArticle } from '../lib/slide2-summary.mjs';
import { Resvg as SubjectResvg } from '@resvg/resvg-js';

function isNoContentItem(post) {
  const q = String(post?.queue || post?.validation?.queue || post?.flags?.queue || '').toLowerCase();
  return /no[_ -]?content/.test(q) || /ન્યૂઝ કન્ટેન્ટ નથી/.test(String(post?.queue_label || post?.admin_queue || ''));
}

async function sourcePhotoCheck(bytes, url) {
  const v = await checkSourcePhotoBranding({ url, bytes });
  return { flagged: !!v.reject, reasons: [v.reason].filter(Boolean) };
}

async function subjectFallback({ headline, summary, body }) {
  const gen = await generateSubjectPhoto({ headline, body: body || summary || '' });
  if (gen.mode === 'ai-fallback' && gen.bytes) return { bytes: gen.bytes, beat: gen.beat };
  // A topic-graphic card (dark "AT THIS TIME" placeholder) is not a subject photo: never treat it as an AI fallback.
  return null;
}

/** Store generated fallback photo bytes so the publish-time re-render (which reads stories.image_url) keeps the photo. */
async function persistFallbackPhoto(photoRes, slug) {
  if (!photoRes || photoRes.mode !== 'ai-fallback' || photoRes.url || !photoRes.bytes || DRY_RUN) return photoRes;
  try {
    const url = await uploadPhotoBytes(photoRes.bytes, slug, false);
    if (url && /^https:\/\//i.test(url)) photoRes.url = url;
  } catch (e) {
    console.error('[photo] fallback upload failed:', String(e?.message || e).slice(0, 160));
  }
  return photoRes;
}

const SENSITIVE_HOLD_RE = /આપઘાત|આત્મહત્યા|ગળેફાંસો|ગળાફાંસો|suicide/i;
/** Suicide reports stay drafts for Deep to decide; no AI image is generated for them. */
function isSensitiveHold(post) {
  return SENSITIVE_HOLD_RE.test(`${post?.headline || ''} ${post?.story_title || ''}`);
}

async function refetchMainArticle(link) {
  if (!link || !/^https?:/i.test(link)) return '';
  try {
    const res = await fetchArticleHtml(link, { timeoutMs: 15000 });
    const html = typeof res === 'string' ? res : (res?.html || '');
    if (!html) return '';
    const paras = extractArticleParagraphs(html, (t) => sanitizePosterText(stripNewsBoilerplate(t)));
    return extractMainArticle(paras.join('\n'));
  } catch {
    return '';
  }
}

async function slide2PointsFor(headline, article) {
  const sum = await summarizeSlide2Bullets({ headline, article });
  return sum;
}

import { formatSourceLine } from '../lib/slide2.mjs';
import { isAutoPublishEnabled, publishBatch } from '../lib/ig-autopublish.mjs';
import { isAutoApproveEnabled, decideAutoApproveStatus } from '../lib/auto-approve.mjs';
import {
  GOOGLE_NEWS_FEEDS,
  PUBLISHER_RSS_FEEDS,
  LISTING_SOURCES,
  MOBILE_UA,
  fetchArticleHtml,
  extractArticleParagraphs,
  extractPageTitle,
  extractPagePublishedMs,
  parseDivyaListing,
  parseNewsSitemap,
  parseUrlSitemap,
  looksKalavadRelated,
} from '../lib/kalavad-sources.mjs';
import fsSync from 'node:fs';
import {
  findPublishedIncident, loadPublishedIncidents, itemIncident, postIncident,
  filterPublishedIncidents, isNewDevelopment, callPublishedIncidentService,
} from './published-incident-dedupe.mjs';

function publishedIncidentSource() {
  return { callBridge: callAturBridge, direct: USE_DIRECT_SUPABASE ? supaRest : null };
}

const args = process.argv.slice(2);
const argNum = (name, def) => {
  const m = args.find((a) => a.startsWith(`--${name}=`));
  return m ? Math.max(1, Number(m.split('=')[1]) || def) : def;
};
const DRY_RUN = args.includes('--dry-run') || String(process.env.PIPELINE_DRY_RUN || '').toLowerCase() === 'true';
const SKIP_IG = args.includes('--skip-ig');
const LIMIT = argNum('limit', Number(process.env.PIPELINE_LIMIT || 5));
const SCAN_BUDGET_MS = Number(process.env.PIPELINE_SCAN_BUDGET_MS || 7 * 60 * 1000);
try { process.stdout._handle?.setBlocking?.(true); process.stderr._handle?.setBlocking?.(true); } catch {}

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const USE_DIRECT_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const FEEDS = [...GOOGLE_NEWS_FEEDS, ...PUBLISHER_RSS_FEEDS];
const KALAVAD_TERMS = (() => {
  try {
    const model = JSON.parse(fsSync.readFileSync(new URL('../config/kalavad-news-engine.json', import.meta.url), 'utf8'));
    return [...(model.kalavad_aliases || []), ...(model.villages || []).flatMap((v) => [v.gu, v.en])].filter((t) => t && String(t).length >= 4);
  } catch {
    return ['કાલાવડ', 'kalavad'];
  }
})();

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
  return htmlToNewsText(s || '');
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
      const publisher = cleanPublisherName(decodeNewsText(rawSource));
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
        broadScope: !!feed.broadScope,
        imageCandidates: extractFeedImages(it),
      });
    }
    return out;
  } catch (e) {
    console.warn(`[feed] ${feed.name} failed: ${e?.message || e}`);
    return [];
  }
}


/** Fetch a publisher listing / sitemap page and return normalized feed items. */
async function fetchListingSource(source) {
  try {
    const res = await fetchArticleHtml(source.url, { timeoutMs: 15000 });
    if (!res.ok) {
      console.warn(`[listing] ${source.name} HTTP ${res.status}`);
      return [];
    }
    let items = [];
    if (source.kind === 'divya-listing') items = parseDivyaListing(res.html, source);
    else if (source.kind === 'news-sitemap') items = parseNewsSitemap(res.html, source);
    else if (source.kind === 'url-sitemap') items = parseUrlSitemap(res.html, source);
    // Broad Jamnagar/Gujarat listings: keep only items that name Kalavad or a Kalavad taluka village
    // (URL-sitemap items have no title yet, so they are matched on the English URL slug).
    items = items.filter((it) => looksKalavadRelated(it, KALAVAD_TERMS));
    return items;
  } catch (e) {
    console.warn(`[listing] ${source.name} failed: ${e?.message || e}`);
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
    const res = await fetchArticleHtml(finalUrl, { timeoutMs: 12000 });
    if (res.url && /^https?:\/\//i.test(res.url)) finalUrl = res.url;
    if (!res.ok) return { ...item, link: finalUrl, body, publisher, imageCandidates: images, fetchStatus: res.status };
    const html = res.html.slice(0, 600000);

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

    // Sitemap items without a title: take the publisher headline from the article page.
    let title = item.title;
    if (!title || item.titleFromPage) {
      const pt = sanitizeHeadline(stripPublisherSuffix(extractPageTitle(html), publisher));
      if (pt) title = pt;
    }
    let publishedMs = item.publishedMs;
    if (item.titleFromPage) {
      const pm = extractPagePublishedMs(html);
      if (pm) publishedMs = pm;
    }

    // Prefer the fuller of og:description / meta description (og:description is often cut with "…").
    const descCands = [meta('og:description'), meta('description')]
      .map((d) => sanitizePosterText(stripNewsBoilerplate(d)))
      .filter((d) => d && !/^(divyabhaskar|divya bhaskar)$/i.test(d.trim()))
      .sort((a, b) => b.replace(/[…]+$|\.\.\.$/, '').length - a.replace(/[…]+$|\.\.\.$/, '').length);
    const ogDesc = descCands[0] || '';
    // Extract clean paragraphs (<br>-separated blocks split; JSON templateContent fallback).
    const pMatches = extractArticleParagraphs(html, (t) => sanitizePosterText(stripNewsBoilerplate(t)));

    const paraText = pMatches.slice(0, 12).join('\n');
    const combinedBody = paraText.length >= 200 ? paraText : [ogDesc, paraText].filter(Boolean).join('\n');
    if (combinedBody.length > body.length) body = combinedBody.slice(0, 4000);
    return {
      ...item,
      title,
      publishedMs,
      publishedIso: new Date(publishedMs).toISOString(),
      link: finalUrl,
      publisher: cleanPublisherName(publisher),
      body,
      articleDescription: ogDesc,
      imageCandidates: [...new Set(images)],
    };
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

export function buildCleanCaption(headline, summary, place, sourceName) {
  const cleanHead = sanitizeHeadline(decodeNewsText(headline, { collapse: true }));
  summary = decodeNewsText(summary);
  place = decodeNewsText(place);
  const cleanSum = sanitizePosterText(stripNewsBoilerplate(summary));
  const parts = [cleanHead];
  if (cleanSum && cleanSum.length > 25 && !isSimilarHeadline(cleanHead, cleanSum)) {
    parts.push('', cleanSum.slice(0, 420));
  }
  const srcLine = formatSourceLine(decodeNewsText(sourceName));
  parts.push(
    '',
    `📍 ${place} | તાજા અને વિશ્વસનીય સમાચાર માટે ફોલો કરો @at_this_time_kalavad`,
    ...(srcLine ? [srcLine] : []),
    '#AtThisTimeKalavad #Kalavad #Jamnagar #Saurashtra #GujaratNews'
  );
  return decodeNewsText(parts.join('\n'));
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
    const rows = (await supaRest(`stories?select=id,title,link,published_at&order=id.desc&limit=${limit}`)) || [];
    // Also include stories already published to Instagram before the wipe (private.ig_published_links, via atur-bridge).
    try {
      const b = await callAturBridge({ op: 'list_recent_stories', limit: 1 });
      const seen = new Set(rows.map((s) => String(s.link || '').trim()));
      for (const s of b.stories || []) if (s.link && !seen.has(String(s.link).trim()) && s.published_at && !('place' in s)) rows.push(s);
    } catch { /* bridge unavailable: fall back to current stories only */ }
    return rows;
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


async function slideLooksComplete(url) {
  if (!url || !/^https:\/\//i.test(String(url))) return { ok: false, bytes: 0 };
  try {
    const res = await fetch(String(url), { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return { ok: false, bytes: 0 };
    const buf = Buffer.from(await res.arrayBuffer());
    const jpeg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
    const png = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50;
    return { ok: (jpeg || png) && buf.length >= 20000, bytes: buf.length };
  } catch {
    return { ok: false, bytes: 0 };
  }
}

async function fetchPhotoBytes(url) {
  if (!url || !/^https:\/\//i.test(String(url))) return null;
  try {
    const res = await fetch(String(url), { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 1000 ? buf : null;
  } catch {
    return null;
  }
}

// Re-evaluate fresh drafts created by any ingestion path (discovery sync, scouts, or a failed insert).
// Untouched drafts only. Editor rejections and manual edits are never changed.
async function reevaluateFreshDrafts(summary) {
  const out = [];
  if (DRY_RUN) {
    summary.draft_reeval = { skipped: 'dry_run' };
    return;
  }
  let drafts = [];
  try {
    const r = await callAturBridge({ op: 'list_fresh_drafts' });
    drafts = r.posts || [];
  } catch (e) {
    summary.draft_reeval = { error: String(e?.message || e).slice(0, 240) };
    return;
  }
  let publishedIncidents = [];
  if (drafts.length) {
    try {
      publishedIncidents = await loadPublishedIncidents(publishedIncidentSource());
    } catch (e) {
      // Leave drafts untouched if published history cannot be checked.
      summary.draft_reeval = { error: 'published_incident_check_failed: ' + String(e?.message || e).slice(0, 200) };
      return;
    }
  }
  for (const post of drafts) {
    if (Number(post.id) === 7) continue;
    const publishedDuplicate = findPublishedIncident(postIncident(post), publishedIncidents);
    if (publishedDuplicate) {
      try {
        await callAturBridge({ op: 'set_auto_status', post_id: post.id, status: 'rejected' });
        out.push({ id: post.id, action: 'rejected', reasons: ['duplicate_published_incident'], duplicate_of: publishedDuplicate.published_post_id });
      } catch (e) {
        out.push({ id: post.id, action: 'update_failed', error: String(e?.message || e).slice(0, 180), reasons: ['duplicate_published_incident'] });
      }
      continue;
    }
    const title = post.headline || post.story_title || '';
    if (isNoContentItem(post)) { out.push({ id: post.id, action: 'skipped_no_content' }); continue; }
    let body = sanitizePosterText(stripNewsBoilerplate(post.story_body || post.summary || ''), { collapse: false });
    const refetchedBody = await refetchMainArticle(post.story_link);
    // Prefer the refetched main article whenever it is a real article: a stored body can be longer only because it
    // contains sidebar / related headlines (which can name a different place).
    if (refetchedBody && refetchedBody.length >= 200) body = refetchedBody;
    else if (refetchedBody && refetchedBody.length > body.length + 40) body = refetchedBody;
    const summaryText = sanitizePosterText(stripNewsBoilerplate(post.summary || body.slice(0, 500)));
    const caption = sanitizePosterText(stripNewsBoilerplate(post.caption || ''));
    const decision = evaluateNewsCandidate({
      title,
      summary: summaryText,
      body,
      publisher: post.story_publisher,
      link: post.story_link,
      publishedAt: post.story_published_at,
    });
    let frameUrl = post.frame_url;
    let slide2Url = Array.isArray(post.slides) ? post.slides[0] : null;
    let s1 = await slideLooksComplete(frameUrl);
    let s2 = await slideLooksComplete(slide2Url);
    let rerendered = false;
    const sensitiveHold = isSensitiveHold(post);
    let draftPhotoMode = 'branded-frame';
    let draftPhotoUrl = post.story_image_url || null;
    const draftSlide2 = decision.isNews === true ? await slide2PointsFor(title, body) : { ok: false, points: [] };
    if (decision.isNews === true && !sensitiveHold) {
      try {
        let photoBytes = await fetchPhotoBytes(post.story_image_url);
        if (photoBytes) {
          const brand = await checkSourcePhotoBranding({ url: post.story_image_url, bytes: photoBytes, skip: isNoContentItem(post) });
          if (brand.reject) photoBytes = null;
        }
        if (photoBytes) draftPhotoMode = 'real';
        if (!photoBytes) {
          const fb = await subjectFallback({ headline: title, summary: summaryText, body });
          photoBytes = fb?.bytes || null;
          if (photoBytes) {
            draftPhotoMode = 'ai-fallback';
            const saved = await persistFallbackPhoto({ mode: 'ai-fallback', url: null, bytes: photoBytes }, `auto-reeval-photo-${post.id}-${Date.now()}`);
            if (saved.url) {
              draftPhotoUrl = saved.url;
              try { await callAturBridge({ op: 'update_post', post_id: post.id, story_image_url: saved.url }); } catch { /* publish guard still blocks a missing photo */ }
            } else {
              draftPhotoMode = 'branded-frame';
            }
          }
        }
        const posters = await renderAndUploadPosters({
          slug: `auto-reeval-${post.id}-${Date.now()}`,
          headline: title,
          summary: summaryText,
          body,
          slide2: draftSlide2.ok ? { points: draftSlide2.points } : undefined,
          source: decision.sourceName || post.story_publisher,
          location: decision.place || post.location || 'કાલાવડ',
          publishedAt: post.story_published_at,
          photoBytes,
          postId: post.id,
          uploadFn: USE_DIRECT_SUPABASE ? supaUploadStorage : null,
        });
        if (posters.frame_url && posters.slide2_url) {
          frameUrl = posters.frame_url;
          slide2Url = posters.slide2_url;
          s1 = { ok: true, bytes: posters.bytes1 || 30000 };
          s2 = { ok: true, bytes: posters.bytes2 || 30000 };
          rerendered = true;
        }
      } catch (e) {
        out.push({ id: post.id, action: 'render_failed', error: String(e?.message || e).slice(0, 180) });
      }
    }
    const approval = decideAutoApproveStatus({
      decision,
      title,
      summary: summaryText,
      body,
      caption,
      publisher: post.story_publisher,
      link: post.story_link,
      publishedAt: post.story_published_at,
      photoMode: draftPhotoUrl ? draftPhotoMode : 'branded-frame',
      frameUrl,
      slide2Url,
      slide1Bytes: s1.bytes || null,
      slide2Bytes: s2.bytes || null,
      renderFailed: !(s1.ok && s2.ok),
      slide2Points: draftSlide2.ok ? draftSlide2.points : undefined,
      status: post.status,
    });
    if (sensitiveHold && approval.approved) {
      approval.approved = false;
      approval.reasons = [...(approval.reasons || []), 'sensitive_hold_for_editor'];
    }
    const outside = decision.hardFailReason === 'outside_kalavad_taluka' || (approval.reasons || []).some((x) => String(x).includes('outside_kalavad') || String(x).includes('recheck_failed:outside_kalavad'));
    let action = 'left_draft';
    try {
      if (outside) {
        await callAturBridge({ op: 'set_auto_status', post_id: post.id, status: 'rejected', body, summary: summaryText, caption });
        action = 'rejected';
      } else if (approval.approved) {
        await callAturBridge({
          op: 'set_auto_status',
          post_id: post.id,
          status: 'approved',
          body,
          summary: summaryText,
          caption,
          frame_url: rerendered ? frameUrl : undefined,
          slides: rerendered ? [slide2Url] : undefined,
        });
        action = 'approved';
      }
    } catch (e) {
      action = 'update_failed';
      out.push({ id: post.id, action, error: String(e?.message || e).slice(0, 180), reasons: approval.reasons });
      continue;
    }
    out.push({ id: post.id, action, rerendered, reasons: approval.reasons, taluka: decision.hardFailReason || decision.place || '' });
  }
  summary.draft_reeval = out;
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
  let publishedIncidents = [];
  if (!DRY_RUN || USE_DIRECT_SUPABASE) {
    try {
      publishedIncidents = await loadPublishedIncidents(publishedIncidentSource());
    } catch (e) {
      if (!DRY_RUN) throw e;
      console.warn('[dedupe] dry-run could not load published Instagram incidents');
    }
  }
  const seenLinks = new Set([...existingStories, ...publishedIncidents].map((s) => String(s.link || '').trim()).filter(Boolean));
  const seenTitles = existingStories.map((s) => String(s.title || ''));
  const similarSeenTitle = (title) => seenTitles.some((t) => isSimilarHeadline(t, title) && !isNewDevelopment(title, t));
  summary.duplicate_published_incidents = [];

  // 2. Fetch feeds in parallel
  const batches = await Promise.all([...FEEDS.map(fetchRssFeed), ...LISTING_SOURCES.map(fetchListingSource)]);
  console.error('[pipeline] feeds fetched in', Math.round((Date.now() - startedAt) / 1000), 's');
  const rawAll = batches.flat();
  summary.feeds_scanned = FEEDS.length + LISTING_SOURCES.length;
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
    if (seenLinks.has(raw.link) || similarSeenTitle(raw.title)) {
      summary.dropped.duplicate++;
      continue;
    }
    // Statewide publisher RSS (TV9, GSTV, News18, ABP) is not a Kalavad query.
    // Skip the article-page fetch unless the title, excerpt or URL already names Kalavad or a taluka village.
    // Google News article links hide the publisher URL, so a statewide story can still cost a slow article fetch.
    // Skip resolving any item whose title, excerpt and URL do not already name Kalavad or a taluka village.
    const googleNewsLink = String(raw.link || '').includes('news.google.com');
    if ((raw.broadScope || googleNewsLink) && !looksKalavadRelated({ title: `${raw.title || ''} ${raw.excerpt || ''}`, link: raw.link }, KALAVAD_TERMS)) {
      summary.dropped.not_kalavad_feed_item = (summary.dropped.not_kalavad_feed_item || 0) + 1;
      continue;
    }
    // Keep enough of the 15-minute job for draft re-check, the AI pre-post check and publishing.
    if (Date.now() - startedAt > SCAN_BUDGET_MS) {
      summary.scan_budget_reached = true;
      console.error('[pipeline] scan budget reached; continuing to draft re-check and publish');
      break;
    }

    const item = await resolveArticlePage(raw);
    // Every ingestion path saves decoded plain text, preserving paragraph breaks.
    for (const field of ['excerpt', 'publisher']) {
      if (item[field] != null) item[field] = sanitizePosterText(decodeNewsText(item[field], { collapse: true }));
    }
    if (item.body != null) item.body = sanitizePosterText(stripNewsBoilerplate(decodeNewsText(item.body)), { collapse: false });
    item.title = sanitizeHeadline(decodeNewsText(item.title || '', { collapse: true }));
    // Sitemap lastmod can differ from the real publish time; re-check the strict 24h window after resolving.
    if (!isFreshNews(item.publishedMs, startedAt)) {
      summary.dropped.outside_24h_window++;
      continue;
    }
    if (!item.title) {
      summary.dropped.other++;
      continue;
    }
    if (similarSeenTitle(item.title)) {
      summary.dropped.duplicate++;
      continue;
    }
    if (seenLinks.has(item.link)) {
      summary.dropped.duplicate++;
      continue;
    }

    const decision = evaluateNewsCandidate({
      title: item.title,
      summary: item.excerpt,
      body: item.body,
      articleDescription: [item.articleDescription || '', raw.excerpt || ''].filter(Boolean).join(String.fromCharCode(10)),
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

    const publishedDuplicate = findPublishedIncident(itemIncident(item, decision), publishedIncidents);
    if (publishedDuplicate) {
      summary.dropped.duplicate++;
      summary.duplicate_published_incidents.push({ title: item.title, link: item.link, duplicate_of: publishedDuplicate.published_post_id });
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
      checkWatermark: sourcePhotoCheck,
      generateAiFallback: DRY_RUN || isSensitiveHold({ headline: item.title }) ? null : subjectFallback,
      dryRun: DRY_RUN,
    });
    await persistFallbackPhoto(photoRes, `auto-photo-${Date.now()}`);

    const slide2Sum = await slide2PointsFor(item.title, cleanBody);
    let slide2Points = slide2Sum.ok ? slide2Sum.points : null;
    if (!slide2Points) {
      const refetched = await refetchMainArticle(item.link);
      if (refetched) {
        const again = await slide2PointsFor(item.title, refetched);
        if (again.ok) slide2Points = again.points;
      }
    }

    const slug = `auto-${Date.now()}-${i + 1}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: item.title,
      summary: cleanBody.slice(0, 500),
      body: cleanBody,
      slide2: slide2Points ? { points: slide2Points } : undefined,
      source: decision.sourceName,
      location: decision.place || 'કાલાવડ',
      publishedAt: item.publishedMs,
      photoBytes: photoRes.bytes || null,
      dryRun: DRY_RUN,
      uploadFn: USE_DIRECT_SUPABASE ? supaUploadStorage : null,
    });

    const caption = buildCleanCaption(item.title, cleanBody, decision.place || 'કાલાવડ', decision.sourceName);

    // Final approval check in case the same incident was published during rendering.
    let lateDuplicate = null;
    if (!DRY_RUN) {
      publishedIncidents = await loadPublishedIncidents(publishedIncidentSource());
      lateDuplicate = findPublishedIncident(itemIncident(item, decision), publishedIncidents);
    }
    if (lateDuplicate) {
      summary.dropped.duplicate++;
      summary.duplicate_published_incidents.push({ title: item.title, link: item.link, duplicate_of: lateDuplicate.published_post_id });
      continue;
    }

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

  await reevaluateFreshDrafts(summary);

  // 5. Instagram Graph API Auto-Publisher (strictly DRY-RUN unless IG_AUTOPUBLISH_ENABLED === 'true' + credentials)
  if (!SKIP_IG && !DRY_RUN) {
    const igSource = USE_DIRECT_SUPABASE ? 'supabase-direct' : 'atur-bridge';
    let ready = [];
    let listError = null;
    try {
      const runLimit = Number(process.env.IG_MAX_POSTS_PER_RUN || 3);
      ready = await listReadyPostsForIg(Math.max(runLimit, Math.min(10, runLimit + 5)));
      if (ready.length) {
        const checked = await filterPublishedIncidents(ready, {
          ...publishedIncidentSource(),
          reject: isAutoPublishEnabled() ? async (post, match) => {
            await callPublishedIncidentService({ op: 'reject_duplicate', post_id: post.id, duplicate_of: match.published_post_id });
          } : null,
        });
        ready = checked.ready.slice(0, runLimit);
        summary.ig_duplicate_incidents = checked.duplicates;
      }
    } catch (e) {
      ready = [];
      listError = String(e?.message || e).slice(0, 300);
    }
    let publishedToday = 0;
    let dailyError = null;
    try {
      const d = await callAturBridge({ op: 'ig_published_today' });
      publishedToday = Number(d.published_today || 0);
    } catch (e) {
      dailyError = String(e?.message || e).slice(0, 200);
    }
    const dailyLimit = 7;
    const remainingToday = Math.max(0, dailyLimit - publishedToday);
    if (dailyError) {
      summary.ig_publish = { live: isAutoPublishEnabled(), dryRun: !isAutoPublishEnabled(), source: igSource, attempted: 0, published: 0, skipped: 0, error: 'daily_count_failed: ' + dailyError };
    } else if (remainingToday <= 0) {
      summary.ig_publish = { live: isAutoPublishEnabled(), dryRun: !isAutoPublishEnabled(), source: igSource, attempted: 0, published: 0, skipped: ready.length, published_today: publishedToday, daily_limit: dailyLimit, note: 'Daily Instagram limit of 7 posts reached for this IST day; auto-posting resumes on the next IST day.' };
    } else if (listError) {
      summary.ig_publish = { live: isAutoPublishEnabled(), dryRun: !isAutoPublishEnabled(), source: igSource, attempted: 0, published: 0, skipped: 0, error: listError };
    } else if (ready.length > 0) {
      const batch = ready.slice(0, remainingToday);
      try {
        summary.ig_publish = { source: igSource, published_today: publishedToday, daily_limit: dailyLimit, ready_post_ids: batch.map((p) => p.id), ...(await publishBatch(batch, { onPublished: markPostPublished, maxPerRun: Math.min(Number(process.env.IG_MAX_POSTS_PER_RUN || 3), remainingToday) })) };
      } catch (e) {
        summary.ig_publish = { source: igSource, published_today: publishedToday, daily_limit: dailyLimit, attempted: batch.length, published: 0, error: String(e?.message || e).slice(0, 300) };
      }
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
