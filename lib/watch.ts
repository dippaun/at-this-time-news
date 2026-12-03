/** Keyword watcher: scan free sources for every configured keyword, store new mentions as tagged items (drafted by the pipeline). */
import { db, log } from './db';
import { sha, normTitle } from './fetcher';
import { classify } from './classify';
import { loadKeywords } from './keywords';
import { scanKeyword } from './watch-sources';

// Posts about sexual violence / suicide etc. are never auto-drafted for social media.
const SENSITIVE = /(દુષ્કર્મ|બળાત્કાર|છેડતી|શર્મસાર|સગીરા|જાતીય|આપઘાત|આત્મહત્યા|rape|molest|sexual|suicide|sodom|pocso)/i;

export async function runWatch(wsId: number) {
  const d = db();
  const insert = d.prepare(`INSERT OR IGNORE INTO items (ws_id, source_id, link_hash, title_hash, title, link, description, publisher, image_url, lang, published_at, fetched_at, category, focus, priority, tag, via)
    VALUES (@ws_id,NULL,@link_hash,@title_hash,@title,@link,@description,@publisher,@image_url,@lang,@published_at,@fetched_at,@category,@focus,@priority,@tag,@via)`);
  const titleSeen = d.prepare('SELECT 1 FROM items WHERE ws_id=? AND title_hash=? LIMIT 1');
  const summary: Record<string, any> = {};
  for (const k of loadKeywords()) {
    const { mentions, report } = await scanKeyword(k);
    let added = 0, skipped = 0;
    const seen = new Set<string>();
    d.transaction(() => {
      for (const m of mentions.sort((a, b) => b.published - a.published)) {
        if (seen.has(m.link)) continue; seen.add(m.link);
        if (SENSITIVE.test(`${m.title} ${m.description}`)) { skipped++; continue; }
        const th = sha(normTitle(m.title));
        if (titleSeen.get(wsId, th)) continue;
        const c = classify(m.title, m.description, 'general');
        const info = insert.run({ ws_id: wsId, link_hash: sha(m.link), title_hash: th, title: m.title, link: m.link, description: m.description, publisher: m.publisher, image_url: m.image || '',
          lang: /[\u0A80-\u0AFF]/.test(m.title) ? 'gu' : 'en', published_at: m.published, fetched_at: Date.now(), category: c.category, focus: c.focus, priority: 40 + c.priority, tag: k.key, via: m.via });
        if (info.changes) added++;
      }
    })();
    const total = d.prepare("SELECT COUNT(*) c FROM items WHERE ws_id=? AND tag=?").get(wsId, k.key) as any;
    summary[k.key] = { added, skippedSensitive: skipped, totalTagged: total.c, sources: report };
    log(wsId, added ? 'success' : 'info', `Watch "${k.label}": ${added} new mentions (${report.map((r) => `${r.source} ${r.ok ? r.found : 'ERR ' + r.error}`).join(', ')})`);
  }
  return summary;
}
