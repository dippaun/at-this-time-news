import { decodeNewsRecord } from './html-entities.mjs';
/**
 * Rich Instagram captions for Kalavad posts (Gujarati): hook, story paragraphs, 📌 key points, mandi rates, CTA, location, 15-25 hashtags.
 * Uses the SAME free-tier Gemini key and the same global throttle as the summariser. Facts only, no source credit (see caption-core.ts).
 * Stored as posts.caption (full text) + posts.flags.cap {hook, body, points, cta, hashtags, mode, model}.
 */
import { db, kvGet, kvSet, log, getWorkspace } from './db';
import { throttleGemini, claudeUnderCap, countClaude } from './summarize';
import { loadKeywords } from './keywords';
import * as C from './caption-core';
import { stripNewsBoilerplate } from './gujarati-text';

export type CapFlag = { hook: string; body: string[]; points: string[]; cta: string; hashtags: string[]; mode: 'ai' | 'thin'; model?: string; srcLen: number; at: number; edited?: boolean };
export type RichResult = { caption: string; parts: C.CaptionParts; flag: CapFlag };

const sourceText = (it: any) => C.cleanSource(stripNewsBoilerplate(String(it.body && it.body.length > (it.description || '').length ? it.body : it.description || it.body || '').trim()));
export const MIN_AI_TEXT = Number(process.env.CAPTION_MIN_TEXT || 300);

function kalavadRates(wsId: number) {
  try {
    const rows = db().prepare("SELECT commodity, min_price min, max_price max, date FROM mandi_rates WHERE ws_id=? AND sample=0 AND source<>'' AND yard LIKE '%કાલાવડ%' AND date=(SELECT MAX(date) FROM mandi_rates WHERE ws_id=? AND sample=0 AND source<>'' AND yard LIKE '%કાલાવડ%') ORDER BY max_price DESC").all(wsId, wsId) as any[];
    return { rates: rows.map((r) => ({ commodity: r.commodity, min: r.min, max: r.max })), date: rows[0]?.date as string | undefined };
  } catch { return { rates: [], date: undefined }; }
}
function locationFor(it: any) {
  const kw = it.tag ? loadKeywords().find((k) => k.key === it.tag) : null;
  return it.tag === 'kalavad' || !kw ? '📍 કાલાવડ, જામનગર' : `📍 ${kw.gu || kw.label}, જામનગર`;
}

/** Build a rich caption for a story. Never throws; returns the thin (no-AI) caption when the source is thin or Gemini is unavailable. */
export async function richCaption(wsId: number, it: any, s: { headline: string; summary: string }, postId?: number): Promise<RichResult> {
  it = decodeNewsRecord(it);
  s = decodeNewsRecord(s);
  const ws = getWorkspace(wsId);
  const text = sourceText(it);
  const { rates, date } = kalavadRates(wsId);
  const inp: C.CapInput = { title: it.title, text, focus: it.focus, place: it.place || it.kplace || 'કાલાવડ', handle: ws?.settings.handle || '@at_this_time_kalavad', location: locationFor(it), rates, ratesDate: date, yard: 'કાલાવડ યાર્ડ', seed: postId || it.id, publisher: it.publisher };
  const thin = () => { const b = C.thinCaption(inp, s.headline, s.summary); const caption = stripNewsBoilerplate(b.caption); return decodeNewsRecord({ caption, parts: b.parts, flag: { ...b.parts, mode: 'thin' as const, srcLen: text.length, at: Date.now() } }); };
  const key = process.env.GEMINI_API_KEY, claudeKey = claudeUnderCap() ? process.env.ANTHROPIC_API_KEY : undefined; // Claude within the daily cap, else Gemini
  if ((!key && !claudeKey) || text.length < MIN_AI_TEXT || Date.now() < Number(kvGet('caption_down_until') || 0)) return thin();
  try {
    const { prompt, schema } = C.buildPrompt('generate', inp);
    if (claudeKey) countClaude();
    const { json, model } = await C.aiJson({ claudeKey, key, prompt, schema, before: throttleGemini }); // Claude first, Gemini Paid Tier fallback
    const sp = C.sanitizeParts(json, inp, { headline: s.headline });
    if (!sp || (!sp.parts.body.length)) return thin();
    const b = C.finish(sp.parts, inp);
    const caption = stripNewsBoilerplate(b.caption);
    return decodeNewsRecord({ caption, parts: b.parts, flag: { ...b.parts, mode: 'ai', model, srcLen: text.length, at: Date.now() } });
  } catch (e: any) {
    if (e?.status === 429) kvSet('caption_down_until', String(Date.now() + 10 * 60e3)); // every model is out of quota: pause caption AI (the summariser keeps its own back-off)
    log(wsId, 'warn', `Rich caption failed (${String(e?.message || e).slice(0, 80)}); using short caption`);
    return thin();
  }
}

/** Upgrade existing Kalavad drafts whose caption is still the thin one and whose source text is long enough. A few per run. */
export async function backfillRichCaptions(wsId: number, max = Number(process.env.CAPTION_BACKFILL_PER_RUN || 5)): Promise<number> {
  if ((!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) || max <= 0 || Date.now() < Number(kvGet('caption_down_until') || 0)) return 0;
  const d = db();
  const rows = d.prepare(`SELECT p.id, p.headline, p.summary, p.caption, p.flags, i.* , p.id AS pid FROM posts p JOIN items i ON i.id=p.item_id
    WHERE p.ws_id=? AND i.tag<>'' AND i.kprimary=1 AND p.status<>'rejected' ORDER BY p.id DESC LIMIT 200`).all(wsId) as any[];
  let done = 0;
  for (const r of rows) {
    if (done >= max) break;
    let flags: any = {}; try { flags = JSON.parse(r.flags || '{}'); } catch { /* ignore */ }
    const cap: CapFlag | undefined = flags.cap;
    if (cap?.edited || (cap?.mode === 'ai')) continue;
    const text = sourceText(r);
    if (text.length < MIN_AI_TEXT || (cap && text.length <= cap.srcLen)) continue;
    const bodyOnly = String(r.caption || '').replace(/\n\s*\n((?:#[^\s#]+\s*)+)\s*$/, '').trim();
    if (!cap && bodyOnly.length > 260) continue; // a human (or an older long caption) wrote this: leave it alone
    const res = await richCaption(wsId, r, { headline: r.headline, summary: r.summary }, r.pid);
    if (res.flag.mode !== 'ai') { if (Date.now() < Number(kvGet('caption_down_until') || 0)) break; continue; }
    flags.cap = res.flag;
    d.prepare('UPDATE posts SET caption=?, hashtags=?, flags=? WHERE id=?').run(res.caption, JSON.stringify(res.parts.hashtags), JSON.stringify(flags), r.pid);
    done++;
    log(wsId, 'info', `Rich caption written for post #${r.pid} (${C.len(res.caption)} chars)`);
  }
  if (done) { try { const fs = await import('fs'); const path = await import('path'); const { DATA_DIR } = await import('./db'); fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now())); } catch { /* ignore */ } }
  return done;
}
