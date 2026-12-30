#!/usr/bin/env python3
"""Hydrate the local SQLite snapshot with live Supabase reel-request rows.

Admin "Make reel" can select posts that exist only in Supabase (live-fetched
Kalavad stories with ids >= 5e9). The renderer still reads data/app.db from the
`data` branch, so those stories must be upserted before make_reel.py runs.

  python tools/anchor-reel/hydrate_reel.py --live-kalavad
  python tools/anchor-reel/hydrate_reel.py --request-id 17
  python tools/anchor-reel/hydrate_reel.py --bundle-file bundle.json --db data/app.db
"""
from __future__ import annotations

import argparse, hashlib, json, os, sqlite3, sys, time, urllib.request
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import reel_script
UA = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/124 Safari/537.36'


def data_dir():
    return os.environ.get('DATA_DIR', os.path.join(ROOT, 'data'))


def db_path(explicit=None):
    return explicit or os.path.join(data_dir(), 'app.db')


def media_dir():
    d = os.path.join(data_dir(), 'media')
    os.makedirs(d, exist_ok=True)
    return d


def _ms(v):
    if v is None or v == '':
        return int(time.time() * 1000)
    if isinstance(v, (int, float)):
        n = float(v)
        return int(n if n > 1e12 else n * 1000)
    s = str(v).replace('Z', '+00:00')
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except Exception:
        return int(time.time() * 1000)


def _json_text(v, default='[]'):
    if v is None or v == '':
        return default
    if isinstance(v, (list, dict)):
        return json.dumps(v, ensure_ascii=False)
    s = str(v)
    try:
        json.loads(s)
        return s
    except Exception:
        return default


def _https(u):
    s = str(u or '').strip()
    return s if s.startswith('https://') or s.startswith('http://') else ''


def _slide_urls(slides):
    if slides is None:
        return []
    if isinstance(slides, str):
        try:
            slides = json.loads(slides)
        except Exception:
            return [_https(slides)] if _https(slides) else []
    out = []
    if isinstance(slides, list):
        for x in slides:
            if isinstance(x, str) and _https(x):
                out.append(x)
            elif isinstance(x, dict):
                u = _https(x.get('url') or x.get('src') or x.get('image'))
                if u:
                    out.append(u)
    return out


def download(url, dest_dir=None):
    """Download an https image into DATA_DIR/media. Returns local path or ''."""
    url = _https(url)
    if not url:
        return ''
    dest_dir = dest_dir or media_dir()
    ext = os.path.splitext(url.split('?')[0])[1].lower()
    if ext not in ('.jpg', '.jpeg', '.png', '.webp', '.gif'):
        ext = '.jpg'
    path = os.path.join(dest_dir, 'hy-' + hashlib.sha1(url.encode()).hexdigest() + ext)
    if os.path.exists(path) and os.path.getsize(path) > 800:
        return path
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA})
        data = urllib.request.urlopen(req, timeout=25).read()
        if len(data) < 800:
            return ''
        open(path, 'wb').write(data)
        return path
    except Exception as e:
        print('hydrate: image download failed', url[:90], str(e)[:80])
        return ''


def local_media_url(path):
    return '/api/media/' + os.path.basename(path) if path else ''


def fetch_live_kalavad(req_url=None, secret=None):
    """Pull the live last-24-hours Kalavad posts + stories from Supabase."""
    req_url = req_url or os.environ.get('REQ_URL') or 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/reel-requests'
    secret = secret or os.environ.get('KALAVAD_SYNC_SECRET') or ''
    if not secret:
        raise SystemExit('hydrate: KALAVAD_SYNC_SECRET is missing')
    body = json.dumps({'action': 'live_kalavad', 'include_unchecked': True}).encode()
    req = urllib.request.Request(req_url, data=body, method='POST', headers={
        'content-type': 'application/json', 'x-sync-secret': secret,
    })
    with urllib.request.urlopen(req, timeout=45) as r:
        bundle = json.load(r)
    if not bundle.get('ok'):
        raise SystemExit('hydrate: live_kalavad failed: ' + json.dumps(bundle)[:240])
    return bundle


def hydrate_live_kalavad(db=None, download_images=True):
    bundle = fetch_live_kalavad()
    stories = bundle.get('stories') or []
    posts = bundle.get('posts') or []
    fake = {
        'request': {
            'story_ids': [int(s['id']) for s in stories if s.get('id') is not None],
            'post_ids': [int(p['id']) for p in posts if p.get('id') is not None],
        },
        'stories': stories,
        'posts': posts,
        'mandi_rates': bundle.get('mandi_rates') or [],
        'custom_script': '',
    }
    print('hydrate: live 24h Kalavad stories', len(fake['request']['story_ids']))
    return upsert_bundle(fake, db=db, download_images=download_images)


def fetch_bundle(request_id, req_url=None, secret=None):
    req_url = req_url or os.environ.get('REQ_URL') or 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/reel-requests'
    secret = secret or os.environ.get('KALAVAD_SYNC_SECRET') or ''
    if not secret:
        raise SystemExit('hydrate: KALAVAD_SYNC_SECRET is missing')
    body = json.dumps({'action': 'get_bundle', 'id': int(request_id)}).encode()
    req = urllib.request.Request(req_url, data=body, method='POST', headers={
        'content-type': 'application/json', 'x-sync-secret': secret,
    })
    with urllib.request.urlopen(req, timeout=45) as r:
        bundle = json.load(r)
    if not bundle.get('ok'):
        raise SystemExit('hydrate: get_bundle failed: ' + json.dumps(bundle)[:240])
    return bundle


def _ws_id(c):
    row = c.execute('select id from workspaces order by id limit 1').fetchone()
    return int(row[0]) if row else 1


def _ensure_schema(c):
    cols = {r[1] for r in c.execute('pragma table_info(items)')}
    for name, decl in (
        ('image_orig', "TEXT DEFAULT ''"), ('image_src', "TEXT DEFAULT ''"), ('tag', "TEXT DEFAULT ''"),
        ('via', "TEXT DEFAULT ''"), ('kscore', 'INTEGER DEFAULT 0'), ('kprimary', 'INTEGER'),
        ('kplace', "TEXT DEFAULT ''"), ('place', "TEXT DEFAULT ''"), ('body', "TEXT DEFAULT ''"),
        ('media', "TEXT DEFAULT ''"),
    ):
        if name not in cols:
            c.execute(f'alter table items add column {name} {decl}')
    rcols = {r[1] for r in c.execute('pragma table_info(mandi_rates)')}
    if rcols:
        if 'source' not in rcols:
            c.execute("alter table mandi_rates add column source TEXT DEFAULT ''")
        if 'arrival' not in rcols:
            c.execute("alter table mandi_rates add column arrival TEXT DEFAULT ''")
        if 'modal_price' not in rcols:
            c.execute('alter table mandi_rates add column modal_price REAL')


def _post_for_story(posts, story_id, post_ids):
    sid = int(story_id)
    wanted = [p for p in posts if int(p.get('story_id') or 0) == sid]
    if post_ids:
        ranked = [p for p in wanted if int(p.get('id') or 0) in set(post_ids)]
        if ranked:
            return ranked[0]
    return wanted[0] if wanted else None


def _table_cols(c, table):
    return {r[1] for r in c.execute(f'pragma table_info({table})')}


def _park_link_hash(c, item_id):
    parked = 'hydrate-park-' + hashlib.sha1(f'{item_id}:{time.time_ns()}'.encode()).hexdigest()
    c.execute('update items set link_hash=? where id=?', (parked, item_id))


def _repoint_item_refs(c, old_id, sid):
    """Keep posts (and mandi rows) attached after a stale items.id is replaced."""
    c.execute('update posts set item_id=? where item_id=?', (sid, old_id))
    if 'item_id' in _table_cols(c, 'mandi_rates'):
        c.execute('update mandi_rates set item_id=? where item_id=?', (sid, old_id))


def _release_link_hash(c, sid, ws, link_hash):
    """If another items row already owns (ws_id, link_hash), free that unique key.

    Live Kalavad / admin-request stories use Supabase ids that often differ from the
    scout/pipeline id already stored for the same URL. INSERT then hits
    UNIQUE(ws_id, link_hash). Park the stale hash first so sid can take it; the
    caller merges dependents onto sid and drops the stale row afterwards.
    """
    owner = c.execute('select id from items where ws_id=? and link_hash=?', (ws, link_hash)).fetchone()
    if not owner:
        return None
    old_id = int(owner[0])
    if old_id == int(sid):
        return None
    _park_link_hash(c, old_id)
    print('hydrate: stale item', old_id, 'shares link_hash with', sid)
    return old_id


def _drop_stale_item(c, old_id, sid):
    if not old_id or int(old_id) == int(sid):
        return
    _repoint_item_refs(c, old_id, sid)
    c.execute('delete from items where id=?', (old_id,))


def upsert_bundle(bundle, db=None, download_images=True):
    from gujarati_text import decode_html_entities, decode_news_text
    fields = {'title', 'headline', 'summary', 'excerpt', 'body', 'caption', 'description',
              'publisher', 'location', 'place', 'category', 'custom_script', 'script', 'points'}
    def clean(v):
        if isinstance(v, list):
            return [clean(x) for x in v]
        if isinstance(v, dict):
            out = {}
            for k, x in v.items():
                if k in fields and isinstance(x, str):
                    d = decode_html_entities(x)
                    out[k] = decode_news_text(x) if d != x else x
                else:
                    out[k] = clean(x)
            return out
        return v
    bundle = clean(bundle)
    """Upsert bundle stories/posts/mandi into SQLite. Returns resolved story ids."""
    db = db_path(db)
    os.makedirs(os.path.dirname(os.path.abspath(db)) or '.', exist_ok=True)
    c = sqlite3.connect(db)
    c.row_factory = sqlite3.Row
    _ensure_schema(c)
    ws = _ws_id(c)
    req = bundle.get('request') or {}
    story_ids = [int(x) for x in (req.get('story_ids') or [s.get('id') for s in bundle.get('stories') or []]) if x]
    post_ids = [int(x) for x in (req.get('post_ids') or []) if x]
    stories = {int(s['id']): s for s in (bundle.get('stories') or []) if s.get('id') is not None}
    posts = list(bundle.get('posts') or [])
    now = int(time.time() * 1000)
    resolved = []

    for sid in story_ids:
        s = stories.get(sid)
        p = _post_for_story(posts, sid, post_ids)
        if not s and p:
            s = {'id': sid, 'title': p.get('headline') or '', 'excerpt': p.get('summary') or '', 'body': p.get('summary') or ''}
        if not s:
            print('hydrate: story', sid, 'missing from bundle')
            continue

        override = reel_script.parse_override(p.get('media_override') if p else None)
        slides = _slide_urls(p.get('slides') if p else None)
        preferred = reel_script.prefer_reel_photo(p or {}, s or {})
        photo_urls = []
        for u in (
            _https(preferred.get('url')),
            _https((override or {}).get('url') if isinstance(override, dict) else ''),
            _https((override or {}).get('poster') if isinstance(override, dict) else ''),
            _https(p.get('frame_url') if p else ''),
            slides[0] if slides else '',
            _https(p.get('reel_frame_url') if p else ''),
            *(slides[1:] if slides else []),
            _https(s.get('image_url')) if reel_script.is_own_post_media(s.get('image_url')) or reel_script.is_ai_ref_photo(s.get('image_url')) else '',
        ):
            if u and u not in photo_urls:
                photo_urls.append(u)

        # The post's live Supabase photo (editor media_override = article-real, else stories.image_url) is the primary reel photo.
        live_photo = ''
        for u in (_https((override or {}).get('url') if isinstance(override, dict) else ''), _https(s.get('image_url'))):
            if u and ('/storage/v1/object/public/' in u):
                live_photo = u; break
        if live_photo and live_photo not in photo_urls:
            photo_urls.append(live_photo)
        local_images = []
        cover_local = ''
        failed = []
        if download_images:
            for u in photo_urls:
                path = download(u)
                if path:
                    local_images.append(local_media_url(path))
                    if not cover_local:
                        cover_local = local_media_url(path)
                else:
                    failed.append(u)
            if failed and live_photo and live_photo not in failed:
                lp = download(live_photo)
                if lp:
                    # stale GitHub Pages reel frame (404) -> use the post's live Supabase photo instead
                    if not cover_local:
                        cover_local = local_media_url(lp)
                        local_images.insert(0, cover_local)
                    elif local_media_url(lp) not in local_images:
                        local_images.append(local_media_url(lp))
                    print('hydrate: story', sid, 'photo fallback -> live Supabase photo', live_photo[:110])
            elif failed and not local_images:
                print('hydrate: story', sid, 'WARNING no photo downloaded;', len(failed), 'candidate(s) failed')
        image_url = cover_local or (photo_urls[0] if photo_urls else (s.get('image_url') or ''))
        image_orig = _https(s.get('image_url')) or (photo_urls[0] if photo_urls else '')
        media = json.dumps({
            'images': local_images or photo_urls,
            'frame_url': (p or {}).get('frame_url') or '',
            'reel_frame_url': (p or {}).get('reel_frame_url') or '',
            'slides': slides,
            'remote_images': photo_urls,
        }, ensure_ascii=False)

        # Latest edited post copy wins over the original story row.
        title = (p or {}).get('headline') or s.get('title') or f'story {sid}'
        excerpt = (p or {}).get('summary') or s.get('excerpt') or ''
        body = s.get('body') or excerpt
        link = s.get('link') or ''
        link_hash = hashlib.sha1((link or f'hydrate-{sid}').encode()).hexdigest()
        title_hash = hashlib.sha1(title.encode()).hexdigest()
        published = _ms(s.get('published_at'))
        kalavad = 1 if s.get('kalavad') in (True, 1, '1', 't', 'true') else 0
        tag = 'kalavad' if kalavad or (s.get('tag') or '') in ('kalavad', 'કાલાવડ') else (s.get('tag') or '')
        place = s.get('place') or (p or {}).get('location') or ''

        stale_id = _release_link_hash(c, sid, ws, link_hash)
        existing = c.execute('select id, image_url from items where id=?', (sid,)).fetchone()
        if existing:
            c.execute(
                '''update items set title=?, link=?, link_hash=?, title_hash=?, description=?, publisher=?, image_url=coalesce(nullif(?, ''), image_url),
                   published_at=?, category=?, focus=?, image_orig=coalesce(nullif(?, ''), image_orig), image_src=?,
                   tag=?, via=?, kscore=?, kprimary=?, place=?, kplace=?, body=?, media=? where id=?''',
                (title, link, link_hash, title_hash, excerpt, s.get('publisher') or '', image_url, published, s.get('category') or (p or {}).get('category'),
                 s.get('focus') or (p or {}).get('focus'), image_orig, s.get('via') or 'supabase', tag, s.get('via') or 'supabase',
                 int(s.get('kscore') or 0), kalavad, place, place, body, media, sid),
            )
        else:
            try:
                c.execute(
                    '''insert into items (id, ws_id, link_hash, title_hash, title, link, description, publisher, image_url, lang,
                       published_at, fetched_at, category, focus, processed, image_orig, image_src, tag, via, kscore, kprimary,
                       place, kplace, body, media)
                       values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                    (sid, ws, link_hash, title_hash, title, link, excerpt, s.get('publisher') or '', image_url, 'gu',
                     published, now, s.get('category') or (p or {}).get('category') or '', s.get('focus') or (p or {}).get('focus') or '',
                     1, image_orig, s.get('via') or 'supabase', tag, s.get('via') or 'supabase', int(s.get('kscore') or 0),
                     kalavad, place, place, body, media),
                )
            except sqlite3.IntegrityError:
                stale_id = stale_id or _release_link_hash(c, sid, ws, link_hash)
                if c.execute('select 1 from items where id=?', (sid,)).fetchone():
                    c.execute(
                        '''update items set title=?, link=?, link_hash=?, title_hash=?, description=?, publisher=?, image_url=coalesce(nullif(?, ''), image_url),
                           published_at=?, category=?, focus=?, image_orig=coalesce(nullif(?, ''), image_orig), image_src=?,
                           tag=?, via=?, kscore=?, kprimary=?, place=?, kplace=?, body=?, media=? where id=?''',
                        (title, link, link_hash, title_hash, excerpt, s.get('publisher') or '', image_url, published, s.get('category') or (p or {}).get('category'),
                         s.get('focus') or (p or {}).get('focus'), image_orig, s.get('via') or 'supabase', tag, s.get('via') or 'supabase',
                         int(s.get('kscore') or 0), kalavad, place, place, body, media, sid),
                    )
                else:
                    c.execute(
                        '''insert into items (id, ws_id, link_hash, title_hash, title, link, description, publisher, image_url, lang,
                           published_at, fetched_at, category, focus, processed, image_orig, image_src, tag, via, kscore, kprimary,
                           place, kplace, body, media)
                           values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                        (sid, ws, link_hash, title_hash, title, link, excerpt, s.get('publisher') or '', image_url, 'gu',
                         published, now, s.get('category') or (p or {}).get('category') or '', s.get('focus') or (p or {}).get('focus') or '',
                         1, image_orig, s.get('via') or 'supabase', tag, s.get('via') or 'supabase', int(s.get('kscore') or 0),
                         kalavad, place, place, body, media),
                    )
        _drop_stale_item(c, stale_id, sid)

        if p:
            pid = int(p['id'])
            headline = p.get('headline') or title
            summary = reel_script.strip_filler(p.get('summary') or excerpt)
            keywords = _json_text(p.get('keywords'))
            hashtags = _json_text(p.get('hashtags'))
            status = p.get('status') or 'draft'
            row = c.execute('select id from posts where id=?', (pid,)).fetchone()
            post_vals = (sid, headline, summary, p.get('caption') or '', keywords, hashtags, p.get('category') or '',
                         p.get('focus') or '', p.get('score'), p.get('lang') or 'gu', p.get('template') or '', status, now, pid)
            if row:
                c.execute(
                    '''update posts set item_id=?, headline=?, summary=?, caption=?, keywords=?, hashtags=?, category=?,
                       focus=?, score=?, lang=?, template=?, status=?, updated_at=? where id=?''',
                    post_vals,
                )
            else:
                try:
                    c.execute(
                        '''insert into posts (id, ws_id, item_id, headline, summary, caption, keywords, hashtags, category, focus,
                           score, lang, template, status, summarizer, rev, created_at, updated_at)
                           values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                        (pid, ws, sid, headline, summary, p.get('caption') or '', keywords, hashtags, p.get('category') or '',
                         p.get('focus') or '', p.get('score'), p.get('lang') or 'gu', p.get('template') or '', status,
                         'hydrate', 1, now, now),
                    )
                except sqlite3.IntegrityError:
                    c.execute(
                        '''update posts set item_id=?, headline=?, summary=?, caption=?, keywords=?, hashtags=?, category=?,
                           focus=?, score=?, lang=?, template=?, status=?, updated_at=? where id=?''',
                        post_vals,
                    )
        resolved.append(sid)

    for m in bundle.get('mandi_rates') or []:
        yard, date, commodity = m.get('yard'), str(m.get('date') or '')[:10], m.get('commodity')
        source = m.get('source') or ''
        if not (yard and date and commodity and source):
            continue
        hit = c.execute('select id from mandi_rates where yard=? and date=? and commodity=? and source=?',
                        (yard, date, commodity, source)).fetchone()
        vals = (m.get('min_price'), m.get('max_price'), m.get('modal_price'), m.get('unit') or '20 કિલો', m.get('arrival') or '')
        if hit:
            c.execute('update mandi_rates set min_price=?, max_price=?, modal_price=?, unit=?, arrival=?, sample=0 where id=?',
                      (*vals, hit[0]))
        else:
            c.execute('''insert into mandi_rates (ws_id, yard, date, commodity, min_price, max_price, modal_price, unit, arrival, source, sample, created_at)
                         values (?,?,?,?,?,?,?,?,?,?,0,?)''', (ws, yard, date, commodity, *vals, source, now))

    c.commit()
    missing = [i for i in story_ids if not c.execute('select 1 from items where id=?', (i,)).fetchone()]
    c.close()
    if missing:
        raise SystemExit('hydrate: still missing stories ' + ','.join(map(str, missing)))
    print('hydrate: upserted stories', ','.join(map(str, resolved)), 'into', db)
    return resolved


def write_custom_script(bundle, out_dir='out'):
    req = bundle.get('request') or {}
    # Only an editor-written custom_script overrides the narration. req['script'] is the script the previous
    # render produced (it already contains the numbered transitions), so reusing it made every re-render of the
    # same request speak 'બીજા સમાચાર.' twice.
    from gujarati_text import decode_news_text
    cs = decode_news_text(bundle.get('custom_script') or req.get('custom_script') or '')
    if not cs:
        return ''
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, 'custom-script.txt')
    open(path, 'w', encoding='utf8').write(cs)
    os.environ['CUSTOM_SCRIPT_FILE'] = path
    print('hydrate: loaded editor custom script')
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--request-id', type=int, default=int(os.environ.get('REQ_ID') or 0) or None)
    ap.add_argument('--bundle-file')
    ap.add_argument('--live-kalavad', action='store_true', help='hydrate fresh last-24h Kalavad posts/stories from live Supabase')
    ap.add_argument('--db')
    ap.add_argument('--no-download', action='store_true')
    a = ap.parse_args()
    if a.live_kalavad or (not a.bundle_file and not a.request_id):
        hydrate_live_kalavad(db=a.db, download_images=not a.no_download)
        if not a.request_id and not a.bundle_file:
            return 0
    if a.bundle_file:
        bundle = json.load(open(a.bundle_file, encoding='utf8'))
    elif a.request_id:
        bundle = fetch_bundle(a.request_id)
    else:
        return 0
    upsert_bundle(bundle, db=a.db, download_images=not a.no_download)
    write_custom_script(bundle)
    return 0


if __name__ == '__main__':
    sys.exit(main() or 0)
