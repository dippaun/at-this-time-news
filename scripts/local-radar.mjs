#!/usr/bin/env node
// Kalavad local radar scan (GitHub Actions: .github/workflows/local-radar.yml, daily).
// 1) Google Places API (New) searchNearby over circles from config/kalavad-areas.json (town centre by category + rotating villages), field-masked, call-capped.
// 2) Google News RSS by town/village names (Gujarati + English).  3) NDMA SACHET public CAP alerts filtered to Jamnagar.
// Sends everything to the local-radar Edge Function, which diffs place snapshots and writes leads for the admin tab "Google Location Traffic".
// Env: GOOGLE_MAPS_API_KEY (optional - Google source is skipped without it), KALAVAD_SYNC_SECRET. Neither is ever printed.
import fs from 'fs';
import { MAX_NEWS_AGE_HOURS, isFreshNews } from '../lib/news-age.mjs';
import { sanitizeHeadline, sanitizePosterText } from '../lib/gujarati-text.mjs';

const FN = process.env.LOCAL_RADAR_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/local-radar';
const KEY = process.env.GOOGLE_MAPS_API_KEY || '';
const SECRET = process.env.KALAVAD_SYNC_SECRET || '';
const MAX_NEARBY = Number(process.env.RADAR_MAX_NEARBY || 40);      // Nearby Search calls per run (cost cap)
const MAX_DETAILS = Number(process.env.RADAR_MAX_DETAILS || 5);     // Place Details (reviews) calls per run
const DRY = process.argv.includes('--dry');
const cfg = JSON.parse(fs.readFileSync(new URL('../config/kalavad-areas.json', import.meta.url)));
const areas = cfg.areas;
const town = areas.find((a) => a.kind === 'town');
const calls = { nearby: 0, nearby_failed: 0, details: 0, rss: 0, alerts: 0 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fn(body) {
  const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-secret': SECRET }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
  const t = await r.text();
  if (!r.ok) throw new Error('local-radar ' + body.action + ' HTTP ' + r.status + ': ' + t.slice(0, 160));
  return JSON.parse(t);
}

// ---------- Google Places (New) ----------
// Field mask = Nearby Search Enterprise SKU (rating / userRatingCount are needed for the review-jump check). No photos, no reviews here.
const MASK = 'places.id,places.displayName,places.primaryType,places.types,places.businessStatus,places.rating,places.userRatingCount,places.location,places.formattedAddress,places.googleMapsUri';
const TOWN_GROUPS = [
  null, // most popular places of any type
  ['hospital', 'doctor', 'pharmacy', 'dental_clinic'],
  ['school', 'primary_school', 'secondary_school', 'university'],
  ['hindu_temple', 'mosque', 'church'],
  ['local_government_office', 'city_hall', 'police', 'post_office', 'courthouse', 'fire_station', 'bus_station'],
  ['market', 'bank', 'grocery_store', 'clothing_store', 'restaurant', 'gas_station'],
];
async function nearby(area, types) {
  if (calls.nearby + calls.nearby_failed >= MAX_NEARBY) return [];
  const body = { maxResultCount: 20, languageCode: 'gu', regionCode: 'IN', locationRestriction: { circle: { center: { latitude: area.lat, longitude: area.lng }, radius: area.radius } } };
  if (types) body.includedTypes = types;
  const r = await fetch('https://places.googleapis.com/v1/places:searchNearby', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': MASK }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { calls.nearby_failed++; console.log('nearby failed for ' + area.slug + ' (' + (types || ['any']).join(',') + '): HTTP ' + r.status + ' ' + String(j?.error?.status || '')); return []; }
  calls.nearby++;
  return (j.places || []).map((p) => ({ place_id: p.id, name: p.displayName?.text || '', primary_type: p.primaryType || null, types: p.types || [], business_status: p.businessStatus || null,
    rating: p.rating ?? null, user_rating_count: p.userRatingCount ?? null, lat: p.location?.latitude, lng: p.location?.longitude, address: p.formattedAddress || '', maps_uri: p.googleMapsUri || '',
    area: area.slug, area_en: area.en, area_gu: area.gu }));
}
async function details(placeId) {
  const r = await fetch('https://places.googleapis.com/v1/places/' + encodeURIComponent(placeId) + '?languageCode=gu', { headers: { 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'reviews' }, signal: AbortSignal.timeout(30000) });
  calls.details++;
  if (!r.ok) return [];
  const j = await r.json();
  return (j.reviews || []).sort((a, b) => String(b.publishTime || '').localeCompare(String(a.publishTime || ''))).slice(0, 3)
    .map((v) => ({ text: v.text?.text || v.originalText?.text || '', rating: v.rating, when: v.relativePublishTimeDescription || v.publishTime || '', author: v.authorAttribution?.displayName || '', author_uri: v.authorAttribution?.uri || '' }));
}

// ---------- Google News RSS ----------
const strip = (h) => { let t = String(h || ''); for (let i = 0; i < 3 && /&(lt|amp|gt|quot|#)/.test(t); i++) t = t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); return t.replace(/<[^>]*>?/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();}
const tag = (x, t) => { const m = x.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>')); return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '') : ''; };
async function gnews(q, hl) {
  const u = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:1d') + (hl === 'gu' ? '&hl=gu&gl=IN&ceid=IN:gu' : '&hl=en-IN&gl=IN&ceid=IN:en');
  calls.rss++;
  try {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; KalavadRadar/1.0)' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return [];
    const x = await r.text();
    return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({ title: sanitizeHeadline(strip(tag(m[1], 'title'))), url: strip(tag(m[1], 'link')), published_at: tag(m[1], 'pubDate'), source_name: strip(tag(m[1], 'source')), summary: sanitizePosterText(strip(tag(m[1], 'description'))).slice(0, 400) }));
  } catch { return []; }
}
// Rajkot's "Kalavad Road" is not Kalavad town: drop those mentions before matching
const noRoad = (t) => String(t).replace(/કાલાવડ\s*રોડ|kala[vw]ad\s*road/gi, ' ');
const mentions = (text0, a) => { const text = noRoad(text0); const t = text.toLowerCase(); return (a.gu && text.includes(a.gu)) || new RegExp('\\b' + a.en.toLowerCase().replace(/[^a-z ]/g, '') + '\\b').test(t); };
async function newsScan() {
  const villages = areas.filter((a) => a.kind === 'village');
  const out = []; const seen = new Set();
  const add = (items, query, hl, pick) => { for (const it of items) { if (!it.title || seen.has(it.url)) continue; if (!isFreshNews(it.published_at)) continue; const a = pick(it); if (!a) continue; seen.add(it.url); out.push({ ...it, village: a.en, lat: a.lat, lng: a.lng, query, lang: hl }); } };
  // town
  for (const [q, hl] of [['"કાલાવડ"', 'gu'], ['"Kalavad" OR "Kalawad"', 'en']]) {
    add(await gnews(q, hl), q, hl, (it) => villages.find((v) => mentions(it.title + ' ' + it.summary, v)) || (mentions(it.title + ' ' + it.summary, town) || /kalawad/i.test(noRoad(it.title)) ? town : null)); await sleep(800);
  }
  // villages, 6 names per query, each with the taluka name so same-named villages elsewhere stay out
  for (let i = 0; i < villages.length; i += 6) {
    const g = villages.slice(i, i + 6);
    const qgu = '(' + g.map((v) => '"' + v.gu + '"').join(' OR ') + ') કાલાવડ';
    const qen = '(' + g.map((v) => '"' + v.en + '"').join(' OR ') + ') (Kalavad OR Kalawad OR Jamnagar)';
    add(await gnews(qgu, 'gu'), qgu, 'gu', (it) => g.find((v) => mentions(it.title + ' ' + it.summary, v))); await sleep(800);
    add(await gnews(qen, 'en'), qen, 'en', (it) => g.find((v) => mentions(it.title + ' ' + it.summary, v))); await sleep(800);
  }
  return out;
}

// ---------- Official alerts: NDMA SACHET (CAP feed that carries IMD and state warnings) ----------
async function alertScan() {
  calls.alerts++;
  try {
    const r = await fetch('https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; KalavadRadar/1.0)' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) { console.log('SACHET alerts: HTTP ' + r.status + ' - skipped'); return []; }
    const x = await r.text();
    const items = [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({ title: sanitizeHeadline(strip(tag(m[1], 'title'))), summary: sanitizePosterText(strip(tag(m[1], 'description'))), url: strip(tag(m[1], 'link')), published_at: tag(m[1], 'pubDate'), id: strip(tag(m[1], 'guid')) }));
    const matched = items.filter((a) => /jamnagar|જામનગર|kalavad|kalawad/i.test(a.title + ' ' + a.summary));
    const fresh = matched.filter((a) => isFreshNews(a.published_at));
    if (matched.length !== fresh.length) console.log('SACHET alerts: skipped ' + (matched.length - fresh.length) + ' item(s) outside the ' + MAX_NEWS_AGE_HOURS + 'h window');
    return fresh.map((a) => ({ ...a, source_name: 'NDMA SACHET', category: 'alert', lat: town.lat, lng: town.lng, severe: /red|orange|severe|extreme/i.test(a.title + ' ' + a.summary) }));
  } catch (e) { console.log('SACHET alerts: ' + String(e.message).slice(0, 80) + ' - skipped'); return []; }
}

async function main() {
  if (!SECRET && !DRY) throw new Error('KALAVAD_SYNC_SECRET missing');
  const places = []; const scanned = [];
  if (KEY) {
    const plan = DRY ? { scans: [] } : await fn({ action: 'plan' });
    const last = new Map((plan.scans || []).map((s) => [s.area, new Date(s.last_scan_at).getTime()]));
    // town every run (one call per category group); villages oldest-scan-first until the call cap
    for (const g of TOWN_GROUPS) places.push(...await nearby(town, g));
    scanned.push(town.slug);
    const villages = areas.filter((a) => a.kind === 'village').sort((a, b) => (last.get(a.slug) || 0) - (last.get(b.slug) || 0));
    for (const v of villages) { if (calls.nearby + calls.nearby_failed >= MAX_NEARBY) break; const got = await nearby(v, null); if (calls.nearby) scanned.push(v.slug); places.push(...got); }
  } else console.log('GOOGLE_MAPS_API_KEY not set - Google Places source skipped');
  const news = await newsScan();
  const alerts = await alertScan();
  console.log('places ' + places.length + ' from ' + scanned.length + ' areas · news ' + news.length + ' · alerts ' + alerts.length);
  if (DRY) { console.log(JSON.stringify({ calls, sample: news.slice(0, 3).map((n) => n.title) })); return; }
  const res = await fn({ action: 'ingest', trigger: process.env.GITHUB_EVENT_NAME || 'manual', google_enabled: !!KEY, calls, areas: scanned, places, news, alerts });
  if (KEY && res.trending?.length) {
    const items = [];
    for (const t of res.trending.slice(0, MAX_DETAILS)) items.push({ lead_id: t.lead_id, reviews: await details(t.place_id) });
    await fn({ action: 'enrich', run: res.run, calls, items });
  }
  // Cost note (Places API New list prices): Nearby Search Enterprise ~ $35 / 1000 after 1000 free a month; Place Details Enterprise+Atmosphere ~ $25 / 1000 after 1000 free.
  console.log('run ' + res.run + ': ' + res.created + ' new leads ' + JSON.stringify(res.by_type) + ' · calls ' + JSON.stringify(calls));
}
main().catch((e) => { console.error(String(e.message).slice(0, 300)); process.exit(1); });
