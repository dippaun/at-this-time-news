import fs from 'fs';
import path from 'path';
import { db, listWorkspaces } from '@/lib/db';
import { MEDIA_DIR, imageUsable } from '@/lib/media';
import { frameUrl } from '@/lib/site';
import { slidesForPost, postWithItem } from '@/lib/pipeline';
import { guaranteeImages } from '@/lib/imagefix';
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
  const frames: string[] = [];
  c.posts.forEach((p, idx) => {
    for (const b of ['kalavad', 'jasdan'] as const) frames.push(frameUrl(p.id, p.rev, 'post', p.updated_at, b));
    { // 2-slide post: s4 = detail card for EVERY post (admin carousel slide 2); s1 = poster with swipe hint (public story page, newest only)
      let n = 1; try { n = slidesForPost(postWithItem(p.id)); } catch { /* single image */ }
      if (n > 1 && p.id < 5000000000) { for (const b of ['kalavad', 'jasdan'] as const) { frames.push(frameUrl(p.id, p.rev, 's4', p.updated_at, b)); if (idx < 120) frames.push(frameUrl(p.id, p.rev, 's1', p.updated_at, b)); } }
    }
  });
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  return Response.json({ media, frames: frames.map((f) => (base && f.startsWith(base) ? f.slice(base.length) : f)), posts: c.posts.length, stories: c.items.length, repaired, stillMissing: c.missing.length });
}
