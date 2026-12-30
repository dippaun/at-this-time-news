import { decodeNewsRecord, decodeHtmlEntities } from './html-entities.mjs';
import { clearedReels } from './cleared-reels';
/**
 * Supabase admin sync (permanent Kalavad admin panel).
 * pull: human edits (approve / reject / edited headline+caption), queued jobs, villages/keywords, settings, source toggles -> applied to SQLite.
 * push: stories, drafts (+ frame/slide URLs), reels, mandi rates, sources -> Supabase.
 * Talks ONLY to the pipeline-sync Edge Function with the shared secret from env KALAVAD_SYNC_SECRET (a GitHub repo secret).
 * The secret is never logged. Disabled when the env is missing (local/server mode keeps working without Supabase).
 */
import fs from 'fs';
import path from 'path';
import { DATA_DIR, db, log, saveSettings, getWorkspace } from './db';
import { DESIGN_V } from './site';
import { applyMediaOverride, applyPosterLayout, repairMediaOverrides } from './media-override';
import { sha, normTitle } from './fetcher';
import { isFreshNews, skipReason } from './news-age';
import { classify } from './classify';
import { ensureMedia, LOCAL_PREFIX } from './media';
import { isAiRefUrl, isOwnPostMedia } from './kalavad-photo';

const URL_ = process.env.SUPABASE_SYNC_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/pipeline-sync';
const SITE = (process.env.PUBLIC_SITE_URL || 'https://dippaun.github.io/at-this-time-news').replace(/\/$/, '');
export const remoteEnabled = () => (process.env.KALAVAD_SYNC_SECRET || '').length >= 32;
export const REMOTE_CFG = () => path.join(DATA_DIR, 'remote-config.json');
const ts = (ms: number | null | undefined) => (ms ? new Date(Number(ms)).toISOString() : null);
const pub = (u?: string | null) => (!u ? null : u.startsWith('/api/media/') ? `${SITE}/media/${u.slice('/api/media/'.length)}` : u);
const frame = (id: number, rev: number, upd: number, sfx = '') => `${SITE}/frames/kalavad/${id}-${rev || 1}-${Number(upd || 0).toString(36)}-${DESIGN_V}${sfx}.jpg`;

async function call(body: any): Promise<any> {
  const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-secret': process.env.KALAVAD_SYNC_SECRET || '' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`sync ${body.action} HTTP ${r.status}: ${t.slice(0, 160)}`);
  return JSON.parse(t);
}

/** Pull admin changes and apply them. Returns how many visible things changed. */
export async function remotePull(wsId: number, deps: { renderPost: (id: number) => Promise<any>; createPostForItem: (ws: number, item: number) => Promise<any> }): Promise<number> {
  if (!remoteEnabled()) return 0;
  const d = db();
  const r = await call({ action: 'pull' });
  let changed = 0;
  const ackPosts: any[] = [], ackSources: any[] = [], ackJobs: any[] = [];
  for (const p of r.posts || []) {
    const row = d.prepare('SELECT * FROM posts WHERE id=?').get(p.id) as any;
    ackPosts.push({ id: p.id, version: p.admin_version });
    if (!row) {
      // Instant Social / Location drafts and custom Create Post rows (ids >= 5e9) live only in Supabase until an editor approves them.
      if (Number(p.id) >= 5e9 && p.story_kalavad && (p.status === 'approved' || p.status === 'published')) {
        try {
          const imported = await importInstantDraft(wsId, p);
          if (imported) {
            if (p.poster_layout) await applyPosterLayout(p.id, p.poster_layout).catch(() => false);
            await deps.renderPost(p.id).catch(() => {});
            log(wsId, 'success', `Admin panel: imported approved video/news draft #${p.id} onto the Kalavad portal`); changed++;
          }
        } catch (e: any) { ackPosts.pop(); log(wsId, 'warn', `Could not import approved draft #${p.id}: ${String(e.message).slice(0, 120)}`); continue; }
      }
      continue;
    }
    if (Number(p.id) >= 5e9 && (p.summarizer === 'custom' || p.story_via === 'admin-custom') && (p.status === 'approved' || p.status === 'published')) {
      try { await importInstantDraft(wsId, p); if (p.poster_layout) await applyPosterLayout(p.id, p.poster_layout).catch(() => false); await deps.renderPost(p.id).catch(() => {}); } catch (e: any) { log(wsId, 'warn', `Could not refresh custom post #${p.id}: ${String(e.message).slice(0, 120)}`); }
    }
    const status = p.status === 'draft' ? 'pending' : p.status;
    if (p.video_url) {
      try {
        const item = d.prepare('SELECT id, media FROM items WHERE id=?').get(row.item_id) as any;
        if (item) {
          let media: any = {}; try { media = JSON.parse(item.media || '{}'); } catch { media = {}; }
          const videos = Array.isArray(media.videos) ? media.videos : [];
          if (!videos.includes(p.video_url)) { media.videos = [p.video_url, ...videos].slice(0, 3); d.prepare('UPDATE items SET media=? WHERE id=?').run(JSON.stringify(media), item.id); }
        }
      } catch { /* keep going */ }
    }
    const visual = (p.headline || '') !== (row.headline || '') || (p.summary || '') !== (row.summary || '') || JSON.stringify(p.slide2 ?? null) !== JSON.stringify((() => { try { return JSON.parse(row.flags || '{}').slide2 ?? null; } catch { return null; } })());
    const tags = Array.isArray(p.hashtags) ? p.hashtags : JSON.parse(row.hashtags || '[]');
    if (p.caption != null && p.caption !== row.caption) { // a human changed the caption: keep the structured copy but mark it so the backfill never overwrites it
      try { const fl = JSON.parse(row.flags || '{}'); fl.cap = { ...(fl.cap || {}), edited: true }; d.prepare('UPDATE posts SET flags=? WHERE id=?').run(JSON.stringify(fl), p.id); } catch { /* ignore */ }
    }
    d.prepare('UPDATE posts SET status=?, headline=?, summary=?, caption=?, hashtags=?, rev=rev+?, updated_at=? WHERE id=?')
      .run(status, p.headline || row.headline, p.summary ?? row.summary, p.caption ?? row.caption, JSON.stringify(tags), visual ? 1 : 0, Date.now(), p.id);
    if (p.slide2 !== undefined) {
      try {
        const fl = JSON.parse((d.prepare('SELECT flags FROM posts WHERE id=?').get(p.id) as any)?.flags || '{}');
        if (p.slide2) fl.slide2 = p.slide2; else delete fl.slide2;
        d.prepare('UPDATE posts SET flags=? WHERE id=?').run(JSON.stringify(fl), p.id);
      } catch { /* keep going */ }
    }
    // "Approve anyway" in the admin's no-news-content tab: the human override sticks, the validator never re-judges this post
    // (any human move of a validator-rejected post out of 'rejected' - Approve anyway, To draft, Approve - counts as the override)
    if ((p.validation && p.validation.override) || status !== 'rejected') {
      try { const fl = JSON.parse((d.prepare('SELECT flags FROM posts WHERE id=?').get(p.id) as any)?.flags || '{}'); if (!(p.validation && p.validation.override) && !(fl.validation && fl.validation.ok === false)) throw new Error('nothing to override'); fl.validation = { ...(fl.validation || {}), ...(p.validation || {}), override: true }; d.prepare('UPDATE posts SET flags=? WHERE id=?').run(JSON.stringify(fl), p.id); } catch { /* ignore */ }
    }
    let media = false, layout = false;
    try { media = await applyMediaOverride(p.id, p.media_override); } catch (e: any) { ackPosts.pop(); log(wsId, 'warn', `Admin media for post #${p.id} not applied (retrying next run): ${String(e.message).slice(0, 120)}`); }
    try { layout = await applyPosterLayout(p.id, p.poster_layout); } catch (e: any) { if (ackPosts.length && ackPosts[ackPosts.length - 1]?.id === p.id) ackPosts.pop(); log(wsId, 'warn', `Admin layout for post #${p.id} not applied (retrying next run): ${String(e.message).slice(0, 120)}`); }
    if (visual || media || layout) await deps.renderPost(p.id).catch((e) => log(wsId, 'warn', `Re-render of post #${p.id} failed: ${e.message}`));
    log(wsId, status === 'approved' ? 'success' : 'info', `Admin panel: post #${p.id} ${status}${media ? (p.media_override ? ' (media replaced, frames re-rendered)' : ' (media reverted, frames re-rendered)') : visual ? ' (edited, frame re-rendered)' : ''}${layout ? ' (photo layout updated)' : ''}`);
    changed++;
  }
  await repairMediaOverrides().catch(() => 0);
  for (const s of r.sources || []) {
    d.prepare('UPDATE sources SET enabled=? WHERE id=?').run(s.enabled ? 1 : 0, s.id);
    ackSources.push({ id: s.id, version: s.admin_version });
  }
  for (const j of r.jobs || []) {
    if (j.kind === 'lead_draft') { // admin "Google Location Traffic" tab -> Create draft: the lead enters the NORMAL pipeline as a keyword-watch item (always a draft, validator + image chain + photo gate apply)
      const l = j.lead || {};
      try {
        if (!l.title || !(l.source_url || l.maps_url)) throw new Error('lead has no title or source');
        const newsLead = ['news', 'video', 'alert', 'official'].includes(String(l.type || ''));
        if (newsLead && !isFreshNews(l.published_at)) throw new Error(`lead skipped: ${skipReason(l.published_at)}`);
        const link = String(l.source_url || l.maps_url);
        let item = d.prepare('SELECT id FROM items WHERE ws_id=? AND link_hash=?').get(wsId, sha(link)) as any;
        if (!item) {
          const c = classify(l.title, l.summary || '', 'general');
          const info = d.prepare(`INSERT OR IGNORE INTO items (ws_id, source_id, link_hash, title_hash, title, link, description, publisher, image_url, lang, published_at, fetched_at, category, focus, priority, tag, via, kscore, kprimary)
            VALUES (?,NULL,?,?,?,?,?,?,'',?,?,?,?,?,?,'kalavad','local-radar',60,1)`)
            .run(wsId, sha(link), sha(normTitle(l.title) + ':lead' + l.id), l.title, link, l.summary || '', '', /[\u0A80-\u0AFF]/.test(l.title) ? 'gu' : 'en', l.published_at ? Date.parse(l.published_at) : Date.now(), Date.now(), c.category, c.focus, 40 + c.priority);
          item = { id: Number(info.lastInsertRowid) };
        }
        if (!item?.id) throw new Error('could not queue the lead as a story');
        await deps.createPostForItem(wsId, item.id);
        const post = d.prepare('SELECT id, status FROM posts WHERE item_id=?').get(item.id) as any;
        ackJobs.push({ id: j.id, ok: true, result: post ? `draft post #${post.id} (${post.status})` : 'story queued' });
        log(wsId, 'info', `Admin panel job: lead #${l.id} -> ${post ? 'post #' + post.id : 'story'} (draft pipeline)`);
        changed++;
      } catch (e: any) { ackJobs.push({ id: j.id, ok: false, result: String(e.message).slice(0, 200) }); }
      continue;
    }
    if (j.kind === 'social_draft') { // admin "Social Media" tab -> Make News Draft: the public post (image / video thumbnail + caption) enters the NORMAL pipeline
      // as a Kalavad item: always a DRAFT, the validator rewrites it as news, the photo/watermark gate applies, and the source account is never named in the post.
      const sm = j.social || {};
      try {
        const cap = String(sm.caption || '').replace(/[#@][\w\u0A80-\u0AFF_.]+/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/[ \t]+/g, ' ').trim();
        const title = (cap.split(/\n/).map((x: string) => x.trim()).find((x: string) => x.length >= 12) || cap).slice(0, 180);
        if (!title || !sm.permalink) throw new Error('social item has no text');
        if (!isFreshNews(sm.posted_at)) throw new Error(`social item skipped: ${skipReason(sm.posted_at)}`);
        const link = String(sm.permalink);
        const videoUrl = String(sm.video_url || '');
        let item = d.prepare('SELECT id FROM items WHERE ws_id=? AND link_hash=?').get(wsId, sha(link)) as any;
        if (!item) {
          const c = classify(title, cap, 'general');
          const info = d.prepare(`INSERT OR IGNORE INTO items (ws_id, source_id, link_hash, title_hash, title, link, description, publisher, image_url, lang, published_at, fetched_at, category, focus, priority, tag, via, kscore, kprimary)
            VALUES (?,NULL,?,?,?,?,?,'',?,?,?,?,?,?,?,'kalavad','social',60,1)`)
            .run(wsId, sha(link), sha(normTitle(title) + ':social' + sm.id), title, link, cap.slice(0, 4000), '', /[\u0A80-\u0AFF]/.test(cap) ? 'gu' : 'en', sm.posted_at ? Date.parse(sm.posted_at) : Date.now(), Date.now(), c.category, c.focus, 40 + c.priority);
          item = { id: Number(info.lastInsertRowid) };
        }
        if (item?.id && /^https:\/\//.test(videoUrl)) {
          d.prepare('UPDATE items SET media=? WHERE id=?').run(JSON.stringify({ images: [], videos: [videoUrl] }), item.id);
        }
        if (!item?.id) throw new Error('could not queue the social post as a story');
        await deps.createPostForItem(wsId, item.id);
        const post = d.prepare('SELECT id, status FROM posts WHERE item_id=?').get(item.id) as any;
        ackJobs.push({ id: j.id, ok: true, result: post ? `draft post #${post.id} (${post.status})` : 'story queued (no post: the validator found no news in it)' });
        log(wsId, 'info', `Admin panel job: social item #${sm.id} -> ${post ? 'post #' + post.id : 'story'} (draft pipeline)`);
        changed++;
      } catch (e: any) { ackJobs.push({ id: j.id, ok: false, result: String(e.message).slice(0, 200) }); }
      continue;
    }
    const p = d.prepare('SELECT * FROM posts WHERE id=?').get(j.post_id) as any;
    if (!p) { ackJobs.push({ id: j.id, ok: false, result: 'post not found in pipeline' }); continue; }
    try {
      if (j.kind === 'regenerate_text') await deps.createPostForItem(wsId, p.item_id);
      else { d.prepare('UPDATE posts SET rev=rev+1, updated_at=? WHERE id=?').run(Date.now(), p.id); await deps.renderPost(p.id); }
      ackJobs.push({ id: j.id, ok: true, result: j.kind === 'regenerate_text' ? 'text + frame regenerated' : 'frame re-rendered' });
      log(wsId, 'info', `Admin panel job: ${j.kind} for post #${p.id}`);
      changed++;
    } catch (e: any) { ackJobs.push({ id: j.id, ok: false, result: String(e.message).slice(0, 200) }); }
  }
  // Villages / extra watch keywords + settings for the rest of this run (and the next export)
  const kw = r.keywords || [];
  const cfg = { at: Date.now(), villages: kw.filter((k: any) => k.kind === 'village' && k.parent === 'kalavad').map((k: any) => ({ en: k.en, gu: k.gu || k.en, origin: k.origin })),
    watch: kw.filter((k: any) => k.kind === 'watch').map((k: any) => ({ en: k.en, gu: k.gu || '' })),
    mandiEndcard: (r.settings || []).find((s: any) => s.key === 'reels')?.value?.mandi_endcard !== false }; // daily reel: append the mandi rates end card (admin switch)
  const prev = fs.existsSync(REMOTE_CFG()) ? fs.readFileSync(REMOTE_CFG(), 'utf8') : '';
  const next = JSON.stringify({ ...cfg, at: 0 });
  if (prev !== next) { fs.writeFileSync(REMOTE_CFG(), next); if (prev) changed++; }
  const set = Object.fromEntries((r.settings || []).map((s: any) => [s.key, s.value]));
  const ws = getWorkspace(wsId);
  if (ws) {
    const want: any = {};
    for (const k of ['brandName', 'handle', 'whatsapp'] as const) if (set.brand?.[k] && set.brand[k] !== (ws.settings as any)[k]) want[k] = String(set.brand[k]).slice(0, 80);
    for (const k of ['maxPerRun', 'autoApproveScore'] as const) if (set.pipeline?.[k] != null && Number(set.pipeline[k]) !== (ws.settings as any)[k]) want[k] = Math.max(0, Math.min(k === 'maxPerRun' ? 30 : 100, Number(set.pipeline[k]) || 0));
    if (Object.keys(want).length) { saveSettings(wsId, want); log(wsId, 'info', `Admin panel settings applied: ${Object.keys(want).join(', ')}`); }
  }
  if (ackPosts.length || ackSources.length || ackJobs.length) await call({ action: 'ack', posts: ackPosts, sources: ackSources, jobs: ackJobs });
  if (changed) fs.writeFileSync(path.join(DATA_DIR, 'changed.flag'), String(Date.now()));
  return changed;
}

/** Copy an approved instant draft (Social Media / Location Traffic, ids >= 5e9) into SQLite so the static Kalavad portal can show it. */
async function importInstantDraft(wsId: number, p: any): Promise<boolean> {
  const d = db();
  const title = String(p.headline || p.story_title || '').trim();
  if (!title) throw new Error('draft has no headline');
  const slotUrls = Array.isArray(p.poster_layout?.slots) ? p.poster_layout.slots.map((s: any) => String(s?.url || '')).filter(Boolean) : [];
  const poster = String(slotUrls[0] || p.media_override?.url || p.video_poster || p.story_image || '');
  let image = poster;
  if (poster && /^https:\/\//.test(poster) && (isAiRefUrl(poster) || isOwnPostMedia(poster) || p.media_override?.source === 'ai-ref')) {
    const file = await ensureMedia(poster);
    if (file) image = LOCAL_PREFIX + path.basename(file);
  } else if (p.video_kind === 'youtube' && p.video_url) {
    image = poster && isOwnPostMedia(poster) ? poster : '';
  } else if (poster && !isOwnPostMedia(poster) && !isAiRefUrl(poster)) {
    image = '';
  }
  if (!image && !(p.video_url)) throw new Error('draft has no generated poster image');
  const localSlots: string[] = [];
  for (const u of (slotUrls.length ? slotUrls : [poster])) {
    if (u && /^https:\/\//.test(u) && isOwnPostMedia(u)) {
      const file = await ensureMedia(u);
      if (file) localSlots.push(LOCAL_PREFIX + path.basename(file));
    }
  }
  if (!localSlots.length && image) localSlots.push(image);
  const itemId = Number(p.story_id) || Number(p.id);
  const custom = p.summarizer === 'custom' || p.story_via === 'admin-custom' || p.template === 'custom';
  const link = 'kalavad-draft:' + p.id; // public portal must never expose the original social permalink
  const published = p.story_published_at ? Date.parse(p.story_published_at) : Date.now();
  const videos = p.video_url ? [String(p.video_url)] : [];
  const media = JSON.stringify({ images: localSlots.length ? localSlots : (image ? [image] : []), videos });
  const bodyText = String(p.story_body || p.summary || '').slice(0, 6000);
  d.prepare(`INSERT OR REPLACE INTO items (id, ws_id, source_id, link_hash, title_hash, title, link, description, publisher, image_url, lang, published_at, fetched_at, category, focus, priority, processed, tag, via, kscore, kprimary, kplace, place, body, media, image_src)
    VALUES (?,?,NULL,?,?,?,?,?,'',?,'gu',?,?,?,?,?,1,'kalavad',?,80,1,?,?,?,?,?)`)
    .run(itemId, wsId, sha(link), sha(normTitle(title) + ':draft' + p.id), title, link, String(p.summary || p.story_excerpt || '').slice(0, 4000), image, published, Date.now(), p.category || 'general', p.focus || 'local', 80, custom ? 'admin-custom' : 'social-draft', String(p.location || p.story_place || 'કાલાવડ'), String(p.location || p.story_place || 'કાલાવડ'), bodyText, media, image.startsWith('/api/media/') ? (p.media_override?.source === 'ai-ref' || isAiRefUrl(poster) ? 'ai-ref' : 'admin') : 'remote');
  const status = p.status === 'published' ? 'published' : 'approved';
  const flagsObj: any = custom ? { cap: { body: bodyText.split(/\n+/).filter(Boolean), edited: true } } : {};
  if (p.poster_layout) flagsObj.poster_layout = p.poster_layout;
  const flags = JSON.stringify(flagsObj);
  d.prepare(`INSERT OR REPLACE INTO posts (id, ws_id, item_id, headline, summary, caption, keywords, hashtags, category, focus, score, lang, template, status, summarizer, rev, created_at, updated_at, flags)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`)
    .run(p.id, wsId, itemId, title, String(p.summary || ''), String(p.caption || ''), JSON.stringify([p.location || 'કાલાવડ']), JSON.stringify(Array.isArray(p.hashtags) ? p.hashtags : []), p.category || 'general', p.focus || 'local', 80, 'gu', custom ? 'custom' : 'news', status, custom ? 'custom' : 'social-draft', Date.now(), Date.now(), flags);
  return true;
}

const validationOf = (flags: string) => { try { return JSON.parse(flags || '{}').validation || null; } catch { return null; } };
const mediaApplied = (flags: string) => { try { return JSON.parse(flags || '{}').media?.at || null; } catch { return null; } };
/** Push the pipeline's current state. */
export async function remotePush(wsId: number, deps: { slidesForPost: (p: any) => number; postWithItem: (id: number) => any }) {
  if (!remoteEnabled()) return null;
  const d = db();
  // Kalavad Admin only: never push general Gujarat / non-Kalavad portal posts (they were landing in public.posts with Kalavad frame paths).
  const posts = d.prepare("SELECT p.*, i.tag, i.place, i.kplace FROM posts p JOIN items i ON i.id=p.item_id WHERE p.ws_id=? AND i.tag='kalavad' AND i.kprimary=1 ORDER BY p.id DESC LIMIT 600").all(wsId) as any[];
  const itemIds = new Set(posts.map((p) => p.item_id));
  const items = d.prepare("SELECT * FROM items WHERE ws_id=? AND tag='kalavad' AND kprimary=1 ORDER BY id DESC LIMIT 900").all(wsId) as any[];
  for (const p of posts) if (!items.some((i) => i.id === p.item_id)) itemIds.delete(p.item_id);
  const stories = items.map((i) => ({
    id: i.id, title: i.title, excerpt: decodeHtmlEntities(i.description || i.body || '').slice(0, 700), body: decodeHtmlEntities((i.body && i.body.length > String(i.description || '').length ? i.body : i.description) || '').slice(0, 6000), link: i.link, publisher: i.publisher,
    image_url: i.tag === 'kalavad' ? (isAiRefUrl(i.image_orig) || isOwnPostMedia(i.image_orig) ? i.image_orig : (i.image_src === 'ai-ref' || i.image_src === 'card' || String(i.image_src || '').startsWith('admin') ? pub(i.image_url) : null)) : pub(i.image_url),
    published_at: ts(i.published_at), tag: i.tag || '', place: i.place || i.kplace || '', kalavad: i.tag === 'kalavad' && i.kprimary === 1 && i.processed !== 3, kscore: i.kscore || 0,
    focus: i.focus, category: i.category, via: i.via || '', public_url: i.tag === 'kalavad' && i.kprimary === 1 ? `${SITE}/kalavad/story/${i.id}/` : `${SITE}/story/${i.id}/`,
  }));
  const pposts = posts.filter((p) => items.some((i) => i.id === p.item_id)).map((p) => {
    let slides = 1; try { slides = deps.slidesForPost(deps.postWithItem(p.id)); } catch { /* default */ }
    return {
      id: p.id, story_id: p.item_id, headline: p.headline, summary: p.summary, caption: p.caption, hashtags: safe(p.hashtags), keywords: safe(p.keywords),
      category: p.category, focus: p.focus, lang: p.lang, template: p.template, score: p.score, status: p.status === 'pending' ? 'draft' : p.status,
      caption_parts: capParts(p.flags), media_applied: mediaApplied(p.flags), validation: validationOf(p.flags), keyword: p.tag || '', location: p.place || p.kplace || '', frame_url: frame(p.id, p.rev, p.updated_at), reel_frame_url: frame(p.id, p.rev, p.updated_at, '-reel'),
      slides: slides > 1 ? [frame(p.id, p.rev, p.updated_at, '-s4')] : [], rev: p.rev, summarizer: p.summarizer, // 2-slide post: frame_url = photo poster, s4 = detail card
      created_at: ts(p.created_at), pipeline_updated_at: ts(p.updated_at),
    };
  });
  const reels = (d.prepare('SELECT * FROM reels').all() as any[]).filter((r) => !clearedReels.has(String(r.tag))).map((r) => ({ tag: r.tag, url: r.url, poster: r.poster, title: r.title, story_ids: safe(r.story_ids), created_at: ts(r.created_at) }));
  const since = new Date(Date.now() - 30 * 86400e3).toISOString().slice(0, 10);
  const mandi = (d.prepare("SELECT yard, date, commodity, min_price, max_price, modal_price, unit, arrival, source FROM mandi_rates WHERE ws_id=? AND sample=0 AND source<>'' AND date>=? ORDER BY date DESC LIMIT 1500").all(wsId, since) as any[])
    .filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(String(m.date)));
  const sources = (d.prepare('SELECT * FROM sources WHERE ws_id=?').all(wsId) as any[]).map((s) => ({ id: s.id, name: s.name, url: s.url, lang: s.lang, focus: s.focus, enabled: !!s.enabled, last_status: s.last_status, last_count: s.last_count, last_fetched_at: ts(s.last_fetched_at) }));
  const res = await call({ action: 'push', full: true, run: process.env.GITHUB_RUN_ID || null, stories: decodeNewsRecord(stories), posts: decodeNewsRecord(pposts), reels: decodeNewsRecord(reels), mandi, sources });
  log(wsId, 'info', `Admin sync: pushed ${res.posts} drafts, ${res.stories} stories, ${res.mandi} mandi rows, ${res.reels} reels`);
  return res;
}
function capParts(flags: any) { try { const c = JSON.parse(flags || '{}').cap; return c ? { hook: c.hook, body: c.body, points: c.points, cta: c.cta, hashtags: c.hashtags, mode: c.mode, model: c.model || null, edited: !!c.edited } : null; } catch { return null; } }
function safe(s: any) { try { const v = typeof s === 'string' ? JSON.parse(s) : s; return Array.isArray(v) ? v : []; } catch { return []; } }

/** Record this discovery run (time, new stories, status) so the admin can show scraper activity and tell "no news" from "scraper down". Never throws. */
export async function remoteRunLog(info: { started: number; trigger: string; fetched: number; posts: number; status: 'ok' | 'error' | 'partial'; note?: string }) {
  if (!remoteEnabled()) return;
  try { await call({ action: 'run_log', started_at: new Date(info.started).toISOString(), trigger: info.trigger, fetched: info.fetched, posts: info.posts, status: info.status, note: info.note || '', run: process.env.GITHUB_RUN_ID || null, event: process.env.GITHUB_EVENT_NAME || '' }); }
  catch (e: any) { log(null, 'warn', `Discovery run log failed: ${String(e.message).slice(0, 120)}`); }
}

/** Remote (admin-panel) config written by remotePull: villages + extra watch keywords. */
export function remoteConfig(): { villages: { en: string; gu: string; origin?: string }[]; watch: { en: string; gu: string }[]; mandiEndcard?: boolean } | null {
  try { return JSON.parse(fs.readFileSync(REMOTE_CFG(), 'utf8')); } catch { return null; }
}
