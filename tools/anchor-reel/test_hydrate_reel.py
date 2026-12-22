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


if __name__ == '__main__':
    unittest.main()
