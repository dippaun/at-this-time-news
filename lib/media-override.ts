/**
 * Admin media replacement ("Replace photo/video" and "Remake photo with AI" in the Kalavad admin editor).
 * The admin writes posts.media_override = { url, kind, poster?, source, at } in Supabase (editors/admins only, RLS + a CHECK that the
 * URL lives in our public post-media Storage bucket). remotePull hands it here: we download the file into the media store
 * (gen-adm-*.jpg, which the Pages workflow also keeps on the data branch), point the item's cover + gallery at it so the
 * 2-slide post, the reel frame and future reels use it, and bump the post revision so every frame re-renders.
 * A null override reverts to the pipeline's own image (saved in flags.media.orig on the first replacement).
 */
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { db } from './db';
import { MEDIA_DIR, LOCAL_PREFIX, writeJpeg, imageUsable } from './media';
import { fetchWithTimeout, sha } from './fetcher';

const run = promisify(execFile);
const ORIGIN = (process.env.SUPABASE_SYNC_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/pipeline-sync').replace(/\/functions\/v1\/.*$/, '');
export const MEDIA_BUCKET_PREFIX = `${ORIGIN}/storage/v1/object/public/post-media/`;
export type MediaOverride = { url: string; kind?: 'image' | 'video'; poster?: string | null; source?: string; prompt?: string; at?: string };
type Applied = { url: string; at: string; kind: 'image' | 'video'; source: string; local: string; video: string; orig: { image_url: string; image_src: string; media: string | null } };

const fileOf = (local: string) => path.join(MEDIA_DIR, path.basename(local));
const have = (local: string) => !!local && fs.existsSync(fileOf(local)) && fs.statSync(fileOf(local)).size > 2000;

async function download(url: string, maxBytes: number): Promise<Buffer> {
  const r = await fetchWithTimeout(url, 90000, { headers: { accept: '*/*' } });
  if (!r.ok) throw new Error(`download HTTP ${r.status}`);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > maxBytes) throw new Error('file too large');
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > maxBytes) throw new Error('file too large');
  if (b.length < 2000) throw new Error('file too small');
  return b;
}

/** Download the override into local files. Returns { local jpg, local video }. */
async function fetchFiles(itemId: number, mo: MediaOverride) {
  const h = sha(mo.url).slice(0, 10);
  const jpg = `gen-adm-${itemId}-${h}.jpg`, jpgPath = path.join(MEDIA_DIR, jpg);
  let video = '';
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  if (mo.kind === 'video') {
    const mp4 = `adm-${itemId}-${h}.mp4`, mp4Path = path.join(MEDIA_DIR, mp4);
    if (!fs.existsSync(mp4Path)) {
      const raw = await download(mo.url, 50 * 1024 * 1024); const tmp = mp4Path + '.src'; fs.writeFileSync(tmp, raw);
      try { // normalise to H.264 MP4 (phones send HEVC/MOV); max 60 s, 1080 px wide
        await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-t', '60', '-vf', "scale='min(1080,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', mp4Path], { timeout: 180000 });
      } finally { fs.rmSync(tmp, { force: true }); }
    }
    video = LOCAL_PREFIX + mp4;
    if (!fs.existsSync(jpgPath)) {
      if (mo.poster) await writeJpeg(await download(mo.poster, 15 * 1024 * 1024), jpgPath);
      if (!fs.existsSync(jpgPath)) { // poster = a frame 1 s in
        const tmp = jpgPath + '.png';
        await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', mp4Path, '-frames:v', '1', tmp], { timeout: 30000 }).catch(() => run('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4Path, '-frames:v', '1', tmp], { timeout: 30000 }));
        await writeJpeg(fs.readFileSync(tmp), jpgPath); fs.rmSync(tmp, { force: true });
      }
    }
  } else if (!fs.existsSync(jpgPath)) {
    if (!(await writeJpeg(await download(mo.url, 25 * 1024 * 1024), jpgPath))) throw new Error('not a readable image');
  }
  if (!imageUsable(jpgPath)) { fs.rmSync(jpgPath, { force: true }); throw new Error('image too small or too narrow (min 400x240, aspect 0.55-2.4)'); }
  return { local: LOCAL_PREFIX + jpg, video };
}

/** Apply (or revert) a post's media override. Returns true when the post's visuals changed (caller re-renders). */
export async function applyMediaOverride(postId: number, mo: MediaOverride | null | undefined): Promise<boolean> {
  const d = db();
  const p = d.prepare('SELECT p.id, p.item_id, p.flags, i.image_url, i.image_src, i.media FROM posts p JOIN items i ON i.id=p.item_id WHERE p.id=?').get(postId) as any;
  if (!p) return false;
  const fl = JSON.parse(p.flags || '{}'); const cur: Applied | null = fl.media || null;
  const bump = () => d.prepare('UPDATE posts SET flags=?, rev=rev+1, image_path=NULL, updated_at=? WHERE id=?').run(JSON.stringify(fl), Date.now(), postId);
  if (!mo || !mo.url) {
    if (!cur) return false;
    d.prepare('UPDATE items SET image_url=?, image_src=?, media=? WHERE id=?').run(cur.orig.image_url, cur.orig.image_src, cur.orig.media, p.item_id);
    delete fl.media; bump(); return true;
  }
  if (!mo.url.startsWith(MEDIA_BUCKET_PREFIX) || (mo.poster && !mo.poster.startsWith(MEDIA_BUCKET_PREFIX))) throw new Error('media must come from the post-media bucket');
  const kind = mo.kind === 'video' ? 'video' : 'image';
  if (cur && cur.url === mo.url && cur.at === String(mo.at || '') && have(cur.local) && (kind === 'image' || have(cur.video))) return false;
  const { local, video } = await fetchFiles(p.item_id, { ...mo, kind });
  const orig = cur?.orig || { image_url: p.image_url || '', image_src: p.image_src || '', media: p.media ?? null };
  const media = JSON.stringify(kind === 'video' ? { images: [local], videos: [video] } : { images: [local], videos: [] });
  const src = mo.source === 'ai' || mo.source === 'ai-ref' ? 'admin-ai' : 'admin';
  d.prepare('UPDATE items SET image_url=?, image_src=?, media=?, image_fail=0 WHERE id=?').run(local, src, media, p.item_id);
  fl.media = { url: mo.url, at: String(mo.at || ''), kind, source: mo.source || 'upload', local, video, orig } satisfies Applied;
  bump();
  return true;
}

type LayoutSlot = { url?: string; fx?: number; fy?: number; zoom?: number; local?: string };
type PosterLayout = { count?: number; slots?: LayoutSlot[]; at?: string };

/** Apply a 1–4 photo Slide 1 layout. Extra slot files are stored next to the cover photo. Returns true when frames must re-render. */
export async function applyPosterLayout(postId: number, layout: PosterLayout | null | undefined): Promise<boolean> {
  const d = db();
  const p = d.prepare('SELECT p.id, p.item_id, p.flags FROM posts p WHERE p.id=?').get(postId) as any;
  if (!p) return false;
  const fl = JSON.parse(p.flags || '{}');
  const count = Math.max(1, Math.min(4, Number(layout?.count) || 1));
  const slotsIn = Array.isArray(layout?.slots) ? layout!.slots! : [];
  const stamp = JSON.stringify({ count, slots: slotsIn.map((s) => ({ url: s?.url || '', fx: s?.fx, fy: s?.fy, zoom: s?.zoom })), at: layout?.at || '' });
  if (count <= 1) {
    if (!fl.poster_layout) return false;
    delete fl.poster_layout;
    d.prepare('UPDATE posts SET flags=?, rev=rev+1, image_path=NULL, updated_at=? WHERE id=?').run(JSON.stringify(fl), Date.now(), postId);
    return true;
  }
  if (fl.poster_layout?.stamp === stamp && (fl.poster_layout.slots || []).every((s: LayoutSlot) => !s.url || have(s.local || ''))) return false;
  const slots: LayoutSlot[] = [];
  for (let i = 0; i < count; i++) {
    const s = slotsIn[i] || {};
    const url = String(s.url || '');
    let local = '';
    if (url) {
      if (!url.startsWith(MEDIA_BUCKET_PREFIX)) throw new Error('layout photos must come from the post-media bucket');
      const got = await fetchFiles(p.item_id + i * 100000, { url, kind: 'image' });
      local = got.local;
    }
    slots.push({ url, local, fx: Number(s.fx ?? 50), fy: Number(s.fy ?? 38), zoom: Number(s.zoom ?? 1) });
  }
  fl.poster_layout = { count, slots, at: String(layout?.at || ''), stamp };
  d.prepare('UPDATE posts SET flags=?, rev=rev+1, image_path=NULL, updated_at=? WHERE id=?').run(JSON.stringify(fl), Date.now(), postId);
  return true;
}

/** The media store is a cache (Actions cache + data branch): re-fetch replaced media that went missing so frames and reels keep it. */
export async function repairMediaOverrides(max = 10): Promise<number> {
  const rows = db().prepare("SELECT id, flags FROM posts WHERE flags LIKE '%\"media\":{%' ORDER BY id DESC LIMIT 200").all() as any[];
  let n = 0;
  for (const r of rows) {
    if (n >= max) break;
    const m: Applied | undefined = JSON.parse(r.flags || '{}').media;
    if (!m?.url || (have(m.local) && (m.kind !== 'video' || have(m.video)))) continue;
    try { const item = (db().prepare('SELECT item_id FROM posts WHERE id=?').get(r.id) as any).item_id; await fetchFiles(item, { url: m.url, kind: m.kind }); n++; } catch { /* next run */ }
  }
  return n;
}
