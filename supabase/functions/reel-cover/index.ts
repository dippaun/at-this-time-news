// reel-cover: builds the 9:16 Kalavad reel cover.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import { Image } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
const SUPA = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const W = 1080, H = 1920;
const PUBLIC = SUPA.replace(/\/+$/, '') + '/storage/v1/object/public';
const LOGO_URL = 'https://raw.githubusercontent.com/dippaun/at-this-time-news/main/public/brand/atm-logo.png';
const ANCHOR_URL = PUBLIC + '/posters/brand/anchor-v4-cutout.png';
const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-3-pro-image'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-sync-secret',
  'access-control-allow-methods': 'POST, OPTIONS',
  vary: 'origin',
});
async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function fetchBytes(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('fetch ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
function idsOf(v: unknown): number[] {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}
function https(v: unknown): string {
  return typeof v === 'string' && /^https:\/\//i.test(v.trim()) ? v.trim() : '';
}
function overridePhoto(v: any): string {
  if (typeof v === 'string') {
    if (https(v)) return https(v);
    try { v = JSON.parse(v); } catch { return ''; }
  }
  if (!v || typeof v !== 'object') return '';
  // A video override is not a still photo; use its thumbnail if it has one.
  if (v.kind === 'video') return https(v.poster);
  return https(v.url);
}
type PhotoSources = { raw: string[][]; rendered: string[][] };
async function postPhotos(reel: any): Promise<PhotoSources> {
  let postIds = idsOf(reel.post_ids);
  const storyIds = idsOf(reel.story_ids);
  // Older bridge-created reels kept their post ids only on the reel request.
  if (!postIds.length && reel.tag && !reel.edited_at) {
    const [q] = await sql`select post_ids from public.reel_requests where tag = ${reel.tag} and cardinality(post_ids) > 0 order by id desc limit 1`;
    if (q) postIds = idsOf(q.post_ids);
  }
  const groups: any[][] = [];
  if (postIds.length) {
    const rows = await sql`select p.id, p.story_id, p.headline, p.media_override, p.frame_url, p.reel_frame_url, s.image_url
      from public.posts p left join public.stories s on s.id = p.story_id
      where p.id = any(${postIds}::bigint[])`;
    const byId = new Map(rows.map((p: any) => [Number(p.id), p]));
    for (const id of postIds) {
      const p: any = byId.get(id);
      if (p) groups.push([p]);
    }
  }
  if (storyIds.length && (!groups.length || !groups.some((g) => g.some((p) => overridePhoto(p.media_override) || https(p.image_url))))) {
    const rows = await sql`select s.id as story_id, p.id, p.headline, p.media_override, p.frame_url, p.reel_frame_url, s.image_url
      from public.stories s left join public.posts p on p.story_id = s.id
      where s.id = any(${storyIds}::bigint[]) order by p.id desc nulls last`;
    for (const sid of storyIds) {
      const group = rows.filter((p: any) => Number(p.story_id) === sid);
      if (group.length) groups.push(group);
    }
  }
  const raw: string[][] = [], rendered: string[][] = [];
  for (const posts of groups) {
    const a = [...new Set(posts.flatMap((p) => [overridePhoto(p.media_override), https(p.image_url)]).filter(Boolean))];
    const b = [...new Set(posts.flatMap((p) => [https(p.reel_frame_url), https(p.frame_url)]).filter(Boolean))];
    if (a.length) raw.push(a);
    if (b.length) rendered.push(b);
  }
  if (https(reel.poster)) rendered.push([https(reel.poster)]);
  return { raw, rendered };
}
function mimeOf(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  return '';
}
type LoadedPhoto = { url: string; bytes: Uint8Array; type: string; img: Image | null };
async function loadPhoto(url: string): Promise<LoadedPhoto | null> {
  try {
    const r = await fetch(url, { headers: { accept: 'image/jpeg,image/png,image/webp;q=0.8,image/*;q=0.5' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    const type = mimeOf(bytes);
    if (type === 'image/webp') return { url, bytes, type, img: null }; // Gemini reads WebP directly.
    const img = await Image.decode(bytes);
    return { url, bytes, type: type || 'image/jpeg', img };
  } catch { return null; }
}
async function loadPhotos(groups: string[][]): Promise<LoadedPhoto[]> {
  const results = await Promise.all(groups.slice(0, 8).map(async (candidates) => {
    for (const url of candidates) {
      const photo = await loadPhoto(url);
      if (photo) return photo;
    }
    return null;
  }));
  const seen = new Set<string>();
  return results.filter((p): p is LoadedPhoto => {
    if (!p || seen.has(p.url)) return false;
    seen.add(p.url);
    return true;
  });
}
async function storedSources(tag: string) {
  const r = await fetch(SUPA + '/storage/v1/object/list/reels', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + SERVICE, apikey: SERVICE, 'content-type': 'application/json' },
    body: JSON.stringify({ prefix: tag + '/', limit: 100 }),
  });
  if (!r.ok) return [];
  const rows = await r.json();
  return (rows || []).map((x: any) => String(x.name || '')).filter((n: string) => /^src-\d+\.jpg$/.test(n)).sort()
    .map((n: string) => PUBLIC + '/reels/' + tag + '/' + n);
}
async function geminiMerge(images: { bytes: Uint8Array; type: string }[]) {
  let key = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  if (!key) {
    try {
      const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`;
      key = String(kv?.k || '').trim();
    } catch { /* vault optional */ }
  }
  if (!key || !images.length) return null;
  const prompt = [
    'Create one vertical 9:16 photorealistic news banner background by merging ALL of the attached news photographs into a single cohesive scene.',
    'Blend the photographs naturally into one realistic documentary composition, as if shot for a Gujarati TV news bulletin in rural Gujarat, India.',
    'Keep the scenes recognizable. Do not add any text, letters, numbers, captions, logos, watermarks, borders, frames, signs, tape lettering, or UI. Do not reproduce text that appears inside the source photographs.',
    'Do not depict blood, gore, wounds, injuries, corpses, or graphic violence. Keep the scene calm, realistic, and suitable as a news cover.',
    'Absolutely no readable or unreadable writing anywhere: no crime-scene tape text, no banners, posters, hoardings, number plates, signs or labels with letters. If a source photo contains police tape, show plain tape with no printing, or leave the tape out. The finished image must contain zero text.',
    'Do not add a news anchor or presenter. Leave the center and the top area visually calm enough for a logo and an anchor to be placed later.',
    'No illustration, no collage borders, no split-screen lines.',
  ].join(' ');
  const parts: any[] = [{ text: prompt }];
  for (const im of images.slice(0, 8)) {
    let bin = '';
    for (let i = 0; i < im.bytes.length; i += 0x8000) bin += String.fromCharCode(...im.bytes.subarray(i, i + 0x8000));
    parts.push({ inlineData: { mimeType: im.type || 'image/jpeg', data: btoa(bin) } });
  }
  for (const model of IMAGE_MODELS) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '9:16' } } }),
        signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) continue;
      const j = await r.json();
      const part = (j.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data);
      if (!part) continue;
      const bin = atob(part.inlineData.data);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return { bytes: out, model };
    } catch { /* try next model */ }
  }
  return null;
}
function coverCrop(img: Image, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  img.resize(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
  const x = Math.max(0, Math.round((img.width - w) / 2));
  const y = Math.max(0, Math.round((img.height - h) / 2));
  img.crop(x, y, Math.min(w, img.width - x), Math.min(h, img.height - y));
  if (img.width !== w || img.height !== h) img.resize(w, h);
  return img;
}
async function collage(images: Image[]) {
  const canvas = new Image(W, H);
  canvas.fill(0x101216ff);
  if (!images.length) return canvas;
  const n = images.length;
  const cols = n <= 2 ? 1 : 2;
  const rows = Math.ceil(n / cols);
  const cw = Math.floor(W / cols), ch = Math.floor(H / rows);
  images.forEach((src, i) => {
    const tile = coverCrop(src.clone(), cw, ch);
    canvas.composite(tile, (i % cols) * cw, Math.floor(i / cols) * ch);
  });
  return canvas;
}

function makeShadow(anchor: Image) {
  const pad = 28;
  const sw = anchor.width + pad * 2;
  const sh = anchor.height + pad * 2;
  const alpha = new Float32Array(sw * sh);
  for (let y = 0; y < anchor.height; y++) {
    for (let x = 0; x < anchor.width; x++) {
      const c = anchor.getPixelAt(x + 1, y + 1);
      alpha[(y + pad) * sw + (x + pad)] = c & 0xff;
    }
  }
  const blur = (src: Float32Array) => {
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    const r = 10;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let sum = 0, n = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + k;
          if (xx < 0 || xx >= sw) continue;
          sum += src[y * sw + xx]; n++;
        }
        tmp[y * sw + x] = sum / n;
      }
    }
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let sum = 0, n = 0;
        for (let k = -r; k <= r; k++) {
          const yy = y + k;
          if (yy < 0 || yy >= sh) continue;
          sum += tmp[yy * sw + x]; n++;
        }
        out[y * sw + x] = sum / n;
      }
    }
    return out;
  };
  const soft = blur(blur(alpha));
  const img = new Image(sw, sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const a = Math.min(170, Math.round(soft[y * sw + x] * 0.72));
      if (a > 0) img.setPixelAt(x + 1, y + 1, a >>> 0);
    }
  }
  return img;
}

async function compose(bg: Image) {
  const canvas = coverCrop(bg, W, H);
  const shade = new Image(W, H);
  shade.fill(0x00000055);
  canvas.composite(shade, 0, 0);
  const logo = await Image.decode(await fetchBytes(LOGO_URL));
  const logoW = 640;
  logo.resize(logoW, Math.round(logo.height * (logoW / logo.width)));
  canvas.composite(logo, Math.round((W - logo.width) / 2), 286);
  const anchor = await Image.decode(await fetchBytes(ANCHOR_URL));
  const anchorW = 1040;
  anchor.resize(anchorW, Math.round(anchor.height * (anchorW / anchor.width)));
  const ax = Math.round((W - anchor.width) / 2);
  const ay = H - anchor.height; // desk sits on the bottom edge so the anchor is grounded
  const shadow = makeShadow(anchor);
  canvas.composite(shadow, ax - 28, ay - 28 - 6);
  canvas.composite(anchor, ax, ay);
  const fade = new Image(W, 220);
  for (let y = 0; y < fade.height; y++) {
    const a = Math.round(150 * (y / (fade.height - 1)));
    for (let x = 0; x < W; x++) fade.setPixelAt(x + 1, y + 1, (0x00000000 | a) >>> 0);
  }
  canvas.composite(fade, 0, H - fade.height);
  return canvas;
}
async function upload(path: string, bytes: Uint8Array, type: string) { return uploadTo('reels', path, bytes, type); }
async function uploadTo(bucket: string, path: string, bytes: Uint8Array, type: string) {
  const r = await fetch(SUPA + '/storage/v1/object/' + bucket + '/' + path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + SERVICE, apikey: SERVICE, 'content-type': type, 'x-upsert': 'true', 'cache-control': 'public, max-age=31536000' },
    body: bytes,
  });
  if (!r.ok) throw new Error('upload failed ' + r.status + ' ' + (await r.text()).slice(0, 160));
}
Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const admin = createClient(SUPA, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const syncHeader = req.headers.get('x-sync-secret') || '';
    if (syncHeader) {
      const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
      const envSecret = (Deno.env.get('KALAVAD_SYNC_SECRET') || '').trim();
      const hashOk = !!(row && syncHeader.length >= 32 && sameSecret(await sha256(syncHeader), row.sha256));
      const envOk = envSecret.length >= 32 && sameSecret(syncHeader, envSecret);
      let workerOk = false;
      if (!hashOk && !envOk) {
        try {
          const [wk] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'atur_bridge_worker_secret' limit 1`;
          const worker = String(wk?.k || '').trim();
          workerOk = worker.length >= 32 && sameSecret(syncHeader, worker);
        } catch { /* optional */ }
      }
      if (!hashOk && !envOk && !workerOk) return json({ error: 'unauthorized' }, 401);
    } else if (!(token && SERVICE && sameSecret(token, SERVICE))) {
      if (!token) return json({ error: 'not signed in' }, 401);
      const { data: u, error: ue } = await admin.auth.getUser(token);
      if (ue || !u?.user) return json({ error: 'not signed in' }, 401);
      const [me] = await sql`select role from public.profiles where id = ${u.user.id}`;
      if (!me || !['editor', 'admin'].includes(me.role)) return json({ error: 'editors and admins only' }, 403);
    }
    const body = await req.json().catch(() => ({}));
    const tag = String(body.tag || '').trim();
    if (body.action === 'save_asset') {
      if (!syncHeader) return json({ error: 'service only' }, 403);
      const name = String(body.name || '');
      if (!/^brand\/[a-z0-9._-]+\.png$/.test(name)) return json({ error: 'bad name' }, 400);
      const bin = atob(String(body.data || ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await uploadTo('posters', name, bytes, 'image/png');
      return json({ ok: true, url: PUBLIC + '/reels/' + name });
    }
    if (body.action === 'get' || body.action === 'sources') {
      const requestId = String(body.request_id || '').trim();
      const videoUrl = String(body.video_url || '').trim();
      let found: any = null;
      if (tag) {
        if (!/^[a-zA-Z0-9._-]{4,80}$/.test(tag)) return json({ error: 'bad tag' }, 400);
        [found] = await sql`select tag, post_ids, story_ids, poster, url, cover_url, edited_at, ig_media_id, ig_published_at from public.reels where tag = ${tag}`;
      } else if (/^[0-9]+$/.test(requestId)) {
        [found] = await sql`select r.tag, r.post_ids, r.story_ids, r.poster, r.url, r.cover_url, r.edited_at, r.ig_media_id, r.ig_published_at
          from public.reels r join public.reel_requests q on q.tag = r.tag where q.id = ${Number(requestId)}`;
      } else if (videoUrl) {
        const releaseTag = videoUrl.match(/\/releases\/download\/([^/]+)\//)?.[1] || '';
        [found] = await sql`select tag, post_ids, story_ids, poster, url, cover_url, edited_at, ig_media_id, ig_published_at
          from public.reels where url = ${videoUrl} or tag = ${releaseTag} order by (url = ${videoUrl}) desc nulls last limit 1`;
      }
      if (!found) return json({ error: 'reel not found' }, 404);
      if (body.action === 'sources') return json({ ok: true, tag: found.tag, cover_url: found.cover_url, ...(await postPhotos(found)) });
      return json({ ok: true, reel: { tag: found.tag, url: found.url, cover_url: found.cover_url, ig_media_id: found.ig_media_id, ig_published_at: found.ig_published_at } });
    }
    if (!/^[a-zA-Z0-9._-]{4,80}$/.test(tag)) return json({ error: 'bad tag' }, 400);
    if (body.action === 'save_sources') {
      if (!syncHeader) return json({ error: 'service only' }, 403);
      const files = Array.isArray(body.files) ? body.files : [];
      let n = 0;
      for (const f of files.slice(0, 8)) {
        const b64 = String(f?.data || '');
        if (!b64) continue;
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        n++;
        await upload(tag + '/src-' + String(n).padStart(2, '0') + '.jpg', bytes, 'image/jpeg');
      }
      return json({ ok: true, saved: n });
    }
    const [existing] = await sql`select tag, cover_url from public.reels where tag = ${tag}`;
    if (!existing) return json({ error: 'reel not found', code: 'reel_not_found', tag }, 404);
    if (body.only_if_missing === true && https(existing.cover_url)) {
      return json({ ok: true, tag, cover_url: https(existing.cover_url), mode: 'existing', row: true });
    }
    if (body.only_if_missing === true && inFlight.has(tag)) {
      const result = await inFlight.get(tag)!;
      return json(result.body, result.status);
    }
    if (inFlight.has(tag)) await inFlight.get(tag)!.catch(() => null);
    const work = generateCover(tag, body.only_if_missing === true);
    inFlight.set(tag, work);
    try {
      const result = await work;
      return json(result.body, result.status);
    } finally {
      if (inFlight.get(tag) === work) inFlight.delete(tag);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 300) }, 500);
  }
});

type CoverResult = { body: Record<string, unknown>; status: number };
const inFlight = new Map<string, Promise<CoverResult>>();
async function generateCover(tag: string, onlyIfMissing: boolean): Promise<CoverResult> {
  const done = (body: Record<string, unknown>, status = 200): CoverResult => ({ body, status });
  const [reel] = await sql`select tag, post_ids, story_ids, poster, url, cover_url, edited_at from public.reels where tag = ${tag}`;
  if (!reel) return done({ error: 'reel not found', code: 'reel_not_found', tag }, 404);
  if (onlyIfMissing && https(reel.cover_url)) return done({ ok: true, tag, cover_url: https(reel.cover_url), mode: 'existing', row: true });

  const photos = await postPhotos(reel);
  let loaded = await loadPhotos(photos.raw);
  let sourceKind = 'posts';
  if (!loaded.length) {
    const stored: string[] = await storedSources(tag);
    loaded = await loadPhotos(stored.map((u) => [u]));
    sourceKind = 'stored-photos';
  }
  if (!loaded.length) {
    loaded = await loadPhotos(photos.rendered);
    sourceKind = 'rendered-frames';
  }
  if (!loaded.length) return done({ error: 'no source images available for this reel', code: 'no_source_images', tag }, 422);

  const ai = await geminiMerge(loaded.map((x) => ({ bytes: x.bytes, type: x.type })));
  let bg: Image | null = null;
  let mode = 'collage';
  if (ai) {
    try { bg = await Image.decode(ai.bytes); mode = 'ai:' + ai.model; }
    catch { bg = null; }
  }
  if (!bg) {
    let decoded = loaded.filter((x) => x.img).map((x) => x.img!);
    if (!decoded.length && sourceKind !== 'rendered-frames') {
      loaded = await loadPhotos(photos.rendered);
      sourceKind = 'rendered-frames';
      decoded = loaded.filter((x) => x.img).map((x) => x.img!);
    }
    if (!decoded.length) return done({ error: 'no decodable source images available for this reel', code: 'no_source_images', tag }, 422);
    bg = await collage(decoded);
  }
  const cover = await compose(bg);
  const jpg = await cover.encodeJPEG(88);
  const path = tag + '/cover.jpg';
  await upload(path, jpg, 'image/jpeg');
  const coverUrl = PUBLIC + '/reels/' + path + '?v=' + Date.now();
  const saved = await sql`update public.reels set cover_url = ${coverUrl} where tag = ${tag} returning tag`;
  if (!saved.length) return done({ error: 'reel not found', code: 'reel_not_found', tag }, 404);
  return done({ ok: true, tag, cover_url: coverUrl, mode, sources: loaded.length, source_kind: sourceKind, row: true });
}
