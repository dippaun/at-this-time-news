import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ackRequest,
  dropRequest,
  isBusyStatus,
  noticeCopy,
  noticeHtml,
  parseNewsNote,
  readStore,
  trackRequest,
  visibleRequests,
  newsFound,
} from './deep-notice.js';

function memStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('busy statuses include queued/pending/running/in_progress', () => {
  for (const s of ['queued', 'pending', 'running', 'in_progress']) assert.equal(isBusyStatus(s), true);
  assert.equal(isBusyStatus('done'), false);
});

test('parseNewsNote reads inserted count and post ids', () => {
  const hit = parseNewsNote('Inserted 2 newest genuine stories (post IDs: 11, 12)');
  assert.equal(hit.count, 2);
  assert.deepEqual(hit.ids, [11, 12]);
  assert.equal(hit.none, false);
  const miss = parseNewsNote('Inserted 0 newest genuine stories (post IDs: )');
  assert.equal(miss.count, 0);
  assert.equal(miss.none, true);
});

test('pending fetch notice stays until OK, then stays dismissed after refresh', () => {
  const storage = memStorage();
  trackRequest({ id: 'req-1', action: 'fetch_news', status: 'queued' }, storage);
  let vis = visibleRequests(readStore(storage));
  assert.equal(vis.length, 1);
  assert.match(noticeCopy(vis[0], 'gu'), /Deep ને મોકલી/);
  assert.equal(noticeHtml(vis[0], { lang: 'gu' }).includes('data-deep-ok'), false);

  trackRequest({
    id: 'req-1',
    action: 'fetch_news',
    status: 'done',
    result_note: 'Inserted 2 newest genuine stories (post IDs: 11, 12)',
    newsCount: 2,
    headlines: ['કાલાવડમાં વરસાદ', 'ખેડૂત સહાય'],
  }, storage);
  vis = visibleRequests(readStore(storage));
  assert.equal(vis.length, 1);
  assert.equal(newsFound(vis[0]), true);
  const doneHtml = noticeHtml(vis[0], { lang: 'gu' });
  assert.match(noticeCopy(vis[0], 'gu'), /નવા કાલાવડ સમાચાર મળ્યા/);
  assert.match(doneHtml, /ઠીક છે/);
  assert.match(doneHtml, /નવા સમાચાર/);

  // Simulated refresh: store still has the unacked done request.
  vis = visibleRequests(readStore(storage));
  assert.equal(vis[0].status, 'done');

  ackRequest('req-1', storage);
  vis = visibleRequests(readStore(storage));
  assert.equal(vis.length, 0);
  trackRequest({ id: 'req-1', action: 'fetch_news', status: 'done' }, storage);
  assert.equal(visibleRequests(readStore(storage)).length, 0);
});

test('no-news completion uses a clear Gujarati empty result', () => {
  const copy = noticeCopy({
    id: 'req-2',
    action: 'fetch_news',
    status: 'done',
    result_note: 'Inserted 0 newest genuine stories (post IDs: )',
  }, 'gu');
  assert.equal(copy, 'નવા કાલાવડ સમાચાર મળ્યા નથી.');
});

test('dropping a temporary pending id does not block a later request', () => {
  const storage = memStorage();
  trackRequest({ id: 'pending-fetch-1', action: 'fetch_news', status: 'queued' }, storage);
  dropRequest('pending-fetch-1', storage);
  trackRequest({ id: 'pending-fetch-1', action: 'fetch_news', status: 'queued' }, storage);
  assert.equal(visibleRequests(readStore(storage)).length, 1);
});

test('other Deep actions show completion or error from result_note', () => {
  assert.match(noticeCopy({ action: 'update_photo', status: 'done', result_note: '' }, 'gu'), /ફોટો અપડેટ/);
  assert.match(noticeCopy({ action: 'custom', status: 'failed', result_note: 'webhook HTTP 500' }, 'gu'), /webhook HTTP 500/);
});
