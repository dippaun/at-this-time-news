"""Fail-closed story verification for automatic Kalavad bulletins. Does not affect manual Admin reels."""
import json, os, subprocess, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
PREFIX = 'select i.id, i.title, i.link, i.description'


def fetch_remote(local):
    secret = os.environ.get('KALAVAD_SYNC_SECRET') or ''
    if not secret:
        raise RuntimeError('KALAVAD_SYNC_SECRET is missing')
    url = os.environ.get('REQ_URL') or 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/reel-requests'
    out = []
    for start in range(0, len(local), 100):
        chunk = local[start:start + 100]
        ids = [int(r['id']) for r in chunk]
        links = [r['link'] for r in chunk if r.get('link')]
        body = json.dumps({'action': 'reel_gate_rows', 'ids': ids, 'links': links}).encode()
        req = urllib.request.Request(url, data=body, method='POST', headers={
            'content-type': 'application/json', 'x-sync-secret': secret,
        })
        with urllib.request.urlopen(req, timeout=45) as r:
            data = json.load(r)
        if not data.get('ok') or not isinstance(data.get('rows'), list):
            raise RuntimeError('Supabase reel verification data unavailable')
        out.extend(data['rows'])
    return out


def run_node(local, remote):
    p = subprocess.run(['node', os.path.join(ROOT, 'scripts', 'verify-reel-selection.mjs')],
                       input=json.dumps({'local': local, 'remote': remote}, ensure_ascii=False),
                       text=True, capture_output=True, timeout=600, cwd=ROOT)
    if p.returncode != 0:
        raise RuntimeError('reel verification process failed')
    return json.loads(p.stdout)['results']


class _Cursor:
    def __init__(self, rows):
        self.rows = rows
        self.pos = 0
    def fetchall(self):
        rows = self.rows[self.pos:]
        self.pos = len(self.rows)
        return rows
    def fetchone(self):
        if self.pos >= len(self.rows):
            return None
        row = self.rows[self.pos]
        self.pos += 1
        return row
    def __iter__(self):
        while True:
            row = self.fetchone()
            if row is None:
                return
            yield row


class VerifiedConnection:
    """Returns only verified rows to every automatic selection query, including explicit ids, backfill and ticker."""
    def __init__(self, conn, eligible=None, fetch=fetch_remote, verify=run_node):
        self.conn = conn
        self.eligible = eligible
        self.fetch = fetch
        self.verify = verify
        self.cache = {}

    def __getattr__(self, name):
        return getattr(self.conn, name)

    def execute(self, sql, params=()):
        cur = self.conn.execute(sql, params)
        if not sql.startswith(PREFIX):
            return cur
        return _Cursor(self.filter(cur.fetchall()))

    def filter(self, rows):
        def key(r):
            return (r['id'], r['link'] or '', r['headline'] or '', r['title'] or '', r['summary'] or '')
        pending = {}
        for r in rows:
            k = key(r)
            if k in self.cache:
                continue
            if self.eligible and not self.eligible(r):
                self.cache[k] = False
            else:
                pending[k] = {'id': r['id'], 'link': r['link'] or '', 'title': r['title'] or '',
                              'headline': r['headline'] or '', 'summary': r['summary'] or ''}
        if pending:
            keys = list(pending)
            local = [pending[k] for k in keys]
            for k in keys:
                self.cache[k] = False  # fail closed
            try:
                remote = self.fetch(local)
                results = self.verify(local, remote)
                for res in results:
                    i = res.get('index')
                    if isinstance(i, int) and 0 <= i < len(keys):
                        allowed = res.get('allow') is True
                        self.cache[keys[i]] = allowed
                        if not allowed:
                            print('reel selection skip', local[i]['id'], str(res.get('reason') or 'unverified')[:120])
            except Exception as e:
                print('reel selection: verification unavailable; stories left out (' + type(e).__name__ + ')')
        return [r for r in rows if self.cache.get(key(r)) is True]
