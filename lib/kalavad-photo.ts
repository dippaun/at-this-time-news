/**
 * Kalavad draft photos: call media-ai in service mode so every Kalavad story gets a newly generated,
 * reference-grounded Gujarat photo. Never keep a third-party / watermarked publisher photo on a Kalavad draft.
 * Automated / pipeline calls are limited to fresh (last 24h) primary Kalavad stories that do not already
 * have an ai-ref photo or a manual override. Manual Admin remakes go through the editor JWT, not this helper.
 * The secret is never logged.
 */
import fs from 'fs';
import path from 'path';
import { db, kvGet, kvSet, log } from './db';
import { MEDIA_DIR, LOCAL_PREFIX, writeJpeg } from './media';
import { fetchWithTimeout, sha } from './fetcher';
import { isFreshNews, skipReason } from './news-age';

const MEDIA_AI_URL = (process.env.SUPABASE_SYNC_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/pipeline-sync')
  .replace(/\/functions\/v1\/.*$/, '') + '/functions/v1/media-ai';

export const AUTO_PHOTO_COOLDOWN_MS = 6 * 3600e3;
export const CREDITS_COOLDOWN_MS = 15 * 60e3;

export const isKalavadItem = (it: { tag?: string | null; kprimary?: number | null }) => String(it?.tag || '') === 'kalavad';
export const isPrimaryKalavadItem = (it: { tag?: string | null; kprimary?: number | null }) => isKalavadItem(it) && Number(it?.kprimary) === 1;
export const isAiRefUrl = (u?: string | null) => !!u && /\/storage\/v1\/object\/public\/post-media\/ai\/ref-/.test(u);
export const isOwnPostMedia = (u?: string | null) => !!u && /\/storage\/v1\/object\/public\/post-media\//.test(u);

export type KalavadPhoto = { url: string; local: string; prompt: string; beat: string; matched_keywords: string[]; ref_count: number; via: string; model: string };

export function hasGeneratedAiRef(it: { image_src?: string | null; image_orig?: string | null; image_url?: string | null }) {
  return String(it?.image_src || '') === 'ai-ref' || isAiRefUrl(it?.image_orig) || isAiRefUrl(it?.image_url);
}

export function hasManualPhotoOverride(it: { image_src?: string | null; image_orig?: string | null }) {
  const src = String(it?.image_src || '');
  if (src.startsWith('admin')) return true;
  return isOwnPostMedia(it?.image_orig) && !isAiRefUrl(it?.image_orig);
}

export function creditsCoolingDown() {
  return Date.now() < Number(kvGet('gemini_credits_down_until') || 0);
}

export function markCreditsDepleted() {
  kvSet('gemini_credits_down_until', String(Date.now() + CREDITS_COOLDOWN_MS));
}

/** Local SQLite: post sits in the admin "no basic news content" queue. */
export function itemInNoContentQueue(itemId?: number | null, postId?: number | null): boolean {
  try {
    const d = db();
    const row = postId
      ? d.prepare('SELECT status, flags FROM posts WHERE id=?').get(postId) as any
      : (itemId ? d.prepare('SELECT status, flags FROM posts WHERE item_id=?').get(itemId) as any : null);
    if (!row || String(row.status || '') !== 'rejected') return false;
    const fl = (() => { try { return JSON.parse(row.flags || '{}'); } catch { return {}; } })();
    const v = fl.validation;
    return !!(v && v.ok === false && !v.override);
  } catch { return false; }
}

/** Why an automated pipeline call must not spend Gemini image credits on this item. Empty string = allowed. */
export function automatedPhotoSkipReason(it: {
  id?: number; tag?: string | null; kprimary?: number | null; published_at?: unknown;
  image_src?: string | null; image_orig?: string | null; image_url?: string | null;
}): string {
  if (!isPrimaryKalavadItem(it)) return 'not a primary Kalavad story';
  if (itemInNoContentQueue(it.id)) return 'no basic news content queue';
  if (!isFreshNews(it.published_at)) return skipReason(it.published_at) || 'outside the 24h window';
  if (hasManualPhotoOverride(it)) return 'manual photo override already set';
  if (hasGeneratedAiRef(it)) return 'already has an ai-ref photo';
  if (creditsCoolingDown()) return 'Gemini prepaid credits depleted (cooling down)';
  const id = Number(it.id) || 0;
  if (id) {
    const last = Number(kvGet(`imgauto:${id}`) || 0);
    if (last && Date.now() - last < AUTO_PHOTO_COOLDOWN_MS) return 'per-post cooldown';
  }
  return '';
}

export function markAutomatedPhotoAttempt(itemId?: number | null) {
  const id = Number(itemId) || 0;
  if (id) kvSet(`imgauto:${id}`, String(Date.now()));
}

async function downloadPhoto(url: string, postId: number | undefined, headline: string, extra: Partial<KalavadPhoto> = {}): Promise<KalavadPhoto | null> {
  const img = await fetchWithTimeout(String(url), 30000, { headers: { accept: 'image/*' } });
  if (!img.ok) return null;
  const bytes = Buffer.from(await img.arrayBuffer());
  const file = `gen-ref-${postId || sha(headline).slice(0, 8)}-${sha(String(url)).slice(0, 10)}.jpg`;
  const out = path.join(MEDIA_DIR, file);
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  if (!(await writeJpeg(bytes, out))) return null;
  return {
    url: String(url), local: LOCAL_PREFIX + file, prompt: String(extra.prompt || ''), beat: String(extra.beat || ''),
    matched_keywords: Array.isArray(extra.matched_keywords) ? extra.matched_keywords.map(String) : [],
    ref_count: Number(extra.ref_count) || 0, via: String(extra.via || 'gemini-ref'), model: String(extra.model || ''),
  };
}

/** Re-cache an existing ai-ref / post-media URL without calling Gemini. */
export async function reuseKalavadPhoto(opts: { url: string; headline: string; postId?: number }): Promise<KalavadPhoto | null> {
  const url = String(opts.url || '');
  if (!/^https:\/\//.test(url)) return null;
  try { return await downloadPhoto(url, opts.postId, opts.headline, { via: 'reuse' }); }
  catch { return null; }
}

export async function generateKalavadRefPhoto(opts: {
  headline: string; summary?: string; body?: string; postId?: number; variant?: number; apply?: boolean;
  publishedAt?: unknown; kalavad?: boolean; item?: Parameters<typeof automatedPhotoSkipReason>[0];
  /** Repair of a verified story auto-rejected only for no_photo: ignore the no-content-queue skip for this call. */
  repairNoPhoto?: boolean;
}): Promise<KalavadPhoto | null> {
  const secret = process.env.KALAVAD_SYNC_SECRET || '';
  if (secret.length < 32) return null;
  const headline = String(opts.headline || '').trim();
  if (!headline) return null;
  if (!opts.repairNoPhoto && itemInNoContentQueue(opts.item?.id, opts.postId)) return null;
  if (opts.item) {
    let skip = automatedPhotoSkipReason(opts.item);
    if (opts.repairNoPhoto && skip === 'no basic news content queue') skip = '';
    if (skip) {
      if (hasGeneratedAiRef(opts.item) && opts.item.image_orig) {
        return reuseKalavadPhoto({ url: String(opts.item.image_orig), headline, postId: opts.postId });
      }
      return null;
    }
  } else {
    if (opts.kalavad === false) return null;
    if (opts.publishedAt != null && !isFreshNews(opts.publishedAt)) return null;
    if (creditsCoolingDown()) return null;
  }
  markAutomatedPhotoAttempt(opts.item?.id || opts.postId);
  try {
    const r = await fetchWithTimeout(MEDIA_AI_URL, 120000, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sync-secret': secret },
      body: JSON.stringify({
        post_id: opts.postId || undefined,
        headline,
        summary: opts.summary || '',
        body: opts.body || '',
        variant: opts.variant || 0,
        apply: !!opts.apply,
        published_at: opts.publishedAt ?? opts.item?.published_at ?? undefined,
        kalavad: opts.kalavad ?? (opts.item ? isPrimaryKalavadItem(opts.item) : true),
        automated: true,
      }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (r.status === 402 || j?.error === 'credits_depleted') {
      markCreditsDepleted();
      log(null, 'warn', 'Kalavad reference photo skipped: Gemini prepaid credits depleted');
      return null;
    }
    if (j?.skipped && j?.url) return downloadPhoto(String(j.url), opts.postId, headline, j);
    if (!r.ok || !j?.url) return null;
    return downloadPhoto(String(j.url), opts.postId, headline, j);
  } catch (e: any) {
    log(null, 'warn', `Kalavad reference photo failed: ${String(e?.message || e).slice(0, 120)}`);
    return null;
  }
}

/** Point a Kalavad item at a generated reference photo (local cache + remote post-media URL kept in image_orig for admin sync). */
export function applyKalavadRefPhoto(it: { id: number; image_url?: string }, photo: KalavadPhoto) {
  const d = db();
  d.prepare("UPDATE items SET image_orig=?, image_url=?, image_src=?, image_prompt=?, image_fail=0 WHERE id=?")
    .run(photo.url, photo.local, photo.via === 'reuse' ? 'ai-ref' : 'ai-ref', photo.prompt.slice(0, 300), it.id);
  it.image_url = photo.local;
}
