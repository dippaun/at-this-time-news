#!/usr/bin/env python3
"""One-time rebrand of the pipeline DB to AT THIS TIME KALAVAD (idempotent; guarded by kv 'brand_epoch').
 - stored captions / caption parts: CTA handle @at_this_time_jasdan -> @at_this_time_kalavad, brand hashtag #Jasdan -> #Kalavad
   (headlines / summaries / article text are NOT touched: real news about Jasdan town stays as written)
 - the newest 200 posts get a fresh updated_at so their cached poster / slide frames (file name carries it) re-render with the new logo
Usage: python3 scripts/rebrand-kalavad.py [data/app.db]
"""
import sqlite3, sys, time
EPOCH = 'kalavad-1'
db = sys.argv[1] if len(sys.argv) > 1 else 'data/app.db'
d = sqlite3.connect(db)
d.execute("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)")
row = d.execute("SELECT v FROM kv WHERE k='brand_epoch'").fetchone()
if row and row[0] == EPOCH:
    print('rebrand: already applied'); sys.exit(0)
def rep(col):
    return f"replace(replace({col}, '@at_this_time_jasdan', '@at_this_time_kalavad'), '#Jasdan', '#Kalavad')"
n = 0
for col in ('caption', 'hashtags', 'flags'):
    cur = d.execute(f"UPDATE posts SET {col} = {rep(col)} WHERE {col} LIKE '%at_this_time_jasdan%' OR {col} LIKE '%#Jasdan%'")
    n += cur.rowcount
now = int(time.time() * 1000)
cur = d.execute("UPDATE posts SET updated_at=? WHERE id IN (SELECT id FROM posts WHERE id < 5000000000 AND status != 'rejected' ORDER BY id DESC LIMIT 200)", (now,))
d.execute("INSERT INTO kv (k, v) VALUES ('brand_epoch', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (EPOCH,))
d.commit()
print(f'rebrand: {n} text fields updated, {cur.rowcount} recent posts queued for re-render')
