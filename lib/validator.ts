/**
 * News validation analyzer: every story is checked before it may enter the admin drafts queue (and so before posters / reels / publishing).
 * Free + local only (heuristics, the photo gate with OCR watermark detection). Each failed check gives a reason code:
 *   no_photo        only a branded text card / no image at all
 *   no_body         title / hashtags / social caption only: no factual body with who/what/where/when
 *   promo           promotion, ad, spam: coaching / school / paper solutions, shop offers, phone-number sales, "is live!" notices, weather widgets, greetings, event invites
 *   no_photo_basis  the photo has no basis in the story (AI picture for a story with no depictable subject, generic prompt, the same photo reused on many stories)
 *   watermark       the photo carries a logo / channel name / URL / handle / stock-photo mark / text overlay
 * Rejected stories are stored as posts.status='rejected' with flags.validation; the admin lists them in the "no news content" tab and a human can approve anyway
 * (flags.validation.override). Kalavad relevance (classifyKeyword) is a separate, unchanged step.
 */
import path from 'path';
import { db } from './db';
import { MEDIA_DIR } from './media';
import { photoGate, gateKindForSrc } from './photogate';
import { cleanContext, aiRelevant, isGenericPrompt } from './imagegen';
import { imageBasisProblem } from './relevance';

export const VALIDATOR_VERSION = 3; // v3: Commons / archival photo relevance (photo with no basis in the story)
export type Validation = { v: number; ok: boolean; reasons: string[]; detail: Record<string, string>; at: number; auto: true; override?: boolean; words?: number };
export const REASONS = ['no_photo', 'no_body', 'promo', 'no_photo_basis', 'watermark'] as const;

/** Admin "ન્યૂઝ કન્ટેન્ટ નથી" queue: validator reject, no editor override. Local SQLite stores the verdict in posts.flags. */
export function isNoContentPost(status?: string | null, flagsOrValidation?: unknown): boolean {
  if (String(status || '') !== 'rejected') return false;
  let v: any = flagsOrValidation;
  if (typeof v === 'string') { try { v = JSON.parse(v || '{}'); } catch { v = {}; } }
  if (v && typeof v === 'object' && 'validation' in v) v = (v as any).validation;
  return !!(v && v.ok === false && !v.override);
}

/** Text-only fail (no_body / promo): the story will land in the no-content queue even if a photo is generated.
 *  Short complete headlines can pass once a photo exists, so the pre-photo check applies that same headline lift. */
export function textFailsBasicNews(it: StoryIn, p: PostIn): boolean {
  const v = validateStory(it, p);
  if (v.reasons.includes('promo')) return true;
  if (!v.reasons.includes('no_body')) return false;
  const headline = String(p.headline || it.title || '');
  const title = String(it.title || headline);
  const titleProse = proseOf(title);
  const strip = (t: string) => proseOf(t).replace(proseOf(title), '').replace(proseOf(headline), '').trim();
  const capBody = String(p.caption || '').split(/👉|@at_this_time|📲|📍/)[0];
  const cands = [it.body, it.description, p.summary, capBody].map((t) => strip(cleanContext(t))).filter(Boolean);
  const text = cands.sort((a, b) => b.length - a.length)[0] || '';
  const rawTags = (title.match(/[#@][\w\u0A80-\u0AFF_.]+/g) || []).length;
  const social = rawTags >= 2 || /@\w{3,}/.test(title) || (rawTags >= 1 && wordsOf(titleProse).length <= 4);
  if (social) return true;
  const full = titleProse + ' ' + text;
  const sg = [WHERE.test(full) || !!(it.place || it.kplace || it.tag), WHEN.test(full), WHAT.test(full), WHO.test(full)].filter(Boolean).length;
  if (wordsOf(titleProse).length >= 6 && sg >= 3) return false;
  return true;
}

const EMOJI = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F\u200d]/gu;
/** Text without URLs, @handles, #hashtags, emoji, phone numbers: what is left is the factual prose. */
export const proseOf = (t?: string | null) => String(t || '').replace(/https?:\/\/\S+|www\.\S+/g, ' ').replace(/[#@][\w\u0A80-\u0AFF_.]+/g, ' ').replace(EMOJI, ' ').replace(/(\+?\d[\d\s-]{8,}\d)/g, ' ').replace(/[|•·→▶►⋮°]+/g, ' ').replace(/\s+/g, ' ').trim();
const wordsOf = (t: string) => t.split(/\s+/).filter((w) => /[A-Za-z\u0A80-\u0AFF]{2}/.test(w));

const PROMO: [string, RegExp][] = [
  ['coaching/school promo', /assignment|paper solution|std\.? ?\d{1,2}\b|standard \d|coaching|tuition|ટ્યુશન|કોચિંગ|admission|એડમિશન|પ્રવેશ ચાલુ|batch|study material|\bclasses\b|\bcbse\b.*school|\bjps school\b/i],
  ['shop/business offer', /\boffer\b|discount|ડિસ્કાઉન્ટ|% ?off|\bsale\b|સેલ\b|best price|book now|order now|visit us|call us|contact us|whatsapp|વોટ્સએપ|free demo|website banav|dining|menu|restaurant|discover a|our team|our (new|latest)|congratulations to our|grand opening|ઉદ્ઘાટન સમારોહ.*દુકાન|વેચવા(નું|ની|ના)? ?છે|ભાડે (આપવાનું|આપવાની)|for sale|to let|expert .* care|now in\b|looking for your/i],
  ['phone-number sale', /(☎|📞|📱|\bph\b\.?|mo\.?|mob|મો\.?|મોબાઈલ|contact|સંપર્ક)[^\d]{0,12}\d{5}[\s-]?\d{5}|\b[6-9]\d{9}\b/i],
  ['stream/live notice', /\b(is live|are live|going live|live now|live stream|streaming now)\b|^\W*live\W*$|સીધું પ્રસારણ|લાઈવ જુઓ/i],
  ['weather widget', /current weather|weather today|temperature unit|°\s?(c|f)\b|forecast for|weather in |હવામાન ?વિજેટ/i],
  ['greeting/wishes', /happy (birthday|diwali|new year|holi)|birthday wishes|જન્મદિવસ(ની)? ?(હાર્દિક )?શુભેચ્છા|શુભેચ્છા(ઓ)?\b|good (morning|night)|શુભ ?(સવાર|રાત્રી|પ્રભાત)|સાલ મુબારક|જય (શ્રી )?(કૃષ્ણ|રામ|સ્વામિનારાયણ)|ભાઈ ?બીજ|congratulations to|હાર્દિક શુભ/i],
  ['event invitation', /આમંત્રણ|નિમંત્રણ|પધારવા|પધારો|સંતવાણી|ડાયરો|ભંડારો|પાટોત્સવ|જાગરણ|રામામંડળ|રામ ?મંડળ|પારાયણ|મહોત્સવ.*(આયોજન|નિમંત્રણ)|જાહેર આમંત્રણ/i],
  ['social caption', /photos? by .*\(@|follow (us|me|@)|like.*share|subscribe|reels?\b.*(follow|trending)|#bpj|#public/i],
];
const WHEN = /(આજે|ગઈકાલે|ગઈ કાલે|કાલે|સોમવાર|મંગળવાર|બુધવાર|ગુરુવાર|શુક્રવાર|શનિવાર|રવિવાર|સોમવારે|મંગળવારે|બુધવારે|ગુરુવારે|શુક્રવારે|શનિવારે|રવિવારે|વાગ્યે|સવારે|રાત્રે|બપોરે|તારીખ|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|20\d\d|[૦-૯0-9]+ (જાન્યુ|ફેબ્રુ|માર્ચ|એપ્રિલ|મે|જૂન|જુલાઈ|ઓગસ્ટ|સપ્ટે|ઓક્ટો|નવે|ડિસે))/i;
const WHERE = /(કાલાવડ|કાલાવાડ|જામનગર|રાજકોટ|ગામ|તાલુકા|જિલ્લા|શહેર|હાઈવે|હાઇવે|રોડ|વિસ્તાર|સોસાયટી|માર્કેટ|યાર્ડ|પોલીસ સ્ટેશન|કચેરી|village|taluka|district|city|highway|road|jamnagar|rajkot|kalavad|gujarat|ગુજરાત|અમદાવાદ|સુરત|વડોદરા)/i;
const WHAT = /(અકસ્માત|દરોડા|ઝડપ|મોત|ધરપકડ|યોજા|જાહેર|નિર્ણય|ઉદ્ઘાટન|લોકાર્પણ|બેઠક|ભાવ|વરસાદ|આગ|ચોરી|જુગાર|દીપડો|ફરિયાદ|કાર્યવાહી|તપાસ|શરૂ|બંધ|મંજૂર|ખુલ્લું|સન્માન|રેલી|આંદોલન|ખેડૂત|સિંચાઈ|પાક|કૌભાંડ|ઈજા|હુમલો|મુલાકાત|ફાળવ|અરજી|પરિણામ|accident|arrest|raid|police|meeting|announced|inaugurat|launched|killed|injured|seized|approved|rate|price)|(છે|હતો|હતી|હતું|કર્યો|કર્યા|કરી|કર્યું|થયો|થયા|થઈ|થયું|યો|યા|યું)[\s.।,!?]/i;
const WHO = /(શ્રી|ભાઈ|બેન|સાહેબ|ધારાસભ્ય|સાંસદ|કલેક્ટર|પોલીસ|સરકાર|ખેડૂત|વિદ્યાર્થી|સમાજ|મંડળ|સંગઠન|ટ્રસ્ટ|પંચાયત|વિભાગ|તંત્ર|કમિશ્નર|અધિકારી|આરોપી|મહિલા|યુવક|યુવતી|બાળક|મંત્રી|મુખ્યમંત્રી|police|govt|government|minister|mla|collector|officer|farmers?|accused|woman|man|youth|panchayat|\b[A-Z][a-z]{2,}\b)/;

export type StoryIn = { title?: string; description?: string; body?: string; link?: string; image_src?: string; image_url?: string; image_prompt?: string; tag?: string; place?: string; kplace?: string; id?: number };
export type PostIn = { headline?: string; summary?: string; caption?: string; flags?: string };

/** Validate one story + its post (pure apart from the cached photo gate lookup). */
export function validateStory(it: StoryIn, p: PostIn): Validation {
  const reasons: string[] = []; const detail: Record<string, string> = {};
  const add = (r: string, why: string) => { if (!reasons.includes(r)) reasons.push(r); detail[r] = detail[r] ? detail[r] + '; ' + why : why; };
  const headline = String(p.headline || it.title || '');
  const title = String(it.title || headline);
  const fl = (() => { try { return JSON.parse(p.flags || '{}'); } catch { return {}; } })();

  // ---- (b) real news body: the longest of the item's own text and the post summary, minus the title itself
  const strip = (t: string) => proseOf(t).replace(proseOf(title), '').replace(proseOf(headline), '').trim();
  const capBody = String(p.caption || '').split(/👉|@at_this_time|📲|📍/)[0]; // the rich caption's story part (before the call-to-action lines)
  const cands = [it.body, it.description, p.summary, capBody].map((t) => strip(cleanContext(t))).filter(Boolean);
  const text = cands.sort((a, b) => b.length - a.length)[0] || '';
  const words = wordsOf(text).length;
  const signals = [WHERE.test(text) || !!(it.place || it.kplace || it.tag), WHEN.test(text), WHAT.test(text), WHO.test(text)].filter(Boolean).length;
  const titleProse = proseOf(title);
  const rawTags = (title.match(/[#@][\w\u0A80-\u0AFF_.]+/g) || []).length;
  const social = rawTags >= 2 || /@\w{3,}/.test(title) || (rawTags >= 1 && wordsOf(titleProse).length <= 4);
  if (words < 12) add('no_body', `only ${words} words of factual text`);
  else if (signals < 2 || (signals < 3 && words < 20)) add('no_body', `${words} words, weak who/what/where/when (${signals}/4)`);
  if (social && words < 15) add('no_body', 'title is hashtags/handle caption');

  // ---- (c) promotion / ad / spam (headline, title and the factual text)
  const hay = [headline, title, text.slice(0, 600)].join(' \n ');
  for (const [name, re] of PROMO) {
    if (re.test(hay)) {
      if (name === 'event invitation' && (/(યોજાયો|યોજાયું|યોજાઈ|સંપન્ન|પહોંચ્યો|સ્વાગત|કરાયું|કરાયો)/.test(hay) || (words >= 40 && signals >= 3))) continue; // a report about an event that happened
      if (name === 'greeting/wishes' && !/(happy|birthday|જન્મદિવસ|good (morning|night)|શુભ ?(સવાર|રાત્રી|પ્રભાત)|સાલ મુબારક|ભાઈ ?બીજ|જય (શ્રી )?(કૃષ્ણ|રામ|સ્વામિનારાયણ))/i.test(headline + ' ' + title)) continue;
      add('promo', name);
    }
  }

  // ---- (a) photo, (d) basis, (e) watermark
  const src = String(it.image_src || '');
  let realPhoto = false;
  const img = String(it.image_url || '');
  const file = img.startsWith('/api/media/') ? path.join(MEDIA_DIR, path.basename(img)) : '';
  if (!file || src === 'card' || src === '') add('no_photo', src === 'card' ? 'branded text card only' : 'no image');
  else {
    const ai = ['pollinations', 'gemini', 'generated'].includes(src);
    if (ai) {
      const prompt = String(it.image_prompt || fl.imagePrompt || '');
      const storyText = [headline, title, text].join(' ');
      if (isGenericPrompt(prompt) || !aiRelevant(storyText, false)) add('no_photo_basis', 'AI picture without a depictable subject in the story');
    } else if (src === 'publisher' || src === 'commons' || src.startsWith('admin') === false) {
      const same = (db().prepare("SELECT COUNT(*) n FROM items WHERE image_url=? AND id<>? AND published_at > ?").get(img, it.id || 0, Date.now() - 7 * 86400e3) as any)?.n || 0;
      if (same < 3) realPhoto = true;
      if (same >= 3) add('no_photo_basis', `same photo already used on ${same} other stories`);
      // v3: the photo must have a basis in THIS story (Commons title names the story's subject; no archival B&W photos on present-day news)
      const basis = imageBasisProblem(it as any);
      if (basis) { add('no_photo_basis', basis); realPhoto = false; }
    }
    const gk = gateKindForSrc(src);
    if (gk) { const g = photoGate(file, gk, { defer: true }); if (!g.ok && g.reason.startsWith('watermark')) add('watermark', g.reason.replace(/^watermark:?/, '')); }
  }
  // A short brief is still news when the headline itself is a complete factual sentence (who/what/where/when) and the photo is a real, relevant one.
  // Social captions, hashtag titles and promotions never get this pass; a card / AI picture never does either (those fail on the photo).
  if (reasons.includes('no_body') && !social && !reasons.includes('promo') && !reasons.includes('no_photo_basis') && realPhoto) {
    const full = titleProse + ' ' + text;
    const sg = [WHERE.test(full) || !!(it.place || it.kplace || it.tag), WHEN.test(full), WHAT.test(full), WHO.test(full)].filter(Boolean).length;
    if (wordsOf(titleProse).length >= 6 && sg >= 3) { reasons.splice(reasons.indexOf('no_body'), 1); delete detail.no_body; }
  }
  return { v: VALIDATOR_VERSION, ok: reasons.length === 0, reasons, detail, at: Date.now(), auto: true, words };
}

/** Store the verdict on the post. Failing posts that are not yet decided by a human become status='rejected' (they never reach the drafts queue). */
export function applyValidation(postId: number, v: Validation, opts: { keepStatus?: boolean } = {}): string {
  const d = db();
  const row = d.prepare('SELECT status, flags, updated_at FROM posts WHERE id=?').get(postId) as any;
  if (!row) return '';
  const fl = (() => { try { return JSON.parse(row.flags || '{}'); } catch { return {}; } })();
  const prev: Validation | undefined = fl.validation;
  if (prev?.override) return row.status; // a human approved it anyway: never re-judged
  fl.validation = v;
  let status = row.status;
  if (!v.ok && !opts.keepStatus && (row.status === 'pending' || row.status === 'approved')) status = 'rejected';
  // an automatic reject that passes on re-check (a real photo arrived, the rules improved) goes back to the drafts queue and gets re-rendered
  const restore = v.ok && row.status === 'rejected' && prev && prev.ok === false && prev.auto && !opts.keepStatus;
  if (restore) { status = 'pending'; d.prepare('UPDATE posts SET rev=rev+1, image_path=NULL WHERE id=?').run(postId); }
  // updated_at is part of the frame URL (frames/<id>-<rev>-<updated_at>-v3.jpg): only move it when the visible state changed, otherwise every re-check invalidates the whole static export
  d.prepare('UPDATE posts SET flags=?, status=?, updated_at=? WHERE id=?').run(JSON.stringify(fl), status, (status !== row.status || restore) ? Date.now() : row.updated_at, postId);
  return status;
}

/** Validate every still-pending post that has no verdict of this version yet (existing drafts), within a time budget. */
export function validateDrafts(wsId: number, opts: { cap?: number; budgetMs?: number } = {}): { checked: number; rejected: number; byReason: Record<string, number>; left: number; restored: number } {
  const d = db(); const deadline = Date.now() + (opts.budgetMs ?? 120000); const cap = opts.cap ?? 400;
  const rows = d.prepare(`SELECT p.id post_id, p.headline, p.summary, p.caption, p.flags, p.status, i.* FROM posts p JOIN items i ON i.id=p.item_id WHERE p.ws_id=? AND (p.status='pending' OR (p.status='rejected' AND p.flags LIKE '%"validation"%')) ORDER BY p.id DESC`).all(wsId) as any[];
  const res = { checked: 0, rejected: 0, restored: 0, byReason: {} as Record<string, number>, left: 0 };
  for (const r of rows) {
    const fl = (() => { try { return JSON.parse(r.flags || '{}'); } catch { return {}; } })();
    if (fl.validation?.override) continue;
    // pending posts: one verdict per rules version; auto-rejected posts are re-checked every run (cheap) so a new real photo or better rules can release them
    if (r.status === 'pending' && fl.validation && fl.validation.v >= VALIDATOR_VERSION) continue;
    if (r.status === 'rejected' && !(fl.validation && fl.validation.ok === false && fl.validation.auto)) continue;
    if (res.checked >= cap || Date.now() > deadline) { res.left++; continue; }
    const v = validateStory(r, r);
    const was = r.status;
    const st = applyValidation(r.post_id, v);
    res.checked++;
    if (was === 'rejected' && st === 'pending') res.restored++;
    if (!v.ok && st === 'rejected' && was === 'pending') { res.rejected++; for (const x of v.reasons) res.byReason[x] = (res.byReason[x] || 0) + 1; }
  }
  return res;
}

/**
 * Verified Kalavad news that was auto-rejected ONLY because no photo was stored (no_photo alone).
 * These are real news stories, not the "no basic news content" queue: they may get a subject-matching AI fallback photo
 * and are then re-validated. Anything with no_body / promo / watermark / no_photo_basis stays rejected and gets no image.
 */
export function isNoPhotoOnlyReject(status?: string | null, flagsOrValidation?: unknown): boolean {
  if (String(status || '') !== 'rejected') return false;
  let v: any = flagsOrValidation;
  if (typeof v === 'string') { try { v = JSON.parse(v || '{}'); } catch { v = {}; } }
  if (v && typeof v === 'object' && 'validation' in v) v = (v as any).validation;
  if (!v || v.ok !== false || v.override || v.auto === false) return false;
  const reasons = Array.isArray(v.reasons) ? v.reasons : [];
  return reasons.length === 1 && reasons[0] === 'no_photo';
}
