import json, os, sqlite3, sys, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import bulletin
from reel_selection_gate import VerifiedConnection, run_node
import time


class BulletinSelectionGate(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(ROOT, 'tests/fixtures/kalavad-reel-stories.json'), encoding='utf8') as f:
            self.fx = {r['post_id']: r for r in json.load(f)}
        self.c = sqlite3.connect(':memory:')
        self.c.row_factory = sqlite3.Row
        self.c.executescript("""
          create table items(id integer primary key, title text, link text, description text, image_url text,
            image_src text, published_at integer, tag text, kprimary integer, media text, body text);
          create table posts(id integer primary key, item_id integer, headline text, summary text, category text,
            keywords text, score real, status text, updated_at integer);
        """)
        self.remote = []
        self.calls = []
        env = mock.patch.dict(os.environ, {'BULLETIN_MODE': 'kalavad', 'BULLETIN_EXACT': ''})
        env.start()
        self.addCleanup(env.stop)

    def add(self, f, verdict='pass'):
        now = int(time.time() * 1000)
        # Use neutral category so the selector's separate sensitive-content filter does not hide a bad story.
        body = (f.get('body') or '') + ' ' + 'કાલાવડ તાલુકામાં સ્થાનિક પ્રશ્ન અંગે ચર્ચા થઈ હતી.' * 3
        if f['post_id'] in self.bad_ids():
            body = f.get('summary') or f['headline']
        self.c.execute('insert into items values(?,?,?,?,?,?,?,?,?,?,?)',
                       (f['story_id'], f['headline'], f['link'], f['summary'], '', '', now, 'kalavad', 1, '', body))
        self.c.execute('insert into posts values(?,?,?,?,?,?,?,?,?)',
                       (f['post_id'], f['story_id'], f['headline'], f['summary'], 'Local', '[]', 1, 'approved', now))
        r = dict(f, status='approved', story_title=f['title'], story_body=body, story_link=f['link'], story_image_url=f.get('image_url'))
        if verdict:
            r['validation'] = {'ai_prepost': {'verdict': verdict, 'allow': verdict == 'pass', 'gate_version': 2}}
        self.remote.append(r)

    @staticmethod
    def bad_ids():
        return {5000004338, 5000004413, 5000004414, 5000004415, 5000004411}

    def second_good(self):
        f = dict(self.fx[5000004771])
        f.update(post_id=9001, story_id=9001, link='https://example.com/kalavad-water',
                 headline='કાલાવડમાં પીવાના પાણીની નવી લાઇન શરૂ', title='કાલાવડમાં પીવાના પાણીની નવી લાઇન શરૂ',
                 summary='કાલાવડ તાલુકામાં પીવાના પાણીની નવી પાઇપલાઇન શરૂ કરવામાં આવી છે.', body='')
        return f

    def connection(self, checker=None):
        def fetch(local):
            return self.remote
        def verify(local, remote):
            self.calls.extend(r['id'] for r in local)
            if checker:
                return checker(local, remote)
            return run_node(local, remote)
        return VerifiedConnection(self.c, fetch=fetch, verify=verify)

    def test_initial_explicit_backfill_and_ticker_exclude_bad_stories(self):
        for i in (5000004338, 5000004413, 5000004414, 5000004411):
            self.add(self.fx[i])
        self.add(self.fx[5000004771])
        self.add(self.second_good())
        c = self.connection()
        with mock.patch.object(bulletin, 'story_photos', return_value=['photo.jpg']),              mock.patch.object(bulletin, 'branded_photos_available', return_value=True):
            chosen, _ = bulletin.pick_kalavad(c, 6)
            expected = {self.fx[5000004771]['story_id'], 9001}
            self.assertEqual({r['id'] for r in chosen}, expected)
            picked, ticker = bulletin.pick(c, 6)
            self.assertEqual({r['id'] for r in picked}, expected)
            self.assertFalse(any('બોમ્બ' in t or 'ગાંગુલી' in t for t in ticker))
            _, ticker = bulletin.pick(c, 1)
            self.assertFalse(any('બોમ્બ' in t or 'ગાંગુલી' in t or 'કૃષિ હબ' in t for t in ticker))
            self.assertEqual({r['id'] for r in bulletin.backfill(c, [], 5)}, expected)
            explicit = bulletin.by_ids(c, [self.fx[5000004338]['story_id'], self.fx[5000004771]['story_id']])
            self.assertEqual([r['id'] for r in explicit], [self.fx[5000004771]['story_id']])
        self.assertEqual(len(self.calls), len(set(self.calls)), 'verification is cached within one render')

    def run_bulletin(self, fetch):
        def factory(conn, eligible=None):
            return VerifiedConnection(conn, fetch=fetch, verify=run_node)
        with mock.patch.object(bulletin, '_db', return_value=(self.c, ':memory:')),              mock.patch('reel_selection_gate.VerifiedConnection', side_effect=factory),              mock.patch.object(bulletin, 'story_photos', return_value=['photo.jpg']),              mock.patch.object(bulletin, 'branded_photos_available', return_value=True),              mock.patch.object(bulletin, 'story_segment', side_effect=lambda r, k, w: {'id': r['id'], 'headline': r['headline'], 'lines': ['x'], 'photo': 'photo.jpg', 'photo_kinds': ['real']}),              mock.patch.object(bulletin, 'factcheck_md'),              mock.patch.object(bulletin, 'build', return_value={}) as build:
            import tempfile
            with tempfile.TemporaryDirectory() as d:
                try:
                    return bulletin.run(out=os.path.join(d, 'reel.mp4'), work=d)
                finally:
                    self.built = build.called

    def test_too_few_verified_stories_stops_without_building(self):
        self.add(self.fx[5000004771])
        self.add(self.fx[5000004338])
        self.add(self.second_good(), verdict='reject')
        with self.assertRaises(SystemExit) as e:
            self.run_bulletin(lambda local: self.remote)
        self.assertIn('only 1 usable stories', str(e.exception))
        self.assertFalse(self.built)

    def test_supabase_error_fails_closed(self):
        self.add(self.fx[5000004771])
        self.add(self.second_good())
        def fail(local):
            raise RuntimeError('offline')
        with self.assertRaises(SystemExit):
            self.run_bulletin(fail)
        self.assertFalse(self.built)

    def test_two_verified_stories_keep_existing_minimum_behaviour(self):
        self.add(self.fx[5000004771])
        self.add(self.second_good())
        self.add(self.fx[5000004414])
        res = self.run_bulletin(lambda local: self.remote)
        self.assertEqual(set(res['stories']), {self.fx[5000004771]['story_id'], 9001})

    def test_unchecked_story_without_ai_access_is_left_out(self):
        self.add(self.fx[5000004771])
        self.add(self.second_good(), verdict=None)
        with mock.patch.dict(os.environ, {'GEMINI_API_KEY': ''}):
            c = self.connection()
            rows = c.execute(bulletin._sel(c)).fetchall()
        self.assertEqual([r['id'] for r in rows], [self.fx[5000004771]['story_id']])

    def test_manual_admin_reel_keeps_exact_selection(self):
        with mock.patch.dict(os.environ, {'BULLETIN_EXACT': '1'}),              mock.patch.object(bulletin, '_db', return_value=(self.c, ':memory:')),              mock.patch.object(bulletin, 'run_exact', return_value={'exact': True}) as exact:
            self.assertEqual(bulletin.run(ids=[1]), {'exact': True})
            self.assertEqual(exact.call_count, 1)


if __name__ == '__main__':
    unittest.main()
