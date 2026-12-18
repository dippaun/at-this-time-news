#!/usr/bin/env node
/**
 * scripts/atur-live-news.mjs
 * Live genuine Gujarati news scout for AT THIS TIME KALAVAD.
 * Fetches genuine live feeds (Kalavad / Jamnagar / Rajkot / Saurashtra / Gujarat),
 * sorts strictly newest-first by real published_at, filters stale/duplicate/junk,
 * resolves clean non-watermarked photos (POSTER_MODE=template: article -> translated free stock -> branded frame),
 * renders official Slide 1 + Slide 2 posters with atmDate(), uploads to Supabase 'posters' bucket,
 * and inserts directly into public.stories + public.posts (status: 'draft').
 *
 * Usage:
 *   node scripts/atur-live-news.mjs [--limit 6] [--dry-run] [--request-id <uuid>]
 */
import path from 'path';
import { createRequire } from 'module';
import { XMLParser } from 'fast-xml-parser';
import {
  callAturBridge,
  renderAndUploadPosters,
  stripPublisherSuffix,
  sanitizePublicGujarati,
} from './atur-bridge-client.mjs';

process.env.POSTER_MODE = 'template';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true });
const { resolvePosterPhoto } = jiti(path.join(root, 'lib', 'poster-photo.ts'));

const args = process.argv.slice(2);
const argVal = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const LIMIT = Math.max(1, Math.min(20, Number(argVal('--limit', '6')) || 6));
const DRY_RUN = args.includes('--dry-run');
const REQUEST_ID = argVal('--request-id', null);

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const MAX_AGE_MS = 48 * 3600 * 1000;

// Genuine live Gujarati news RSS feeds (Kalavad / Jamnagar / Rajkot / Saurashtra / Gujarat)
const FEEDS = [
  { name: 'Google News GU Kalavad', focus: 'local', place: 'કાલાવડ', priority: 100, url: 'https://news.google.com/rss/search?q=' + encodeURIComponent('કાલાવડ સમાચાર when:2d') + '&hl=gu&gl=IN&ceid=IN:gu' },
  { name: 'Google News GU Jamnagar', focus: 'local', place: 'જામનગર', priority: 90, url: 'https://news.google.com/rss/search?q=' + encodeURIComponent('જામનગર સમાચાર when:2d') + '&hl=gu&gl=IN&ceid=IN:gu' },
  { name: 'Google News GU Rajkot Saurashtra', focus: 'local', place: 'સૌરાષ્ટ્ર', priority: 80, url: 'https://news.google.com/rss/search?q=' + encodeURIComponent('રાજકોટ OR સૌરાષ્ટ્ર સમાચાર when:2d') + '&hl=gu&gl=IN&ceid=IN:gu' },
  { name: 'Google News GU Market Yard Farmers', focus: 'agri', place: 'સૌરાષ્ટ્ર', priority: 75, url: 'https://news.google.com/rss/search?q=' + encodeURIComponent('સૌરાષ્ટ્ર ખેડૂત OR માર્કેટ યાર્ડ ભાવ when:2d') + '&hl=gu&gl=IN&ceid=IN:gu' },
  { name: 'Google News GU Gujarat Latest', focus: 'state', place: 'ગુજરાત', priority: 70, url: 'https://news.google.com/rss/search?q=' + encodeURIComponent('ગુજરાત તાજા સમાચાર when:2d') + '&hl=gu&gl=IN&ceid=IN:gu' },
  { name: 'Divya Bhaskar Gujarat', focus: 'state', place: 'ગુજરાત', priority: 85, url: 'https://www.divyabhaskar.co.in/rss-v1--category-1035.xml' },
  { name: 'Divya Bhaskar Rajkot', focus: 'local', place: 'રાજકોટ', priority: 88, url: 'https://www.divyabhaskar.co.in/rss-v1--category-1037.xml' },
  { name: 'Divya Bhaskar Jamnagar', focus: 'local', place: 'જામનગર', priority: 92, url: 'https://www.divyabhaskar.co.in/rss-v1--category-4587.xml' },
  { name: 'TV9 Gujarati Gujarat', focus: 'state', place: 'ગુજરાત', priority: 75, url: 'https://www.tv9gujarati.com/gujarat/feed' },
];

const JUNK_RE = /(રાશિફળ|ભવિષ્યફળ|જ્યોતિષ|horoscope|astrology|dream11|fantasy|satta|matka|lottery|viral video|reel viral|બોલિવૂડ|bollywood|bigg boss|અભિનેત્રી|અભિનેતા|સેક્સી|બિકીની|quiz|પઝલ)/i;
const GU_RE = /[\u0A80-\u0AFF]/;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function normTokens(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\u0A80-\u0AFFa-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function similarTitle(a, b) {
  const ta = new Set(normTokens(a));
  const tb = new Set(normTokens(b));
  if (!ta.size || !tb.size) return false;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  const ratio = common / Math.min(ta.size, tb.size);
  return ratio >= 0.65;
}

function detectPlace(text, fallback) {
  const s = String(text || '');
  if (/કાલાવડ|kalavad/i.test(s)) return 'કાલાવડ';
  if (/જામનગર|jamnagar/i.test(s)) return 'જામનગર';
  if (/રાજકોટ|rajkot/i.test(s)) return 'રાજકોટ';
  if (/ધ્રોલ|જોડિયા|જામજોધપુર|લાલપુર/i.test(s)) return 'જામનગર';
  if (/ગોંડલ|જેતપુર|મોરબી|જૂનાગઢ|પોરબંદર|અમરેલી|ભાવનગર|સૌરાષ્ટ્ર/i.test(s)) return 'સૌરાષ્ટ્ર';
  return fallback || 'ગુજરાત';
}

function detectCategory(text, focus) {
  const s = String(text || '');
  if (/ખેડૂત|ખેતી|યાર્ડ|મગફળી|કપાસ|જીરું|પાક|સિંચાઈ|માવઠું|વરસાદ/.test(s)) return { focus: 'agri', category: 'Agriculture' };
  if (/પોલીસ|હત્યા|ચોરી|દરોડા|અકસ્માત|અપરાધ|ધરપકડ|દારૂ|જુગાર/.test(s)) return { focus: 'local', category: 'Crime' };
  if (/શાળા|કોલેજ|પરીક્ષા|વિદ્યાર્થી|શિક્ષણ|યુનિવર્સિટી/.test(s)) return { focus: 'local', category: 'Education' };
  if (/હોસ્પિટલ|આરોગ્ય|ડોક્ટર|દવા|રોગ/.test(s)) return { focus: 'local', category: 'Health' };
  if (/વરસાદ|વાવાઝોડું|ઠંડી|ગરમી|હવામાન/.test(s)) return { focus: 'local', category: 'Weather' };
  if (/ભાજપ|કોંગ્રેસ|આપ|મંત્રી|મુખ્યમંત્રી|ચૂંટણી|વિધાનસભા/.test(s)) return { focus: 'state', category: 'Politics' };
  return { focus: focus || 'local', category: 'Local' };
}

function extractImageFromItem(item) {
  const cands = [];
  const mc = item['media:content'];
  if (Array.isArray(mc)) {
    for (const m of mc) if (m?.['@_url']) cands.push(m['@_url']);
  } else if (mc?.['@_url']) {
    cands.push(mc['@_url']);
  }
  const mt = item['media:thumbnail'];
  if (mt?.['@_url']) cands.push(mt['@_url']);
  const enc = item.enclosure;
  if (enc?.['@_url']) cands.push(enc['@_url']);
  const desc = String(item.description || '');
  const m = desc.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (m?.[1]) cands.push(m[1]);
  return cands.filter((u) => /^https?:\/\//i.test(u) && !/news\.google\.com|googleusercontent\.com\/s2/i.test(u));
}

async function fetchFeed(feed) {
  try {
    const r = await fetch(feed.url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return [];
    const xml = await r.text();
    const parsed = parser.parse(xml);
    const channel = parsed?.rss?.channel || parsed?.feed;
    const rawItems = channel?.item || channel?.entry || [];
    const list = Array.isArray(rawItems) ? rawItems : [rawItems];
    const out = [];
    for (const it of list) {
      if (!it) continue;
      const rawTitle = typeof it.title === 'object' ? (it.title['#text'] || '') : String(it.title || '');
      const title = stripPublisherSuffix(sanitizePublicGujarati(rawTitle));
      const link = typeof it.link === 'object' ? (it.link['@_href'] || it.link['#text'] || '') : String(it.link || '');
      const pubRaw = it.pubDate || it.published || it.updated || '';
      const pubMs = Date.parse(String(pubRaw));
      if (!title || !link || !Number.isFinite(pubMs)) continue;
      const desc = sanitizePublicGujarati(String(it.description || it.summary || ''));
      const sourceName = typeof it.source === 'object' ? String(it.source['#text'] || '') : String(it.source || feed.name);
      out.push({
        title,
        link: link.trim(),
        publishedMs: pubMs,
        publishedIso: new Date(pubMs).toISOString(),
        excerpt: desc && desc !== title ? desc.slice(0, 600) : '',
        publisher: sourceName.slice(0, 120),
        feedFocus: feed.focus,
        feedPlace: feed.place,
        priority: feed.priority,
        imageCandidates: extractImageFromItem(it),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function buildCaption(headline, summary, place) {
  const parts = [headline];
  if (summary && summary.length > 20 && summary !== headline) {
    parts.push('', summary.slice(0, 420));
  }
  parts.push(
    '',
    `📍 ${place} | તાજા અને વિશ્વસનીય સમાચાર માટે ફોલો કરો @at_this_time_kalavad`,
    '#AtThisTimeKalavad #Kalavad #Jamnagar #Saurashtra #GujaratNews'
  );
  return parts.join('\n');
}

async function main() {
  const now = Date.now();
  if (REQUEST_ID && !DRY_RUN) {
    await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'running', result_note: 'Fetching live genuine Gujarati news feeds...' }).catch(() => {});
  }

  // 1. Fetch existing recent stories from Supabase for deduplication
  const existingRes = await callAturBridge({ op: 'list_recent_stories', limit: 250 });
  const existingStories = existingRes.stories || [];
  const seenLinks = new Set(existingStories.map((s) => String(s.link || '').trim()));
  const seenTitles = existingStories.map((s) => String(s.title || ''));

  // 2. Fetch all feeds in parallel
  const allBatches = await Promise.all(FEEDS.map(fetchFeed));
  const rawAll = allBatches.flat();

  // 3. Filter genuine, fresh (<=48h), Gujarati, non-junk, non-duplicate
  const filtered = [];
  for (const it of rawAll) {
    const age = now - it.publishedMs;
    if (age < -2 * 3600 * 1000 || age > MAX_AGE_MS) continue;
    if (!GU_RE.test(it.title) || it.title.length < 18) continue;
    if (JUNK_RE.test(it.title)) continue;
    if (seenLinks.has(it.link)) continue;
    if (seenTitles.some((t) => similarTitle(t, it.title))) continue;
    filtered.push(it);
  }

  // 4. Sort STRICTLY newest-first by real published_at (tie-break by local priority)
  filtered.sort((a, b) => (b.publishedMs - a.publishedMs) || (b.priority - a.priority));

  // Deduplicate within the fetched batch itself
  const picked = [];
  for (const it of filtered) {
    if (picked.length >= LIMIT) break;
    if (picked.some((p) => p.link === it.link || similarTitle(p.title, it.title))) continue;
    picked.push(it);
  }

  console.log(`Fetched ${rawAll.length} raw items -> ${filtered.length} fresh Gujarati -> picked ${picked.length} newest (limit ${LIMIT})`);

  const inserted = [];
  for (let i = 0; i < picked.length; i++) {
    const it = picked[i];
    const place = detectPlace(`${it.title} ${it.excerpt}`, it.feedPlace);
    const { focus, category } = detectCategory(`${it.title} ${it.excerpt}`, it.feedFocus);
    const summary = it.excerpt && it.excerpt.length >= 25
      ? it.excerpt
      : `${place} વિસ્તારમાંથી તાજા સમાચાર: ${it.title}.`;

    // Resolve clean photo (article first -> translated free stock -> branded frame; 0 Gemini image calls)
    const photoLog = [];
    const resolved = await resolvePosterPhoto(
      {
        article: { candidates: it.imageCandidates, referer: it.link },
        link: it.link,
        keywords: `${category} ${place}`,
        allowFlux: false,
        headline: it.title,
        summary,
      },
      photoLog
    );

    const slug = `live-${Date.now()}-${i + 1}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: it.title,
      summary,
      location: place,
      publishedAt: it.publishedMs,
      photoBytes: resolved?.bytes || null,
      dryRun: DRY_RUN,
    });

    const caption = buildCaption(it.title, summary, place);
    const isKalavad = /કાલાવડ|જામનગર|રાજકોટ|સૌરાષ્ટ્ર/i.test(place) || true; // show in Kalavad Admin Drafts queue

    let dbRes = { story_id: null, post_id: null, duplicate: false };
    if (!DRY_RUN) {
      dbRes = await callAturBridge({
        op: 'upsert_story_post',
        story: {
          title: it.title,
          excerpt: summary,
          body: summary,
          link: it.link,
          publisher: it.publisher,
          image_url: it.imageCandidates[0] || null,
          published_at: it.publishedIso,
          tag: place,
          place,
          kalavad: isKalavad,
          kscore: place === 'કાલાવડ' ? 100 : place === 'જામનગર' ? 90 : 80,
          focus,
          category,
          via: 'atur-live',
        },
        post: {
          headline: it.title,
          summary,
          caption,
          hashtags: ['#AtThisTimeKalavad', '#Kalavad', '#Jamnagar', '#Saurashtra', '#GujaratNews'],
          keywords: [place, category],
          category,
          focus,
          lang: 'gu',
          template: 'atm-v3',
          score: place === 'કાલાવડ' ? 95 : 85,
          status: 'draft',
          keyword: place,
          location: place,
          frame_url: posters.frame_url,
          slides: [posters.slide2_url],
          summarizer: 'atur-live',
        },
      });
    }

    const row = {
      post_id: dbRes.post_id,
      story_id: dbRes.story_id,
      headline: it.title,
      place,
      published_at: it.publishedIso,
      photo_via: resolved ? `${resolved.via} (${resolved.detail})` : 'branded-frame',
      frame_url: posters.frame_url,
      slide2_url: posters.slide2_url,
    };
    inserted.push(row);
    console.log(JSON.stringify(row));
  }

  if (REQUEST_ID && !DRY_RUN) {
    await callAturBridge({
      op: 'update_request',
      request_id: REQUEST_ID,
      status: 'done',
      result_note: `Inserted ${inserted.length} newest genuine stories (post IDs: ${inserted.map((x) => x.post_id).join(', ')})`,
    }).catch(() => {});
  }
}

main().catch(async (err) => {
  console.error('atur-live-news failed:', err?.message || err);
  if (REQUEST_ID && !DRY_RUN) {
    await callAturBridge({
      op: 'update_request',
      request_id: REQUEST_ID,
      status: 'failed',
      result_note: String(err?.message || err).slice(0, 400),
    }).catch(() => {});
  }
  process.exit(1);
});
