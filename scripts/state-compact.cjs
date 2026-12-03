// Compact the SQLite state before it is pushed to the public `data` branch, and prune unreferenced media.
const fs = require('fs');
const path = require('path');
const D = require('better-sqlite3');
const dir = process.env.DATA_DIR || 'data';
const d = new D(path.join(dir, 'app.db'));
const now = Date.now();
d.prepare("DELETE FROM items WHERE published_at < ? AND tag='' AND id NOT IN (SELECT item_id FROM posts WHERE item_id IS NOT NULL)").run(now - 14 * 86400e3);
// keyword-watch items are kept for the whole 45-day scan window so they are never re-ingested (and re-classified)
d.prepare("DELETE FROM items WHERE published_at < ? AND tag<>'' AND id NOT IN (SELECT item_id FROM posts WHERE item_id IS NOT NULL)").run(now - 50 * 86400e3);
d.prepare("UPDATE items SET body='' WHERE tag<>'' AND length(body) > 0 AND id NOT IN (SELECT item_id FROM posts WHERE item_id IS NOT NULL)").run();
d.prepare('DELETE FROM activity WHERE ts < ?').run(now - 5 * 86400e3);
d.prepare('DELETE FROM runs WHERE started_at < ?').run(now - 5 * 86400e3);
d.prepare("DELETE FROM kv WHERE k = 'auth_secret'").run(); // server session secret is never published
d.pragma('wal_checkpoint(TRUNCATE)');
d.exec('VACUUM');
const keep = new Set(d.prepare("SELECT image_url u FROM items WHERE image_url LIKE '/api/media/%'").all().map((r) => r.u.split('/').pop()));
for (const r of d.prepare("SELECT media m FROM items WHERE media<>''").all()) { try { for (const u of JSON.parse(r.m).images || []) if (String(u).startsWith('/api/media/')) keep.add(String(u).split('/').pop()); } catch {} }
d.close();
let n = 0;
const media = path.join(dir, 'media');
if (fs.existsSync(media)) for (const f of fs.readdirSync(media)) if (!keep.has(f)) { fs.rmSync(path.join(media, f)); n++; }
console.log(`db ${(fs.statSync(path.join(dir, 'app.db')).size / 1e6).toFixed(1)} MB, media kept ${keep.size}, pruned ${n}`);
