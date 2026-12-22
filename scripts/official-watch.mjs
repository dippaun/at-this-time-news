#!/usr/bin/env node
// Government sources watch for the Kalavad region (admin tab "Google Location Traffic", lead type "official").
// Sources (checked 14 Dec 2026):
//   - Gujarat Information Department, Jamnagar district press releases: public JSON used by gujaratinformation.gujarat.gov.in/District-Releases (works)
//   - Jamnagar district portal (Collector) announcements, English + Gujarati, current + past (works; rarely mentions Kalavad)
//   - Jamnagar District Police site (spjamnagar.gipl.in): reachable, but its "News" section shows "No records found" and it has no press-note page -> nothing to parse
//   - Gujarat Police / DGP (police.gujarat.gov.in) and jamnagarpolice.gujarat.gov.in: TLS connection dropped from our servers -> blocked
//   - Jamnagar District Police X account: public mirrors (nitter/xcancel) return no posts / HTTP 451 -> not usable without the paid X API
// Only items that name Kalavad town or a taluka village (Gujarati or English, from config/kalavad-areas.json) become leads.
// High-confidence items (place name in the title, released within 14 days) are auto-queued by the local-radar function into the normal draft pipeline (draft only).
// Env: KALAVAD_SYNC_SECRET (never printed).
import fs from 'fs';
import { MAX_NEWS_AGE_HOURS, isFreshNews } from '../lib/news-age.mjs';

const FN = process.env.LOCAL_RADAR_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/local-radar';
const SECRET = process.env.KALAVAD_SYNC_SECRET || '';
const DRY = process.argv.includes('--dry');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const areas = JSON.parse(fs.readFileSync(new URL('../config/kalavad-areas.json', import.meta.url))).areas;
const status = {};

const decode = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, ' ').trim();
const noRoad = (t) => String(t).replace(/કાલાવડ\s*રોડ|kala[vw]ad\s*road/gi, ' ');
const esc = (x) => x.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&');
// a Gujarati name must start a word; after it only case endings (ના, ની, ને, માં, થી, એ...) may follow,
// so ખારાબેરાજા (Jamnagar taluka) never matches બેરાજા and બોડી does not match inside another word
const GU = '\\u0A80-\\u0AFF\\u200c\\u200d';
const SUFFIX = '(?:ના|ની|નો|નું|ને|માં|થી|એ|મા|વાળા|વાસીઓ|વાસી)?';
const GU_RE = new Map(areas.filter((a) => a.gu).map((a) => [a.gu, new RegExp('(^|[^' + GU + '])' + esc(a.gu) + SUFFIX + '(?![' + GU + '])')]));
function matchArea(text) {
  const t = noRoad(text);
  for (const a of areas) {
    if (a.gu && GU_RE.get(a.gu).test(t)) return { a, matched: a.gu };
    if (new RegExp('\\b' + esc(a.en.toLowerCase()) + '\\b').test(t.toLowerCase()) || (a.kind === 'town' && /\bkalawad\b/i.test(t))) return { a, matched: a.en };
  }
  return null;
}

async function infoDept() {
  const base = 'https://gujaratinformation.gujarat.gov.in';
  let list = null;
  try { // direct first
    const page = await fetch(base + '/District-Releases', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    const html = await page.text();
    const cookies = (page.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
    const token = (html.match(/name="AntiforgeryFieldname"[^>]*value="([^"]+)"/) || [])[1];
    if (!page.ok || !token) throw new Error('District-Releases HTTP ' + page.status + (token ? '' : ' (no form token)'));
    const body = new URLSearchParams({ DepartmentId: '', DistrictId: '17', date: '', date1: '', AntiforgeryFieldname: token, LanguageId: '2' });
    const r = await fetch(base + '/BindPressReleasesGrid', { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest', cookie: cookies }, body, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('BindPressReleasesGrid HTTP ' + r.status);
    list = await r.json();
    status.info_dept_via = 'direct';
  } catch (e) { // GitHub-hosted runners cannot connect to this government host: fetch through the local-radar Edge Function
    status.info_dept_direct_error = String(e.cause?.code || e.message).slice(0, 60);
    if (!SECRET) throw e;
    const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-secret': SECRET }, body: JSON.stringify({ action: 'fetch_official' }), signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error('fetch_official HTTP ' + r.status);
    const j = await r.json();
    if (!j.ok) throw new Error('fetch_official source HTTP ' + j.page + '/' + j.grid);
    list = j.items;
    status.info_dept_via = 'edge';
  }
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const title = decode(x.pressTitle);
    const desc = decode(x.pressDesc) + ' ' + decode(x.pressSubTitle);
    // body-only matches count only when the body names Kalavad itself: village names inside district-wide lists are usually about other talukas
    const mt = matchArea(title), mb = matchArea(desc), md = mt || (mb && mb.a.kind === 'town' ? mb : null);
    if (!md) continue;
    const released = x.pressReleaseDate ? new Date(x.pressReleaseDate + '+05:30') : null; // site times are IST
    out.push({ title, summary: desc.slice(0, 700), url: base + '/PressReleaseDetailsL/?id=' + x.id + '&DepId=' + (x.departmentId || 0) + '&DistrictId=' + (x.districtId || 17) + '&LanguageId=' + (x.languageId || 2),
      published_at: released && !isNaN(released.getTime()) ? released.toISOString() : null, source_name: 'Gujarat Information Department (Jamnagar district release)', category: 'district_release',
      village: md.a.en, lat: md.a.lat, lng: md.a.lng, in_title: !!mt, matched: md.matched });
  }
  status.info_dept = { ok: true, releases: Array.isArray(list) ? list.length : 0, kalavad: out.length };
  return out;
}

async function collector() {
  const urls = ['https://jamnagar.nic.in/notice_category/announcements/', 'https://jamnagar.nic.in/past-notices/announcements', 'https://jamnagar.nic.in/gu/notice_category/%e0%aa%9c%e0%aa%be%e0%aa%b9%e0%ab%87%e0%aa%b0%e0%aa%be%e0%aa%a4%e0%ab%8b/'];
  const out = []; let rows = 0, ok = 0;
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) continue;
      ok++;
      const html = await r.text();
      for (const tr of [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1)) {
        rows++;
        const tds = [...tr[1].replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => decode(m[1]));
        const href = (tr[1].match(/href="([^"]+)"/) || [])[1];
        const title = tds[0] || '';
        const m = matchArea(title + ' ' + (tds[1] || ''));
        if (!title || !m) continue;
        const d = (tds[2] || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
        out.push({ title, summary: (tds[1] || '').slice(0, 500), url: href || u, published_at: d ? new Date(d[3] + '-' + d[2] + '-' + d[1] + 'T00:00:00+05:30').toISOString() : null,
          source_name: 'Jamnagar District portal (Collector announcements)', category: 'collector_notice', village: m.a.en, lat: m.a.lat, lng: m.a.lng, in_title: !!matchArea(title), matched: m.matched });
      }
    } catch { /* recorded below */ }
  }
  status.collector = { ok: ok > 0, pages: ok, rows, kalavad: out.length };
  return out;
}

async function policeSite() {
  try {
    const r = await fetch('https://spjamnagar.gipl.in/', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
    const html = await r.text();
    status.district_police_site = { ok: r.ok, note: /No records found/.test(html) ? 'news section: No records found' : 'news section present' };
  } catch (e) { status.district_police_site = { ok: false, note: String(e.cause?.code || e.message).slice(0, 80) }; }
  try {
    const r = await fetch('https://police.gujarat.gov.in/dgp/default.aspx', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    status.gujarat_police = { ok: r.ok, note: 'HTTP ' + r.status };
  } catch (e) { status.gujarat_police = { ok: false, note: String(e.cause?.code || e.message).slice(0, 80) }; }
}

async function main() {
  const official = [];
  for (const [name, f] of [['info_dept', infoDept], ['collector', collector]]) {
    try { official.push(...await f()); } catch (e) { status[name] = { ok: false, note: String(e.cause?.code || e.message).slice(0, 100) }; }
  }
  await policeSite();
  const seen = new Set();
  const uniqAll = official.filter((o) => !seen.has(o.url) && seen.add(o.url));
  const uniq = uniqAll.filter((o) => isFreshNews(o.published_at));
  if (uniqAll.length !== uniq.length) console.log('official-watch: skipped ' + (uniqAll.length - uniq.length) + ' item(s) outside the ' + MAX_NEWS_AGE_HOURS + 'h window');
  console.log('official items matching Kalavad: ' + uniq.length + ' · sources ' + JSON.stringify(status));
  for (const o of uniq.slice(0, 8)) console.log('  - ' + (o.published_at || '').slice(0, 10) + ' | ' + o.village + ' | ' + (o.in_title ? 'title' : 'body') + ' | ' + o.title.slice(0, 110));
  if (DRY) { if (process.env.RADAR_OUT) fs.writeFileSync(process.env.RADAR_OUT, JSON.stringify(uniq)); return; }
  if (!SECRET) throw new Error('KALAVAD_SYNC_SECRET missing');
  const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-secret': SECRET }, body: JSON.stringify({ action: 'ingest', trigger: 'official-watch', google_enabled: false, calls: {}, areas: [], places: [], news: [], alerts: [], official: uniq, note: 'official sources ' + JSON.stringify(status).slice(0, 300) }), signal: AbortSignal.timeout(120000) });
  const t = await r.text();
  if (!r.ok) throw new Error('local-radar ingest HTTP ' + r.status + ': ' + t.slice(0, 160));
  const res = JSON.parse(t);
  console.log('run ' + res.run + ': ' + res.created + ' new leads ' + JSON.stringify(res.by_type) + ' · auto-queued drafts ' + (res.auto_queued || []).length + ' ' + JSON.stringify(res.auto_queued || []));
}
main().catch((e) => { console.error(String(e.message).slice(0, 300)); process.exit(1); });
