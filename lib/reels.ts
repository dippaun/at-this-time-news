import { clearedReels } from './cleared-reels';
/** Kalavad bulletin reels: when enough new drafted stories pile up, ask the anchor-reel workflow for one reel; sync finished reels (GitHub Releases) into the portal. */
import { db, log, kvGet, kvSet } from './db';
import { fetchWithTimeout } from './fetcher';
import { remoteConfig } from './remote';
import { MAX_NEWS_AGE_MS } from './news-age';

const REPO = process.env.GITHUB_REPOSITORY || 'dippaun/at-this-time-news';
const BATCH_MIN = Number(process.env.REEL_BATCH_MIN || 4);
const BATCH_MAX = Number(process.env.REEL_BATCH_MAX || 5);
const CLAIM_MS = 4 * 3600e3; // a requested reel that never shows up releases its stories after this
export type Reel = { tag: string; url: string; poster: string; story_ids: number[]; title: string; created_at: number };

const gh = (path: string, init: RequestInit = {}) => fetchWithTimeout(`https://api.github.com/repos/${REPO}${path}`, 20000, {
  ...init, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'at-this-time-news', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}), ...(init.headers || {}) } });

/** Pull finished reels (releases tagged kalavad-reel-*) into the `reels` table and mark their stories as reeled. */
export async function syncReels(wsId: number): Promise<number> {
  const d = db(); let n = 0;
  try {
    const r = await gh('/releases?per_page=100');
    if (!r.ok) return 0;
    const rels = (await r.json()) as any[];
    // The releases are the source of truth: a reel whose release was deleted (admin "remove all reels", manual clean-up) leaves the portal too,
    // and its stories become eligible for a new reel. Only when the listing is complete (< 100 releases) so a partial page never wipes reels.
    if (Array.isArray(rels) && rels.length < 100) {
      const live = new Set(rels.filter((x: any) => !x.draft && (x.assets || []).some((a: any) => /\.mp4$/i.test(a.name))).map((x: any) => String(x.tag_name)));
      const gone = (d.prepare("SELECT tag, story_ids FROM reels WHERE tag LIKE 'kalavad-reel-%'").all() as any[]).filter((x) => !live.has(x.tag));
      for (const g of gone) d.prepare('DELETE FROM reels WHERE tag=?').run(g.tag);
      const kept = new Set<number>(); for (const x of d.prepare('SELECT story_ids FROM reels').all() as any[]) for (const id of JSON.parse(x.story_ids || '[]')) kept.add(Number(id));
      for (const g of gone) for (const id of JSON.parse(g.story_ids || '[]')) if (!kept.has(Number(id))) d.prepare("UPDATE items SET reel_state='', reel_at=0 WHERE id=? AND ws_id=? AND reel_state='done'").run(Number(id), wsId);
      if (gone.length) log(wsId, 'info', `Removed ${gone.length} reel(s) whose release no longer exists`);
    }
    for (const rel of rels) {
      if (!String(rel.tag_name || '').startsWith('kalavad-reel-') || rel.draft) continue;
      const mp4 = (rel.assets || []).find((a: any) => /\.mp4$/i.test(a.name)); if (!mp4) continue;
      const jpg = (rel.assets || []).find((a: any) => /\.(jpe?g|png)$/i.test(a.name));
      const ids = (String(rel.body || '').match(/stories:\s*([\d,\s]+)/i)?.[1] || '').split(/[,\s]+/).map(Number).filter(Boolean);
      const info = d.prepare('INSERT OR IGNORE INTO reels (tag, url, poster, story_ids, title, created_at) VALUES (?,?,?,?,?,?)')
        .run(rel.tag_name, mp4.browser_download_url, jpg?.browser_download_url || '', JSON.stringify(ids), String(rel.name || 'કાલાવડ સમાચાર બુલેટિન'), Date.parse(rel.published_at || rel.created_at) || Date.now());
      if (info.changes) { n++; for (const id of ids) d.prepare("UPDATE items SET reel_state='done', reel_at=? WHERE id=? AND ws_id=?").run(Date.now(), id, wsId); }
    }
  } catch (e: any) { log(wsId, 'warn', `Reel sync failed: ${String(e.message).slice(0, 80)}`); }
  if (n) log(wsId, 'success', `Synced ${n} new Kalavad reel(s)`);
  return n;
}

/** When >= BATCH_MIN primary Kalavad drafts are not yet in a reel, trigger the anchor-reel workflow with explicit story ids. */
export async function maybeTriggerReel(wsId: number): Promise<{ triggered: boolean; reason: string; ids?: number[] }> {
  const d = db();
  d.prepare("UPDATE items SET reel_state='' WHERE reel_state='requested' AND reel_at < ?").run(Date.now() - CLAIM_MS);
  if (!process.env.GITHUB_TOKEN || process.env.REELS_DISABLED === '1') return { triggered: false, reason: 'no GITHUB_TOKEN (not running in CI) or disabled' };
  if (d.prepare("SELECT 1 FROM items WHERE ws_id=? AND tag='kalavad' AND reel_state='requested' LIMIT 1").get(wsId)) return { triggered: false, reason: 'a reel is already being produced' };
  // One automatic reel per IST calendar day, including a reel published manually that day. Resets at midnight IST.
  const istDay = (ms: number) => new Date(ms + 330 * 60 * 1000).toISOString().slice(0, 10);
  const today = istDay(Date.now());
  const todaysReel = (d.prepare("SELECT tag, created_at FROM reels WHERE tag LIKE 'kalavad-reel-%'").all() as { tag: string; created_at: number }[])
    .find(r => Number(r.created_at) > 0 && istDay(Number(r.created_at) < 1e11 ? Number(r.created_at) * 1000 : Number(r.created_at)) === today);
  if (todaysReel) return { triggered: false, reason: 'daily reel already exists for ' + today + ' IST (' + todaysReel.tag + '); automatic reels resume tomorrow' };
  // Only stories with a real article/caption (~300+ chars of facts) and an image count toward the 4–5 batch.
  // Short IG/FB photo posts are skipped so the bulletin is not left with 1 usable story.
  const rows = d.prepare(`SELECT i.id FROM items i JOIN posts p ON p.item_id=i.id AND p.status != 'rejected'
    WHERE i.ws_id=? AND i.tag='kalavad' AND i.kprimary=1 AND COALESCE(i.reel_state,'')=''
      AND (
        i.image_src = 'ai-ref' OR i.image_url LIKE '/api/media/gen-ref-%' OR i.image_url LIKE '/api/media/gen-adm-%'
        OR (i.image_url LIKE '/api/media/%' AND i.image_url NOT LIKE '/api/media/gen-%')
      )
      AND (length(trim(coalesce(i.body,''))) >= 40 OR length(trim(coalesce(i.description,''))) >= 40 OR length(trim(coalesce(p.summary,''))) >= 40)
      AND i.published_at > ? ORDER BY i.published_at DESC LIMIT ?`).all(wsId, Date.now() - MAX_NEWS_AGE_MS, BATCH_MAX) as { id: number }[];
  if (rows.length < BATCH_MIN) return { triggered: false, reason: `${rows.length}/${BATCH_MIN} new stories waiting` };
  const ids = rows.map((r) => r.id).reverse(); // oldest first = bulletin order
  const tag = `kalavad-reel-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  const r = await gh('/actions/workflows/anchor-reel.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME || 'main', inputs: { stories: ids.join(','), tag, mandi_endcard: remoteConfig()?.mandiEndcard === false ? '0' : '1' } }) });
  if (r.status !== 204) { log(wsId, 'warn', `Reel trigger failed: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`); return { triggered: false, reason: `dispatch HTTP ${r.status}` }; }
  d.prepare(`UPDATE items SET reel_state='requested', reel_at=? WHERE id IN (${ids.map(() => '?').join(',')})`).run(Date.now(), ...ids);
  kvSet('kalavad_reel_last', JSON.stringify({ tag, ids, at: Date.now() }));
  log(wsId, 'success', `Triggered Kalavad bulletin reel ${tag} for stories ${ids.join(',')}`);
  return { triggered: true, reason: 'dispatched', ids };
}

export function kalavadReels(limit = 6): Reel[] {
  return (db().prepare('SELECT * FROM reels ORDER BY created_at DESC').all() as any[]).filter((r) => !clearedReels.has(String(r.tag))).slice(0, limit).map((r) => ({ ...r, story_ids: JSON.parse(r.story_ids || '[]') }));
}
export const reelStatus = () => ({ last: kvGet('kalavad_reel_last') });
