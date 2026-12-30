#!/usr/bin/env node
import { decodeNewsText } from '../lib/html-entities.mjs';
/**
 * scripts/atur-live-news.mjs
 * Live genuine Gujarati news scout for AT THIS TIME KALAVAD.
 * Fetches genuine live feeds (Kalavad / Jamnagar / Rajkot / Saurashtra / Gujarat),
 * sorts strictly newest-first by real published_at, filters stale/duplicate/junk,
 * generates a new reference-grounded Gujarat photo via media-ai (never a publisher / article photo),
 * renders official Slide 1 + Slide 2 posters with atmDate(), uploads to Supabase 'posters' bucket,
 * and inserts directly into public.stories + public.posts (status: 'draft').
 *
 * Usage:
 *   node scripts/atur-live-news.mjs [--limit 6] [--dry-run] [--request-id <uuid>]
 */
import { XMLParser } from 'fast-xml-parser';
import {
  callAturBridge,
  renderAndUploadPosters,
  generateKalavadRefPhoto,
  stripPublisherSuffix,
  sanitizePublicGujarati,
} from './atur-bridge-client.mjs';
import { createRequire } from 'module';
import { sanitizeHeadline } from '../lib/gujarati-text.mjs';
import { MAX_NEWS_AGE_HOURS, MAX_NEWS_AGE_MS, isFreshNews, skipReason } from '../lib/news-age.mjs';

const require = createRequire(import.meta.url);
const jiti = require('jiti')(new URL('./x.cjs', import.meta.url).pathname, { interopDefault: true });
const { textFailsBasicNews } = jiti(new URL('../lib/validator.ts', import.meta.url).pathname);

process.env.POSTER_MODE = 'template';

const args = process.argv.slice(2);
const argVal = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const LIMIT = Math.max(1, Math.min(20, Number(argVal('--limit', '6')) || 6));
const DRY_RUN = args.includes('--dry-run');
const REQUEST_ID = argVal('--request-id', null);

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // MAX_NEWS_AGE_HOURS

// STRICTLY Kalavad taluka feeds (Kalavad town + taluka villages). Wider Jamnagar / Rajkot / Saurashtra / Gujarat feeds are NOT used.
const gnews = (q, days) => 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:' + days + 'd') + '&hl=gu&gl=IN&ceid=IN:gu';
const KALAVAD_VILLAGES = [{"en": "Anandpar", "gu": "આણંદપર"}, {"en": "Arala", "gu": "અરલા"}, {"en": "Balambhadi", "gu": "બાલંભડી"}, {"en": "Bamangam", "gu": "બામણગામ"}, {"en": "Banga", "gu": "બાંગા"}, {"en": "Bava Khakhariya", "gu": "બાવા ખાખરિયા"}, {"en": "Bediya", "gu": "બેડિયા"}, {"en": "Beraja", "gu": "બેરાજા"}, {"en": "Bhagat Khijadiya", "gu": "ભગત ખીજડિયા"}, {"en": "Bhangda", "gu": "ભાંગડા"}, {"en": "Bhayu Khakhariya", "gu": "ભાયુ ખાખરિયા"}, {"en": "Bhimanugam", "gu": "ભીમાનુગામ"}, {"en": "Chhatar", "gu": "છતર"}, {"en": "Chela Bedi", "gu": "ચેલા બેડી"}, {"en": "Dangarvada", "gu": "ડાંગરવાડા"}, {"en": "Dhundhoraji", "gu": "ધુંધોરાજી"}, {"en": "Dudhala", "gu": "દુધાળા"}, {"en": "Dungrani Devaliya", "gu": "ડુંગરાણી દેવળિયા"}, {"en": "Fagas", "gu": "ફગાસ"}, {"en": "Galpadar", "gu": "ગાલપાદર"}, {"en": "Golaniya", "gu": "ગોલાણિયા"}, {"en": "Hansthal", "gu": "હંસથલ"}, {"en": "Haripar", "gu": "હરીપર"}, {"en": "Jalansar", "gu": "જલણસર"}, {"en": "Jamvali", "gu": "જામવાળી"}, {"en": "Jashapar", "gu": "જશાપર"}, {"en": "Jivapar", "gu": "જીવાપર"}, {"en": "Juvanpar", "gu": "જુવાનપર"}, {"en": "Kalmeghada", "gu": "કાલમેઘડા"}, {"en": "Khad Dhoraji", "gu": "ખડ ધોરાજી"}, {"en": "Khan Kotda", "gu": "ખાન કોટડા"}, {"en": "Khandhera", "gu": "ખંઢેરા"}, {"en": "Kharedi", "gu": "ખરેડી"}, {"en": "Khimani Sanosara", "gu": "ખીમાણી સણોસરા"}, {"en": "Kotha Bhadukiya", "gu": "કોઠા ભાડુકિયા"}, {"en": "Laloi", "gu": "લાલોઈ"}, {"en": "Machhalivad", "gu": "મચ્છલીવડ"}, {"en": "Machharda", "gu": "મચ્છરડા"}, {"en": "Makaji Meghpar", "gu": "મકાજી મેઘપર"}, {"en": "Makha Karod", "gu": "મખા કરોડ"}, {"en": "Makrani Sanosara", "gu": "મકરાણી સણોસરા"}, {"en": "Mevasa", "gu": "મેવાસા"}, {"en": "Moridad", "gu": "મોરીદડ"}, {"en": "Morvadi", "gu": "મોરવાડી"}, {"en": "Mota Bhadukiya", "gu": "મોટા ભાડુકિયા"}, {"en": "Mota Panchdevda", "gu": "મોટા પાંચદેવડા"}, {"en": "Mota Vadala", "gu": "મોટા વડાળા"}, {"en": "Moti Bhagedi", "gu": "મોટી ભગેડી"}, {"en": "Moti Matli", "gu": "મોટી માટલી"}, {"en": "Moti Nagajar", "gu": "મોટી નાગાજર"}, {"en": "Moti Vavdi", "gu": "મોટી વાવડી"}, {"en": "Mulila", "gu": "મુળીલા"}, {"en": "Nagpur", "gu": "નાગપુર"}, {"en": "Nana Badanpar", "gu": "નાના બાડાનપર"}, {"en": "Nana Panchdevda", "gu": "નાના પાંચદેવડા"}, {"en": "Nana Vadala", "gu": "નાના વડાળા"}, {"en": "Nani Bhagedi", "gu": "નાની ભગેડી"}, {"en": "Nani Bhalsan", "gu": "નાની ભલસાણ"}, {"en": "Nani Nagajar", "gu": "નાની નાગાજર"}, {"en": "Nani Vavdi", "gu": "નાની વાવડી"}, {"en": "Napaniya Khijadiya", "gu": "નપાણિયા ખીજડિયા"}, {"en": "Navagam", "gu": "નવાગામ"}, {"en": "Navania Khakhariya", "gu": "નવાનિયા ખાખરિયા"}, {"en": "Nikava", "gu": "નિકાવા"}, {"en": "Pata Meghpar", "gu": "પાટા મેઘપર"}, {"en": "Pithadiya", "gu": "પીઠડિયા"}, {"en": "Prabhuji Pipaliya", "gu": "પ્રભુજી પીપળિયા"}, {"en": "Rajda", "gu": "રાજડા"}, {"en": "Rajsthali", "gu": "રાજસ્થળી"}, {"en": "Rampar", "gu": "રામપર"}];
// Village names that are also common places elsewhere (need a Kalavad / Jamnagar co-mention).
const AMBIGUOUS_VILLAGES = new Set(['Nagpur', 'Navagam', 'Rampar', 'Banga', 'Rajda']);
function feedsFor(days) {
  const base = [
    { name: 'Google News GU Kalavad', q: 'કાલાવડ', priority: 100 },
    { name: 'Google News GU Kalavad taluka', q: 'કાલાવડ તાલુકા', priority: 100 },
    { name: 'Google News GU Kalavad news', q: 'કાલાવડ સમાચાર', priority: 100 },
    { name: 'Google News EN Kalavad', q: 'Kalavad', priority: 98 },
    { name: 'Google News GU Kalavad APMC / police / nagarpalika', q: 'કાલાવડ યાર્ડ OR કાલાવડ પોલીસ OR કાલાવડ નગરપાલિકા', priority: 99 },
  ];
  const vill = KALAVAD_VILLAGES.filter((v) => !AMBIGUOUS_VILLAGES.has(v.en)).map((v) => '"' + v.gu + ' કાલાવડ" OR "' + v.gu + ' જામનગર"');
  for (let i = 0; i < vill.length; i += 8) base.push({ name: 'Google News GU Kalavad villages ' + (i / 8 + 1), q: vill.slice(i, i + 8).join(' OR '), priority: 95 });
  return [
    ...base.map((f) => ({ name: f.name, focus: 'local', place: 'કાલાવડ', priority: f.priority, url: gnews(f.q, days) })),
    // District feed only as a candidate pool: every item still has to pass the strict Kalavad-taluka check below.
    { name: 'Divya Bhaskar Jamnagar', focus: 'local', place: 'જામનગર', priority: 90, url: 'https://www.divyabhaskar.co.in/rss-v1--category-4587.xml' },
  ];
}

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


const KALAVAD_ALIAS = /(કાલાવડ|કાલાવાડ|કલાવડ|(?<![a-z])kalavad(?![a-z])|(?<![a-z])kalawad(?![a-z]))/i;
const ROAD_OR_STREET = /(જામનગર|રાજકોટ|ધોરાજી|jamnagar|rajkot)\s*[-–—]\s*(કાલાવડ|kalavad)\s*(રોડ|હાઇવે|હઈવે|highway|road|બાયપાસ)|(કાલાવડ|kalavad)\s*[-–—]\s*(જામનગર|રાજકોટ|jamnagar|rajkot)\s*(રોડ|હાઇવે|highway|road)|(કાલાવડ|કાલાવાડ|kalavad|kalawad)\s*(મે[ઈઇ]ન\s*|main\s*)?(રોડ|road|નાકા|naka|ચોકડી|chokdi|સર્કલ|circle)(?![a-z\u0A80-\u0AFF])/i;
const CONTEXT = /કાલાવડ|કાલાવાડ|kalavad|kalawad|જામનગર|jamnagar/i;
function villageHits(text) {
  const t = String(text || '').toLowerCase();
  const ctx = CONTEXT.test(t);
  return KALAVAD_VILLAGES.filter((v) => {
    const gu = v.gu.toLowerCase(), en = v.en.toLowerCase();
    const hit = t.includes(gu) || new RegExp('(?<![a-z])' + en.replace(/\s+/g, '\\s+') + '(?![a-z])').test(t);
    if (!hit) return false;
    if (AMBIGUOUS_VILLAGES.has(v.en) && !ctx) return false;
    return true;
  });
}
/** Strict: the story must name Kalavad (not only as a road/street name) or a Kalavad taluka village. */
function kalavadTalukaMatch(title, excerpt = '') {
  const T = String(title || ''), E = String(excerpt || '');
  const all = T + ' ' + E;
  const vT = villageHits(T), vAll = villageHits(all);
  const strip = (x) => x.replace(new RegExp(ROAD_OR_STREET.source, 'gi'), ' ');
  const tClean = strip(T), aClean = strip(all);
  if (KALAVAD_ALIAS.test(tClean)) return { ok: true, place: 'કાલાવડ', why: 'Kalavad in headline' };
  if (vT.length) return { ok: true, place: vT[0].gu, why: 'village ' + vT[0].gu + ' in headline' };
  if (KALAVAD_ALIAS.test(aClean)) return { ok: true, place: 'કાલાવડ', why: 'Kalavad in excerpt' };
  if (vAll.length) return { ok: true, place: vAll[0].gu, why: 'village ' + vAll[0].gu + ' in excerpt' };
  return { ok: false, place: '', why: ROAD_OR_STREET.test(all) ? 'Kalavad only in a road/street name' : 'not Kalavad taluka' };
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
      const title = sanitizeHeadline(stripPublisherSuffix(sanitizePublicGujarati(rawTitle)));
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
        publisher: decodeNewsText(sourceName).slice(0, 120),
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
  headline = decodeNewsText(headline);
  summary = decodeNewsText(summary);
  place = decodeNewsText(place);
  const parts = [headline];
  if (summary && summary.length > 20 && summary !== headline) {
    parts.push('', summary.slice(0, 420));
  }
  parts.push(
    '',
    `📍 ${place} | તાજા અને વિશ્વસનીય સમાચાર માટે ફોલો કરો @at_this_time_kalavad`,
    '#AtThisTimeKalavad #Kalavad #Jamnagar #Saurashtra #GujaratNews'
  );
  return decodeNewsText(parts.join('\n'));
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

  // 2. Fetch all feeds in parallel. Google News when:1d; strict 24h cutoff on published_at.
  const usedDays = 1;
  const allBatches = await Promise.all(feedsFor(usedDays).map(fetchFeed));
  const rawAll = allBatches.flat();

  // 3. Filter genuine, fresh (<=24h), Gujarati, non-junk, non-duplicate
  const filtered = [];
  let skippedAge = 0;
  for (const it of rawAll) {
    if (!isFreshNews(it.publishedMs, now)) {
      skippedAge++;
      continue;
    }
    if (!kalavadTalukaMatch(it.title, it.excerpt).ok) continue;
    if (!GU_RE.test(it.title) || it.title.length < 18) continue;
    if (JUNK_RE.test(it.title)) continue;
    if (seenLinks.has(it.link)) continue;
    if (seenTitles.some((t) => similarTitle(t, it.title))) continue;
    filtered.push(it);
  }
  if (skippedAge) console.log(`atur-live-news: skipped ${skippedAge} article(s) outside the ${MAX_NEWS_AGE_HOURS}h / ${MAX_AGE_MS}ms window (stale, future-dated, or invalid published_at)`);

  // 4. Sort STRICTLY newest-first by real published_at (tie-break by local priority)
  filtered.sort((a, b) => (b.publishedMs - a.publishedMs) || (b.priority - a.priority));

  // Deduplicate within the fetched batch itself
  const picked = [];
  for (const it of filtered) {
    if (picked.length >= LIMIT) break;
    if (picked.some((p) => p.link === it.link || similarTitle(p.title, it.title))) continue;
    picked.push(it);
  }

  console.log(`Fetched ${rawAll.length} raw items (window ${usedDays}d) -> ${filtered.length} fresh Kalavad-taluka Gujarati -> picked ${picked.length} newest (limit ${LIMIT})`);

  const inserted = [];
  for (let i = 0; i < picked.length; i++) {
    const it = picked[i];
    if (!isFreshNews(it.publishedMs)) { console.log(`atur-live-news: skip insert "${it.title.slice(0, 60)}" (${skipReason(it.publishedMs)})`); continue; }
    const km = kalavadTalukaMatch(it.title, it.excerpt);
    const place = km.place || 'કાલાવડ';
    const { focus, category } = detectCategory(`${it.title} ${it.excerpt}`, it.feedFocus);
    const summary = it.excerpt && it.excerpt.length >= 25
      ? it.excerpt
      : `${place} વિસ્તારમાંથી તાજા સમાચાર: ${it.title}.`;

    // New original photo from the private Gujarat reference bank. Never copy the article / publisher image.
    // Skip Gemini when the text would fail the basic news-content check (those items belong in the red queue until an editor asks).
    const skipPhoto = textFailsBasicNews(
      { title: it.title, description: it.excerpt || summary, body: it.excerpt || summary, tag: 'kalavad', place },
      { headline: it.title, summary, caption: '' },
    );
    if (skipPhoto) console.log(`atur-live-news: skip automated photo for "${it.title.slice(0, 60)}" (no basic news content)`);
    const resolved = DRY_RUN || skipPhoto ? null : await generateKalavadRefPhoto({ headline: it.title, summary, body: it.excerpt || summary, publishedAt: it.publishedMs, kalavad: true });

    const slug = `live-${Date.now()}-${i + 1}`;
    const photoUrl = resolved?.url || null;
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
    const isKalavad = true; // every inserted story passed kalavadTalukaMatch()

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
          image_url: photoUrl,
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
      photo_via: resolved ? `${resolved.via}${resolved.beat ? ' · ' + resolved.beat : ''}` : 'branded-frame',
      photo_url: photoUrl,
      kalavad_match: km.why,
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
