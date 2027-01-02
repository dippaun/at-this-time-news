/**
 * Every post ALWAYS has a real, loadable image (guarantee layer on top of imagegen.ts).
 * Fallback chain, per story:
 *   a) the story's own photo: feed/og:image, then og:image / twitter:image / first article image from the full page
 *      (downloaded to data/media, never hotlinked; retried with a browser UA + Referer when a CDN blocks bare clients)
 *   b) a relevant licensed photo from Wikimedia Commons (Kalavad / Jamnagar / APMC / crops / police ... only when the story is about it)
 *   c) an AI image generated from the story's own headline + text (Gemini, then Pollinations), never a stock scene
 *   d) FINAL GUARANTEE: the branded headline card (rendered locally, instant) so a post can never be imageless.
 * Cards are upgraded to a real image in later runs. Posts of rejected stories are ignored.
 * Never logs keys; never puts the news source on an image.
 */
import fs from 'fs';
import path from 'path';
import { db, kvGet, kvSet, log, getWorkspace, DATA_DIR } from './db';
import { MEDIA_DIR, LOCAL_PREFIX, ensureMedia, writeJpeg, imageUsable, isYtThumb } from './media';
import { MAX_NEWS_AGE_MS } from './news-age';
import { inspectPhotoCandidate } from './real-photo';
import { isAiRefUrl } from './kalavad-photo';
import { fetchWithTimeout, sha, resolveGoogleNews } from './fetcher';
import { readArticle } from './article';
import { generateImage, isGenericPrompt, cleanContext } from './imagegen';
import { applyKalavadRefPhoto, automatedPhotoSkipReason, generateKalavadRefPhoto, hasGeneratedAiRef, hasManualPhotoOverride, isPrimaryKalavadItem, reuseKalavadPhoto } from './kalavad-photo';
import { photoGate, gateKindForSrc, gateCounters } from './photogate';
import { SUBJECTS, storySubjects, commonsRelevance, colourTone, storyIsHistorical, archivalPhoto, imageBasisProblem } from './relevance';
import { westernStockReject } from './india-photo';
import { resolveAllowlistedSocialPage, socialPlatformOf } from './social-news-pages.mjs';
import { validateDrafts, isNoPhotoOnlyReject, validateStory, applyValidation, textFailsBasicNews } from './validator';
import { evaluateNewsCandidate } from './news-engine';
import { renderImageCard } from './render';

const g = globalThis as any;
const UA = 'AtThisTimeNewsBot/1.0 (https://dippaun.github.io/at-this-time-news/; local news portal; contact via site) node-fetch';
const localOk = (u?: string | null) => !!u && u.startsWith(LOCAL_PREFIX) && fs.existsSync(path.join(MEDIA_DIR, path.basename(u))) && fs.statSync(path.join(MEDIA_DIR, path.basename(u))).size > 2000 && imageUsable(path.join(MEDIA_DIR, path.basename(u)));
const noEmoji = (s: string) => String(s || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();

function setImage(it: any, url: string, src: string, prompt = '') {
  const d = db();
  d.prepare("UPDATE items SET image_orig=COALESCE(NULLIF(image_orig,''), CASE WHEN image_url LIKE 'http%' THEN image_url ELSE '' END), image_url=?, image_src=?, image_prompt=CASE WHEN ?<>'' THEN ? ELSE image_prompt END, image_fail=0 WHERE id=?")
    .run(url, src, prompt, prompt, it.id);
  d.prepare("UPDATE posts SET rev=rev+1, image_path=NULL WHERE item_id=? AND status!='rejected'").run(it.id);
  it.image_url = url; it.image_src = src;
}

// ---------- (a) the story's own page ----------
async function ownPhoto(it: any): Promise<{ url: string; src: string } | null> {
  const tryUrl = async (u?: string | null, ref = '') => {
    if (!u || !/^https?:/.test(u) || /news\.google\./.test(u) || isYtThumb(u)) return null;
    const f = await ensureMedia(u, ref);
    return f && photoGate(f, 'real').ok && !archivalPhoto(f, `${it.headline || ''} ${it.title || ''}`) ? LOCAL_PREFIX + path.basename(f) : null;
  };
  let link: string = it.link || '';
  const first = (await tryUrl(it.image_url, link)) || (await tryUrl(it.image_orig, link));
  if (first) return { url: first, src: 'publisher' };
  try { const m = it.media ? JSON.parse(it.media) : null; for (const u of m?.images || []) if (localOk(u) && photoGate(path.join(MEDIA_DIR, path.basename(u)), 'real').ok && !archivalPhoto(path.join(MEDIA_DIR, path.basename(u)), `${it.headline || ''} ${it.title || ''}`)) return { url: u, src: 'publisher' }; } catch { /* none */ }
  if (link.includes('news.google.com')) { const real = await resolveGoogleNews(link); if (real) { link = real; db().prepare('UPDATE items SET link=? WHERE id=?').run(real, it.id); } }
  if (!link || link.includes('news.google.com')) return null;
  const a = await readArticle(link);
  for (const u of a.images) { const l = await tryUrl(u, link); if (l) return { url: l, src: 'publisher' }; }
  return null;
}

// ---------- (c) Wikimedia Commons (free licences only; only when the story is genuinely about the subject) ----------
// Subjects live in lib/relevance.ts (specific subjects such as crops are tried before place names).
const BAD_TITLE = /map|flag|logo|symbol|diagram|chart|icon|emblem|stamp|coat of arms|seal|poster|signature|screenshot|pdf|cover|plan\b/i;
const GOOD_LIC = /^(CC0|Public domain|PD[- ]|CC BY(-SA)?[ -]\d|CC BY(-SA)? \d|Attribution|GFDL|OGL)/i;
async function commonsPhoto(it: any, text: string): Promise<{ url: string; credit: string } | null> {
  const subs = storySubjects(text);
  if (!subs.length) return null;
  for (const subj of subs) { const r = await commonsForSubject(it, text, subj).catch(() => null); if (r) return r; }
  return null;
}
async function commonsForSubject(it: any, text: string, subj: (typeof SUBJECTS)[number]): Promise<{ url: string; credit: string } | null> {
  try {
    const q = encodeURIComponent(`${subj[1]} filetype:bitmap`);
    const r = await fetchWithTimeout(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${q}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280`, 15000, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (!r.ok) return null;
    const j: any = await r.json();
    const used = new Set((db().prepare("SELECT image_prompt p FROM items WHERE image_src='commons' AND id<>?").all(it.id) as any[]).map((x) => x.p));
    const pages = Object.values(j.query?.pages || {}).sort((a: any, b: any) => (a.index || 0) - (b.index || 0)) as any[];
    const ok = pages.filter((p) => {
      const ii = p.imageinfo?.[0]; if (!ii || ii.mime !== 'image/jpeg' || ii.width < 900 || ii.height < 520) return false;
      const lic = String(ii.extmetadata?.LicenseShortName?.value || ''); const title = String(p.title || '');
      return GOOD_LIC.test(lic) && subj[2].test(title) && !BAD_TITLE.test(title) && !westernStockReject(title) && !commonsRelevance(text, title) && !used.has(`commons: ${title}`);
    });
    if (!ok.length) return null;
    for (let k = 0; k < Math.min(8, ok.length); k++) {
      const p = ok[k % ok.length]; const ii = p.imageinfo[0]; // best search matches first (the top hits are the plain subject photos)
      let f = await ensureMedia(ii.thumburl || ii.url, '');
      if (!f && ii.url && ii.thumburl && ii.url !== ii.thumburl) f = await ensureMedia(ii.url, ''); // thumbnail host hiccup: the original file
      if (!f && ii.thumburl) { await new Promise((r) => setTimeout(r, 1500)); f = await ensureMedia(ii.thumburl, ''); }
      if (f && photoGate(f, 'real').ok && !(!storyIsHistorical(text) && colourTone(f)?.gray)) {
        const lic = String(ii.extmetadata?.LicenseShortName?.value || ''); const by = String(ii.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim().slice(0, 60);
        return { url: LOCAL_PREFIX + path.basename(f), credit: `commons: ${p.title}${by ? ` | ${by}` : ''} | ${lic}` };
      }
    }
  } catch { /* Commons unreachable: next stage */ }
  return null;
}

// ---------- (e) headline card ----------
async function headlineCard(it: any, wsId: number): Promise<boolean> {
  const ws = getWorkspace(wsId); if (!ws) return false;
  const head = noEmoji(it.headline || it.title);
  const file = `card-${it.id}-${sha(head).slice(0, 10)}.jpg`;
  const out = path.join(MEDIA_DIR, file);
  if (!(fs.existsSync(out) && fs.statSync(out).size > 2000)) {
    const png = await renderImageCard(ws.settings, { headline: head, summary: '', keywords: [], category: it.category || 'Gujarat', focus: it.focus, publishedAt: it.published_at || Date.now(), image: null, lang: 'gu', rajkot: false, tag: it.place || it.kplace || '' });
    if (!(await writeJpeg(png, out))) return false;
  }
  setImage(it, LOCAL_PREFIX + file, 'card');
  return true;
}

/** English photo prompt from the story itself — never a stock category scene. */
function storyPrompt(it: any, extra = ''): string {
  const head = noEmoji(it.headline || it.title);
  const body = cleanContext(it.body || it.description || extra).slice(0, 240);
  return `Photorealistic documentary news photograph of this exact rural Gujarat / Saurashtra, India story: "${head}".${body ? ` Context: ${body}` : ''} Show the specific subject named in the headline (the crop, product, Indian vehicle, Indian building, village place or event), authentic Saurashtra village setting, Indian farmers or villagers, Gujarat farmland, natural Indian daylight, people only from behind or far away. Forbidden: Western US or European architecture, American suburbs, Western police cars or ambulances, US road signs, English billboards, Fahrenheit, thermometers, temperature displays. No text, signs, logos, watermarks or generic street/field scene.`;
}

export type GuaranteeResult = { total: number; ok: number; fixedFast: number; ai: number; cards: number; generic: number; missingAfter: number; gateChecked?: number; gateRejected?: number; gateSwaps?: Record<string, number> };
/** Existing Kalavad images are re-checked against the quality gate for this many days after publishing. */
const GATE_SWEEP_DAYS = Number(process.env.GATE_SWEEP_DAYS || 14);
const retryGate = (key: string, hours: number) => {
  // Repair mode waives only the AI cool-down. The source-page / Commons gate (imgfast) stays so the
  // budget is spent generating story-specific images, not re-fetching publishers we already tried.
  if (process.env.IMAGE_REPAIR === '1' && key.startsWith('imgai:')) hours = 0;
  const last = Number(kvGet(key) || 0); if (Date.now() - last < hours * 3600e3) return false; kvSet(key, String(Date.now())); return true; };

/** Make sure every live post (and every Kalavad edition story) has a loadable local image. Returns the counts. */
export async function guaranteeImages(wsId: number, opts: { aiCap?: number; budgetMs?: number } = {}): Promise<GuaranteeResult> {
  const d = db();
  const aiCap = opts.aiCap ?? Number(process.env.IMAGE_AI_PER_RUN || 8);
  const deadline = Date.now() + (opts.budgetMs ?? Number(process.env.IMAGE_BUDGET_MS || 300000));
  // Rejected posts (including the "no basic news content" queue) must not re-enter via the Kalavad kprimary fallback.
  const rows = d.prepare(`SELECT i.*, p.id post_id, p.headline, p.category pcat, p.flags, p.status pstatus FROM items i LEFT JOIN posts p ON p.item_id=i.id
    WHERE i.ws_id=? AND i.processed != 3 AND ((p.id IS NOT NULL AND p.status != 'rejected') OR (p.id IS NULL AND i.tag='kalavad' AND i.kprimary=1 AND NOT EXISTS (SELECT 1 FROM posts px WHERE px.item_id=i.id AND px.status='rejected')))
    ORDER BY (p.id IS NOT NULL) DESC, i.published_at DESC`).all(wsId) as any[];
  const res: GuaranteeResult = { total: rows.length, ok: 0, fixedFast: 0, ai: 0, cards: 0, generic: 0, missingAfter: 0, gateSwaps: {} };
  const gate0 = { c: gateCounters.checked, r: gateCounters.rejected };
  const badRows: any[] = [];
  const todoAi: any[] = [];
  const ytRows: any[] = [];
  for (const it of rows) {
    const text = `${it.headline || ''} ${it.title} ${it.place || ''} ${it.kplace || ''}`;
    const have = localOk(it.image_url);
    const generic = have && ['pollinations', 'gemini', 'generated'].includes(it.image_src) && isGenericPrompt(it.image_prompt);
    const isCard = have && it.image_src === 'card';
    // YouTube thumbnails are no longer allowed as story images: replace them (publisher photo -> Commons -> AI -> card)
    const yt = have && (it.image_src === 'youtube' || (it.image_src === 'publisher' && isYtThumb(it.image_orig)));
    if (yt) ytRows.push(it);
    // quality gate (size + sharpness) for stored Kalavad images of the last GATE_SWEEP_DAYS; admin-chosen images and cards are exempt
    const gk = have ? gateKindForSrc(it.image_src) : null;
    const sweepDays = it.tag === 'kalavad' ? GATE_SWEEP_DAYS : Number(process.env.GATE_SWEEP_DAYS_OTHER || 5);
    const gateBad = have && !yt && !isCard && !!gk && Date.now() - Number(it.published_at || 0) < sweepDays * 86400e3
      && !photoGate(path.join(MEDIA_DIR, path.basename(it.image_url)), gk, { defer: true }).ok;
    if (gateBad) badRows.push(it);
    // relevance: a stored photo with no basis in the story (irrelevant / archival Commons photo, B&W archival photo) is replaced through the chain
    const basisBad = have && !yt && !isCard && !!imageBasisProblem(it);
    if (basisBad && !gateBad) badRows.push(it);
    const kalavad = it.tag === 'kalavad';
    const primaryKalavad = isPrimaryKalavadItem(it);
    const publisherKalavad = kalavad && have && ['publisher', 'commons', 'youtube', 'remote'].includes(String(it.image_src || ''));
    if (publisherKalavad) { /* Kalavad drafts never keep a third-party publisher / Commons photo */ }
    else if (have && !generic && !isCard && !yt && !gateBad && !basisBad) { res.ok++; continue; }
    if (generic) res.generic++;
    // fast stages (a, b, c): cheap, retried at most every 12h for items that already have something
    // a branded card left behind by an irrelevant / archival photo gets the Commons / publisher stages again every run (cheap), not once per 12 h
    const cardAfterCommons = isCard && /^commons:/i.test(String(it.image_prompt || ''));
    if (!kalavad && Date.now() < deadline && (!have || cardAfterCommons || retryGate(`imgfast:${it.id}`, 12))) {
      const own = await ownPhoto(it).catch(() => null);
      if (own) { setImage(it, own.url, own.src); res.fixedFast++; res.ok++; log(wsId, 'info', `Image (${own.src}) for "${noEmoji(it.headline || it.title).slice(0, 50)}"`); continue; }
      const cm = await commonsPhoto(it, text).catch(() => null);
      if (cm) { setImage(it, cm.url, 'commons', cm.credit); res.fixedFast++; res.ok++; log(wsId, 'info', `Image (commons) for "${noEmoji(it.headline || it.title).slice(0, 50)}"`); continue; }
    }
    if (kalavad && Date.now() < deadline) {
      if ((hasGeneratedAiRef(it) || hasManualPhotoOverride(it)) && !have && it.image_orig) {
        const reused = await reuseKalavadPhoto({ url: String(it.image_orig), headline: it.headline || it.title, postId: it.post_id }).catch(() => null);
        if (reused) { applyKalavadRefPhoto(it, reused); if (hasManualPhotoOverride(it)) { db().prepare("UPDATE items SET image_src=? WHERE id=?").run(String(it.image_src || 'admin'), it.id); } res.ok++; continue; }
      }
      const skip = primaryKalavad ? automatedPhotoSkipReason(it) : 'not a primary Kalavad story';
      if (!skip) {
        const ref = await generateKalavadRefPhoto({ headline: it.headline || it.title, summary: it.description || '', body: it.body || it.description || '', postId: it.post_id, publishedAt: it.published_at, kalavad: true, item: it }).catch(() => null);
        if (ref) { applyKalavadRefPhoto(it, ref); res.ai++; res.ok++; log(wsId, 'info', `Reference photo (${ref.beat || 'ai-ref'}) for "${noEmoji(it.headline || it.title).slice(0, 50)}"`); continue; }
      }
      if (publisherKalavad && (await headlineCard(it, wsId).catch(() => false))) { res.cards++; res.ok++; continue; }
    }
    if (!have || generic || isCard || yt || gateBad || basisBad || publisherKalavad) todoAi.push({ it, have, generic, isCard, yt, gateBad, basisBad });
  }
  // (d) story-specific AI images: missing first, then generic ones, then cards (upgrade), capped + throttled
  const rank = (x: any) => (!x.have ? 0 : x.isCard ? 1 : x.yt || x.gateBad || x.basisBad ? 1 : 2); // missing, then headline cards, then generic stock-scene images
  todoAi.sort((a, b) => rank(a) - rank(b));
  // photos rejected for relevance (and cards left after them) skip the 6 h AI cool-down: otherwise the branded card replaced them before AI was retried
  const batch = todoAi.filter((x) => {
    if (x.it.tag === 'kalavad') return !automatedPhotoSkipReason(x.it);
    return !x.have || x.basisBad || (x.isCard && /^commons:/i.test(String(x.it.image_prompt || ''))) || retryGate(`imgai:${x.it.id}`, 6);
  }).slice(0, aiCap);
  if (batch.length && Date.now() < deadline) {
    // Non-Kalavad image prompts stay extractive / category scenes: Gemini text is reserved for Kalavad.
    const prompts = {} as Record<number, string>;
    for (const { it, have } of batch) {
      if (Date.now() > deadline) break;
      if (it.tag === 'kalavad') {
        if (automatedPhotoSkipReason(it)) continue;
        const ref = await generateKalavadRefPhoto({ headline: it.headline || it.title, summary: it.description || '', body: it.body || it.description || '', postId: it.post_id, publishedAt: it.published_at, kalavad: isPrimaryKalavadItem(it), item: it }).catch(() => null);
        if (ref) { applyKalavadRefPhoto(it, ref); res.ai++; if (!have) res.ok++; log(wsId, 'info', `Reference photo (${ref.beat || 'ai-ref'}) for "${noEmoji(it.headline || it.title).slice(0, 50)}"`); }
        continue;
      }
      const prompt = (prompts[it.id] && !isGenericPrompt(prompts[it.id]) && prompts[it.id]) || storyPrompt(it);
      const specific = !!(prompts[it.id] && !isGenericPrompt(prompts[it.id]));
      const gen = await generateImage(it.id, prompt, it.title, `|${sha(prompt).slice(0, 6)}`, { text: `${it.headline || ''} ${it.title} ${cleanContext(it.body || it.description)}`, specific }).catch(() => null);
      if (gen) {
        const via = gen.via === 'cache' ? 'pollinations' : gen.via;
        setImage(it, gen.url, via, prompt); res.ai++;
        if (!have) { res.ok++; }
        log(wsId, 'info', `Image (${via}) generated from the story for "${noEmoji(it.headline || it.title).slice(0, 50)}"`);
      }
    }
  }
  // YouTube thumbnails that could not be replaced by a photo / AI image this run become the branded card right away
  for (const it of ytRows) {
    const fresh = d.prepare('SELECT image_src, image_orig FROM items WHERE id=?').get(it.id) as any;
    if (fresh && (fresh.image_src === 'youtube' || (fresh.image_src === 'publisher' && isYtThumb(fresh.image_orig)))) { if (await headlineCard(it, wsId).catch(() => false)) res.cards++; }
  }
  // Images that failed the quality gate and found no better photo / AI image this run become the clean branded card right away
  for (const it of badRows) {
    const fresh = d.prepare('SELECT image_url, image_src FROM items WHERE id=?').get(it.id) as any;
    if (fresh && fresh.image_url === it.image_url) { if (await headlineCard(it, wsId).catch(() => false)) { res.cards++; res.gateSwaps!.card = (res.gateSwaps!.card || 0) + 1; } }
    else if (fresh) res.gateSwaps![fresh.image_src] = (res.gateSwaps![fresh.image_src] || 0) + 1;
  }
  res.gateChecked = gateCounters.checked - gate0.c; res.gateRejected = gateCounters.rejected - gate0.r;
  // (e) guarantee: nothing may stay imageless
  for (const it of rows) {
    if (localOk(it.image_url)) continue;
    const fresh = d.prepare('SELECT image_url, image_src FROM items WHERE id=?').get(it.id) as any;
    if (localOk(fresh?.image_url)) continue;
    if (await headlineCard(it, wsId).catch(() => false)) { res.cards++; res.ok++; } else res.missingAfter++;
  }
  if (badRows.length) log(wsId, 'info', `Photo quality gate: ${res.gateChecked} images measured, ${badRows.length} stored images rejected, replaced by ${JSON.stringify(res.gateSwaps)}`);
  if (res.fixedFast || res.ai || res.cards) log(wsId, 'success', `Image guarantee: ${res.total} posts/stories checked, ${res.fixedFast} real photos found, ${res.ai} story-specific AI images, ${res.cards} headline cards, ${res.missingAfter} still missing`);
  return res;
}


/**
 * Verified Kalavad news auto-rejected ONLY for no_photo: give it a subject-matching AI fallback photo (real photo first if the
 * stored remote photo can be downloaded), then re-validate. Social / unverified sources, promos, no_body and other reasons are left alone,
 * and the "no basic news content" queue still never gets automated images.
 */
export async function repairNoPhotoRejects(wsId: number, opts: { cap?: number } = {}): Promise<{ checked: number; fixed: number; restored: number }> {
  const d = db();
  const cap = opts.cap ?? Number(process.env.NO_PHOTO_REPAIR_PER_RUN || 4);
  const rows = d.prepare(`SELECT i.*, p.id post_id, p.headline, p.summary psummary, p.caption pcaption, p.flags, p.status pstatus FROM posts p JOIN items i ON i.id=p.item_id
    WHERE p.ws_id=? AND p.status='rejected' AND i.tag='kalavad' AND i.kprimary=1 AND i.published_at > ? AND i.published_at <= ?
    ORDER BY i.published_at DESC LIMIT 60`).all(wsId, Date.now() - MAX_NEWS_AGE_MS, Date.now() + 5 * 60e3) as any[];
  const res = { checked: 0, fixed: 0, restored: 0 };
  for (const it of rows) {
    if (res.checked >= cap) break;
    if (!isNoPhotoOnlyReject(it.pstatus, it.flags)) continue;
    if (socialPlatformOf(it.link || '')) {
      const page = await resolveAllowlistedSocialPage(it.link).catch(() => null);
      if (page && it.publisher !== page.name) {
        it.publisher = page.name;
        d.prepare('UPDATE items SET publisher=? WHERE id=?').run(page.name, it.id);
      }
    }
    const decision = evaluateNewsCandidate({
      title: it.title, headline: it.headline, summary: it.psummary, body: it.body || it.description || '',
      publisher: it.publisher || '', link: it.link || '', publishedAt: it.published_at,
    });
    if (decision.isNews !== true) continue; // unverified source (e.g. Instagram / Facebook), outside taluka, non-news: stays rejected
    if (textFailsBasicNews({ ...it, description: it.description }, { headline: it.headline, summary: it.psummary, caption: '', flags: '{}' })) continue;
    res.checked++;
    let fixed = false;
    // Real photo first: a clean stored photo that was left as a remote URL is downloaded and kept locally.
    const remote = [it.image_url, it.image_orig].map((u) => String(u || '')).find((u) => /^https?:\/\//.test(u) && !isAiRefUrl(u));
    if (remote && inspectPhotoCandidate({ url: remote }).usable) {
      const f = await ensureMedia(remote).catch(() => null);
      if (f && photoGate(f, 'real').ok) {
        d.prepare("UPDATE items SET image_orig=COALESCE(NULLIF(image_orig,''), ?), image_url=?, image_src='publisher' WHERE id=?").run(remote, LOCAL_PREFIX + path.basename(f), it.id);
        fixed = true;
        log(wsId, 'info', `Recovered clean real photo for no_photo reject #${it.post_id} "${noEmoji(it.headline || it.title).slice(0, 50)}"`);
      }
    }
    if (!fixed) {
      const ref = await generateKalavadRefPhoto({
        headline: it.headline || it.title, summary: it.psummary || it.description || '', body: it.body || it.description || '',
        postId: it.post_id, publishedAt: it.published_at, kalavad: true, item: it, repairNoPhoto: true,
      }).catch(() => null);
      if (ref) { applyKalavadRefPhoto(it, ref); fixed = true; log(wsId, 'info', `AI fallback photo (${ref.beat || 'ai-ref'}) for no_photo reject #${it.post_id} "${noEmoji(it.headline || it.title).slice(0, 50)}"`); }
    }
    if (!fixed) continue;
    res.fixed++;
    const fresh = d.prepare('SELECT * FROM items WHERE id=?').get(it.id) as any;
    const post = d.prepare('SELECT headline, summary, caption, flags FROM posts WHERE id=?').get(it.post_id) as any;
    const v = validateStory({ ...fresh }, post);
    const st = applyValidation(it.post_id, v);
    if (st !== 'rejected') { res.restored++; log(wsId, 'success', `Post #${it.post_id} restored to drafts after photo repair`); }
    else log(wsId, 'warn', `Post #${it.post_id} still rejected after photo repair (${v.reasons.join(', ')})`);
  }
  if (res.checked) log(wsId, 'info', `No-photo repair: ${res.checked} verified no_photo rejects checked, ${res.fixed} got a photo, ${res.restored} restored`);
  return res;
}

/** Image jobs after a pipeline run: guarantee first, then the throttled background backfill with whatever AI budget is left. */
export async function runImageJobs(wsId: number, backfill: (ws: number, cap: number) => Promise<any>) {
  if (g.__gnsImgBusy) return;
  g.__gnsImgBusy = true;
  let r: GuaranteeResult | null = null;
  try {
    r = await guaranteeImages(wsId);
    const np = await repairNoPhotoRejects(wsId).catch((e) => { log(wsId, 'warn', `No-photo repair failed: ${String(e?.message || e).slice(0, 120)}`); return null; });
    if (np && np.fixed) fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now()));
    // News validation of existing drafts (verdicts are versioned: each draft is judged once; budgeted per run)
    const vr = validateDrafts(wsId, { cap: Number(process.env.VALIDATE_PER_RUN || 400), budgetMs: Number(process.env.VALIDATE_BUDGET_MS || 240000) });
    if (vr.checked) { log(wsId, 'info', `News validator: ${vr.checked} drafts checked, ${vr.rejected} moved to "no news content" ${JSON.stringify(vr.byReason)}, ${vr.left} left for the next run`); if (vr.rejected || vr.restored) fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now())); }
    if (r.fixedFast || r.ai || r.cards) fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now())); // new images => redeploy
  } finally { g.__gnsImgBusy = false; }
  await backfill(wsId, Math.max(0, Number(process.env.IMAGE_BACKFILL_PER_RUN || 12) - (r?.ai || 0)));
}
