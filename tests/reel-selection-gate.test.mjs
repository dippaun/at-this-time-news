import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { selectLiveReelItems, selectVerifiedLiveReelItems } from '../lib/reel-script.mjs';
import { reelStoryTextProblem } from '../lib/reel-story-gate.mjs';
import { verifyBulletinSelection } from '../scripts/verify-reel-selection.mjs';

const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/kalavad-reel-stories.json', import.meta.url), 'utf8'));
const now = Date.now();
const pass = { verdict: 'pass', allow: true, gate_version: 2 };
function row(id, verdict) {
  const f = structuredClone(fixtures.find((x) => x.post_id === id));
  assert.ok(f, String(id));
  f.published_at = new Date(now - 3600000).toISOString();
  f.kalavad = true;
  if (verdict) f.validation = { ai_prepost: typeof verdict === 'string' ? { verdict, allow: verdict === 'pass', gate_version: 2 } : verdict };
  return f;
}
const bad = [5000004338, 5000004413, 5000004414, 5000004415];
const good = () => [row(5000004771, 'pass'), row(5000004333, 'pass')];

test('bomb-threat roundup 5000004338, Ganguly and agriculture-hub posts are refused even with a passing verdict', async () => {
  const rows = bad.map((id) => row(id, 'pass'));
  let calls = 0;
  assert.deepEqual(selectLiveReelItems(rows, now), []);
  assert.deepEqual(await selectVerifiedLiveReelItems(bad.map((id) => row(id)), now, { check: async () => { calls++; return pass; } }), []);
  assert.equal(calls, 0);
  assert.equal(reelStoryTextProblem(row(5000004338)), 'roundup');
  assert.deepEqual(selectLiveReelItems([...rows, ...good()], now).map((r) => r.post_id), [5000004771, 5000004333]);
});

test('a roundup located in Kalavad is refused', () => {
  const r = row(5000004771, 'pass');
  r.headline = 'કાલાવડના આજના મહત્વના સમાચાર';
  assert.equal(selectLiveReelItems([r], now).length, 0);
});

test('only a passing AI verdict is selectable', async () => {
  for (const v of ['reject', 'photo_fail', 'retry', 'skipped', '']) {
    const r = row(5000004771, { verdict: v, allow: false, gate_version: 2 });
    let calls = 0;
    assert.equal(selectLiveReelItems([r], now).length, 0, v);
    assert.equal((await selectVerifiedLiveReelItems([r], now, { check: async () => { calls++; return pass; } })).length, 0, v);
    assert.equal(calls, 0, 'stored non-pass verdict is not overridden');
  }
  assert.equal(selectLiveReelItems([row(5000004771)], now).length, 0);
});

test('missing verdict runs the existing AI check and selects only a pass', async () => {
  const checked = [];
  const out = await selectVerifiedLiveReelItems([row(5000004771), row(5000004333, 'pass')], now, {
    check: async (p) => { checked.push(p.id); return pass; },
  });
  assert.deepEqual(checked, [5000004771]);
  assert.deepEqual(out.map((r) => r.post_id), [5000004771, 5000004333]);
});

test('AI errors and malformed answers fail closed and do not fill the reel', async () => {
  const failed = await selectVerifiedLiveReelItems([...good().slice(0, 1), row(5000004333)], now, {
    check: async () => { throw new Error('timeout'); },
  });
  assert.deepEqual(failed.map((r) => r.post_id), [5000004771]);
  for (const check of [
    async () => null,
    async () => ({ verdict: 'retry', allow: false }),
    async () => ({ verdict: 'photo_fail', allow: false }),
  ]) {
    assert.deepEqual(await selectVerifiedLiveReelItems([row(5000004333)], now, { check }), []);
  }
  const apiError = await selectVerifiedLiveReelItems([{ ...row(5000004333), frame_url: 'https://example.com/s1.jpg' }], now, {
    apiKey: 'test',
    fetchFn: async () => { throw new Error('network down'); },
  });
  assert.deepEqual(apiError, []);
});

test('passes from before the stock-photo rule are checked again', async () => {
  const r = row(5000004771, { verdict: 'pass', allow: true, gate_version: 1 });
  let calls = 0;
  const out = await selectVerifiedLiveReelItems([r], now, { check: async () => { calls++; return { verdict: 'photo_fail', allow: false }; } });
  assert.equal(calls, 1);
  assert.deepEqual(out, []);
});

test('bulletin renderer maps local stories to Supabase and refuses missing or unverified ones', async () => {
  const rows = [...bad.map((id) => row(id, 'pass')), row(5000004771, 'pass'), row(5000004333)];
  const remote = rows.map((r) => ({ ...r, story_title: r.title, story_body: r.body, story_link: r.link, story_image_url: r.image_url }));
  const local = rows.map((r) => ({ id: r.story_id, link: r.link, title: r.title, headline: r.headline }));
  local.push({ id: 123, link: 'https://example.com/missing', title: 'કાલાવડ', headline: 'કાલાવડમાં પાણી' });
  const res = await verifyBulletinSelection({ local, remote }, { check: async () => { throw new Error('AI unavailable'); } });
  assert.deepEqual(res.map((r) => r.allow), [false, false, false, false, true, false, false]);
  const ok = await verifyBulletinSelection({ local: [local[5]], remote }, { check: async () => pass });
  assert.equal(ok[0].allow, true);
});
