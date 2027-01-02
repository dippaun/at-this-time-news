import { decodeNewsRecord, decodeNewsText, decodeHtmlEntities } from './html-entities.mjs';
import fs from 'fs';
import path from 'path';
import { DATA_DIR, db, getWorkspace, log, latestRates, type RateSet, type WorkspaceSettings } from './db';
import { fetchSources, enrichFromPage, resolveGoogleNews } from './fetcher';
import { summarize, aiStatus, scrubSource } from './summarize';
import { kvGet, kvSet } from './db';
import { renderFrame, renderReelFrame, renderSlide, slideCount, FrameData } from './render';
import { renderPostV3, renderReelV3, renderDetailV3, hasRealImage } from './render-v3';
import { designFor, DEFAULT_DESIGN, type Design } from './design';
import { loadImageDataUri, ensureMedia, LOCAL_PREFIX } from './media';
import { ensureItemImage, fallbackScene, backfillImages } from './imagegen';
import { applyKalavadRefPhoto, automatedPhotoSkipReason, generateKalavadRefPhoto, hasGeneratedAiRef, isKalavadItem, isPrimaryKalavadItem, reuseKalavadPhoto } from './kalavad-photo';
import { runImageJobs } from './imagefix';
import { validateStory, applyValidation, isNoContentPost, textFailsBasicNews } from './validator';
import { refreshRates } from './mandi';
import { runWatch, classifyKeyword, enrichItem } from './watch';
import { fullPass } from './watch-sources';
import { syncReels, maybeTriggerReel } from './reels';
import { loadKeywords } from './keywords';
import { brandForFrame, type FrameBrand } from './brand';
import { remotePull, remotePush, remoteRunLog } from './remote';
import { syncAds, adBandDataUri, AD_BAND } from './ads';
import { richCaption, backfillRichCaptions } from './caption';
import { sanitizeHeadline, sanitizePosterText, stripNewsBoilerplate } from './gujarati-text';
import { MAX_NEWS_AGE_HOURS, MAX_NEWS_AGE_MS, isFreshNews, skipReason } from './news-age';
import { evaluateNewsCandidate, verifyNewsSource } from './news-engine';
import { resolveAllowlistedSocialPage, socialPlatformOf } from './social-news-pages.mjs';
import { inspectPhotoCandidate } from './real-photo';
/** v2 templates show the ad band through the sponsor strip slot (same 1080x170 band as v3). */
const withAd = (st: WorkspaceSettings, ad: string | null): WorkspaceSettings => (ad ? { ...st, sponsorUrl: ad, sponsorH: AD_BAND.post.h } : st);

const g = globalThis as any;
g.__gnsRunning = g.__gnsRunning || new Set<number>();
const noEmoji = (s: string) => sanitizePosterText(s || '');

/** Bump when the frame design changes: busts server-side and static (Pages) frame caches. */
export const DESIGN = DEFAULT_DESIGN;
export function framePath(postId: number, rev: number, slide = 0, design: Design = DESIGN, brand: FrameBrand = 'kalavad') {
  return path.join(DATA_DIR, 'frames', `${postId}-${rev}-${design}${slide ? `-s${slide}` : ''}${brand === 'jasdan' ? '-jasdan' : ''}.png`);
}
/** Design for a post: ?design override > workspace setting > env > v3. */
export const designOfPost = (p: any, override?: string | null): Design => designFor(getWorkspace(p.ws_id)?.settings, override);

const MANDI_RE = /(યાર્ડ|apmc|એપીએમસી|mandi|મંડી|market yard|marketing yard|બજાર ભાવ|ભાવ|price|rate)/i;
const RAJKOT_RE = /rajkot|રાજકોટ|gondal|ગોંડલ|saurashtra|સૌરાષ્ટ્ર|jasdan|જસદણ/i;
export const TEMPLATE_IDS = ['news', 'story', 'mandi'];
export const normTpl = (t?: string) => (TEMPLATE_IDS.includes(t || '') ? (t as string) : 'news');

/** Yards for which we hold REAL official rates (e.g. રાજકોટ). */
export function officialYards(): string[] {
  return (db().prepare("SELECT DISTINCT yard FROM mandi_rates WHERE sample=0 AND source<>''").all() as any[]).map((r) => r.yard);
}
/** Yard names actually named in the text ("ગોંડલ માર્કેટ યાર્ડ" → ગોંડલ, "Gondal APMC" → Gondal). */
const namedYards = (text: string) => [
  ...[...text.matchAll(/([\p{L}\p{M}]+)\s*(?:ના\s+)?(?:માર્કેટિંગ\s+|માર્કેટ\s+)?(?:યાર્ડ|એપીએમસી)/gu)].map((m) => m[1]),
  ...[...text.matchAll(/(\w+)\s+(?:apmc|market(?:ing)? yard|mandi)/gi)].map((m) => m[1].toLowerCase()),
];
const EN_YARD: Record<string, string> = { rajkot: 'રાજકોટ', gondal: 'ગોંડલ', jasdan: 'જસદણ', morbi: 'મોરબી', junagadh: 'જુનાગઢ', amreli: 'અમરેલી', jamnagar: 'જામનગર', dhoraji: 'ધોરાજી', jetpur: 'જેતપુર', upleta: 'ઉપલેટા', bhavnagar: 'ભાવનગર', botad: 'બોટાદ' };
/** The official yard the story is about — only if the story names that yard (never a different yard's rates). */
const yardIn = (text: string, yards: string[]) => {
  const named = namedYards(text).map((n) => EN_YARD[n] || n.replace(/ના$/, ''));
  if (!named.length) return '';
  return yards.find((y) => named.some((n) => n === y || n.startsWith(y))) || '';
};

/** Auto-pick the brand template per story: a price story for a yard we have OFFICIAL rates for -> market-rate card,
 *  person-centric -> story card, else news card. Never shows rates of a different yard than the story's. */
export function pickTemplate(it: any, sm: { person?: boolean; yard?: string }, hasImage: boolean, forced?: string) {
  if (forced && forced !== 'auto') return normTpl(forced);
  const text = `${sm.yard || ''} ${it.title}`;
  if (it.focus === 'agri' && /(યાર્ડ|apmc|એપીએમસી|mandi|મંડી|market yard)/i.test(text) && /(ભાવ|price|rate|આવક|arrival)/i.test(it.title) && yardIn(text, officialYards())) return 'mandi';
  if (sm.person && hasImage) return 'story';
  return 'news';
}

/** Rates for a mandi card: the story's own yard if we have official rates for it, else the latest official set. */
export function ratesForPost(p: any): RateSet | null {
  const flags = JSON.parse(p.flags || '{}');
  const y = yardIn(`${flags.yard || ''} ${p.title || ''} ${p.headline || ''}`, officialYards());
  return (y && latestRates(p.ws_id, y)) || latestRates(p.ws_id);
}

async function layoutPhotos(fl: any, p: any): Promise<{ photos?: FrameData['photos']; photoCount?: number }> {
  const lay = fl?.poster_layout;
  const count = Math.max(1, Math.min(4, Number(lay?.count) || 1));
  if (count <= 1 || !Array.isArray(lay?.slots)) return {};
  const photos = [];
  for (let i = 0; i < count; i++) {
    const s = lay.slots[i] || {};
    const local = s.local || (i === 0 ? p.image_url : '');
    const src = local ? await loadImageDataUri(local) : null;
    photos.push(src ? { src, fx: s.fx, fy: s.fy, zoom: s.zoom } : null);
  }
  return { photos, photoCount: count };
}

export async function frameDataForPost(p: any): Promise<FrameData & { points?: string[]; body?: string[]; slide2?: unknown; publisher?: string }> {
  const fl = JSON.parse(p.flags || '{}');
  p = decodeNewsRecord(p);
  const kh = decodeHtmlEntities(fl.kh) === p.headline && fl.hook ? { kicker: fl.kicker || '', hook: fl.hook } : {}; // AI kicker/hook only while the headline is unedited
  const frameData = {
    ...kh,
    headline: sanitizeHeadline(p.headline), summary: noEmoji(p.summary), keywords: JSON.parse(p.keywords || '[]').map(noEmoji),
    category: p.category || 'Gujarat', focus: p.focus, publishedAt: p.published_at, image: p.image_src === 'card' ? null : await loadImageDataUri(p.image_url),
    ...(await layoutPhotos(fl, p)),
    lang: p.lang, rajkot: RAJKOT_RE.test(`${p.title} ${p.headline}`), reporter: p.reporter || '',
    rates: normTpl(p.template) === 'mandi' ? ratesForPost(p) : yardRates(p),
    tag: (p.tag && loadKeywords().find((x) => x.key === p.tag)?.gu) || '',
    breaking: Date.now() - Number(p.published_at || 0) < 3 * 3600e3 && Number(p.score) >= 8,
    points: Array.isArray(fl.cap?.points) ? fl.cap.points.map((x: any) => noEmoji(String(x))).filter(Boolean) : [],
    body: Array.isArray(fl.cap?.body) ? fl.cap.body.map((x: any) => noEmoji(String(x))).filter(Boolean) : [],
    slide2: fl.slide2 || null,
    publisher: p.publisher || '',
  };
  return decodeNewsRecord(frameData);
}

/** Official rates for an agri post only when it is about a yard we really have rates for (carousel slide 3). */
function yardRates(p: any): RateSet | null {
  if (p.focus !== 'agri') return null;
  const y = yardIn(`${JSON.parse(p.flags || '{}').yard || ''} ${p.title || ''} ${p.headline || ''}`, officialYards());
  return (y && latestRates(p.ws_id, y)) || null;
}

/** Brand settings for a post; keyword-watch drafts show the place (e.g. કાલાવડ) in the location pill. */
export function settingsForPost(p: any, s: WorkspaceSettings): WorkspaceSettings {
  const k = p.tag ? loadKeywords().find((x) => x.key === p.tag) : null;
  if (p.place && !k) return { ...s, location: p.place, cityTag: `#${String(p.place).replace(/\s+/g, '')}` };
  return k?.gu ? { ...s, location: k.gu, cityTag: `#${k.label.replace(/\s+/g, '')}` } : s;
}
export const postWithItem = (id: number) => db().prepare('SELECT p.*, i.image_url, i.image_src, i.publisher, i.published_at, i.title, i.link, i.tag, i.via, i.place, i.media, i.body FROM posts p JOIN items i ON i.id=p.item_id WHERE p.id=?').get(id) as any;

export async function renderPost(postId: number, designOverride?: string | null, brand: FrameBrand = 'kalavad'): Promise<string> {
  const p = postWithItem(postId);
  if (!p) throw new Error('post not found');
  const ws = getWorkspace(p.ws_id)!;
  const fd = await frameDataForPost(p), st = brandForFrame(settingsForPost(p, ws.settings), brand), design = designOfPost(p, designOverride);
  const ad = await adBandDataUri(p, brand); // promotion footer band (placed campaign > editor's 'none' > default promotion), null = none
  const png = design === 'v3' && normTpl(p.template) !== 'mandi' && hasRealImage(fd) ? await renderPostV3(st, fd, { ad }) : await renderFrame(normTpl(p.template), withAd(st, ad), fd);
  const out = framePath(p.id, p.rev, 0, design, brand);
  fs.writeFileSync(out, png);
  if (!designOverride && brand !== 'jasdan') db().prepare('UPDATE posts SET image_path=? WHERE id=?').run(out, p.id);
  return out;
}

/** How many carousel slides a post has (1 = no carousel): cover + summary (+ rates / key points). */
/** The Instagram post is exactly 2 slides: 1 = the photo poster (frame_url / ?slide=1), 2 = the detailed content card (DETAIL_SLIDE). */
export const DETAIL_SLIDE = 4;
export function slidesForPost(_p: any): number {
  return 2;
}
/** Carousel slide n as PNG (cached on disk per revision). */
export async function renderSlidePng(postId: number, n: number, designOverride?: string | null, brand: FrameBrand = 'kalavad'): Promise<Buffer> {
  const p = postWithItem(postId);
  if (!p) throw new Error('post not found');
  const design = designOfPost(p, designOverride);
  const detail = n === 2 || n === DETAIL_SLIDE; // slide 2 of the 2-slide post = the detail card (s2 kept for old links)
  const f = framePath(p.id, p.rev, detail ? DETAIL_SLIDE : n, design, brand);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  const ws = getWorkspace(p.ws_id)!;
  const fd = await frameDataForPost(p), st = brandForFrame(settingsForPost(p, ws.settings), brand);
  // v3: the cover slide (1) is the v3 poster with a swipe hint; slides 2-3 (summary, rates) stay v2 so they match the carousel text layout
  const ad = await adBandDataUri(p, brand);
  const png = detail ? (design === 'v3' ? await renderDetailV3(st, fd, { ad }).catch(() => renderSlide(2, st, fd)) : await renderSlide(2, st, fd))
    : design === 'v3' && n === 1 && normTpl(p.template) !== 'mandi' && hasRealImage(fd) ? await renderPostV3(st, fd, { swipe: true, ad }) : await renderSlide(n, n === 1 ? withAd(st, ad) : st, fd);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, png);
  return png;
}

export async function renderReelPng(postId: number, transparentBand = false, designOverride?: string | null, brand: FrameBrand = 'kalavad') {
  const p = postWithItem(postId);
  const ws = getWorkspace(p.ws_id)!;
  const fd = await frameDataForPost(p), st = brandForFrame(settingsForPost(p, ws.settings), brand);
  if (!transparentBand && designOfPost(p, designOverride) === 'v3' && hasRealImage(fd)) return renderReelV3(st, fd);
  return renderReelFrame(st, fd, transparentBand);
}

/** Brand caption: Gujarati headline (1-2 lines) + 3-4 hashtags incl. #atthistime #viralpost + topic tag. No emojis, no source. */
export function brandCaption(s: WorkspaceSettings, headline: string, tpl: string, it: any, score: number, extra?: string) {
  headline = decodeNewsText(headline);
  extra = extra ? decodeNewsText(extra) : extra;
  it = decodeNewsRecord(it);
  const fresh = Date.now() - it.published_at < 3 * 3600e3;
  const topic = tpl === 'mandi' || /(યાર્ડ|apmc|એપીએમસી|મંડી)/i.test(headline) ? '#APMC' : fresh && score >= 8 ? '#BreakingNews' : '#NewsUpdate';
  const tags = ['#atthistime', '#viralpost', topic];
  const kw = it.tag ? loadKeywords().find((k) => k.key === it.tag) : null;
  if (kw) tags.push(`#${kw.label.replace(/\s+/g, '')}`, ...(kw.gu ? [`#${kw.gu}`] : []));
  if (tpl === 'mandi') tags.push('#apmc_rate');
  else if (kw) { /* place tags added above */ }
  else if (/rajkot|રાજકોટ/i.test(it.title)) tags.push('#Rajkot');
  else if (s.cityTag) tags.push(s.cityTag);
  return decodeNewsText(`${noEmoji(headline)}${extra ? `\n${noEmoji(extra)}` : ''}\n\n${tags.join(' ')}`);
}

export async function createPostForItem(wsId: number, itemId: number, langOverride?: 'en' | 'gu') {
  const d = db();
  const ws = getWorkspace(wsId)!;
  const it = d.prepare('SELECT * FROM items WHERE id=?').get(itemId) as any;
  if (!it) throw new Error('item not found');
  const existingPost = d.prepare('SELECT id FROM posts WHERE item_id=?').get(itemId) as any;
  if (!existingPost && isKalavadItem(it) && !isFreshNews(it.published_at)) {
    d.prepare('UPDATE items SET processed=3 WHERE id=?').run(itemId);
    throw new Error(`Kalavad story skipped: ${skipReason(it.published_at)}`);
  }
  // Enrich: og:image + og:description from the publisher page when the feed lacks them
  if (it.link.includes('news.google.com')) {
    let real = await resolveGoogleNews(it.link);
    if (!real) { await new Promise((r) => setTimeout(r, 2500)); real = await resolveGoogleNews(it.link); }
    if (real) { it.link = real; d.prepare('UPDATE items SET link=? WHERE id=?').run(real, it.id); }
  }
  if (it.tag) { // keyword-watch story: read the FULL page (text, original photos, video) and write the post from that
    const art = await enrichItem(it);
    if (art.text.length > (it.description || '').length) it.description = art.text.slice(0, 3500);
  }
  if (!it.description || !it.image_url) {
    const e = await enrichFromPage(it.link);
    if (e.image && !it.image_url) it.image_url = e.image;
    if (e.description && !it.description) it.description = e.description;
    d.prepare('UPDATE items SET image_url=?, description=? WHERE id=?').run(it.image_url || '', it.description || '', it.id);
  }
  for (const field of ['title', 'description', 'body', 'publisher']) {
    if (typeof it[field] === 'string') it[field] = decodeHtmlEntities(it[field]);
  }
  it.title = sanitizeHeadline(it.title) || it.title;
  it.description = sanitizePosterText(it.description || '', { collapse: false });
  if (it.body) it.body = sanitizePosterText(it.body, { collapse: false });
  if (it.publisher) it.publisher = decodeNewsText(it.publisher);
  // Named local news pages on Facebook / Instagram count as verified sources: record the page name as the publisher
  // (it is credited on Slide 2). Every other social account keeps its generic publisher and stays unverified.
  if (isKalavadItem(it) && socialPlatformOf(it.link || '')) {
    const page = await resolveAllowlistedSocialPage(it.link).catch(() => null);
    if (page && it.publisher !== page.name) {
      it.publisher = page.name;
      d.prepare('UPDATE items SET publisher=? WHERE id=?').run(page.name, it.id);
      log(wsId, 'info', `Social post from allowlisted local news page ${page.name} (@${page.handle}): "${String(it.title || '').slice(0, 50)}"`);
    }
  }
  const lang = langOverride || ws.settings.language;
  const s = await summarize(it, lang, { provider: ws.settings.aiProvider, geminiModel: ws.settings.geminiModel, claudeModel: ws.settings.model }, wsId);
  const now = Date.now();
  // Real-photo-first rule (Dec 27, 2026):
  // 1. Run deterministic News Decision Engine before any AI image generation.
  // 2. If the article has a clean, non-watermarked real photo, use it directly (zero AI cost).
  // 3. Fall back to the Gujarat reference-grounded AI photo generator ONLY when no usable real photo exists or it is watermarked.
  let img: { url: string; via: string } | null = null;
  if (isKalavadItem(it)) {
    const existingPost = d.prepare('SELECT id, status, flags FROM posts WHERE item_id=?').get(itemId) as any;
    const engineDecision = evaluateNewsCandidate({
      title: it.title,
      headline: s.headline,
      summary: s.summary,
      body: it.body || it.description || '',
      publisher: it.publisher || '',
      link: it.link || '',
      publishedAt: it.published_at,
    });
    if (it.image_url && !hasGeneratedAiRef(it)) {
      const realCheck = inspectPhotoCandidate({ url: String(it.image_url) });
      const realFile = realCheck.usable ? await ensureMedia(String(it.image_url)).catch(() => null) : null;
      if (realFile) {
        // Keep the downloaded copy as a local /api/media file: the validator only counts a stored local photo,
        // so a clean real photo left as a remote URL was rejected as no_photo.
        if (!String(it.image_url).startsWith(LOCAL_PREFIX)) {
          const localUrl = LOCAL_PREFIX + path.basename(realFile);
          d.prepare("UPDATE items SET image_orig=COALESCE(NULLIF(image_orig,''), ?), image_url=?, image_src='publisher' WHERE id=?").run(String(it.image_url), localUrl, it.id);
          it.image_orig = it.image_orig || String(it.image_url);
          it.image_url = localUrl;
          it.image_src = 'publisher';
        } else if (!it.image_src) {
          d.prepare("UPDATE items SET image_src='publisher' WHERE id=?").run(it.id);
          it.image_src = 'publisher';
        }
        img = { url: String(it.image_url), via: 'publisher-real' };
        log(wsId, 'info', `Using clean real article photo for "${s.headline.slice(0, 50)}" (zero AI)`);
      }
    }
    if (!img && hasGeneratedAiRef(it) && it.image_orig) {
      const reused = await reuseKalavadPhoto({ url: String(it.image_orig), headline: s.headline || it.title, postId: existingPost?.id }).catch(() => null);
      if (reused) { applyKalavadRefPhoto(it, reused); img = { url: reused.local, via: 'ai-ref' }; }
    }
    if (!img) {
      // Skip Gemini for stories rejected by the News Decision Engine or in the "no basic news content" queue.
      let skip = !engineDecision.isNews
        ? `no basic news content (engine: ${engineDecision.hardFailReason || `score=${engineDecision.score}`})`
        : (isPrimaryKalavadItem(it) ? automatedPhotoSkipReason(it) : 'not a primary Kalavad story');
      if (!skip && existingPost && isNoContentPost(existingPost.status, existingPost.flags)) skip = 'no basic news content queue';
      if (!skip && textFailsBasicNews(
        { ...it, description: it.description },
        { headline: s.headline, summary: s.summary, caption: '', flags: '{}' },
      )) skip = 'no basic news content (text check)';
      const ref = skip ? null : await generateKalavadRefPhoto({
        headline: s.headline || it.title, summary: s.summary || it.description || '', body: it.body || it.description || '',
        postId: existingPost?.id, apply: false, publishedAt: it.published_at, kalavad: true, item: it,
      });
      if (ref) { applyKalavadRefPhoto(it, ref); img = { url: ref.local, via: 'ai-ref' }; log(wsId, 'info', `Reference photo (${ref.beat || 'ai-ref'}) for "${s.headline.slice(0, 50)}"`); }
      else if (!hasGeneratedAiRef(it) && !String(skip).startsWith('no basic news content')) {
        d.prepare("UPDATE items SET image_url='', image_src='' WHERE id=?").run(it.id);
        it.image_url = '';
        log(wsId, 'warn', `Reference photo unavailable for "${s.headline.slice(0, 50)}"${skip ? ` (${skip})` : ''}; branded frame will be used`);
      } else if (skip && String(skip).startsWith('no basic news content')) {
        log(wsId, 'info', `Skipped automated photo for "${s.headline.slice(0, 50)}" (${skip})`);
      }
    }
  } else {
    img = await ensureItemImage(it, s.imagePrompt || fallbackScene(it.focus, s.category, `${s.headline} ${it.title}`), !!s.imagePrompt);
    if (img && img.via !== 'publisher' && img.via !== 'local') log(wsId, 'info', `Generated image (${img.via}) for "${s.headline.slice(0, 50)}"`);
  }
  const hasImage = !!(await loadImageDataUri(it.image_url));
  const tpl = pickTemplate({ ...it, title: `${it.title} ${s.headline}` }, s, hasImage, ws.settings.template);
  // Kalavad stories: rich Instagram caption (hook, story, key points, mandi, CTA, location, 15-25 hashtags) from the FULL article text
  Object.assign(s, decodeNewsRecord(s));
  const rich = it.tag ? await richCaption(wsId, it, s, undefined).catch(() => null) : null;
  const flags = JSON.stringify({ person: !!s.person, yard: s.yard || '', imagePrompt: s.imagePrompt || '', kicker: s.kicker || '', hook: s.hook || '', kh: s.headline, ...(rich ? { cap: rich.flag } : {}) });
  // Keyword-watch mentions are always DRAFTS: never auto-approved / auto-published.
  const status = !it.tag && ws.settings.autoApproveScore > 0 && s.score >= ws.settings.autoApproveScore ? 'approved' : 'pending';
  const existing = d.prepare('SELECT id, rev, flags FROM posts WHERE item_id=?').get(itemId) as any;
  let postId: number;
  // A regeneration (e.g. the admin's "regenerate text") rewrites flags: keep the advertiser footer (flags.ad) of a placed post, otherwise the
  // re-rendered poster loses its promotion footer until the next ads sync (and stays without it if that sync does not run).
  let flagsOut = flags;
  if (existing?.flags) { try { const prev = JSON.parse(existing.flags || '{}'); if (prev.ad || prev.adOff || prev.slide2) flagsOut = JSON.stringify({ ...JSON.parse(flags), ...(prev.ad ? { ad: prev.ad } : {}), ...(prev.adOff ? { adOff: true } : {}), ...(prev.slide2 ? { slide2: prev.slide2 } : {}) }); } catch { /* keep new flags */ } }
  const caption = stripNewsBoilerplate(rich ? rich.caption : brandCaption(ws.settings, s.headline, tpl, it, s.score, tpl === 'mandi' && s.yard ? `${s.yard} બજાર ભાવ` : ''));
  const tagsJson = JSON.stringify(decodeNewsRecord({ hashtags: rich ? rich.parts.hashtags : s.hashtags }).hashtags);
  if (existing) {
    d.prepare(`UPDATE posts SET headline=?, summary=?, caption=?, keywords=?, hashtags=?, category=?, focus=?, score=?, lang=?, summarizer=?, model=?, template=?, flags=?, rev=rev+1, updated_at=? WHERE id=?`)
      .run(sanitizeHeadline(s.headline), sanitizePosterText(s.summary), caption, JSON.stringify(s.keywords), tagsJson, s.category, it.focus, s.score, lang, s.summarizer, s.model || null, tpl, flagsOut, now, existing.id);
    postId = existing.id;
  } else {
    const r = d.prepare(`INSERT INTO posts (ws_id, item_id, headline, summary, caption, keywords, hashtags, category, focus, score, lang, template, status, summarizer, model, created_at, updated_at, flags, reporter)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(wsId, itemId, sanitizeHeadline(s.headline), sanitizePosterText(s.summary), caption, JSON.stringify(s.keywords), tagsJson, s.category, it.focus, s.score, lang, tpl, status, s.summarizer, s.model || null, now, now, flags, ws.settings.reporterDefault || '');
    postId = Number(r.lastInsertRowid);
  }
  d.prepare('UPDATE items SET processed=1 WHERE id=?').run(itemId);
  // News validation analyzer: a story with no photo / no real body / promo-spam / no photo basis / a watermark never reaches the drafts queue (posts.status='rejected' + reasons).
  try {
    const fresh = d.prepare('SELECT * FROM items WHERE id=?').get(itemId) as any;
    const post = d.prepare('SELECT headline, summary, caption, flags FROM posts WHERE id=?').get(postId) as any;
    const val = validateStory({ ...fresh, description: it.description || fresh.description }, post);
    const st = applyValidation(postId, val);
    if (!val.ok && st === 'rejected') log(wsId, 'warn', `Validator: post #${postId} not a draft (${val.reasons.join(', ')}): "${String(s.headline).slice(0, 50)}"`);
  } catch (e: any) { log(wsId, 'warn', `Validator failed for post #${postId}: ${String(e?.message || e).slice(0, 100)}`); }
  await renderPost(postId);
  return { postId, summarizer: s.summarizer };
}

export async function runPipeline(wsId: number, trigger: 'schedule' | 'manual' | 'cron' | 'boot') {
  if (g.__gnsRunning.has(wsId)) return { skipped: true, reason: 'already running' };
  g.__gnsRunning.add(wsId);
  const d = db();
  const ws = getWorkspace(wsId);
  const run = d.prepare('INSERT INTO runs (ws_id, trigger, started_at, status) VALUES (?,?,?,?)').run(wsId, trigger, Date.now(), 'running');
  const runId = Number(run.lastInsertRowid);
  const runStartedAt = Date.now();
  log(wsId, 'info', `Pipeline started (${trigger}) for "${ws?.name}"`);
  try {
    // Permanent admin panel (Supabase): apply approvals / rejections / edits / jobs / villages / settings first.
    const pulled = await remotePull(wsId, { renderPost, createPostForItem }).catch((e) => { log(wsId, 'warn', `Admin sync pull failed: ${e.message}`); return 0; });
    // Ads: claim footer slots for the freshest unpublished Kalavad posts (idempotent) and re-render the ones that changed.
    await syncAds(wsId, renderPost).catch((e) => log(wsId, 'warn', `Ads sync failed: ${String(e.message).slice(0, 120)}`));
    await refreshRates().catch((e) => log(wsId, 'warn', `Mandi refresh failed: ${e.message}`));
    // General portal feeds (many Google News queries) only on the hourly pass; the 5-minute passes are Kalavad-only and light.
    const f = fullPass() ? await fetchSources(wsId) : { fetched: 0, added: 0 };
    await runWatch(wsId).catch((e) => log(wsId, 'warn', `Keyword watch failed: ${e.message}`));
    const kc = await classifyKeyword(wsId).catch((e) => { log(wsId, 'warn', `Kalavad relevance check failed: ${e.message}`); return { relabelled: 0, dropped: 0 }; });
    // Only new items; agriculture first, industry second, Rajkot boost, then newest.
    const limit = Math.max(1, Math.min(30, ws!.settings.maxPerRun || 10));
    // Quota keeps the mix: ~50% agriculture, ~30% industry, rest Rajkot/general; unused slots roll over by priority.
    const pick = (focusSql: string, n: number, exclude: number[]) => n <= 0 ? [] : d.prepare(`SELECT id, title FROM items WHERE ws_id=? AND processed=0 AND published_at > ? ${focusSql}
      ${exclude.length ? `AND id NOT IN (${exclude.join(',')})` : ''}
      ORDER BY (priority + CASE WHEN published_at > ? THEN 2 ELSE 0 END) DESC, published_at DESC LIMIT ?`)
      .all(wsId, Date.now() - 48 * 3600e3, Date.now() - 6 * 3600e3, n) as any[];
    const picks: any[] = [];
    const ids = () => picks.map((p) => p.id);
    // Keyword-watch mentions (e.g. Kalavad) are drafted first, newest first. Strict 24h window.
    const kalavadCutoff = Date.now() - MAX_NEWS_AGE_MS;
    const staleKalavad = d.prepare("SELECT COUNT(*) c FROM items WHERE ws_id=? AND processed=0 AND tag<>'' AND (published_at IS NULL OR published_at < ? OR published_at > ?)").get(wsId, kalavadCutoff, Date.now() + 5 * 60e3) as any;
    if (staleKalavad?.c) {
      d.prepare("UPDATE items SET processed=3 WHERE ws_id=? AND processed=0 AND tag<>'' AND (published_at IS NULL OR published_at < ? OR published_at > ?)").run(wsId, kalavadCutoff, Date.now() + 5 * 60e3);
      log(wsId, 'info', `Skipped ${staleKalavad.c} Kalavad candidate(s) outside the ${MAX_NEWS_AGE_HOURS}h window`);
    }
    picks.push(...d.prepare("SELECT id, title FROM items WHERE ws_id=? AND processed=0 AND tag<>'' AND kprimary=1 AND published_at >= ? AND published_at <= ? ORDER BY published_at DESC LIMIT ?").all(wsId, kalavadCutoff, Date.now() + 5 * 60e3, Number(process.env.WATCH_MAX_PER_RUN || 6)) as any[]);
    picks.push(...pick("AND tag='' AND focus='agri'", Math.ceil(limit * 0.5), ids()));
    picks.push(...pick("AND tag='' AND focus='industry'", Math.round(limit * 0.3), ids()));
    picks.push(...pick("AND tag='' AND focus NOT IN ('agri','industry')", limit - picks.length, ids()));
    picks.push(...pick("AND tag=''", limit - picks.length, ids()));
    // Near-duplicate guard: the same story often arrives from several outlets.
    // A rejected post that was never published and came from an unverified source (personal social account,
    // invitation, promo) must not block a verified article about the same event.
    const seen: Set<string>[] = (d.prepare('SELECT i.title, p.headline, p.status, i.link, i.publisher FROM posts p JOIN items i ON i.id=p.item_id WHERE p.ws_id=? AND p.created_at > ?')
      .all(wsId, Date.now() - 48 * 3600e3) as any[])
      .filter((r) => dedupeRowCounts(r))
      .flatMap((r) => [stems(r.title), stems(r.headline)]);
    const unique: any[] = [];
    for (const p of picks) {
      const st = stems(p.title);
      if (seen.some((x) => similar(st, x))) { d.prepare('UPDATE items SET processed=3 WHERE id=?').run(p.id); continue; }
      seen.push(st); unique.push(p);
    }
    picks.length = 0; picks.push(...unique);
    let made = 0;
    for (const p of picks) {
      try {
        await createPostForItem(wsId, p.id);
        made++;
      } catch (e: any) {
        d.prepare('UPDATE items SET processed=2 WHERE id=?').run(p.id);
        log(wsId, 'error', `Failed to build post for "${p.title.slice(0, 60)}": ${e.message}`);
      }
    }
    // Older extractive backfill is off by default (AI_BACKFILL_PER_RUN=0) so Gemini is not spent re-summarising non-Kalavad posts.
    let upgraded = 0;
    const backfillCap = Number(process.env.AI_BACKFILL_PER_RUN || 0);
    if (backfillCap > 0 && aiStatus({ provider: ws!.settings.aiProvider }).active !== 'extractive') {
      const old = d.prepare("SELECT p.id, p.item_id, p.lang FROM posts p JOIN items i ON i.id=p.item_id WHERE p.ws_id=? AND p.summarizer='extractive' AND p.status != 'rejected' AND i.tag='kalavad' AND i.kprimary=1 ORDER BY p.created_at DESC LIMIT ?")
        .all(wsId, backfillCap) as any[];
      for (const o of old) {
        try {
          const r = await createPostForItem(wsId, o.item_id, o.lang === 'en' ? 'en' : 'gu');
          if (r.summarizer === 'extractive') break; // provider went down / rate-limited; try next run
          upgraded++;
        } catch (e: any) { log(wsId, 'warn', `AI upgrade of post #${o.id} failed: ${e.message}`); break; }
      }
      if (upgraded) log(wsId, 'info', `Upgraded ${upgraded} older fallback post(s) with AI summaries`);
    }
    // Backfill: retry publisher-link + image lookup for a few earlier posts that still point at Google News
    const stale = d.prepare("SELECT p.id, p.item_id FROM posts p JOIN items i ON i.id=p.item_id WHERE p.ws_id=? AND i.link LIKE '%news.google.com%' AND (i.image_url IS NULL OR i.image_url='') ORDER BY p.id DESC LIMIT 4").all(wsId) as any[];
    for (const st of stale) {
      const it = d.prepare('SELECT * FROM items WHERE id=?').get(st.item_id) as any;
      const real = await resolveGoogleNews(it.link);
      if (!real) continue;
      const e = await enrichFromPage(real);
      d.prepare('UPDATE items SET link=?, image_url=COALESCE(NULLIF(image_url,\'\'), ?), description=COALESCE(NULLIF(description,\'\'), ?) WHERE id=?').run(real, e.image || '', e.description || '', it.id);
      if (e.image) { d.prepare('UPDATE posts SET rev=rev+1 WHERE id=?').run(st.id); await renderPost(st.id); }
    }
    // Rich captions for existing Kalavad drafts that have enough source text (a few per run, free-tier throttled)
    const richDone = await backfillRichCaptions(wsId).catch((e) => { log(wsId, 'warn', `Caption backfill failed: ${e.message}`); return 0; });
    // Kalavad bulletin reels: sync finished ones, trigger a new one when 4-5 fresh drafts are waiting.
    const synced = await syncReels(wsId).catch(() => 0);
    const reel = await maybeTriggerReel(wsId).catch((e) => ({ triggered: false, reason: String(e.message) }));
    log(wsId, 'info', `Reel batching: ${reel.reason}`);
    let pushFailed = '';
    await remotePush(wsId, { slidesForPost, postWithItem }).catch((e) => { pushFailed = String(e.message).slice(0, 200); log(wsId, 'warn', `Admin sync push failed: ${e.message}`); });
    await remoteRunLog({ started: runStartedAt, trigger, fetched: f.fetched, posts: made, status: pushFailed ? 'partial' : 'ok', note: pushFailed });
    // Tell the workflow whether anything visible changed (it skips the export + deploy otherwise, except on the hourly pass).
    if (pulled || made || upgraded || richDone || kc.relabelled || kc.dropped || synced || reel.triggered) fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now()));
    d.prepare('UPDATE runs SET finished_at=?, fetched=?, new_items=?, posts=?, status=? WHERE id=?').run(Date.now(), f.fetched, f.added, made, 'ok', runId);
    log(wsId, 'success', `Pipeline finished: ${f.added} new stories, ${made} posts summarised + framed`);
    return { fetched: f.fetched, added: f.added, posts: made };
  } catch (e: any) {
    d.prepare('UPDATE runs SET finished_at=?, status=?, error=? WHERE id=?').run(Date.now(), 'error', e.message, runId);
    await remoteRunLog({ started: runStartedAt, trigger, fetched: 0, posts: 0, status: 'error', note: String(e.message).slice(0, 200) });
    log(wsId, 'error', `Pipeline error: ${e.message}`);
    return { error: e.message };
  } finally {
    g.__gnsRunning.delete(wsId);
    // Images everywhere: cache publisher photos / generate missing ones in the background (throttled).
    runImageJobs(wsId, backfillImages).catch((e) => log(wsId, 'warn', `Image backfill failed: ${e.message}`));
  }
}

export const isRunning = (wsId: number) => g.__gnsRunning.has(wsId);

/** One-time migration: strip source names from posts made before the "no source in Instagram output" rule and re-render frames. */
export async function scrubExistingPosts() {
  if (kvGet('scrub_sources_v1')) return;
  const d = db();
  const rows = d.prepare('SELECT p.*, i.publisher FROM posts p JOIN items i ON i.id=p.item_id').all() as any[];
  for (const p of rows) {
    const tags = JSON.parse(p.hashtags || '[]');
    const capBody = String(p.caption || '').replace(/\n\n#[\s\S]*$/, '');
    const sm = scrubSource({ headline: p.headline, summary: p.summary, caption: capBody, keywords: JSON.parse(p.keywords || '[]'), hashtags: tags, category: p.category, score: p.score, summarizer: p.summarizer }, p.publisher);
    if (p.summarizer === 'extractive' && !sm.summary) sm.summary = sm.headline;
    d.prepare('UPDATE posts SET headline=?, summary=?, caption=?, keywords=?, hashtags=?, rev=rev+1 WHERE id=?')
      .run(sm.headline, sm.summary, `${sm.caption}\n\n${sm.hashtags.join(' ')}`, JSON.stringify(sm.keywords), JSON.stringify(sm.hashtags), p.id);
    try { await renderPost(p.id); } catch (e: any) { console.error('re-render failed', p.id, e.message); }
  }
  kvSet('scrub_sources_v1', String(Date.now()));
  if (rows.length) log(null, 'info', `Removed source names from ${rows.length} existing posts and re-rendered their frames`);
}

/** False when a previous post is rejected, unpublished and from an unverified source: it must not block a verified article. */
export function dedupeRowCounts(r: { status?: string; publisher?: string; link?: string }) {
  if (r.status !== 'rejected') return true;
  return verifyNewsSource(r.publisher || '', r.link || '').ok;
}

/** Crude stemmer for EN + Gujarati titles: first 4 chars of each meaningful token. */
export function stems(t: string): Set<string> {
  return new Set(String(t || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/)
    .filter((w) => w.length >= 3 && !/^(યાર્ડ|આવક|માર્કેટ|જિલ્લા|ભાવ)/.test(w) && !/^(the|and|for|with|from|after|over|news|gujarat|ગુજરાત|માટે|અને)$/.test(w)).map((w) => [...w].slice(0, 4).join('')));
}
export function similar(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return false;
  let n = 0; for (const x of a) if (b.has(x)) n++;
  return n >= 3 && n / Math.min(a.size, b.size) >= 0.5;
}
