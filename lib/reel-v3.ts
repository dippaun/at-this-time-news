/**
 * v3 reel composer: a playing video / Ken-Burns photo(s) inside the rounded white frame, with the crimson header fixed above it
 * (kicker + hook), logo badge, location pill and handle on top. 1080x1920, H.264, 30 fps, bottom 360px left empty for the Instagram UI.
 * Uses ffmpeg only (free). Layers come from render-v3 (base / fx / mask) so the text is shaped by Satori, not ffmpeg drawtext.
 */
import { watermarkGate } from './photogate';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { WorkspaceSettings } from './db';
import type { FrameData } from './render';
import { renderReelV3Layers } from './render-v3';
import { db } from './db';
import { mediaFile } from './media';
const run = promisify(execFile);

export type ReelMedia = { file: string; kind: 'image' | 'video' };
const FPS = 30, XF = 0.7; // crossfade seconds between clips

/** Local media files of a post's item: gallery images (items.media JSON) else the cover image. */
export function storyMedia(item: { image_url?: string; media?: string }, mediaFile: (u: string) => string): ReelMedia[] {
  const out: ReelMedia[] = []; const seen = new Set<string>();
  const add = (u: string, kind: 'image' | 'video') => { const f = u && u.startsWith('/api/media/') ? mediaFile(u) : ''; if (f && fs.existsSync(f) && !seen.has(f)) { seen.add(f); if (!watermarkGate(f, kind).ok) return; /* watermarked / overlay b-roll never goes into a reel */ out.push({ file: f, kind }); } };
  let m: any = null; try { m = item.media ? JSON.parse(item.media) : null; } catch { /* none */ }
  for (const v of m?.videos || []) add(String(v), 'video');
  if (!out.length) { add(item.image_url || '', 'image'); for (const u of m?.images || []) add(String(u), 'image'); }
  return out;
}

/** 64-bit difference hash via ffmpeg (9x8 gray): galleries often hold the same photo at several resolutions. */
async function ahash(file: string): Promise<number[]> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=9:8:flags=area,format=gray', '-frames:v', '1', '-f', 'rawvideo', '-'], { encoding: 'buffer' as any, maxBuffer: 1 << 16 });
  const b = Array.from(stdout as unknown as Buffer); const bits: number[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(b[y * 9 + x] > b[y * 9 + x + 1] ? 1 : 0);
  return bits;
}
/** Drop near-duplicate images (Hamming distance <= 6 of 64) so the slideshow never repeats a photo. */
export async function dedupeMedia(media: ReelMedia[]): Promise<ReelMedia[]> {
  const kept: { m: ReelMedia; h: number[] | null }[] = [];
  for (const m of media) {
    let h: number[] | null = null;
    if (m.kind === 'image') { try { h = await ahash(m.file); } catch { h = null; } }
    if (h && kept.some((k) => k.h && k.h.reduce((d, v, i) => d + (v !== h![i] ? 1 : 0), 0) <= 6)) continue;
    kept.push({ m, h });
  }
  return kept.map((k) => k.m);
}

export async function composeReelV3(opt: { settings: WorkspaceSettings; data: FrameData; media: ReelMedia[]; seconds?: number; out: string; workDir?: string }) {
  const seconds = Math.max(6, Math.min(60, opt.seconds || 15));
  const media = (await dedupeMedia(opt.media)).slice(0, 6); if (!media.length) throw new Error('reel needs at least one image or video');
  const L = await renderReelV3Layers(opt.settings, opt.data);
  const dir = opt.workDir || path.join(path.dirname(opt.out), `.reel-${process.pid}-${Date.now()}`); fs.mkdirSync(dir, { recursive: true });
  const f = { base: path.join(dir, 'base.png'), fx: path.join(dir, 'fx.png'), mask: path.join(dir, 'mask.png') };
  fs.writeFileSync(f.base, L.base); fs.writeFileSync(f.fx, L.fx); fs.writeFileSync(f.mask, L.mask);
  const { x, y, w, h } = L.window;
  const n = media.length, seg = (seconds + XF * (n - 1)) / n; // each clip's own length so the cross-faded total = seconds
  const args = ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-loop', '1', '-t', String(seconds), '-i', f.base,
    '-framerate', String(FPS), '-loop', '1', '-t', String(seconds), '-i', f.fx, '-framerate', String(FPS), '-loop', '1', '-t', String(seconds), '-i', f.mask];
  media.forEach((m) => { if (m.kind === 'image') args.push('-i', m.file); else args.push('-stream_loop', '-1', '-t', seg.toFixed(2), '-i', m.file); });
  const fc: string[] = [];
  media.forEach((m, i) => {
    const inp = `${i + 3}:v`, frames = Math.ceil(seg * FPS) + 1;
    if (m.kind === 'image') {
      // Ken Burns on a 2x upscaled cover crop (smooth sub-pixel pan), alternating zoom-in / zoom-out and pan direction
      const zin = i % 2 === 0, dx = i % 3 === 1 ? 1 : i % 3 === 2 ? -1 : 0;
      const z = zin ? `1.0+0.16*on/${frames}` : `1.16-0.16*on/${frames}`;
      fc.push(`[${inp}]scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},setsar=1,` +
        `zoompan=z='${z}':x='(iw-iw/zoom)/2+${dx}*(iw-iw/zoom)*0.35':y='(ih-ih/zoom)*0.38':d=${frames}:s=${w}x${h}:fps=${FPS},format=yuv420p[c${i}]`);
    } else {
      fc.push(`[${inp}]fps=${FPS},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,setpts=PTS-STARTPTS,format=yuv420p[c${i}]`);
    }
  });
  let last = 'c0', t = seg - XF;
  for (let i = 1; i < n; i++) { fc.push(`[${last}][c${i}]xfade=transition=fade:duration=${XF}:offset=${t.toFixed(2)}[x${i}]`); last = `x${i}`; t += seg - XF; }
  fc.push(`[2:v]format=gray[mk]`, `[${last}]format=yuva420p[vv]`, `[vv][mk]alphamerge[win]`,
    `[0:v][win]overlay=${x}:${y}:shortest=1[a]`, `[a][1:v]overlay=0:0:shortest=1,format=yuv420p[v]`);
  args.push('-f', 'lavfi', '-t', String(seconds), '-i', 'anullsrc=r=44100:cl=stereo');
  args.push('-filter_complex', fc.join(';'), '-map', '[v]', '-map', `${media.length + 3}:a`, '-t', String(seconds),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-maxrate', '6M', '-bufsize', '12M', '-r', String(FPS), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart', opt.out);
  await run('ffmpeg', args, { timeout: 170000, maxBuffer: 1 << 24 });
  if (!opt.workDir) fs.rmSync(dir, { recursive: true, force: true });
  return { out: opt.out, seconds, clips: n, bytes: fs.statSync(opt.out).size };
}

/** Media for a post row from postWithItem(): reads the item's gallery (items.media) that postWithItem does not select. */
export function storyMediaForPost(p: { item_id?: number; image_url?: string }): ReelMedia[] {
  const row = p.item_id ? (db().prepare('SELECT media FROM items WHERE id=?').get(p.item_id) as { media?: string } | undefined) : undefined;
  return storyMedia({ image_url: p.image_url, media: row?.media }, mediaFile);
}
