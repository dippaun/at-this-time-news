// Crawl the running app (built with NEXT_PUBLIC_STATIC=1 + basePath) and write a static site for GitHub Pages.
// Usage: node scripts/export-static.mjs  (env: APP=http://127.0.0.1:3000, BASE=/at-this-time-news, OUT=out, DATA_DIR=data)
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const APP = process.env.APP || 'http://127.0.0.1:3000';
const BASE = process.env.BASE || '/at-this-time-news';
const OUT = path.resolve(process.env.OUT || 'out');
const DATA = path.resolve(process.env.DATA_DIR || 'data');
const MAX_PAGES = Number(process.env.MAX_PAGES || 260);
const FRAME_CACHE = path.join(DATA, 'static-frames');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(FRAME_CACHE, { recursive: true });
const keepFrames = new Set();

const write = (rel, buf) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); };
const PAGE_TIMEOUT_MS = Number(process.env.EXPORT_PAGE_TIMEOUT_MS || 30000);
const PAGE_TRIES = Number(process.env.EXPORT_PAGE_TRIES || 3);
const CRAWL_BUDGET_MS = Number(process.env.EXPORT_CRAWL_BUDGET_MS || 8 * 60e3);
async function get(url, tries = 3, timeoutMs = 120000, app = APP) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(app + url, { signal: AbortSignal.timeout(timeoutMs) }); return r; } catch (e) { if (i === tries - 1) throw e; await new Promise((r) => setTimeout(r, 1000 * (i + 1))); }
  }
}
const toJpg = (png, out) => { const tmp = out + '.png'; fs.writeFileSync(tmp, png); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-q:v', '2', out]); fs.rmSync(tmp); };

const pages = new Set(), queue = [], assets = new Set();
const enqueue = (p) => { if (!pages.has(p) && pages.size < MAX_PAGES) { pages.add(p); queue.push(p); } };
['/', '/section/agri/', '/section/industry/', '/section/rajkot/', '/section/general/'].forEach(enqueue);
// Watched keywords (config/keywords.json + WATCH_KEYWORDS_EXTRA) each get a /tag/<key>/ page
const slug = (x) => x.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'kw';
try { for (const k of JSON.parse(fs.readFileSync('config/keywords.json', 'utf8')).keywords || []) enqueue(`/tag/${k.key}/`); } catch {}
try { for (const w of JSON.parse(fs.readFileSync(path.join(DATA, 'remote-config.json'), 'utf8')).watch || []) enqueue(`/tag/${encodeURIComponent(slug(w.en))}/`); } catch {}
for (const raw of (process.env.WATCH_KEYWORDS_EXTRA || '').split(',').map((x) => x.trim()).filter(Boolean)) enqueue(`/tag/${encodeURIComponent(slug(raw))}/`);

const LINK_RE = new RegExp(`${BASE.replace(/\//g, '\\/')}(\\/[^"'\\\\\\s)<>#?]*)`, 'g');
const CRAWL_POOL = [];
for (const u of (process.env.APP_POOL || APP).split(',').map((x) => x.trim()).filter(Boolean)) {
  const h = await fetch(u + BASE + '/api/health/', { signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (h?.ok) CRAWL_POOL.push(u); else console.warn('crawl server not available, skipped:', u);
}
if (!CRAWL_POOL.length) CRAWL_POOL.push(APP);
const CRAWL_WORKERS = Math.max(1, Number(process.env.EXPORT_CRAWL_WORKERS || CRAWL_POOL.length));
const CRITICAL = new Set(['/']);
let crawlRr = 0, n404 = 0, nFail = 0, crawled = 0;
const crawlStarted = Date.now();
function collectLinks(html) {
  for (const m of html.matchAll(LINK_RE)) {
    const u = m[1];
    if (u.startsWith('/_next/') || u.startsWith('/api/')) continue;
    if (/^\/(media|frames)\/|^\/epaper\.jpg$/.test(u)) { assets.add(u); continue; }
    if (/\.[a-z0-9]{2,5}$/i.test(u)) continue; // other files (copied from public/)
    if (/^\/(story\/\d+|section\/[a-z]+|city\/[a-z]+|tag\/[^/]+)?\/?$/.test(u)) enqueue(u.endsWith('/') ? u : u + '/');
  }
}
async function crawlOne(p) {
  if (Date.now() - crawlStarted > CRAWL_BUDGET_MS) throw new Error(`crawl budget ${CRAWL_BUDGET_MS}ms exceeded at ${p} (${crawled}/${pages.size} done, ${queue.length} queued)`);
  const t0 = Date.now();
  let r, lastErr;
  for (let i = 0; i < PAGE_TRIES; i++) {
    const app = CRAWL_POOL[crawlRr++ % CRAWL_POOL.length];
    try { r = await get(BASE + p, 1, PAGE_TIMEOUT_MS, app); lastErr = null; break; }
    catch (e) { lastErr = e; console.warn(`page ${p} try ${i + 1}/${PAGE_TRIES} via ${app}: ${e.message}`); if (i < PAGE_TRIES - 1) await new Promise((ok) => setTimeout(ok, 1000 * (i + 1))); }
  }
  if (!r) {
    nFail++;
    console.error(`page ${p} failed after ${PAGE_TRIES} tries (${Date.now() - t0}ms): ${lastErr?.message}`);
    if (CRITICAL.has(p)) throw lastErr;
    return;
  }
  const ms = Date.now() - t0;
  if (ms > 5000) console.warn(`slow page ${p} ${ms}ms`);
  if (!r.ok) { console.warn('page', p, r.status); n404++; return; }
  const html = await r.text();
  write(path.join(p, 'index.html'), html);
  collectLinks(html);
}
await new Promise((resolve, reject) => {
  let active = 0, settled = false;
  const pump = () => {
    if (settled) return;
    while (active < CRAWL_WORKERS && queue.length) {
      const p = queue.shift();
      active++;
      crawlOne(p).then(() => {
        active--; crawled++;
        if (crawled % 25 === 0 || (!queue.length && !active)) console.log(`crawl ${crawled}/${pages.size} queued=${queue.length} failed=${nFail} 404=${n404} ${Date.now() - crawlStarted}ms`);
        pump();
      }).catch((e) => { if (!settled) { settled = true; reject(e); } });
    }
    if (!active && !queue.length && !settled) { settled = true; resolve(); }
  };
  pump();
});
if (nFail) console.warn(`crawl skipped ${nFail} non-critical pages after retries`);
if (!fs.existsSync(path.join(OUT, 'index.html'))) {
  console.error('critical page missing from export: / is required');
  process.exit(1);
}
console.log(`pages: ${pages.size} (${n404} failed, ${nFail} skipped)`);

// Every post (public pages + the Supabase admin panel) must have its frame and image in the site, not only the ones the crawled pages list.
let manifest = null;
if (process.env.CRON_SECRET) {
  const mr = await fetch(APP + BASE + '/api/assets/', { headers: { authorization: 'Bearer ' + process.env.CRON_SECRET }, signal: AbortSignal.timeout(300000) }).catch(() => null);
  if (mr?.ok) { manifest = await mr.json(); for (const u of [...manifest.media, ...manifest.frames]) assets.add(u); console.log(`manifest: ${manifest.posts} posts, ${manifest.stories} stories, ${manifest.media.length} images, ${manifest.frames.length} frames, ${manifest.repaired} repaired`); }
  else { console.error('assets manifest unavailable:', mr?.status); process.exit(1); }
}

let ok = 0, miss = 0;
// Frames render on the app in parallel (4 workers) and within a time budget: whatever does not fit is deferred to the next run
// (renders are cached in data/static-frames, and a .deferred marker makes the next 5-minute run export + deploy again).
const BUDGET_MS = Number(process.env.EXPORT_BUDGET_MS || 9 * 60e3);
// Render servers: APP_POOL = comma-separated app URLs (the workflow starts extra read-only servers: satori renders are single-threaded per server).
const POOL = [];
for (const u of (process.env.APP_POOL || APP).split(',').map((x) => x.trim()).filter(Boolean)) {
  const h = await fetch(u + BASE + '/api/health/', { signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (h?.ok) POOL.push(u); else console.warn('render server not available, skipped:', u);
}
if (!POOL.length) POOL.push(APP);
let rr = 0;
async function getFrame(url, tries = 2) {
  for (let i = 0; i < tries; i++) {
    const app = POOL[rr++ % POOL.length];
    try { const r = await fetch(app + url, { signal: AbortSignal.timeout(120000) }); if (r.ok || i === tries - 1) return r; } catch (e) { if (i === tries - 1) throw e; }
  }
}
const PRIORITY = new Set(manifest?.priority || []); // frames the admin panel / portals link: never leave them as a 404
// Kalavad posters + detail cards are cached per STYLE (AT THIS TIME MEDIA template + default promotion band): a new style re-renders them,
// and until a frame is re-rendered the previous render is served (stale, never a placeholder) and the frame is deferred to the next run.
const STYLE = /^[a-z0-9-]{3,40}$/.test(manifest?.style || '') ? manifest.style : '';
const styled = (brand, kind) => STYLE && brand === 'kalavad' && kind !== '-reel';
const PENDING = fs.existsSync(new URL('./frame-pending.jpg', import.meta.url)) ? fs.readFileSync(new URL('./frame-pending.jpg', import.meta.url)) : null;
const placeholders = new Set();
const deadline = Date.now() + BUDGET_MS;
const deferred = new Set();
// admin/portal-linked frames first, posters before detail cards, so a style change reaches what people look at first
// The newest Kalavad posts (the first ones in the admin manifest) get both slides before older frames use up the export budget.
const FIRST = new Set();
{
  const ids = new Set();
  for (const u of manifest?.priority || []) {
    const m = u.match(/^\/frames\/kalavad\/(\d+)-/);
    if (!m) continue;
    if (!ids.has(m[1]) && ids.size >= 60) break;
    ids.add(m[1]);
    if (!/-s1\.jpg$|-reel\.jpg$/.test(u)) FIRST.add(u);
  }
}
const rank = (u) => (FIRST.has(u) ? -0.5 : u.startsWith('/frames/') ? (PRIORITY.has(u) ? 0 : 2) + (/-s\d\.jpg$|-reel\.jpg$/.test(u) ? 1 : 0) : -1);
const list = [...assets].sort((a, b) => rank(a) - rank(b));
async function doAsset(u) {
  try {
    if (u.startsWith('/media/')) {
      const f = path.join(DATA, 'media', path.basename(u));
      if (fs.existsSync(f)) { write(u, fs.readFileSync(f)); ok++; } else miss++;
    } else if (u.startsWith('/frames/')) {
      const m = u.match(/\/frames\/(?:(kalavad|jasdan)\/)?(\d+)-(\d+)-[a-z0-9]+-v\d+(-reel|-s\d)?\.jpg$/);
      if (!m) return;
      { m.brand = m[1] === 'jasdan' ? 'jasdan' : 'kalavad'; m[1] = m[2]; m[2] = m[3]; m[3] = m[4]; } // folder = portal brand }

      const legacy = (m.brand === 'jasdan' ? 'jasdan/' : 'kalavad/') + path.basename(u); // one cached render per brand: the portals never share a branded frame
      const rel = styled(m.brand, m[3]) ? 'kalavad/' + STYLE + '--' + path.basename(u) : legacy;
      const cached = path.join(FRAME_CACHE, rel);
      fs.mkdirSync(path.dirname(cached), { recursive: true });
      keepFrames.add(rel);
      if (!fs.existsSync(cached)) {
        if (Date.now() > deadline) {
          deferred.add(u);
          const old = path.join(FRAME_CACHE, legacy);
          if (rel !== legacy && fs.existsSync(old)) { keepFrames.add(legacy); write(u, fs.readFileSync(old)); ok++; } // previous style until re-rendered
          return;
        }
        const dz = (u.match(/-(v\d+)(?:-reel|-s\d)?\.jpg$/) || [])[1] || 'v3'; // design is part of the file name
        const r = await getFrame(`${BASE}/api/frame/${m[1]}${m[3] === '-reel' ? '?format=reel&' : m[3] ? `?slide=${m[3].slice(2)}&` : `?v=${m[2]}&`}design=${dz}${m.brand === 'jasdan' ? '&brand=jasdan' : ''}`);
        if (!r.ok) { deferred.add(u); return; } // a frame that fails to render retries next run (placeholder for priority frames) instead of failing the whole deploy
        toJpg(Buffer.from(await r.arrayBuffer()), cached);
      }
      write(u, fs.readFileSync(cached)); ok++;
    } else if (u === '/epaper.jpg') {
      const r = await get(`${BASE}/api/epaper`);
      if (r.ok) { const tmp = path.join(OUT, 'epaper.jpg'); toJpg(Buffer.from(await r.arrayBuffer()), tmp); ok++; } else miss++;
    }
  } catch (e) { if (u.startsWith('/frames/')) deferred.add(u); else miss++; console.warn('asset', u, e.message); }
}
await Promise.all(Array.from({ length: Number(process.env.EXPORT_WORKERS || 4) }, async () => { for (let u; (u = list.shift()); ) await doAsset(u); }));
// Deferred frames the admin / portals link get a small 'being prepared' picture at their real URL (200, not 404); the next run replaces it.
if (PENDING) for (const u of deferred) if (PRIORITY.has(u) && !fs.existsSync(path.join(OUT, u))) { write(u, PENDING); placeholders.add(u); }
if (placeholders.size) console.warn(`${placeholders.size} priority frames served as placeholders until rendered`);
const DEFER_MARK = path.join(FRAME_CACHE, '.deferred');
if (deferred.size) { fs.writeFileSync(DEFER_MARK, String(deferred.size)); keepFrames.add('.deferred'); console.warn(`export budget reached: ${deferred.size} frames deferred to the next run`); } else fs.rmSync(DEFER_MARK, { force: true });
console.log(`assets: ${ok} written, ${miss} missing`);
// Only keep frame renders still in use (persisted between runs via the Actions cache)
for (const f of fs.readdirSync(FRAME_CACHE)) {
  const fp = path.join(FRAME_CACHE, f);
  if (f === 'kalavad' || f === 'jasdan') { for (const g of fs.readdirSync(fp)) if (!keepFrames.has(`${f}/${g}`)) fs.rmSync(path.join(fp, g)); continue; }
  if (!keepFrames.has(f)) fs.rmSync(fp); // also drops the old shared (pre brand-split) renders
}

// 404 page, Next static assets, public files (fonts are only needed server-side for Satori)
const nf = await get(`${BASE}/__not_found__/`);
write('404.html', await nf.text());
fs.cpSync('.next/static', path.join(OUT, '_next/static'), { recursive: true });
for (const f of fs.readdirSync('public')) if (f !== 'fonts') fs.cpSync(path.join('public', f), path.join(OUT, f), { recursive: true });
// Public /kalavad/ portal removed: redirect /kalavad/ cleanly to /kalavad/admin/ while keeping public/kalavad/admin/ intact.
write('kalavad/index.html', `<!doctype html><html lang="gu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0; url=${BASE}/kalavad/admin/"><link rel="canonical" href="${BASE}/kalavad/admin/"><title>AT THIS TIME KALAVAD · Admin</title><script>location.replace('${BASE}/kalavad/admin/' + location.hash);</script></head><body style="background:#06070b;color:#e2e8f0;font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0"><a href="${BASE}/kalavad/admin/" style="color:#7dd3fc">Redirecting to Kalavad Admin…</a></body></html>`);
write('.nojekyll', '');
const stories = [...pages].filter((p) => p.startsWith('/story/')).length;
// stateAt = changed.at of the pipeline state this build was made from; deferred = frames still to render. The workflow's export job reads both from the LIVE build.json to decide whether a new deploy is needed.
// Frame index for the admin Ads page: which poster / reel frame of each post this deploy actually contains, so the admin can
// fall back to the deployed render when a post's current frame URL (rev + updated_at) is not exported yet or uses an old path.
{
  const idx = {};
  for (const brand of ['kalavad', 'jasdan']) {
    const dir = path.join(OUT, 'frames', brand); const m = {};
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
      const mm = f.match(/^(\d+)-(\d+)-[a-z0-9]+-v\d+(-reel)?\.jpg$/); if (!mm || placeholders.has(`/frames/${brand}/${f}`) || placeholders.has(`/frames/${f}`)) continue;
      if (fs.statSync(path.join(dir, f)).size < 1500) continue;
      (m[mm[1]] ||= {})[mm[3] ? 'r' : 'p'] = f;
    }
    idx[brand] = m;
  }
  write('frames/index.json', JSON.stringify(idx));
}
write('build.json', JSON.stringify({ builtAt: new Date().toISOString(), pages: pages.size, stories, assets: ok, stateAt: Number(process.env.STATE_AT || 0), deferred: deferred.size }));
// Build-time image guard: nothing the admin panel or the portals reference may be missing from the site.
if (manifest) {
  const gone = [...manifest.media, ...manifest.frames].filter((u) => !deferred.has(u) && (!fs.existsSync(path.join(OUT, u)) || fs.statSync(path.join(OUT, u)).size < 1500));
  console.log(`image guard: ${manifest.media.length + manifest.frames.length - gone.length}/${manifest.media.length + manifest.frames.length} assets present`);
  if (gone.length) { console.error('image guard FAILED, missing:', gone.slice(0, 20).join(', '), gone.length > 20 ? `(+${gone.length - 20} more)` : ''); process.exit(1); }
}
if (miss > ok / 4 || stories < 3) { console.error('Too many missing assets or too few stories — not deploying'); process.exit(1); }
