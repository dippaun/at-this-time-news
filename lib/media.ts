import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { DATA_DIR } from './db';
import { fetchWithTimeout, sha } from './fetcher';

const run = promisify(execFile);
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const LOCAL_PREFIX = '/api/media/';
export const isLocal = (url?: string | null) => !!url && url.startsWith(LOCAL_PREFIX);

/** Path on disk for an image URL: local (/api/media/x.jpg) or the cache file of a remote URL. */
export function mediaFile(url: string): string {
  if (isLocal(url)) return path.join(MEDIA_DIR, path.basename(url.slice(LOCAL_PREFIX.length)));
  return path.join(MEDIA_DIR, sha(url) + '.jpg');
}

/** Normalise any image buffer to a <=1280px JPEG with ffmpeg; optional crop of the bottom (watermark strip). */
export async function writeJpeg(buf: Buffer, out: string, cropBottomPct = 0): Promise<boolean> {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = out + '.src';
  fs.writeFileSync(tmp, buf);
  try {
    const vf = (cropBottomPct ? `crop=iw:trunc(ih*${(1 - cropBottomPct).toFixed(3)}/2)*2:0:0,` : '') + "scale='min(1280,iw)':-2";
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-frames:v', '1', '-vf', vf, '-q:v', '3', out], { timeout: 20000 });
    return fs.existsSync(out) && fs.statSync(out).size > 2000;
  } catch {
    fs.rmSync(out, { force: true });
    return false;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
/** JPEG pixel size read from the SOF header (no process spawn). */
export function jpegSize(file: string): { w: number; h: number } | null {
  try {
    const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(65536); const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
    for (let i = 2; i + 9 < n; ) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  } catch { /* unreadable */ }
  return null;
}
/** A usable photo: not a logo/thumbnail/banner strip (tiny or extreme aspect images look broken and even crash the frame renderer). */
export function imageUsable(file: string): boolean {
  const s = jpegSize(file);
  return !!s && s.w >= 400 && s.h >= 240 && s.w / s.h >= 0.55 && s.w / s.h <= 2.4;
}

/** Make sure an image is cached on disk. Returns the file path or null.
 *  Tries a plain GET first, then a browser-like GET with the article as Referer (many CDNs 403 hotlinks / bare clients). */
/** YouTube video thumbnails are never used as story images (also never downloaded). */
export const isYtThumb = (u?: string | null) => !!u && /(^|\/\/)([a-z0-9-]+\.)?(ytimg\.com|img\.youtube\.com)\//i.test(u);

export async function ensureMedia(url: string, referer = ''): Promise<string | null> {
  if (!url || isYtThumb(url)) return null;
  const out = mediaFile(url);
  if (fs.existsSync(out) && fs.statSync(out).size > 2000) return imageUsable(out) ? out : null;
  if (isLocal(url) || !/^https?:/.test(url)) return null;
  const attempts: Record<string, string>[] = [{ accept: 'image/*' }, { accept: 'image/avif,image/webp,image/*,*/*;q=0.8', 'user-agent': BROWSER_UA, ...(referer ? { referer } : {}) }];
  for (const headers of attempts) {
    try {
      const r = await fetchWithTimeout(url, 12000, { headers });
      if (!r.ok || !/image|octet/.test(r.headers.get('content-type') || 'image')) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 2000) continue; // tracking pixels / tiny logos
      if (await writeJpeg(buf, out)) { if (imageUsable(out)) return out; fs.rmSync(out, { force: true }); }
    } catch { /* next attempt */ }
  }
  return null;
}

/** Image (publisher-cached or generated) as a data URI for satori frames. */
export async function loadImageDataUri(url: string): Promise<string | null> {
  const f = await ensureMedia(url);
  if (!f || !imageUsable(f)) return null;
  try {
    const data = fs.readFileSync(f);
    return data.length < 2000 ? null : 'data:image/jpeg;base64,' + data.toString('base64');
  } catch {
    return null;
  }
}
