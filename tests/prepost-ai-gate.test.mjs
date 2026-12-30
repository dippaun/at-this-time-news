import test from 'node:test';
import assert from 'node:assert/strict';
import { detectRoundup, contentRevision, evaluatePrePostGate, mergeValidation } from '../lib/prepost-ai-gate.mjs';

// 1x1 JPEG is too small for the loader (<1000 bytes); build a fake JPEG of 2 KB.
const fakeJpeg = () => { const b = Buffer.alloc(2048, 1); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };

function imageResponse() {
  return new Response(fakeJpeg(), { status: 200, headers: { 'content-type': 'image/jpeg' } });
}
function geminiResponse(obj, status = 200) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] }), { status });
}
const GOOD = { headline_body_same_event: true, is_roundup: false, in_kalavad_taluka: true, event_place: 'શિશાંગ', category_fits: true, photo_depicts_story: true, photo_has_other_watermark: false, photo_is_generic_stock: false, reasons: [] };

function mockFetch(answer, { geminiStatus = 200 } = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    url = String(url);
    calls.push(url);
    if (url.includes('generativelanguage.googleapis.com')) {
      if (geminiStatus !== 200) return new Response('{"error":"x"}', { status: geminiStatus });
      return geminiResponse(typeof answer === 'function' ? answer() : answer);
    }
    if (url.includes('atur-bridge')) throw new Error('bridge should not be called in unit test');
    return imageResponse();
  };
  fn.calls = calls;
  return fn;
}

const shishang = {
  id: 5000004333, rev: 2,
  headline: 'કાલાવડના શિશાંગમાં બે મકાનોમાંથી રૂ.1.25 લાખની વીજ ચોરી ઝડપાઈ',
  summary: 'કાલાવડ ગ્રામ્ય પોલીસ અને પીજીવીસીએલની સંયુક્ત ટીમે શિશાંગ ગામે વીજ ચોરી ઝડપી.',
  story_body: 'કાલાવડ તાલુકાના શિશાંગ ગામમાં બે મકાનોમાંથી રૂ.1.25 લાખની વીજ ચોરી ઝડપાઈ હતી. પોલીસે ગુનો નોંધ્યો છે.',
  caption: 'કાલાવડના શિશાંગમાં વીજ ચોરી', category: 'ક્રાઈમ', location: 'કાલાવડ',
  story_title: 'કાલાવડમાં મારામારીના આરોપીઓના મકાનેથી રૂ.1.25 લાખની વીજ ચોરી', story_link: 'https://example.com/kalavad-shishang-power-theft',
  story_image_url: 'https://example.com/photo.jpg', frame_url: 'https://example.com/s1.jpg', slides: ['https://example.com/s2.jpg'],
};

test('deterministic roundup detection catches the TV9 daily live-news page and roundup titles', () => {
  assert.equal(detectRoundup({ title: '29 ડિસેમ્બરના મહત્વના સમાચાર: અમદાવાદમાં ફરી બોમ્બ બ્લાસ્ટની ધમકી', link: 'https://tv9gujarati.com/gujarat/gujarat-live-news-today-29-december-2026-latest-weather-updates-politics-daily-breaking-new-national-international-and-sports-headlines-in-gujarati-1573736.html' }).roundup, true);
  assert.equal(detectRoundup({ title: shishang.story_title, link: shishang.story_link, headline: shishang.headline }).roundup, false);
});

test('coherent Kalavad story with matching photo passes', async () => {
  const v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch(GOOD), apiKey: 'k' });
  assert.equal(v.verdict, 'pass', JSON.stringify(v));
  assert.equal(v.allow, true);
  assert.ok(v.content_rev);
});

test('headline/body mismatch is rejected', async () => {
  const v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch({ ...GOOD, headline_body_same_event: false }), apiKey: 'k' });
  assert.equal(v.verdict, 'reject');
  assert.equal(v.allow, false);
});

test('roundup source is rejected even if Gemini says it is fine', async () => {
  const p = { ...shishang, story_title: 'આજના મહત્વના સમાચાર', story_link: 'https://tv9gujarati.com/live-news-today.html' };
  const v = await evaluatePrePostGate(p, { fetchFn: mockFetch(GOOD), apiKey: 'k' });
  assert.equal(v.verdict, 'reject');
  assert.ok(v.reasons.includes('roundup_source_title'));
});

test('lookalike village names (ડેરી dairy, નાગપુર city) and cricket are not Kalavad', async () => {
  const dairy = { ...shishang, headline: '2030 સુધી ગુજરાતને વૈશ્વિક કૃષિ હબ બનાવવાનું લક્ષ્ય, નિકાસ વધારવા સરકારની ખાસ રણનીતિ', story_body: 'ગાંધીનગરમાં ડેરી અને કૃષિ ક્ષેત્રે નિકાસ વધારવા ચર્ચા થઈ.', summary: '', location: 'ડેરી', story_title: 'ગુજરાત કૃષિ' };
  let v = await evaluatePrePostGate(dairy, { fetchFn: mockFetch(GOOD), apiKey: 'k' });
  assert.equal(v.verdict, 'reject');
  const cricket = { ...shishang, headline: 'બોર્ડર-ગાવસ્કર ટ્રોફી ભારત જીતશે, પણ કાંગારૂઓથી સાવધ રહેવું પડશે: સૌરવ ગાંગુલી', story_body: 'નાગપુરમાં ટેસ્ટ મેચ રમાશે.', summary: '', location: 'નાગપુર', story_title: 'BGT' };
  v = await evaluatePrePostGate(cricket, { fetchFn: mockFetch(GOOD), apiKey: 'k' });
  assert.equal(v.verdict, 'reject');
});

test('photo-only failure returns photo_fail, not reject', async () => {
  const v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch({ ...GOOD, photo_depicts_story: false }), apiKey: 'k' });
  assert.equal(v.verdict, 'photo_fail');
  assert.equal(v.allow, false);
  const w = await evaluatePrePostGate(shishang, { fetchFn: mockFetch({ ...GOOD, photo_has_other_watermark: true }), apiKey: 'k' });
  assert.equal(w.verdict, 'photo_fail');
});

test('fail closed: Gemini HTTP error, malformed answer, missing key and missing slide all give retry', async () => {
  let v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch(GOOD, { geminiStatus: 500 }), apiKey: 'k' });
  assert.equal(v.verdict, 'retry'); assert.equal(v.allow, false);
  v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch('not json'), apiKey: 'k' });
  assert.equal(v.verdict, 'retry');
  v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch({ headline_body_same_event: true }), apiKey: 'k' });
  assert.equal(v.verdict, 'retry');
  v = await evaluatePrePostGate(shishang, { fetchFn: mockFetch(GOOD), apiKey: '' });
  assert.equal(v.verdict, 'retry');
  const noSlide = async (url) => String(url).includes('s1.jpg') ? new Response('x', { status: 404 }) : imageResponse();
  v = await evaluatePrePostGate(shishang, { fetchFn: noSlide, apiKey: 'k' });
  assert.equal(v.verdict, 'retry');
  assert.deepEqual(v.reasons, ['final_slide1_missing']);
});

test('content revision changes when the post is edited', () => {
  const a = contentRevision(shishang);
  assert.equal(a, contentRevision({ ...shishang }));
  assert.notEqual(a, contentRevision({ ...shishang, headline: shishang.headline + ' ફેરફાર' }));
  assert.notEqual(a, contentRevision({ ...shishang, story_image_url: 'https://example.com/other.jpg' }));
  assert.notEqual(a, contentRevision({ ...shishang, caption: 'બદલાયેલ કેપ્શન' }));
});

test('validation merge keeps existing fields', () => {
  const merged = mergeValidation({ v: 3, ok: true, reasons: ['x'] }, { verdict: 'pass' });
  assert.equal(merged.v, 3); assert.equal(merged.ok, true); assert.deepEqual(merged.reasons, ['x']);
  assert.equal(merged.ai_prepost.verdict, 'pass');
  assert.deepEqual(mergeValidation(null, { verdict: 'reject' }), { ai_prepost: { verdict: 'reject' } });
});
