/** Keyword watcher: scan free sources for every configured keyword, store new mentions as tagged items (drafted by the pipeline). */
import { db, log } from './db';
import { sha, normTitle, resolveGoogleNews } from './fetcher';
import { classify } from './classify';
import { loadKeywords } from './keywords';
import { scanKeyword } from './watch-sources';
import { kalavadHeuristic, judge, villagesIn } from './kalavad';
import { MAX_NEWS_AGE_HOURS, isFreshNews } from './news-age';
import { sanitizeHeadline, sanitizePosterText } from './gujarati-text';
import { readArticle } from './article';
import { ensureMedia, LOCAL_PREFIX } from './media';
import path from 'path';

// Posts about sexual violence / suicide etc. are never auto-drafted for social media.
export const SENSITIVE = /(દુષ્કર્મ|બળાત્કાર|છેડતી|શર્મસાર|સગીરા|જાતીય|આપઘાત|આત્મહત્યા|rape|molest|sexual|suicide|sodom|pocso)/i;
const STRICT = new Set(['kalavad']); // keywords that need the "is it the PRIMARY subject?" check

export async function runWatch(wsId: number) {
  const d = db();
  const insert = d.prepare(`INSERT OR IGNORE INTO items (ws_id, source_id, link_hash, title_hash, title, link, description, publisher, image_url, lang, published_at, fetched_at, category, focus, priority, tag, via, kscore, kprimary)
    VALUES (@ws_id,NULL,@link_hash,@title_hash,@title,@link,@description,@publisher,@image_url,@lang,@published_at,@fetched_at,@category,@focus,@priority,@tag,@via,@kscore,@kprimary)`);
  const titleSeen = d.prepare('SELECT 1 FROM items WHERE ws_id=? AND title_hash=? LIMIT 1');
  const summary: Record<string, any> = {};
  for (const k of loadKeywords()) {
    const { mentions, report } = await scanKeyword(k);
    let added = 0, skipped = 0, weak = 0, stale = 0;
    const seen = new Set<string>();
    d.transaction(() => {
      for (const m of mentions.sort((a, b) => b.published - a.published)) {
        if (seen.has(m.link)) continue; seen.add(m.link);
        if (!isFreshNews(m.published)) { stale++; continue; }
        if (SENSITIVE.test(`${m.title} ${m.description}`)) { skipped++; continue; }
        const th = sha(normTitle(m.title));
        if (titleSeen.get(wsId, th)) continue;
        // Strict keywords: cheap relevance pre-filter; the real yes/no happens in classifyKeyword().
        const h = STRICT.has(k.key) ? kalavadHeuristic(m.title, m.description) : null;
        if (h && h.score < 20) { weak++; continue; }
        const c = classify(m.title, m.description, 'general');
        const info = insert.run({ ws_id: wsId, link_hash: sha(m.link), title_hash: th, title: sanitizeHeadline(m.title) || m.title, link: m.link, description: sanitizePosterText(m.description), publisher: m.publisher, image_url: m.image || '',
          lang: /[\u0A80-\u0AFF]/.test(m.title) ? 'gu' : 'en', published_at: m.published, fetched_at: Date.now(), category: c.category, focus: c.focus, priority: 40 + c.priority, tag: k.key, via: m.via,
          kscore: h?.score ?? 0, kprimary: h ? null : 1 });
        if (info.changes) added++;
      }
    })();
    const total = d.prepare("SELECT COUNT(*) c FROM items WHERE ws_id=? AND tag=?").get(wsId, k.key) as any;
    summary[k.key] = { added, skippedSensitive: skipped, skippedWeak: weak, skippedStale: stale, totalTagged: total.c, sources: report };
    log(wsId, added ? 'success' : 'info', `Watch "${k.label}": ${added} new mentions, ${weak} weak dropped, ${stale} older than ${MAX_NEWS_AGE_HOURS}h skipped (${report.map((r) => `${r.source} ${r.ok ? r.found : 'ERR ' + r.error}`).join(', ')})`);
  }
  return summary;
}

const placeHashtag = (p: string) => ({ 'જામનગર': '#Jamnagar', 'રાજકોટ': '#Rajkot', 'ધોરાજી': '#Dhoraji', 'જામજોધપુર': '#Jamjodhpur', 'ખંભાળિયા': '#Khambhalia' } as Record<string, string>)[p] || `#${p.replace(/\s+/g, '')}`;

/** Read the full page of an item once (full text, photos, video) and cache it on the item. */
export async function enrichItem(it: any): Promise<{ text: string; images: string[]; videos: string[] }> {
  const d = db();
  let cached: any = null; try { cached = it.media ? JSON.parse(it.media) : null; } catch { /* none */ }
  if (it.body && cached) return { text: it.body, images: cached.images || [], videos: cached.videos || [] };
  if (it.link.includes('news.google.com')) {
    const real = await resolveGoogleNews(it.link);
    if (real) { it.link = real; d.prepare('UPDATE items SET link=? WHERE id=?').run(real, it.id); }
  }
  const a = await readArticle(it.link);
  a.text = sanitizePosterText(a.text, { collapse: false });
  a.title = sanitizeHeadline(a.title) || a.title;
  const images: string[] = [];
  for (const u of a.images.slice(0, 4)) { // cache the original photos locally (the first becomes the cover)
    const f = await ensureMedia(u);
    if (f) images.push(LOCAL_PREFIX + path.basename(f));
  }
  const media = JSON.stringify({ images, videos: a.videos });
  d.prepare('UPDATE items SET body=?, media=? WHERE id=?').run(a.text, media, it.id);
  it.body = a.text; it.media = media;
  if (images[0] && !it.image_url?.startsWith(LOCAL_PREFIX)) { // the page's own photo beats a feed thumbnail
    d.prepare("UPDATE items SET image_url=?, image_src='publisher' WHERE id=?").run(images[0], it.id); it.image_url = images[0];
  }
  return { text: a.text, images, videos: a.videos };
}

/** Take an item out of the Kalavad edition: drafted posts are relabelled to their real place, undrafted ones are dropped. */
function moveOut(it: any, vplace: string, lead: string, stat: { relabelled: number; dropped: number }) {
  const d = db();
  const place = vplace || (villagesIn(`${it.title} ${lead}`).length ? '' : 'જામનગર');
  if (it.post_id) {
    const p = d.prepare('SELECT caption FROM posts WHERE id=?').get(it.post_id) as any;
    const cap = String(p?.caption || '').replace(/#Kalavad\s*/g, '').replace(/#કાલાવડ\s*/g, '').replace(/\s+$/, '') + (place ? ` ${placeHashtag(place)} #${place.replace(/\s+/g, '')}` : '');
    d.prepare("UPDATE items SET tag='', place=?, kprimary=0 WHERE id=?").run(place || 'ગુજરાત', it.id);
    d.prepare('UPDATE posts SET caption=?, rev=rev+1, updated_at=? WHERE id=?').run(cap, Date.now(), it.post_id);
    stat.relabelled++;
  } else {
    d.prepare("UPDATE items SET tag='', place=?, kprimary=0, processed=3 WHERE id=?").run(place || '', it.id);
    stat.dropped++;
  }
}

/** Strict Kalavad relevance for freshly watched items: read the page, ask Gemini (yes/no + reason), relabel non-primary items. */
export async function classifyKeyword(wsId: number, key = 'kalavad', limit = Number(process.env.KCLASSIFY_PER_RUN || 24)) {
  const d = db();
  const rows = d.prepare(`SELECT i.*, (SELECT id FROM posts p WHERE p.item_id=i.id) post_id FROM items i WHERE i.ws_id=? AND i.tag=? AND i.kprimary IS NULL
    ORDER BY (post_id IS NOT NULL) DESC, i.kscore DESC, i.published_at DESC LIMIT ?`).all(wsId, key, limit) as any[];
  const stat = { checked: 0, primary: 0, relabelled: 0, dropped: 0 };
  for (const it of rows) {
    try {
      const art = await enrichItem(it);
      const lead = (art.text || it.description || '').slice(0, 700);
      const v = await judge(it.title, lead);
      stat.checked++;
      d.prepare('UPDATE items SET kprimary=?, kscore=?, kreason=?, kplace=? WHERE id=?').run(v.primary ? 1 : 0, v.score, `${v.by}: ${v.reason}`.slice(0, 200), v.place || '', it.id);
      d.prepare('UPDATE items SET kdone=2 WHERE id=?').run(it.id);
      if (v.primary) { stat.primary++; continue; }
      moveOut(it, v.place, lead, stat);
    } catch (e: any) { log(wsId, 'warn', `Kalavad check failed for #${it.id}: ${String(e.message).slice(0, 80)}`); }
  }
  // One-off deterministic re-check of items accepted earlier (no Gemini): highway/road-name stories are not Kalavad news.
  const old = d.prepare(`SELECT i.*, (SELECT id FROM posts p WHERE p.item_id=i.id) post_id FROM items i WHERE i.ws_id=? AND i.tag=? AND i.kprimary=1 AND COALESCE(i.kdone,0)<2 LIMIT 80`).all(wsId, key) as any[];
  for (const it of old) {
    const lead = (it.body || it.description || '').slice(0, 700);
    const h = kalavadHeuristic(it.title, lead);
    d.prepare('UPDATE items SET kdone=2 WHERE id=?').run(it.id);
    if (h.road && !h.villages.some((v) => !/kalavad/i.test(v.en))) { d.prepare('UPDATE items SET kreason=? WHERE id=?').run('heuristic: Kalavad only appears in a road/highway name', it.id); moveOut(it, '', lead, stat); }
  }
  if (stat.checked || stat.relabelled || stat.dropped) log(wsId, 'info', `Kalavad relevance check: ${stat.checked} items, ${stat.primary} primary, ${stat.relabelled} relabelled, ${stat.dropped} dropped`);
  return stat;
}
