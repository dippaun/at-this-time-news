import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { isNoPhotoOnlyReject } from '../lib/validator.ts';
import { evaluateNewsCandidate } from '../lib/news-engine.mjs';

const rej = (reasons, extra = {}) => JSON.stringify({ validation: { v: 3, ok: false, auto: true, reasons, ...extra } });

test('only an automatic reject whose single reason is no_photo qualifies for the AI fallback repair', () => {
  assert.equal(isNoPhotoOnlyReject('rejected', rej(['no_photo'])), true);
  assert.equal(isNoPhotoOnlyReject('rejected', rej(['no_photo', 'no_body'])), false);
  assert.equal(isNoPhotoOnlyReject('rejected', rej(['promo', 'no_photo'])), false);
  assert.equal(isNoPhotoOnlyReject('rejected', rej(['no_body'])), false);
  assert.equal(isNoPhotoOnlyReject('rejected', rej(['no_photo'], { override: true })), false);
  assert.equal(isNoPhotoOnlyReject('pending', rej(['no_photo'])), false);
  assert.equal(isNoPhotoOnlyReject('rejected', '{}'), false);
});

test('social-media sources are not verified news, so their no_photo rejects are never repaired or published', () => {
  const base = { publishedAt: Date.now() - 3600e3 };
  for (const [publisher, link] of [
    ['Facebook', 'https://www.facebook.com/some.personal.account/posts/123/'],
    ['Instagram', 'https://www.instagram.com/reel/Dhp1Rk8vf4Z/'],
  ]) {
    const d = evaluateNewsCandidate({
      title: 'કાલાવડના નવાગામ બાલકૃષ્ણ વિદ્યાલય ખાતે પાંચ દિવસીય નિઃશુલ્ક સર્વરોગ નિદાન અને સારવાર કેમ્પ યોજાયો',
      summary: 'કાલાવડના નવાગામ સ્થિત બાલકૃષ્ણ વિદ્યાલય ખાતે પાંચ દિવસીય નિઃશુલ્ક સર્વરોગ નિદાન અને સારવાર કેમ્પ યોજાયો હતો.',
      body: '', publisher, link, ...base,
    });
    assert.equal(d.isNews, false);
    assert.equal(d.hardFailReason, 'missing_verified_source');
  }
  const ok = evaluateNewsCandidate({
    title: 'કાલાવડના વ્યાજખોરી અને જમીન પચાવી પાડવાના ચકચારી કેસમાં અલ્પેશ દોંગાના સાથીદારની આગોતરા જામીન અરજી નામંજૂર',
    summary: 'કાલાવડ પોલીસ સ્ટેશનમાં નોંધાયેલા વ્યાજખોરી અને જમીન પચાવી પાડવાના કેસમાં આરોપીની આગોતરા જામીન અરજી જામનગરની સેશન્સ અદાલતે નામંજૂર કરી છે.',
    body: 'કાલાવડ પોલીસ સ્ટેશનમાં નોંધાયેલા વ્યાજખોરી અને જમીન પચાવી પાડવાના કેસમાં આરોપીની આગોતરા જામીન અરજી જામનગરની સેશન્સ અદાલતે નામંજૂર કરી છે. પોલીસે તપાસ શરૂ કરી છે.',
    publisher: 'Gujarat Samachar',
    link: 'https://www.gujaratsamachar.com/news/jamnagar/example-kalavad-story',
    ...base,
  });
  assert.equal(ok.isNews, true, JSON.stringify(ok));
});

test('discovery keeps a clean real photo as a local file and repairs verified no_photo rejects before validation', () => {
  const pipe = fs.readFileSync(new URL('../lib/pipeline.ts', import.meta.url), 'utf8');
  assert.match(pipe, /image_src='publisher'/);
  const fix = fs.readFileSync(new URL('../lib/imagefix.ts', import.meta.url), 'utf8');
  assert.match(fix, /repairNoPhotoRejects\(wsId\)/);
  assert.ok(fix.indexOf('repairNoPhotoRejects(wsId)') < fix.indexOf('validateDrafts(wsId'), 'repair runs before validation');
  assert.match(fix, /if \(decision\.isNews !== true\) continue/);
});
