/**
 * Kalavad draft photos: call media-ai in service mode so every Kalavad story gets a newly generated,
 * reference-grounded Gujarat photo. Never keep a third-party / watermarked publisher photo on a Kalavad draft.
 * The secret is never logged.
 */
import fs from 'fs';
import path from 'path';
import { db, log } from './db';
import { MEDIA_DIR, LOCAL_PREFIX, writeJpeg } from './media';
import { fetchWithTimeout, sha } from './fetcher';

const MEDIA_AI_URL = (process.env.SUPABASE_SYNC_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/pipeline-sync')
  .replace(/\/functions\/v1\/.*$/, '') + '/functions/v1/media-ai';

export const isKalavadItem = (it: { tag?: string | null; kprimary?: number | null }) => String(it?.tag || '') === 'kalavad';
export const isAiRefUrl = (u?: string | null) => !!u && /\/storage\/v1\/object\/public\/post-media\/ai\/ref-/.test(u);
export const isOwnPostMedia = (u?: string | null) => !!u && /\/storage\/v1\/object\/public\/post-media\//.test(u);

export type KalavadPhoto = { url: string; local: string; prompt: string; beat: string; matched_keywords: string[]; ref_count: number; via: string; model: string };

export async function generateKalavadRefPhoto(opts: {
  headline: string; summary?: string; body?: string; postId?: number; variant?: number; apply?: boolean;
}): Promise<KalavadPhoto | null> {
  const secret = process.env.KALAVAD_SYNC_SECRET || '';
  if (secret.length < 32) return null;
  const headline = String(opts.headline || '').trim();
  if (!headline) return null;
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
      }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j?.url) return null;
    const img = await fetchWithTimeout(String(j.url), 30000, { headers: { accept: 'image/*' } });
    if (!img.ok) return null;
    const bytes = Buffer.from(await img.arrayBuffer());
    const file = `gen-ref-${opts.postId || sha(headline).slice(0, 8)}-${sha(String(j.url)).slice(0, 10)}.jpg`;
    const out = path.join(MEDIA_DIR, file);
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    if (!(await writeJpeg(bytes, out))) return null;
    return {
      url: String(j.url), local: LOCAL_PREFIX + file, prompt: String(j.prompt || ''), beat: String(j.beat || ''),
      matched_keywords: Array.isArray(j.matched_keywords) ? j.matched_keywords.map(String) : [],
      ref_count: Number(j.ref_count) || 0, via: String(j.via || 'gemini-ref'), model: String(j.model || ''),
    };
  } catch (e: any) {
    log(null, 'warn', `Kalavad reference photo failed: ${String(e?.message || e).slice(0, 120)}`);
    return null;
  }
}

/** Point a Kalavad item at a generated reference photo (local cache + remote post-media URL kept in image_orig for admin sync). */
export function applyKalavadRefPhoto(it: { id: number; image_url?: string }, photo: KalavadPhoto) {
  const d = db();
  d.prepare("UPDATE items SET image_orig=?, image_url=?, image_src=?, image_prompt=?, image_fail=0 WHERE id=?")
    .run(photo.url, photo.local, 'ai-ref', photo.prompt.slice(0, 300), it.id);
  it.image_url = photo.local;
}
