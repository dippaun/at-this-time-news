/**
 * Ads (જાહેરાત): advertiser footer bands on Kalavad posts and bulletin reels.
 * Campaigns are created in the Supabase admin panel; the admin renders the footer bands itself (canvas) and stores them in the
 * public 'ads' bucket, so the preview there is pixel-identical to what the pipeline pastes here.
 * Placements are claimed ONLY through the ads-sync Edge Function (Postgres advisory lock, unique per post/reel), so repeated
 * runs and re-renders never double count. A post keeps the creative it was first placed with (a new image = future placements).
 * Never logs the sync secret. If the call fails, nothing changes (existing ads stay as they are).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DATA_DIR, db, log, getWorkspace, saveSettings } from './db';
import { remoteEnabled } from './remote';

/** Footer band geometry (keep in sync with admin-src/ads.js): band PNGs are full width, with a 20px transparent margin baked in. */
export const AD_BAND = { post: { w: 1080, h: 170, y: 1350 - 170 }, reel: { w: 1080, h: 230, y: 1600 } } as const;
const URL_ = (process.env.SUPABASE_ADS_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/ads-sync');
export type PostAd = { pl: number; c: number; url: string; rev: number };

async function call(body: any): Promise<any> {
  const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-secret': process.env.KALAVAD_SYNC_SECRET || '' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`ads ${body.action} HTTP ${r.status}: ${t.slice(0, 160)}`);
  return JSON.parse(t);
}

/** The DEFAULT promotion (built-in Atur unless an editor picked another default in the admin). Kept in the workspace settings by syncAds
 *  from Supabase (private.default_promotion()), so the export job renders it without calling Supabase. */
export function defaultAd(wsId?: number): PostAd | null {
  try {
    const a: any = (getWorkspace(Number(wsId) || 1)?.settings as any)?.adDefault;
    return a && typeof a.url === 'string' && /^https:\/\//.test(a.url) ? { pl: 0, c: Number(a.c) || 0, url: a.url, rev: Number(a.rev) || 1 } : null;
  } catch { return null; }
}
/** Footer band of a post: the editor's / placed campaign (flags.ad) > none if the editor removed promotion (flags.adOff) > the default promotion.
 *  The main (Jasdan) portal never gets the default band (brand = 'jasdan' => explicit placements only, as before). */
export function postAd(p: any, brand: 'kalavad' | 'jasdan' = 'kalavad'): PostAd | null {
  let fl: any = {};
  try { fl = JSON.parse(p?.flags || '{}'); } catch { return null; }
  const a = fl.ad; if (a && typeof a.url === 'string' && /^https:\/\//.test(a.url)) return a;
  if (fl.adOff || brand === 'jasdan') return null;
  return defaultAd(p?.ws_id);
}

const bandCache = new Map<string, string>();
/** The band PNG as a data URI (cached in DATA_DIR/media/ad-<sha>.png). Null if it cannot be loaded (the frame then renders without it). */
export async function adBandDataUri(p: any, brand: 'kalavad' | 'jasdan' = 'kalavad'): Promise<string | null> {
  const ad = postAd(p, brand); if (!ad) return null;
  const hit = bandCache.get(ad.url); if (hit) return hit;
  const f = path.join(DATA_DIR, 'media', `ad-${crypto.createHash('sha1').update(ad.url).digest('hex').slice(0, 16)}.png`);
  try {
    if (!fs.existsSync(f) || fs.statSync(f).size < 500) {
      const r = await fetch(ad.url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 500 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf);
    }
    const uri = 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
    bandCache.set(ad.url, uri); return uri;
  } catch (e: any) { console.warn('[ads] band unavailable for post', p?.id, String(e.message).slice(0, 80)); return null; }
}

/**
 * Claim ad slots for the freshest unpublished Kalavad posts and apply them: posts that gain (or lose, e.g. rejected) an ad get a new
 * revision and are re-rendered, so the next export ships the new frame. Returns how many posts changed.
 */
export async function syncAds(wsId: number, renderPost: (id: number) => Promise<any>): Promise<number> {
  if (!remoteEnabled() || process.env.ADS_DISABLED === '1') return 0;
  const d = db();
  const fresh = d.prepare(`SELECT p.id FROM posts p JOIN items i ON i.id=p.item_id WHERE p.ws_id=? AND i.tag='kalavad' AND i.kprimary=1 AND p.status IN ('pending','approved') ORDER BY p.created_at DESC LIMIT 60`).all(wsId) as { id: number }[];
  const withAd = d.prepare(`SELECT id FROM posts WHERE ws_id=? AND json_extract(flags, '$.ad') IS NOT NULL`).all(wsId) as { id: number }[];
  const ids = [...new Set([...fresh.map((r) => r.id), ...withAd.map((r) => r.id)])];
  if (!ids.length) return 0;
  const res = await call({ action: 'claim_posts', posts: ids });
  if (!res?.ok || !Array.isArray(res.placements)) throw new Error('ads: bad response');
  const want = new Map<number, PostAd>();
  for (const x of res.placements) want.set(Number(x.post_id), { pl: Number(x.placement_id), c: Number(x.campaign_id), url: String(x.creative_url), rev: Number(x.creative_rev) || 1 });
  // posts an editor promoted from the admin (maybe outside the freshest 60) come back too
  for (const id of want.keys()) if (!ids.includes(id) && d.prepare('SELECT 1 FROM posts WHERE id=? AND ws_id=?').get(id, wsId)) ids.push(id);
  let changed = 0;
  // default promotion (stored in Postgres: ad_campaigns.is_default) -> workspace settings, so every render / export uses it
  const df = res.default && /^https:\/\//.test(String(res.default.band_post_url || ''))
    ? { c: Number(res.default.id) || 0, url: String(res.default.band_post_url), reelUrl: String(res.default.band_reel_url || ''), rev: Number(res.default.creative_rev) || 1 } : null;
  const prevDf = (getWorkspace(wsId)?.settings as any)?.adDefault || null;
  if (JSON.stringify(prevDf) !== JSON.stringify(df)) {
    saveSettings(wsId, { adDefault: df } as any);
    log(wsId, 'info', 'Ads: default promotion ' + (df ? 'campaign #' + df.c : 'none') + ' (Kalavad posters re-render with it)');
    fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now()));
  }
  // posts where the editor chose "no promotion" (post_promotions.mode = 'off'): no default band either
  const off = new Set<number>((Array.isArray(res.off) ? res.off : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0));
  const flaggedOff = (d.prepare("SELECT id FROM posts WHERE ws_id=? AND json_extract(flags, '$.adOff') IS NOT NULL").all(wsId) as { id: number }[]).map((r) => r.id);
  for (const id of new Set([...off, ...flaggedOff])) {
    const row = d.prepare('SELECT id, flags FROM posts WHERE id=? AND ws_id=?').get(id, wsId) as any; if (!row) continue;
    const fl = (() => { try { return JSON.parse(row.flags || '{}'); } catch { return {}; } })();
    if (!!fl.adOff === off.has(id)) continue;
    if (off.has(id)) fl.adOff = true; else delete fl.adOff;
    d.prepare('UPDATE posts SET flags=?, rev=rev+1, updated_at=? WHERE id=?').run(JSON.stringify(fl), Date.now(), id);
    try { await renderPost(id); } catch (e: any) { log(wsId, 'warn', 'Promotion re-render of post #' + id + ' failed: ' + String(e.message).slice(0, 80)); }
    changed++;
  }
  for (const id of ids) {
    const row = d.prepare('SELECT id, flags FROM posts WHERE id=?').get(id) as any; if (!row) continue;
    const fl = (() => { try { return JSON.parse(row.flags || '{}'); } catch { return {}; } })();
    const cur: PostAd | null = fl.ad || null, next = want.get(id) || null;
    if ((cur?.pl ?? null) === (next?.pl ?? null) && (cur?.url ?? null) === (next?.url ?? null)) continue;
    if (next) fl.ad = next; else delete fl.ad;
    d.prepare('UPDATE posts SET flags=?, rev=rev+1, updated_at=? WHERE id=?').run(JSON.stringify(fl), Date.now(), id);
    try { await renderPost(id); } catch (e: any) { log(wsId, 'warn', `Ad re-render of post #${id} failed: ${String(e.message).slice(0, 80)}`); }
    changed++;
  }
  if (changed || res.new) log(wsId, 'info', `Ads: ${res.new || 0} new placement(s), ${changed} post frame(s) updated, ${want.size} post(s) carry an ad`);
  if (changed) fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now()));
  return changed;
}
