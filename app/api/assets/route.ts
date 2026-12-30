import fs from 'fs';
import path from 'path';
import { db, listWorkspaces } from '@/lib/db';
import { MEDIA_DIR, imageUsable } from '@/lib/media';
import { frameUrl } from '@/lib/site';
import { slidesForPost, postWithItem } from '@/lib/pipeline';
import { guaranteeImages } from '@/lib/imagefix';
import crypto from 'crypto';
import { defaultAd } from '@/lib/ads';
// @ts-ignore plain ESM layout module
import { ATM } from '@/lib/atm-layout.mjs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Build-time manifest for the static export: every frame + image the public pages AND the admin panel (Supabase) point at.
 * Self-repairing: any live post whose image file is missing is re-fetched / replaced by a headline card first (no network-heavy AI here).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if ((req.headers.get('authorization') || '') !== `Bearer ${secret}` || !secret) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const have = (u: string) => { const f = path.join(MEDIA_DIR, path.basename(u)); return fs.existsSync(f) && fs.statSync(f).size > 2000 && imageUsable(f); };
  const collect = () => {
    const d = db();
    const posts = d.prepare("SELECT p.id, p.rev, p.updated_at, p.item_id, i.image_url FROM posts p JOIN items i ON i.id=p.item_id WHERE p.status != 'rejected' AND i.processed != 3 ORDER BY p.id DESC").all() as any[];
    const items = d.prepare("SELECT id, image_url FROM items WHERE processed != 3 AND ((tag='kalavad' AND kprimary=1) OR id IN (SELECT item_id FROM posts WHERE status != 'rejected')) ORDER BY id DESC LIMIT 1400").all() as any[];
    const missing = items.filter((i) => !i.image_url?.startsWith('/api/media/') || !have(i.image_url)).map((i) => i.id);
    return { posts, items, missing };
  };
  let c = collect();
  let repaired = 0;
  if (c.missing.length) {
    for (const ws of listWorkspaces()) await guaranteeImages(ws.id, { aiCap: 0, budgetMs: 90000 });
    repaired = c.missing.length; c = collect();
  }
  const media = [...new Set(c.items.map((i) => i.image_url).filter((u: string) => u?.startsWith('/api/media/')).map((u: string) => '/media/' + path.basename(u)))];
  // Priority tiers (the export renders in this order, so a time-boxed run always finishes what people actually open first):
  //   1. Kalavad frames of the newest ADMIN_PRIORITY_POSTS posts  = everything the admin panel lists (post + detail slide) and the Kalavad portal links
  //   2. main-portal (jasdan) frames of the newest MAIN_PRIORITY_POSTS posts, incl. the 9:16 reel frame the story pages link
  //   3. Kalavad frames of all older posts. Old posts get NO jasdan frames: the main portal only links the newest stories (the crawl adds any it does link).
  const ADMIN_N = Number(process.env.ADMIN_PRIORITY_POSTS || 700), MAIN_N = Number(process.env.MAIN_PRIORITY_POSTS || 220);
  const admin: string[] = [], main: string[] = [], rest: string[] = [];
  c.posts.forEach((p, idx) => {
    let n = 1; try { n = slidesForPost(postWithItem(p.id)); } catch { /* single image */ }
    // Current pipeline posts also use ids >= 5e9. Every Kalavad carousel needs its detail card, whatever its id.
    const multi = n > 1;
    const legacyMulti = multi && p.id < 5000000000; // additional legacy / main-portal frames; the crawl adds linked main-portal frames
    const k = idx < ADMIN_N ? admin : rest;
    k.push(frameUrl(p.id, p.rev, 'post', p.updated_at, 'kalavad'));
    if (multi) k.push(frameUrl(p.id, p.rev, 's4', p.updated_at, 'kalavad'));
    if (legacyMulti && idx < 120) k.push(frameUrl(p.id, p.rev, 's1', p.updated_at, 'kalavad'));
    if (idx < MAIN_N) {
      main.push(frameUrl(p.id, p.rev, 'post', p.updated_at, 'jasdan'));
      if (legacyMulti) { main.push(frameUrl(p.id, p.rev, 's4', p.updated_at, 'jasdan')); if (idx < 120) main.push(frameUrl(p.id, p.rev, 's1', p.updated_at, 'jasdan')); }
      main.push(frameUrl(p.id, p.rev, 'reel', p.updated_at, 'jasdan')); // story pages link the reel frame (posts 3183/3184/3205 returned 404 without it)
    }
  });
  // The admin's "no news content" tab lists validator-rejected posts, and editors open them in the same 2-slide preview:
  // export their poster AND the detail card (s4) right after the live tiers, so the preview always shows both slides.
  try {
    const nc = db().prepare("SELECT p.id, p.rev, p.updated_at FROM posts p JOIN items i ON i.id=p.item_id WHERE p.status='rejected' AND p.flags LIKE '%\"validation\"%' AND p.flags NOT LIKE '%\"override\":true%' AND i.processed != 3 ORDER BY p.id DESC LIMIT 400").all() as any[];
    for (const p of nc) { admin.push(frameUrl(p.id, p.rev, 'post', p.updated_at, 'kalavad')); admin.push(frameUrl(p.id, p.rev, 's4', p.updated_at, 'kalavad')); }
  } catch { /* optional */ }
  // Every other rejected post the admin can still open (human rejects) gets its detail card too.
  try {
    const rj = db().prepare("SELECT p.id, p.rev, p.updated_at FROM posts p JOIN items i ON i.id=p.item_id WHERE p.status='rejected' AND NOT (p.flags LIKE '%\"validation\"%' AND p.flags NOT LIKE '%\"override\":true%') AND i.processed != 3 ORDER BY p.id DESC LIMIT 200").all() as any[];
    for (const p of rj) { rest.push(frameUrl(p.id, p.rev, 'post', p.updated_at, 'kalavad')); rest.push(frameUrl(p.id, p.rev, 's4', p.updated_at, 'kalavad')); }
  } catch { /* optional */ }
  const frames = [...admin, ...main, ...rest];
  const priority = [...admin, ...main];
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const rel = (f: string) => (base && f.startsWith(base) ? f.slice(base.length) : f);
  // Kalavad poster style: template version + the default promotion band. A change re-renders the Kalavad posters (export cache key).
  const style = ATM.STYLE + '-' + crypto.createHash('sha1').update(defaultAd(listWorkspaces()[0]?.id)?.url || 'none').digest('hex').slice(0, 8);
  return Response.json({ style, media, frames: frames.map(rel), priority: priority.map(rel), posts: c.posts.length, stories: c.items.length, repaired, stillMissing: c.missing.length });
}
