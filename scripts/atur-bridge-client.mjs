import { decodeNewsRecord, decodeNewsText } from '../lib/html-entities.mjs';
// Shared HMAC-signed client for Supabase Edge Function `atur-bridge` + poster rendering helpers.
// Never logs or prints secrets.
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { renderPosterTemplate, renderPosterDetail } from '../lib/poster-template.mjs';
import { atmDate } from '../lib/atm-layout.mjs';
import { sanitizeHeadline, sanitizePosterText } from '../lib/gujarati-text.mjs';

export const ATUR_BRIDGE_URL =
  process.env.ATUR_BRIDGE_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/atur-bridge';

export function getBridgeSecret() {
  const explicit = (process.env.ATUR_BRIDGE_WORKER_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const p = '/home/box/.atur-bridge-worker.key';
  if (fs.existsSync(p)) {
    const v = fs.readFileSync(p, 'utf8').trim();
    if (v.length >= 16) return v;
  }
  throw new Error('Missing ATUR_BRIDGE_WORKER_SECRET / /home/box/.atur-bridge-worker.key');
}

export async function callAturBridge(payload, timeoutMs = 45000) {
  const secret = getBridgeSecret();
  const raw = JSON.stringify(payload);
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  const res = await fetch(ATUR_BRIDGE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-atur-signature': `t=${t},v1=${sig}`,
    },
    body: raw,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`atur-bridge ${payload.op || ''} HTTP ${res.status}: ${txt.slice(0, 200)}`);
  return JSON.parse(txt);
}

export function pngToJpgBuffer(pngBuf, quality = 3) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atm-jpg-'));
  const inP = path.join(tmpDir, 'in.png');
  const outP = path.join(tmpDir, 'out.jpg');
  try {
    fs.writeFileSync(inP, pngBuf);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', inP, '-q:v', String(quality), outP]);
    return fs.readFileSync(outP);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function renderAndUploadPosters({
  slug,
  headline,
  summary,
  body,
  points,
  chips,
  slide2,
  kicker,
  footer,
  source,
  publisher,
  location = 'કાલાવડ',
  publishedAt,
  photoBytes,
  dryRun = false,
  uploadFn = null,
  band = undefined,
  postId = null,
}) {
  const decoded = decodeNewsRecord({ headline, summary, body, points, chips, slide2, kicker, footer, source, publisher });
  ({ headline, summary, body, points, chips, slide2, kicker, footer, source, publisher } = decoded);
  location = decodeNewsText(location);

  // Live promotion band from Supabase instead of the hardcoded public/brand/atur-band-post.png.
  // band: undefined => look it up (post's own band when postId is known, else the default promotion); null => no band; Buffer => use it.
  if (band === undefined) {
    const r = await callAturBridge({ op: 'post_band', post_id: Number(postId) > 0 ? Number(postId) : 0 });
    if (!r || r.ok === false) throw new Error('could not read the live promotion band from Supabase');
    const url = Number(postId) > 0 ? r.band : (r.off ? r.default : (r.band || r.default));
    if (url) {
      const res = await fetch(String(url), { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`promotion band HTTP ${res.status}`);
      band = Buffer.from(await res.arrayBuffer());
      if (!band.length) throw new Error('promotion band is empty');
    } else if (Number(postId) > 0 && r.off) band = null;
    else if (!r.default) band = null;
    else throw new Error('live promotion band missing');
  }
  const dateLabel = atmDate(publishedAt || Date.now());
  headline = sanitizeHeadline(headline);
  summary = sanitizePosterText(summary);
  location = sanitizePosterText(location) || 'કાલાવડ';
  const s1 = await renderPosterTemplate({
    headline,
    location,
    date: dateLabel,
    photo: photoBytes || null,
    handle: '@at_this_time_kalavad',
    band,
  });
  const s2 = await renderPosterDetail({
    headline,
    summary,
    body,
    points,
    chips,
    slide2,
    kicker,
    footer,
    source: source || publisher,
    location,
    date: dateLabel,
    handle: '@at_this_time_kalavad',
    band,
  });
  const jpg1 = pngToJpgBuffer(s1.png);
  const jpg2 = pngToJpgBuffer(s2.png);

  if (dryRun) {
    return {
      frame_url: `dry-run://posters/atur/${slug}-s1.jpg`,
      slide2_url: `dry-run://posters/atur/${slug}-s2.jpg`,
      bytes1: jpg1.length,
      bytes2: jpg2.length,
      slide2_points: s2.meta?.slide2Points || [],
    };
  }

  // Direct Supabase Storage upload when the caller supplies uploadFn (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY).
  if (typeof uploadFn === 'function') {
    const [d1, d2] = await Promise.all([
      uploadFn('posters', `atur/${slug}-s1.jpg`, jpg1, 'image/jpeg'),
      uploadFn('posters', `atur/${slug}-s2.jpg`, jpg2, 'image/jpeg'),
    ]);
    return { frame_url: d1, slide2_url: d2, bytes1: jpg1.length, bytes2: jpg2.length, slide2_points: s2.meta?.slide2Points || [] };
  }

  const [u1, u2] = await Promise.all([
    callAturBridge({
      op: 'upload_storage',
      bucket: 'posters',
      path: `atur/${slug}-s1.jpg`,
      content_type: 'image/jpeg',
      bytes_b64: jpg1.toString('base64'),
    }),
    callAturBridge({
      op: 'upload_storage',
      bucket: 'posters',
      path: `atur/${slug}-s2.jpg`,
      content_type: 'image/jpeg',
      bytes_b64: jpg2.toString('base64'),
    }),
  ]);

  return {
    frame_url: u1.public_url,
    slide2_url: u2.public_url,
    bytes1: jpg1.length,
    bytes2: jpg2.length,
    slide2_points: s2.meta?.slide2Points || [],
  };
}

export function stripPublisherSuffix(title) {
  let s = String(title || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:Video|Watch|Breaking|Live|Rajkot News|Jamnagar News|Gujarat News|Kalavad News)\s*[:|–-]\s*/i, '').trim();
  s = s.replace(/\s+[-–—|]\s+[^-–—|]{2,45}$/, '').trim();
  s = s.replace(/\s*[-–—|]\s*$/, '').trim();
  s = s.replace(/@[A-Za-z0-9_.-]+/g, '').replace(/\s+/g, ' ').trim();
  return s;
}

export function sanitizePublicGujarati(text) {
  return sanitizePosterText(decodeNewsText(String(text || '').replace(/<[^>]*>/g, ' '))
    .replace(/https?:\/\/\S+/g, '')
    .replace(/@[A-Za-z0-9_.-]+/g, '')
    .replace(/\b(Divya Bhaskar|Sandesh|Gujarat Samachar|TV9 Gujarati|ABP Asmita|VTV Gujarati|Zee 24 Kalak|GSTV|News18 Gujarati|BBC News Gujarati|Akila|Nobat|Aajkaal|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર|ટીવી9|એબીપી અસ્મિતા|ઝી 24 કલાક)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim());
}

/** Call media-ai in service mode: generate a new Gujarat photo from the private reference bank. Never uses article/publisher photos. */
export async function generateKalavadRefPhoto({ headline, summary = '', body = '', postId = null, variant = 0, publishedAt = null, kalavad = true, manual = false } = {}) {
  const secret = process.env.KALAVAD_SYNC_SECRET || '';
  if (secret.length < 32 || !headline) return null;
  const url = process.env.MEDIA_AI_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/media-ai';
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sync-secret': secret },
      body: JSON.stringify({ headline, summary, body, post_id: postId || undefined, variant, apply: !!postId, published_at: publishedAt || undefined, kalavad, automated: !manual, manual: !!manual }),
      signal: AbortSignal.timeout(120000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.url) return null;
    const img = await fetch(j.url, { signal: AbortSignal.timeout(30000) });
    if (!img.ok) return null;
    const bytes = Buffer.from(await img.arrayBuffer());
    return { url: j.url, bytes, beat: j.beat || '', via: j.source || 'ai-ref', prompt: j.prompt || '' };
  } catch {
    return null;
  }
}

/** Store a resolved photo (article / stock bytes) in the public, CORS-enabled 'post-media' bucket so the Kalavad Admin
 *  browser can draw it into Slide 1 (stories.image_url). Returns the public URL, or null. */
export async function uploadPhotoBytes(bytes, slug, dryRun = false) {
  if (!bytes || !bytes.length) return null;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  let jpg = bytes;
  if (!isPng || true) {
    try { jpg = pngToJpgBuffer(bytes, 2); } catch { jpg = bytes; }
  }
  const path = `atur/${slug}-photo.jpg`;
  if (dryRun) return `dry-run://post-media/${path}`;
  const up = await callAturBridge({
    op: 'upload_storage',
    bucket: 'post-media',
    path,
    content_type: 'image/jpeg',
    bytes_b64: jpg.toString('base64'),
  });
  return up.public_url;
}
