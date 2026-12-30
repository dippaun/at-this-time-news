
// Source-photo branding / watermark gate for AT THIS TIME Kalavad.
// A source photo is used only when it is clean. Any logo, watermark, channel bug, ticker,
// date/label overlay, or agency credit rejects it so the pipeline uses the AI fallback.
// Uncertain answers and check failures are treated as reject.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const AGENCY_HOST_RE = /(?:^|\.)(?:ani|aninews|pti|ptinews|ians|gettyimages|getty|reuters|shutterstock|alamy|istockphoto)\./i;
const AGENCY_TOKEN_RE = /(?:^|[\/_\-.])(?:ani|pti|ians|getty|reuters|shutterstock|alamy)(?:[\/_\-.]|$)/i;
const CHANNEL_GRAPHIC_RE = /(?:^|[\/_\-.])(?:jacket|watermark|channel[-_]?bug|breaking[-_]?ticker)(?:[\/_\-.]|$)|_video_w\d+/i;

const memory = new Map();

function cachePath() {
  return process.env.PHOTO_BRAND_CACHE || path.join(os.tmpdir(), 'kalavad-photo-brand-cache.json');
}

function readDisk() {
  try { return JSON.parse(fs.readFileSync(cachePath(), 'utf8')); } catch { return {}; }
}

function writeDisk(obj) {
  try { fs.writeFileSync(cachePath(), JSON.stringify(obj)); } catch { /* cache is best-effort */ }
}

export function brandingUrlHint(url, alt = '', filename = '') {
  const blob = [url, alt, filename].map((x) => String(x || '')).join(' ');
  let host = '';
  try { host = new URL(String(url || '')).hostname; } catch { host = ''; }
  if (AGENCY_HOST_RE.test(host) || AGENCY_TOKEN_RE.test(blob) || CHANNEL_GRAPHIC_RE.test(blob)) {
    return { reject: true, reason: 'agency_or_channel_url_hint' };
  }
  return { reject: false, reason: '' };
}

function cacheKey(url, bytes) {
  if (url) return 'u:' + String(url);
  if (bytes) return 'b:' + crypto.createHash('sha1').update(bytes).digest('hex');
  return '';
}

async function geminiBrandCheck(bytes, mime, key) {
  const ask = 'Look at this news image carefully. Does it contain ANY of the following: a logo, watermark, TV channel bug or channel logo (for example ANI, PTI, IANS, GSTV, TV9), a news ticker or caption banner, a category label, a date or day overlay, an agency photo credit, or any other overlaid text or branding added by a news outlet? Text that is physically part of the scene, such as a signboard, does not count. Answer JSON only: {"branded":"yes"|"no"|"uncertain","reasons":["..."]}. If unsure, answer "uncertain".';
  const models = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
  let last = 'vision_unavailable';
  for (const m of models) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: ask }, { inlineData: { mimeType: mime || 'image/jpeg', data: Buffer.from(bytes).toString('base64') } }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 },
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (!r.ok) { last = 'vision_http_' + r.status; continue; }
      const j = await r.json();
      const text = j.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(text);
      const ans = String(parsed.branded || '').toLowerCase();
      if (ans === 'no') return { reject: false, reason: 'vision_clean', reasons: parsed.reasons || [] };
      return { reject: true, reason: ans === 'yes' ? 'vision_branded' : 'vision_uncertain', reasons: parsed.reasons || [] };
    } catch (e) {
      last = 'vision_error';
    }
  }
  return { reject: true, reason: last, reasons: [] };
}

/**
 * Returns { reject, reason }. reject=true means do not use the source photo.
 * skip=true (no-content queue) returns reject=false without calling Gemini or reading the image.
 */
export async function checkSourcePhotoBranding({ url = '', bytes = null, alt = '', filename = '', mime = 'image/jpeg', skip = false, apiKey = process.env.GEMINI_API_KEY } = {}) {
  if (skip) return { reject: false, reason: 'skipped_no_content_queue', skipped: true };
  const hint = brandingUrlHint(url, alt, filename);
  if (hint.reject) return hint;
  const key = cacheKey(url, bytes);
  if (key && memory.has(key)) return memory.get(key);
  const disk = readDisk();
  if (key && disk[key]) { memory.set(key, disk[key]); return disk[key]; }
  if (!bytes || !bytes.length) return { reject: true, reason: 'vision_missing_bytes' };
  if (!apiKey) return { reject: true, reason: 'vision_key_missing' };
  const verdict = await geminiBrandCheck(bytes, mime, apiKey);
  if (key && !String(verdict.reason).startsWith('vision_http') && verdict.reason !== 'vision_error' && verdict.reason !== 'vision_unavailable') {
    memory.set(key, verdict);
    disk[key] = verdict;
    writeDisk(disk);
  }
  return verdict;
}
