// local-radar: write path for the Kalavad local radar (admin tab "Google Location Traffic").
// Called only by the GitHub Actions job scripts/local-radar.mjs with header x-sync-secret (same secret + check as pipeline-sync).
// It stores Google place snapshots, diffs them against the last known state and turns real changes + public news/alerts into leads.
// Only public PLACE and NEWS data. No people are tracked. Nothing is published from here. No secret is logged or returned.
import postgres from 'npm:postgres@3.4.5';
import { sanitizeHeadline, sanitizePosterText } from '../_shared/gujarati-text.ts';
import { MAX_NEWS_AGE_HOURS, isFreshNews, skipReason } from '../_shared/news-age.ts';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const s = (x: unknown, n = 500) => String(x ?? '').slice(0, n);
const num = (x: unknown) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const plain = (h: unknown) => { let t = String(h ?? ''); for (let i = 0; i < 3 && /&(lt|amp|gt|quot|#)/.test(t); i++) t = t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); return sanitizePosterText(t.replace(/<[^>]*>?/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim()); };
const normTitle = (t: string) => t.toLowerCase().replace(/\s+-\s+[^-]{2,60}$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 140);

// Notable categories (Places API New types) -> Gujarati label + newsworthiness boost
const NOTABLE: Record<string, [string, number]> = {
  hospital: ['હોસ્પિટલ', 25], doctor: ['દવાખાનું', 10], pharmacy: ['મેડિકલ સ્ટોર', 5], dental_clinic: ['દાંતનું દવાખાનું', 5],
  school: ['શાળા', 20], primary_school: ['પ્રાથમિક શાળા', 20], secondary_school: ['માધ્યમિક શાળા', 20], university: ['કોલેજ', 20],
  hindu_temple: ['મંદિર', 18], mosque: ['મસ્જિદ', 12], church: ['ચર્ચ', 10],
  local_government_office: ['સરકારી કચેરી', 22], city_hall: ['નગરપાલિકા', 22], police: ['પોલીસ સ્ટેશન', 22], post_office: ['પોસ્ટ ઓફિસ', 15], courthouse: ['કોર્ટ', 20], fire_station: ['ફાયર સ્ટેશન', 20],
  market: ['બજાર', 15], bank: ['બેંક', 12], atm: ['એટીએમ', 3], bus_station: ['બસ સ્ટેશન', 15], gas_station: ['પેટ્રોલ પંપ', 8], farm: ['ખેતર', 5],
};
const catOf = (types: string[], primary?: string) => { for (const t of [primary || '', ...types]) if (NOTABLE[t]) return { key: t, gu: NOTABLE[t][0], boost: NOTABLE[t][1] }; return { key: primary || types[0] || 'place', gu: 'સ્થળ', boost: 0 }; };
const where = (p: any) => (p.area_gu && p.area !== 'kalavad' ? p.area_gu + ' (કાલાવડ)' : 'કાલાવડ');

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = req.headers.get('x-sync-secret') || '';
  const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
  if (!row || secret.length < 32 || !same(await sha256(secret), row.sha256)) return json({ error: 'unauthorized' }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  try {
    if (body.action === 'fetch_official') { // gujaratinformation.gujarat.gov.in times out from GitHub runners; the Edge Function fetches the public district releases instead
      const base = 'https://gujaratinformation.gujarat.gov.in';
      const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
      const page = await fetch(base + '/District-Releases', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
      const html = await page.text();
      const cookie = (page.headers.getSetCookie?.() || []).map((c: string) => c.split(';')[0]).join('; ');
      const token = (html.match(/name="AntiforgeryFieldname"[^>]*value="([^"]+)"/) || [])[1] || '';
      const form = new URLSearchParams({ DepartmentId: '', DistrictId: '17', date: '', date1: '', AntiforgeryFieldname: token, LanguageId: '2' });
      const r = await fetch(base + '/BindPressReleasesGrid', { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest', cookie }, body: form, signal: AbortSignal.timeout(60000) });
      const list: any = await r.json().catch(() => []);
      const items = (Array.isArray(list) ? list : []).slice(0, 400).map((x: any) => ({ id: x.id, departmentId: x.departmentId, districtId: x.districtId, languageId: x.languageId,
        pressTitle: x.pressTitle, pressSubTitle: x.pressSubTitle, pressDesc: String(x.pressDesc || '').slice(0, 6000), pressReleaseDate: x.pressReleaseDate }));
      return json({ ok: page.ok && r.ok, page: page.status, grid: r.status, items });
    }

    if (body.action === 'plan') { // which areas already have a Google baseline and when they were last scanned (for the rotation)
      const scans = await sql`select area, last_scan_at, scans from public.local_area_scans`;
      return json({ scans });
    }

    if (body.action === 'ingest') {
      const places = arr(body.places).filter((p) => p && p.place_id).slice(0, 2000);
      const news = arr(body.news).slice(0, 600), alerts = arr(body.alerts).slice(0, 100);
      const areas = [...new Set(arr(body.areas).map((a) => s(a, 60)))];
      const [run] = await sql`insert into public.local_radar_runs (trigger, google_enabled, calls, areas, note) values (${s(body.trigger, 30)}, ${!!body.google_enabled}, ${sql.json(body.calls || {})}, ${sql.json(areas)}, ${s(body.note, 400) || null}) returning id`;
      const runId = run.id;
      const baselineDone = new Set((await sql`select area from public.local_area_scans`).map((r: any) => r.area));
      const ids = places.map((p) => s(p.place_id, 200));
      const prevRows = ids.length ? await sql`select * from public.local_places where place_id = any(${ids})` : [];
      const prev = new Map(prevRows.map((r: any) => [r.place_id, r]));
      const leads: any[] = [];
      const trending: string[] = [];
      const seenPlace = new Set<string>();
      for (const p of places) {
        const id = s(p.place_id, 200); if (seenPlace.has(id)) continue; seenPlace.add(id);
        const types = arr(p.types).map((t) => s(t, 60)).slice(0, 15);
        const cat = catOf(types, p.primary_type);
        const o: any = prev.get(id);
        const st = s(p.business_status, 40) || null;
        const rc = num(p.user_rating_count), rt = num(p.rating);
        const base = { place_name: s(p.name, 200), village: s(p.area_en || p.area, 80), category: cat.key, lat: num(p.lat), lng: num(p.lng), maps_url: s(p.maps_uri, 500) || null, source_url: s(p.maps_uri, 500) || null, source_name: 'Google Maps', place_id: id };
        const meta = { address: s(p.address, 300), types, rating: rt, user_rating_count: rc, business_status: st, area: p.area };
        if (!o) {
          if (baselineDone.has(p.area)) { // genuinely new on Google Maps since the last scan of this area
            leads.push({ ...base, type: 'place_new', dedupe_key: 'place_new:' + id, score: 45 + cat.boost,
              title: where(p) + 'માં Google Maps પર નવું ' + cat.gu + ': ' + s(p.name, 120),
              summary: 'Google Maps પર પહેલી વાર દેખાયું' + (p.address ? ' · ' + s(p.address, 160) : '') + (rc ? ' · ' + rc + ' રિવ્યૂ' : '') + '. ખરાઈ કરવી.', meta });
          } else if (st === 'CLOSED_TEMPORARILY' || st === 'CLOSED_PERMANENTLY') { // first scan: Google already shows it closed (date of closure unknown)
            leads.push({ ...base, type: 'place_closed', dedupe_key: 'place_closed:' + id + ':' + st, score: 20 + Math.round(cat.boost / 2),
              title: s(p.name, 120) + ' (' + where(p) + ') Google Maps પર ' + (st === 'CLOSED_PERMANENTLY' ? 'કાયમી બંધ' : 'હંગામી બંધ') + ' બતાવે છે',
              summary: 'પહેલા સ્કેનમાં જ Google Maps પર આ સ્થિતિ હતી; ક્યારથી બંધ છે તે ખબર નથી. ખરાઈ કરવી.', meta: { ...meta, at_baseline: true } });
          }
        } else {
          const was = o.business_status;
          if (st && was && st !== was && (st === 'CLOSED_TEMPORARILY' || st === 'CLOSED_PERMANENTLY')) {
            leads.push({ ...base, type: 'place_closed', dedupe_key: 'place_closed:' + id + ':' + st, score: 50 + cat.boost,
              title: s(p.name, 120) + ' (' + where(p) + ') હવે Google Maps પર ' + (st === 'CLOSED_PERMANENTLY' ? 'કાયમી બંધ' : 'હંગામી બંધ'),
              summary: 'અગાઉ: ' + was + ' → હવે: ' + st + '. ખરાઈ કરવી.', meta: { ...meta, previous_status: was } });
          } else if (st === 'OPERATIONAL' && was && was !== 'OPERATIONAL') {
            leads.push({ ...base, type: 'place_reopened', dedupe_key: 'place_reopened:' + id + ':' + new Date().toISOString().slice(0, 10), score: 35 + cat.boost,
              title: s(p.name, 120) + ' (' + where(p) + ') ફરી શરૂ - Google Maps', summary: 'અગાઉ: ' + was + ' → હવે: ચાલુ.', meta: { ...meta, previous_status: was } });
          }
          const prc = num(o.user_rating_count), prt = num(o.rating);
          if (rc !== null && prc !== null) {
            const d = rc - prc;
            const jump = d >= Math.max(15, Math.ceil(prc * 0.25));
            const rtJump = rt !== null && prt !== null && rc >= 20 && Math.abs(rt - prt) >= 0.3;
            if (jump || rtJump) {
              trending.push(id);
              leads.push({ ...base, type: 'place_trending', dedupe_key: 'place_trending:' + id + ':' + new Date().toISOString().slice(0, 10), score: 30 + cat.boost + Math.min(30, d),
                title: s(p.name, 120) + ' (' + where(p) + ') પર અચાનક વધુ પ્રવૃત્તિ: ' + d + ' નવા રિવ્યૂ',
                summary: 'Google રિવ્યૂ ' + prc + ' → ' + rc + (prt !== null && rt !== null ? ', રેટિંગ ' + prt + ' → ' + rt : '') + ' (છેલ્લા સ્કેન પછી).', meta: { ...meta, prev_count: prc, prev_rating: prt } });
            }
          }
        }
      }
      let skippedNews = 0, skippedAlerts = 0, skippedOfficial = 0;
      for (const n of news) {
        const title = sanitizeHeadline(s(n.title, 300)).trim(); const url = s(n.url, 1000);
        if (!title || !url) continue;
        if (!isFreshNews(n.published_at)) { skippedNews++; console.log(`local-radar: skip news "${title.slice(0, 60)}" (${skipReason(n.published_at)})`); continue; }
        const pub = n.published_at ? new Date(n.published_at) : null;
        const ageH = pub ? (Date.now() - pub.getTime()) / 36e5 : 999;
        const isVideo = n.kind === 'video';
        leads.push({ type: isVideo ? 'video' : 'news', title, summary: s(plain(n.summary), 600), place_name: null, village: s(n.village, 80) || 'Kalavad', category: isVideo ? 'youtube' : 'news',
          lat: num(n.lat), lng: num(n.lng), maps_url: n.lat ? 'https://www.google.com/maps/search/?api=1&query=' + n.lat + ',' + n.lng : null,
          source_url: url, source_name: s(n.source_name, 120) || null, place_id: null, published_at: pub && !isNaN(pub.getTime()) ? pub.toISOString() : null,
          dedupe_key: (isVideo ? 'video:' : 'news:') + (await sha256(normTitle(title))).slice(0, 40),
          score: Math.max(5, (n.village && n.village !== 'Kalavad' ? 55 : 45) + (ageH < 24 ? 20 : ageH < 72 ? 10 : 0) + (/[\u0A80-\u0AFF]/.test(title) ? 5 : 0)), meta: { query: s(n.query, 200), lang: n.lang || null } });
      }
      for (const a of alerts) {
        const title = sanitizeHeadline(s(a.title, 300)).trim(); if (!title) continue;
        if (!isFreshNews(a.published_at)) { skippedAlerts++; console.log(`local-radar: skip alert "${title.slice(0, 60)}" (${skipReason(a.published_at)})`); continue; }
        leads.push({ type: 'alert', title, summary: s(plain(a.summary), 800), place_name: null, village: 'Kalavad', category: s(a.category, 60) || 'alert', lat: num(a.lat), lng: num(a.lng), maps_url: null,
          source_url: s(a.url, 1000) || null, source_name: s(a.source_name, 120) || null, place_id: null, published_at: a.published_at || null,
          dedupe_key: 'alert:' + (await sha256(s(a.id || title + (a.published_at || ''), 400))).slice(0, 40), score: 60 + (a.severe ? 20 : 0), meta: { severity: a.severity || null, expires: a.expires || null } });
      }
      const official = arr(body.official).slice(0, 300);
      for (const o of official) {
        const title = sanitizeHeadline(s(o.title, 300)).trim(); const url = s(o.url, 1000);
        if (!title || !url) continue;
        if (!isFreshNews(o.published_at)) { skippedOfficial++; console.log(`local-radar: skip official "${title.slice(0, 60)}" (${skipReason(o.published_at)})`); continue; }
        const pub = o.published_at ? new Date(o.published_at) : null;
        const ageD = pub && !isNaN(pub.getTime()) ? (Date.now() - pub.getTime()) / 864e5 : 999;
        const inTitle = !!o.in_title;
        leads.push({ type: 'official', title, summary: s(plain(o.summary), 800), place_name: null, village: s(o.village, 80) || 'Kalavad', category: s(o.category, 60) || 'government',
          lat: num(o.lat), lng: num(o.lng), maps_url: o.lat ? 'https://www.google.com/maps/search/?api=1&query=' + o.lat + ',' + o.lng : null,
          source_url: url, source_name: s(o.source_name, 120) || null, place_id: null, published_at: pub && !isNaN(pub.getTime()) ? pub.toISOString() : null,
          dedupe_key: 'official:' + (await sha256(url)).slice(0, 40),
          score: Math.min(100, 55 + (inTitle ? 20 : 0) + (ageD <= 1 ? 15 : 0) + (o.village && o.village !== 'Kalavad' ? 5 : 0)),
          meta: { official: true, in_title: inTitle, auto_draft: inTitle && ageD <= 1, matched: s(o.matched, 80) } });
      }
      if (skippedNews || skippedAlerts || skippedOfficial) console.log(`local-radar: skipped ${skippedNews} news, ${skippedAlerts} alerts, ${skippedOfficial} official item(s) outside the ${MAX_NEWS_AGE_HOURS}h window`);
      // bulk statements (one round trip each) - a row-by-row loop over ~800 places exceeds the Edge Function compute limit
      const uniq = [...new Map(places.map((p) => [s(p.place_id, 200), p])).values()];
      const prow = uniq.map((p) => ({ place_id: s(p.place_id, 200), area: s(p.area, 60), name: s(p.name, 200), primary_type: s(p.primary_type, 60) || null, types: arr(p.types).slice(0, 15),
        business_status: s(p.business_status, 40) || null, rating: num(p.rating), user_rating_count: num(p.user_rating_count), lat: num(p.lat), lng: num(p.lng), address: s(p.address, 300), maps_uri: s(p.maps_uri, 500) }));
      const lrow = leads.map((l) => ({ ...l, baseline: !!(l.meta && l.meta.at_baseline), score: Math.max(0, Math.min(100, Math.round(l.score))), published_at: l.published_at || null, meta: l.meta || {} }));
      let created = 0; const byType: Record<string, number> = {}; const trendingLeads: any[] = [];
      await sql.begin(async (tx: any) => {
        if (prow.length) {
          await tx`insert into public.local_place_snapshots (run_id, place_id, area, name, primary_type, business_status, rating, user_rating_count)
            select ${runId}, place_id, area, name, primary_type, business_status, rating, user_rating_count from jsonb_to_recordset(${tx.json(prow)}::jsonb)
            as x(place_id text, area text, name text, primary_type text, business_status text, rating real, user_rating_count int)`;
          await tx`insert into public.local_places (place_id, name, primary_type, types, business_status, rating, user_rating_count, lat, lng, address, maps_uri, area, last_run)
            select place_id, name, primary_type, coalesce(types,'[]'), business_status, rating, user_rating_count, lat, lng, address, maps_uri, area, ${runId} from jsonb_to_recordset(${tx.json(prow)}::jsonb)
            as x(place_id text, name text, primary_type text, types jsonb, business_status text, rating real, user_rating_count int, lat double precision, lng double precision, address text, maps_uri text, area text)
            on conflict (place_id) do update set name = excluded.name, primary_type = excluded.primary_type, types = excluded.types, business_status = excluded.business_status, rating = excluded.rating,
              user_rating_count = excluded.user_rating_count, lat = excluded.lat, lng = excluded.lng, address = excluded.address, maps_uri = excluded.maps_uri, last_seen_at = now(), last_run = excluded.last_run`;
        }
        if (areas.length) await tx`insert into public.local_area_scans (area) select unnest(${areas}::text[]) on conflict (area) do update set last_scan_at = now(), scans = public.local_area_scans.scans + 1`;
        if (lrow.length) {
          const ins = await tx`insert into public.local_leads (type, title, summary, place_name, village, category, lat, lng, maps_url, source_url, source_name, place_id, published_at, score, dedupe_key, baseline, meta, run_id)
            select type, title, summary, place_name, village, category, lat, lng, maps_url, source_url, source_name, place_id, published_at, score, dedupe_key, coalesce(baseline,false), coalesce(meta,'{}'), ${runId}
            from jsonb_to_recordset(${tx.json(lrow)}::jsonb) as x(type text, title text, summary text, place_name text, village text, category text, lat double precision, lng double precision, maps_url text, source_url text, source_name text, place_id text, published_at timestamptz, score int, dedupe_key text, baseline boolean, meta jsonb)
            on conflict (dedupe_key) do nothing returning id, type, place_id`;
          created = ins.length;
          for (const r of ins) { byType[r.type] = (byType[r.type] || 0) + 1; if (r.type === 'place_trending') trendingLeads.push({ lead_id: r.id, place_id: r.place_id }); }
        }
        await tx`update public.local_radar_runs set finished_at = now(), counts = ${tx.json({ places: uniq.length, news_in: news.length, alerts_in: alerts.length, candidates: leads.length, created, by_type: byType, baseline_areas: areas.filter((a) => !baselineDone.has(a)).length })} where id = ${runId}`;
      });
      // auto-queue high-confidence official leads into the draft pipeline (same lead_draft job as the admin "Create draft" button; drafts only)
      const autoQueued: any[] = [];
      const cand = await sql`select id from public.local_leads where type = 'official' and status = 'new' and (meta->>'auto_draft')::boolean is true and not exists (select 1 from public.jobs j where j.lead_id = local_leads.id and j.kind = 'lead_draft') order by id limit 10`;
      for (const c of cand) {
        const [j] = await sql`insert into public.jobs (kind, post_id, lead_id, status, requested_by, auto) values ('lead_draft', null, ${c.id}, 'queued', null, true) returning id`;
        await sql`update public.local_leads set status = 'converted', meta = meta || ${sql.json({ draft_job: j.id, auto_drafted: true })} where id = ${c.id}`;
        autoQueued.push({ lead_id: c.id, job: j.id });
      }
      return json({ ok: true, auto_queued: autoQueued, run: runId, created, by_type: byType, trending: trendingLeads.slice(0, 5) });
    }

    if (body.action === 'enrich') { // latest public review snippets for a trending place (text only, with author attribution kept in meta)
      for (const e of arr(body.items).slice(0, 10)) {
        const reviews = arr(e.reviews).slice(0, 3).map((r) => ({ text: s(r.text, 300), rating: num(r.rating), when: s(r.when, 60), author: s(r.author, 80), author_uri: s(r.author_uri, 300) }));
        await sql`update public.local_leads set meta = meta || ${sql.json({ reviews })} where id = ${Number(e.lead_id)}`;
      }
      if (body.run && body.calls) await sql`update public.local_radar_runs set calls = ${sql.json(body.calls)} where id = ${Number(body.run)}`;
      return json({ ok: true });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('local-radar error', String((e as Error).message).slice(0, 200));
    return json({ error: 'server error' }, 500);
  }
});
