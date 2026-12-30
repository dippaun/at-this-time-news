// Real-photo-first image resolution for AT THIS TIME Kalavad (updated Dec 27, 2026).
// Rule: Use the article's clean, non-watermarked real photo directly (zero AI cost).
// Fall back to the original, watermark-free Gujarat reference-grounded AI photo generator
// ONLY when no usable real photo exists or the source photo is watermarked/invalid.
// Never generate AI images for dropped / non-news / rejected items.

import { isGenericStockUrl } from './stock-photo.mjs';

const BAD_URL_RE = /(?:logo|favicon|sprite|icon|avatar|placeholder|default[-_]?og|no[-_]?image|blank\.|1x1|pixel\.|tracking|doubleclick|googlesyndication|news\.google\.com|googleusercontent\.com\/s2|ad[-_]?banner|promo[-_]?card|subscribe|whatsapp[-_]?channel)/i;

const WATERMARK_HINT_RE = /(?:watermark|wm[-_]|shutterstock|gettyimages|alamy|istockphoto|dreamstime|123rf|tv9[-_]?gujarati|abp[-_]?asmita|zee24kalak|vtv[-_]?gujarati|aajtak|news18[-_]?logo|gstv[-_]?logo|sandesh[-_]?tv|channel[-_]?bug|breaking[-_]?ticker)/i;

const MIN_WIDTH = 420;
const MIN_HEIGHT = 260;
const MIN_BYTES = 8192;

/**
 * Inspect a single article photo candidate for usability & watermark signals.
 * Supports both URL/metadata inspection and optional byte/dimension/watermark checks.
 */
export function inspectPhotoCandidate(cand = {}) {
  const url = String(cand.url || '').trim();
  const alt = String(cand.alt || '');
  const filename = String(cand.filename || '');

  if (!url || !/^https?:\/\//i.test(url)) {
    return { usable: false, isWatermarked: false, reason: 'missing_or_invalid_url' };
  }
  if (WATERMARK_HINT_RE.test(url) || WATERMARK_HINT_RE.test(alt) || WATERMARK_HINT_RE.test(filename)) {
    return { usable: false, isWatermarked: true, reason: 'watermarked_source_hint' };
  }
  if (isGenericStockUrl(url, alt + ' ' + filename)) {
    return { usable: false, isWatermarked: false, reason: 'generic_stock_photo' };
  }
  if (BAD_URL_RE.test(url) || BAD_URL_RE.test(filename)) {
    return { usable: false, isWatermarked: false, reason: 'logo_or_placeholder_url' };
  }
  if (cand.watermarkFlagged === true || (Array.isArray(cand.watermarkReasons) && cand.watermarkReasons.length > 0)) {
    return {
      usable: false,
      isWatermarked: true,
      reason: `watermark_detected:${(cand.watermarkReasons || ['flagged']).join('+')}`,
    };
  }

  const byteLen = cand.bytes ? (Buffer.isBuffer(cand.bytes) ? cand.bytes.length : Number(cand.bytes.byteLength || 0)) : (Number.isFinite(cand.byteLength) ? cand.byteLength : null);
  if (byteLen !== null && byteLen < MIN_BYTES) {
    return { usable: false, isWatermarked: false, reason: `file_too_small:${byteLen}` };
  }

  const w = Number(cand.width || 0);
  const h = Number(cand.height || 0);
  if (w > 0 && h > 0) {
    if (w < MIN_WIDTH || h < MIN_HEIGHT) {
      return { usable: false, isWatermarked: false, reason: `resolution_too_low:${w}x${h}` };
    }
    const ar = w / h;
    if (ar < 0.45 || ar > 3.0) {
      return { usable: false, isWatermarked: false, reason: `extreme_aspect_ratio:${ar.toFixed(2)}` };
    }
  }

  return { usable: true, isWatermarked: false, reason: 'clean_real_photo' };
}

/**
 * Parse basic JPEG/PNG/WebP dimensions from a Buffer without native dependencies.
 */
export function probeImageDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), mime: 'image/png' };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), mime: 'image/jpeg' };
      }
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) { i += 2; continue; }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }
  // WebP (RIFF....WEBP)
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width: w, height: h, mime: 'image/webp' };
    }
  }
  return null;
}

/**
 * Default HTTP photo fetcher with timeout and content-type guard.
 */
export async function defaultFetchPhoto(url, timeoutMs = 12000) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; AtThisTimeKalavad/1.0)', accept: 'image/*,*/*;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('image/')) return null;
  const ab = await res.arrayBuffer();
  const bytes = Buffer.from(ab);
  const dims = probeImageDimensions(bytes);
  return { bytes, contentType: ct, width: dims?.width || 0, height: dims?.height || 0 };
}

/**
 * Resolve the photo for a verified Kalavad news article:
 * 1. If !isNews -> skip immediately (NEVER spend AI credits on non-news/rejected items).
 * 2. Check article photo candidates first -> use the first clean, non-watermarked real photo (ZERO AI).
 * 3. Fall back to generateAiFallback() ONLY when no usable real photo exists or all candidates are watermarked/invalid.
 */
export async function resolveArticlePhoto({
  candidates = [],
  isNews = true,
  headline = '',
  summary = '',
  body = '',
  publishedAt = null,
  fetchPhoto = defaultFetchPhoto,
  checkWatermark = null,
  generateAiFallback = null,
  dryRun = false,
} = {}) {
  if (!isNews) {
    return { mode: 'skipped', url: null, bytes: null, reason: 'not_news_no_ai_generation', rejectedCandidates: [] };
  }

  const rejectedCandidates = [];

  for (const rawCand of (candidates || [])) {
    const cand = typeof rawCand === 'string' ? { url: rawCand } : (rawCand || {});
    const pre = inspectPhotoCandidate(cand);
    if (!pre.usable) {
      rejectedCandidates.push({ url: cand.url || '', reason: pre.reason, isWatermarked: pre.isWatermarked });
      continue;
    }

    let bytes = cand.bytes || null;
    let width = cand.width || 0;
    let height = cand.height || 0;

    if (!bytes && fetchPhoto) {
      try {
        const fetched = await fetchPhoto(cand.url);
        if (!fetched || !fetched.bytes) {
          rejectedCandidates.push({ url: cand.url, reason: 'fetch_failed', isWatermarked: false });
          continue;
        }
        bytes = fetched.bytes;
        width = fetched.width || width;
        height = fetched.height || height;
      } catch {
        rejectedCandidates.push({ url: cand.url, reason: 'fetch_error', isWatermarked: false });
        continue;
      }
    }

    let watermarkFlagged = false;
    let watermarkReasons = [];
    if (bytes && checkWatermark) {
      try {
        const wm = await checkWatermark(bytes, cand.url);
        if (wm?.flagged) {
          watermarkFlagged = true;
          watermarkReasons = wm.reasons || ['detected'];
        }
      } catch {
        // A failed branding check is treated as watermarked: never accept an unchecked source photo.
        watermarkFlagged = true;
        watermarkReasons = ['check_failed'];
      }
    }

    const post = inspectPhotoCandidate({ ...cand, bytes, width, height, watermarkFlagged, watermarkReasons });
    if (!post.usable) {
      rejectedCandidates.push({ url: cand.url, reason: post.reason, isWatermarked: post.isWatermarked });
      continue;
    }

    return {
      mode: 'real',
      url: cand.url,
      bytes,
      width,
      height,
      reason: 'clean_article_photo',
      rejectedCandidates,
    };
  }

  // Fallback to Gujarat reference-grounded AI photo ONLY when no clean real photo exists
  if (!dryRun && typeof generateAiFallback === 'function') {
    const ai = await generateAiFallback({ headline, summary, body, publishedAt });
    if (ai && (ai.url || ai.bytes)) {
      return {
        mode: 'ai-fallback',
        url: ai.url || null,
        bytes: ai.bytes || null,
        beat: ai.beat || '',
        reason: rejectedCandidates.some((x) => x.isWatermarked) ? 'fallback_source_watermarked' : 'fallback_no_real_photo',
        rejectedCandidates,
      };
    }
  }

  return {
    mode: 'branded-frame',
    url: null,
    bytes: null,
    reason: dryRun ? 'dry_run_no_real_photo' : 'no_real_or_ai_photo_available',
    rejectedCandidates,
  };
}
