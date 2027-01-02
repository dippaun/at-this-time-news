import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const interop = (m) => ({ __esModule: true, default: m });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

let scenario;
const calls = [];
let graphCalls = [];
const jpg = fs.readFileSync(path.join(root, 'scripts/frame-pending.jpg'));

// All network access is mocked: these tests never contact Supabase, storage, or Instagram.
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const q = JSON.parse(body);
  calls.push(q.op);
  let out;
  if (q.op === 'get_post') out = { ok: true, post: scenario.post };
  else if (q.op === 'post_band') out = { ok: true, band: null, off: true };
  else if (q.op === 'upload_storage') {
    scenario.files[q.path] = Buffer.from(q.bytes_b64, 'base64');
    out = { public_url: 'https://storage.test/' + q.path };
  } else if (q.op === 'update_post') out = { ok: true };
  else { res.writeHead(500); res.end('unexpected'); return; }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(out));
});

function reset(overrides = {}) {
  calls.length = 0; graphCalls = [];
  scenario = {
    files: { 'photo.jpg': jpg },
    post: {
      story_image_url: 'https://storage.test/photo.jpg',
      id: 5000004714, headline: 'કાલાવડમાં ગ્રામજનોએ વૃક્ષારોપણ કાર્યક્રમ યોજ્યો',
      summary: 'કાલાવડના ગ્રામજનોએ ગામના તળાવ પાસે પચાસ વૃક્ષો વાવ્યા હતા. આ અંગે અન્ય કોઈ વિગતો આપવામાં આવી નથી.',
      story_body: 'પંચાયતે વૃક્ષોની સંભાળ માટે યુવાનોને જવાબદારી સોંપી હતી. આ પણ વાંચો: રાજકોટમાં બીજી ઘટના બની.',
      story_publisher: 'Divya Bhaskar', story_link: 'https://www.divyabhaskar.co.in/news/example',
      frame_url: 'https://static.test/old.jpg', slides: ['https://static.test/old-s4.jpg'],
      caption: 'કાલાવડ સમાચાર', location: 'કાલાવડ', created_at: '2026-12-30T01:00:00Z',
      ...overrides,
    },
  };
}

test('export includes Kalavad Slide 2 for high-ID active and rejected posts', async () => {
  const posts = [
    { id: 5000004714, rev: 2, updated_at: 1000, item_id: 1 },
    { id: 42, rev: 1, updated_at: 1000, item_id: 2 },
  ];
  const rejected = { id: 5000004546, rev: 1, updated_at: 1000 };
  const human = { id: 5000004508, rev: 1, updated_at: 1000 };
  const d = { prepare(sql) { return { all() {
    if (sql.includes("p.status != 'rejected'")) return posts;
    if (sql.includes('AND NOT (')) return [human];
    if (sql.includes("p.status='rejected'")) return [rejected];
    return [];
  } }; } };
  const mocks = {
    fs: interop(fs), path: interop(path), crypto: interop(crypto),
    '@/lib/db': { db: () => d, listWorkspaces: () => [] },
    '@/lib/media': { MEDIA_DIR: '/tmp', imageUsable: () => true },
    '@/lib/site': { frameUrl: (id, rev, kind = 'post', ts, brand = 'kalavad') => '/at-this-time-news/frames/' + brand + '/' + id + '-' + rev + '-' + ts + '-v3' + (kind === 'post' ? '' : kind === 'reel' ? '-reel' : '-' + kind) + '.jpg' },
    '@/lib/pipeline': { slidesForPost: () => 2, postWithItem: (id) => ({ id }) },
    '@/lib/imagefix': { guaranteeImages: async () => {} },
    '@/lib/ads': { defaultAd: () => null },
    '@/lib/atm-layout.mjs': { ATM: { STYLE: 'atm1' } },
  };
  const code = ts.transpileModule(read('app/api/assets/route.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: (n) => { if (!(n in mocks)) throw new Error(n); return mocks[n]; }, process: { env: { CRON_SECRET: 'test', NEXT_PUBLIC_BASE_PATH: '/at-this-time-news' } }, Response, Number });
  const m = await (await module.exports.GET(new Request('http://test/', { headers: { authorization: 'Bearer test' } }))).json();
  for (const p of [posts[0], rejected, human]) {
    const u = '/frames/kalavad/' + p.id + '-' + p.rev + '-1000-v3-s4.jpg';
    assert.ok(m.frames.includes(u), u);
  }
  assert.ok(m.priority.some((u) => u.startsWith('/frames/kalavad/5000004714-') && u.endsWith('-s4.jpg')));
  assert.ok(m.frames.includes('/frames/kalavad/42-1-1000-v3-s4.jpg'));

  const src = read('scripts/export-static.mjs');
  const a = src.indexOf('const FIRST = new Set();');
  const b = src.indexOf('const list = [...assets]');
  assert.ok(a > 0 && b > a);
  const ctx = { manifest: m, PRIORITY: new Set(m.priority), Set };
  vm.runInNewContext(src.slice(a, b) + '\nthis.first=FIRST; this.rank=rank;', ctx);
  const detail = m.frames.find((u) => u.startsWith('/frames/kalavad/5000004714-') && u.endsWith('-s4.jpg'));
  assert.ok(ctx.first.has(detail));
  assert.ok(ctx.rank(detail) < ctx.rank('/frames/jasdan/42-1-1000-v3.jpg'));
  assert.equal(ctx.rank('/media/a.jpg'), -1);
});

test('Slide 2 keeps main-story bullets and ends with the source', async () => {
  const { resolveSlide2 } = await import('../lib/slide2.mjs');
  reset();
  const p = scenario.post;
  const c = resolveSlide2({ headline: p.headline, summary: p.summary, body: p.story_body, source: p.story_publisher, slide2: { footer: 'સ્રોત: Something else' } });
  const text = c.points.join(' ');
  assert.match(text, /પચાસ વૃક્ષો/);
  assert.match(text, /પંચાયતે/);
  assert.doesNotMatch(text, /અન્ય કોઈ વિગતો|રાજકોટમાં બીજી/);
  assert.equal(c.footer, 'સ્રોત: Divya Bhaskar');
  const custom = resolveSlide2({ headline: p.headline, slide2: { points: ['સંપાદકે લખેલી મુખ્ય સમાચારની વિગત અહીં છે.'] }, publisher: 'GSTV' });
  assert.deepEqual(custom.points, ['સંપાદકે લખેલી મુખ્ય સમાચારની વિગત અહીં છે.']);
  assert.equal(custom.footer, 'સ્રોત: GSTV');
});

test('publishing renders missing Slide 2 and refuses incomplete carousels', async (t) => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  process.env.ATUR_BRIDGE_URL = 'http://127.0.0.1:' + server.address().port;
  process.env.ATUR_BRIDGE_WORKER_SECRET = 'test-secret-for-local-tests-only';
  const originalFetch = globalThis.fetch;
  let mode = 'ok';
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith(process.env.ATUR_BRIDGE_URL)) return originalFetch(url, init);
    if (url.startsWith('https://storage.test/')) {
      const key = url.slice('https://storage.test/'.length);
      if (key.endsWith('-s2.jpg')) {
        if (mode === '404') return new Response('missing', { status: 404 });
        if (mode === 'html') return new Response('<html>not an image</html>', { status: 200 });
        if (mode === 'pending') return new Response(jpg, { status: 200 });
      }
      return new Response(scenario.files[key], { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    if (url.startsWith('https://graph.facebook.com/')) {
      graphCalls.push({ url, params: init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {} });
      if (url.includes('/media_publish')) return Response.json({ id: 'published-test' });
      if (init.method === 'GET') return Response.json({ status_code: mode === 'timeout' ? 'IN_PROGRESS' : 'FINISHED' });
      return Response.json({ id: 'container-' + graphCalls.length });
    }
    if (url.startsWith('https://static.test/')) return new Response('missing', { status: 404 });
    throw new Error('Unexpected network request: ' + url);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const { publishCarouselPost } = await import('../lib/ig-autopublish.mjs');
  const send = () => publishCarouselPost({ ...scenario.post }, { live: true, prePostGate: false, igUserId: 'test', accessToken: 'test', sleep: async () => {}, maxPolls: 1 });

  reset();
  let res = await send();
  assert.equal(res.ok, true, JSON.stringify(res));
  const children = graphCalls.filter((c) => c.params.is_carousel_item === 'true');
  assert.equal(children.length, 2);
  assert.ok(children.every((c) => c.params.image_url.startsWith('https://storage.test/')));
  assert.equal(graphCalls.filter((c) => c.params.media_type === 'CAROUSEL').length, 1);
  const files = Object.keys(scenario.files);
  assert.ok(files.some((f) => f.endsWith('-s1.jpg')));
  assert.ok(files.some((f) => f.endsWith('-s2.jpg')));

  for (mode of ['404', 'html', 'pending']) {
    reset();
    res = await send();
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'slide2_unavailable');
    assert.match(res.error, /Not published to Instagram.*Slide 2/);
    assert.equal(graphCalls.length, 0);
  }

  mode = 'ok';
  for (const change of [
    { story_publisher: '', story_link: '' },
    { story_publisher: 'Facebook', story_link: 'https://www.facebook.com/example/posts/1' },
    { summary: '', story_body: '' },
  ]) {
    reset(change);
    res = await send();
    assert.equal(res.ok, false);
    assert.match(res.error, /Not published to Instagram/);
    assert.equal(calls.includes('upload_storage'), false);
    assert.equal(graphCalls.length, 0);
  }

  reset();
  res = await publishCarouselPost({ ...scenario.post, slides: [scenario.post.frame_url] }, { live: true, prePostGate: false, rerenderBand: false, igUserId: 'test', accessToken: 'test', fetchFn: globalThis.fetch, sleep: async () => {} });
  assert.equal(res.reason, 'duplicate_slide2_url');
  res = await publishCarouselPost({ ...scenario.post, slides: [] }, { live: true, prePostGate: false, rerenderBand: false, igUserId: 'test', accessToken: 'test', fetchFn: globalThis.fetch, sleep: async () => {} });
  assert.equal(res.reason, 'missing_public_slide2_url');
  res = await publishCarouselPost({ ...scenario.post }, { live: true, prePostGate: false, rerenderBand: false, igUserId: 'test', accessToken: 'test', fetchFn: globalThis.fetch, sleep: async () => {} });
  assert.equal(res.reason, 'slide1_unavailable');
  assert.equal(graphCalls.length, 0);

  mode = 'timeout';
  reset();
  await assert.rejects(send, /two-slide carousel was not ready/);
  assert.equal(graphCalls.filter((c) => c.url.includes('/media_publish')).length, 0);
});
