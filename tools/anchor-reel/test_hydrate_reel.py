#!/usr/bin/env python3
"""Local verification: hydrate a Supabase-only live story into SQLite and resolve request #17's four ids.

Simulates Kalavad Admin selecting stories 15573, 5000000033, 5000000032, 15373.
Story 5000000033 exists only in Supabase (not in origin/data:app.db). After hydrate,
bulletin.by_ids / make_reel lookup must resolve all four without 'story ... not found'.
"""
from __future__ import annotations

import os, shutil, sqlite3, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)

import hydrate_reel

IDS = [15573, 5000000033, 5000000032, 15373]


def _source_db():
    env = os.environ.get('REEL_TEST_DB')
    if env and os.path.exists(env):
        return env
    local = os.path.join(ROOT, 'data', 'app.db')
    if os.path.exists(local):
        return local
    fetched = '/tmp/reel-db/app.db'
    if os.path.exists(fetched):
        return fetched
    raise unittest.SkipTest('no local app.db snapshot; fetch origin/data first')


def fixture_bundle():
    return {
        'ok': True,
        'request': {
            'id': 17,
            'post_ids': [7237, 5000001015, 5000001014, 7142],
            'story_ids': IDS,
            'title': '',
            'custom_script': '',
        },
        'stories': [
            {'id': 15573, 'title': 'કાલાવડમાં સુશાસન સપ્તાહ હેઠળ પશુઓ માટે ખરવા-મોવાસા રસીકરણ ઝુંબેશ',
             'excerpt': 'કાલાવડ ખાતે રસીકરણ ઝુંબેશ યોજાઈ.', 'body': 'કાલાવડ ખાતે રસીકરણ ઝુંબેશ યોજાઈ.',
             'link': 'https://example.test/15573', 'image_url': '', 'published_at': '2026-12-21T11:01:15+00:00',
             'tag': 'kalavad', 'place': 'કાલાવડ', 'kalavad': True, 'kscore': 80, 'category': 'Gujarat', 'via': 'google-news'},
            {'id': 5000000033, 'title': 'કાલાવડમાં દેવદાનભાઈ જારીયાના આંગણે આહિર કર્મચારી મંડળનું ભવ્‍ય સ્‍નેહમિલન યોજાયું',
             'excerpt': 'કાલાવડમાં દેવદાનભાઈ જારીયાના આંગણે આહિર કર્મચારી મંડળનું ભવ્‍ય સ્‍નેહમિલન યોજાયું News',
             'body': 'કાલાવડમાં દેવદાનભાઈ જારીયાના આંગણે આહિર કર્મચારી મંડળનું ભવ્‍ય સ્‍નેહમિલન યોજાયું News',
             'link': 'https://example.test/5000000033',
             'image_url': 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/atur/live-1797860627023-1-photo.jpg',
             'published_at': '2026-12-21T08:31:23+00:00', 'tag': 'કાલાવડ', 'place': 'કાલાવડ', 'kalavad': True,
             'kscore': 100, 'category': 'Local', 'via': 'atur-live'},
            {'id': 5000000032, 'title': 'કાલાવડમાં પાણીની માંગ સાથે ખેડૂતોનો આક્રોશ – VIDEO',
             'excerpt': 'કાલાવડમાં પાણીની માંગ સાથે ખેડૂતોનો આક્રોશ – VIDEO Khabar Gujarat',
             'body': 'કાલાવડમાં પાણીની માંગ સાથે ખેડૂતોનો આક્રોશ – VIDEO Khabar Gujarat',
             'link': 'https://example.test/5000000032',
             'image_url': 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/atur/live-1797842503536-1-photo.jpg',
             'published_at': '2026-12-21T08:24:41+00:00', 'tag': 'કાલાવડ', 'place': 'કાલાવડ', 'kalavad': True,
             'kscore': 100, 'category': 'Agriculture', 'via': 'atur-live'},
            {'id': 15373, 'title': 'કાલાવડમાં ધોરાવડી નદીમાં પાણી ન મળતા ખેડૂતો ધારાસભ્યની કચેરીએ',
             'excerpt': 'કાલાવડ પંથકમાં પાણી હજુ નથી મળતું.', 'body': 'કાલાવડ પંથકમાં પાણી હજુ નથી મળતું.',
             'link': 'https://example.test/15373', 'image_url': '', 'published_at': '2026-12-21T06:25:19+00:00',
             'tag': 'kalavad', 'place': 'કાલાવડ', 'kalavad': True, 'kscore': 80, 'category': 'Agriculture', 'via': 'google-news'},
        ],
        'posts': [
            {'id': 7237, 'story_id': 15573, 'headline': 'કાલાવડમાં સુશાસન સપ્તાહ હેઠળ પશુઓ માટે ખરવા-મોવાસા રસીકરણ ઝુંબેશ',
             'summary': 'જામનગર જિલ્લાના કાલાવડ ખાતે સુશાસન સપ્તાહ અંતર્ગત પશુઓ માટે ખરવા-મોવાસા રસીકરણ ઝુંબેશ યોજાઈ હતી.',
             'keywords': ['કાલાવડ'], 'category': 'Gujarat', 'status': 'draft',
             'frame_url': 'https://example.test/frames/7237.jpg', 'slides': ['https://example.test/frames/7237-s4.jpg']},
            {'id': 5000001015, 'story_id': 5000000033,
             'headline': 'કાલાવડમાં દેવદાનભાઈ જારીયાના આંગણે આહિર કર્મચારી મંડળનું ભવ્‍ય સ્‍નેહમિલન યોજાયું',
             'summary': 'કાલાવડમાં દેવદાનભાઈ જારીયાના આંગણે આહિર કર્મચારી મંડળનું ભવ્‍ય સ્‍નેહમિલન યોજાયું News',
             'keywords': ['કાલાવડ'], 'category': 'Local', 'status': 'draft',
             'frame_url': 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/atur/live-1797860627023-1-s1.jpg',
             'slides': ['https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/atur/live-1797860627023-1-s2.jpg']},
            {'id': 5000001014, 'story_id': 5000000032, 'headline': 'કાલાવડમાં પાણીની માંગ સાથે ખેડૂતોનો આક્રોશ – VIDEO',
             'summary': 'કાલાવડમાં પાણીની માંગ સાથે ખેડૂતોનો આક્રોશ – VIDEO Khabar Gujarat',
             'keywords': ['કાલાવડ'], 'category': 'Agriculture', 'status': 'draft',
             'frame_url': 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/atur/live-1797842503536-1-s1.jpg',
             'slides': ['https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/atur/live-1797842503536-1-s2.jpg']},
            {'id': 7142, 'story_id': 15373, 'headline': 'કાલાવડમાં ધોરાવડી નદીમાં પાણી ન મળતા ખેડૂતો ધારાસભ્યની કચેરીએ',
             'summary': 'કાલાવડ પંથકમાં સૌની યોજના હેઠળ ધોરાવડી નદીમાં પાણી છોડવાની માગ સાથે ખેડૂતો બે મહિનાથી રજૂઆત કરી રહ્યા છે.',
             'keywords': ['કાલાવડ'], 'category': 'Agriculture', 'status': 'draft',
             'frame_url': 'https://example.test/frames/7142.jpg', 'slides': ['https://example.test/frames/7142-s4.jpg']},
        ],
        'mandi_rates': [
            {'yard': 'Kalavad', 'date': '2026-12-21', 'commodity': 'Groundnut', 'min_price': 5000, 'max_price': 6200,
             'modal_price': 5600, 'unit': '20 કિલો', 'arrival': '', 'source': 'agmarknet'},
        ],
        'custom_script': '',
    }


class HydrateReelTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='reel-hydrate-')
        self.db = os.path.join(self.tmp, 'app.db')
        shutil.copy(_source_db(), self.db)
        os.environ['DATA_DIR'] = self.tmp
        os.makedirs(os.path.join(self.tmp, 'media'), exist_ok=True)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_supabase_only_story_missing_before_hydrate(self):
        c = sqlite3.connect(self.db)
        found = {r[0] for r in c.execute('select id from items where id in (15573,5000000033,5000000032,15373)')}
        c.close()
        self.assertIn(15573, found)
        self.assertIn(15373, found)
        self.assertNotIn(5000000033, found)
        self.assertNotIn(5000000032, found)

    def test_hydrate_resolves_all_four_request_17_stories(self):
        resolved = hydrate_reel.upsert_bundle(fixture_bundle(), db=self.db, download_images=False)
        self.assertEqual(resolved, IDS)
        import bulletin
        c, _ = bulletin._db()
        # bulletin._db reads DATA_DIR/app.db
        rows = bulletin.by_ids(c, IDS)
        self.assertEqual([int(r['id']) for r in rows], IDS)
        live = next(r for r in rows if int(r['id']) == 5000000033)
        self.assertTrue(live['headline'] or live['title'])
        self.assertIn('સ્‍નેહમિલન', (live['headline'] or live['title']))
        c.close()

        # make_reel.from_db uses the same items.id lookup
        import make_reel
        facts = make_reel.from_db(5000000033)
        self.assertTrue(facts['headline'])
        self.assertTrue(facts['summary'])


def _collision_schema(db):
    c = sqlite3.connect(db)
    c.executescript('''
      CREATE TABLE workspaces (id INTEGER PRIMARY KEY);
      INSERT INTO workspaces (id) VALUES (1);
      CREATE TABLE items (
        id INTEGER PRIMARY KEY, ws_id INTEGER NOT NULL, link_hash TEXT, title_hash TEXT,
        title TEXT, link TEXT, description TEXT, publisher TEXT, image_url TEXT, lang TEXT,
        published_at INTEGER, fetched_at INTEGER, category TEXT, focus TEXT, processed INTEGER DEFAULT 0,
        UNIQUE(ws_id, link_hash)
      );
      CREATE TABLE posts (
        id INTEGER PRIMARY KEY, ws_id INTEGER NOT NULL, item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
        headline TEXT, summary TEXT, caption TEXT, keywords TEXT, hashtags TEXT, category TEXT, focus TEXT,
        score REAL, lang TEXT, template TEXT, status TEXT, summarizer TEXT, rev INTEGER, created_at INTEGER, updated_at INTEGER
      );
      CREATE TABLE mandi_rates (
        id INTEGER PRIMARY KEY, ws_id INTEGER NOT NULL, yard TEXT, date TEXT, commodity TEXT,
        min_price REAL, max_price REAL, modal_price REAL, unit TEXT, item_id INTEGER, sample INTEGER DEFAULT 0,
        created_at INTEGER, source TEXT DEFAULT '', arrival TEXT DEFAULT ''
      );
    ''')
    c.commit()
    c.close()


class HydrateLinkHashCollisionTest(unittest.TestCase):
    """Scout/pipeline row already owns (ws_id, link_hash) under a different items.id."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='reel-hydrate-hash-')
        self.db = os.path.join(self.tmp, 'app.db')
        os.environ['DATA_DIR'] = self.tmp
        os.makedirs(os.path.join(self.tmp, 'media'), exist_ok=True)
        _collision_schema(self.db)
        self.link = 'https://example.test/kalavad/same-story'
        self.link_hash = __import__('hashlib').sha1(self.link.encode()).hexdigest()
        self.old_id = 15573
        self.sid = 5000000099
        self.old_post = 7142
        c = sqlite3.connect(self.db)
        c.execute(
            '''insert into items (id, ws_id, link_hash, title_hash, title, link, description, publisher, image_url, lang,
               published_at, fetched_at, category, focus, processed)
               values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (self.old_id, 1, self.link_hash, 'oldtitle', 'જૂનું મથાળું', self.link, 'old excerpt', 'scout',
             'https://example.test/old.jpg', 'gu', 1, 1, 'Local', '', 1),
        )
        c.execute(
            '''insert into posts (id, ws_id, item_id, headline, summary, caption, keywords, hashtags, category, focus,
               score, lang, template, status, summarizer, rev, created_at, updated_at)
               values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (self.old_post, 1, self.old_id, 'જૂનું મથાળું', 'old summary', '', '[]', '[]', 'Local', '',
             1, 'gu', '', 'draft', 'scout', 1, 1, 1),
        )
        c.commit()
        c.close()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _bundle(self):
        return {
            'request': {'story_ids': [self.sid], 'post_ids': [5000002099]},
            'stories': [{
                'id': self.sid, 'title': 'કાલાવડમાં નવું લાઈવ મથાળું',
                'excerpt': 'લાઈવ સારાંશ', 'body': 'લાઈવ બોડી ટેક્સ્ટ',
                'link': self.link, 'image_url': 'https://example.test/live.jpg',
                'published_at': '2026-12-23T10:00:00+00:00', 'tag': 'kalavad',
                'place': 'કાલાવડ', 'kalavad': True, 'kscore': 90, 'category': 'Local', 'via': 'supabase',
            }],
            'posts': [{
                'id': 5000002099, 'story_id': self.sid, 'headline': 'કાલાવડમાં નવું લાઈવ મથાળું',
                'summary': 'લાઈવ સારાંશ', 'keywords': ['કાલાવડ'], 'category': 'Local', 'status': 'draft',
            }],
            'mandi_rates': [],
        }

    def test_upsert_rekeys_stale_link_hash_onto_supabase_id(self):
        resolved = hydrate_reel.upsert_bundle(self._bundle(), db=self.db, download_images=False)
        self.assertEqual(resolved, [self.sid])
        c = sqlite3.connect(self.db)
        c.row_factory = sqlite3.Row
        row = c.execute('select id, title, body, image_url, description, link_hash from items where id=?', (self.sid,)).fetchone()
        self.assertIsNotNone(row)
        self.assertEqual(row['title'], 'કાલાવડમાં નવું લાઈવ મથાળું')
        self.assertEqual(row['body'], 'લાઈવ બોડી ટેક્સ્ટ')
        self.assertEqual(row['description'], 'લાઈવ સારાંશ')
        self.assertEqual(row['image_url'], 'https://example.test/live.jpg')
        self.assertEqual(row['link_hash'], self.link_hash)
        hashes = list(c.execute('select id from items where ws_id=1 and link_hash=?', (self.link_hash,)))
        self.assertEqual([r[0] for r in hashes], [self.sid])
        self.assertIsNone(c.execute('select 1 from items where id=?', (self.old_id,)).fetchone())
        moved = c.execute('select item_id from posts where id=?', (self.old_post,)).fetchone()
        self.assertEqual(moved[0], self.sid)
        live_post = c.execute('select item_id, headline from posts where id=?', (5000002099,)).fetchone()
        self.assertEqual(live_post[0], self.sid)
        self.assertEqual(live_post[1], 'કાલાવડમાં નવું લાઈવ મથાળું')
        c.close()

    def test_existing_sid_takes_hash_owned_by_other_row(self):
        c = sqlite3.connect(self.db)
        other_hash = __import__('hashlib').sha1(b'https://example.test/other').hexdigest()
        c.execute(
            '''insert into items (id, ws_id, link_hash, title_hash, title, link, description, publisher, image_url, lang,
               published_at, fetched_at, category, focus, processed)
               values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (self.sid, 1, other_hash, 'sidtitle', 'sid old', 'https://example.test/other', 'sid excerpt', 'supabase',
             '', 'gu', 1, 1, 'Local', '', 1),
        )
        c.commit()
        c.close()
        resolved = hydrate_reel.upsert_bundle(self._bundle(), db=self.db, download_images=False)
        self.assertEqual(resolved, [self.sid])
        c = sqlite3.connect(self.db)
        row = c.execute('select title, link_hash, body from items where id=?', (self.sid,)).fetchone()
        self.assertEqual(row[0], 'કાલાવડમાં નવું લાઈવ મથાળું')
        self.assertEqual(row[1], self.link_hash)
        self.assertEqual(row[2], 'લાઈવ બોડી ટેક્સ્ટ')
        self.assertIsNone(c.execute('select 1 from items where id=?', (self.old_id,)).fetchone())
        owners = [r[0] for r in c.execute('select id from items where link_hash=?', (self.link_hash,))]
        self.assertEqual(owners, [self.sid])
        c.close()


if __name__ == '__main__':
    unittest.main()
