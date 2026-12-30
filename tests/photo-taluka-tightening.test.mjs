import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { evaluatePrePostGate } from '../lib/prepost-ai-gate.mjs';
import { inspectPhotoCandidate } from '../lib/real-photo.mjs';
import { extractReplacementImages } from '../lib/prepost-gate-enforce.mjs';
import { matchKalavadTaluka, evaluateNewsCandidate } from '../lib/news-engine.mjs';

const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/kalavad-reel-stories.json', import.meta.url), 'utf8'));
const fx = (id) => structuredClone(fixtures.find((x) => x.post_id === id));
const GOOD = { headline_body_same_event: true, is_roundup: false, in_kalavad_taluka: true, event_place: 'કાલાવડ', category_fits: true, photo_depicts_story: true, photo_has_other_watermark: false, photo_is_generic_stock: false, reasons: [] };

function post(id, image) {
  const f = fx(id);
  return { ...f, id, story_title: f.title, story_body: f.body || f.summary, story_link: f.link,
    story_image_url: image, frame_url: 'https://example.com/s1.jpg', slides: [] };
}
function mock(answer) {
  const prompts = [];
  const fn = async (url, init = {}) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      prompts.push(JSON.parse(init.body).contents[0].parts[0].text);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }), { status: 200 });
    }
    const b = Buffer.alloc(2048, 1); b[0] = 0xff; b[1] = 0xd8;
    return new Response(b, { status: 200 });
  };
  fn.prompts = prompts;
  return fn;
}

test('5000004337 crime-scene tape is not a real article photo', async () => {
  const image = fx(5000004337).image_url;
  assert.match(image, /crime-scene/);
  assert.equal(inspectPhotoCandidate({ url: image }).usable, false);
  const v = await evaluatePrePostGate(post(5000004337, image), { fetchFn: mock(GOOD), apiKey: 'k' });
  assert.equal(v.verdict, 'photo_fail');
  assert.equal(v.allow, false);
  assert.ok(v.reasons.includes('ai_photo_generic_stock'));
});

test('AI-detected generic stock image fails even with a neutral file name', async () => {
  const fetchFn = mock({ ...GOOD, photo_is_generic_stock: true });
  const v = await evaluatePrePostGate(post(5000004771, 'https://example.com/image-123.jpg'), { fetchFn, apiKey: 'k' });
  assert.equal(v.verdict, 'photo_fail');
  assert.ok(v.reasons.includes('ai_photo_generic_stock'));
  assert.match(fetchFn.prompts[0], /photo_is_generic_stock/);
});

test('real photos of post 5000004771 and the court photo of 5000004508 still pass', async () => {
  const cases = [
    [5000004771, fx(5000004771).image_url],
    [5000004508, 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/atur/gate-5000004508-1798617572518-photo.jpg'],
  ];
  for (const [id, image] of cases) {
    assert.equal(inspectPhotoCandidate({ url: image }).usable, true);
    const v = await evaluatePrePostGate(post(id, image), { fetchFn: mock(GOOD), apiKey: 'k' });
    assert.equal(v.verdict, 'pass', JSON.stringify(v));
  }
});

test('replacement extraction takes the lead image and article-body images only', () => {
  const html = '<meta content="https://example.com/lead.jpg" property="og:image">'
    + '<div class="entry-content"><p>story</p><img data-src="/second.jpg" alt="farmers in Navagam"></div>'
    + '<div class="related-news"><img src="https://example.com/other-story.jpg"></div>';
  const images = extractReplacementImages(html, 'https://example.com/article');
  assert.deepEqual(images.map((x) => x.url), ['https://example.com/lead.jpg', 'https://example.com/second.jpg']);
});

const now = Date.now();
function candidate(id) {
  const f = fx(id);
  return { title: f.title || f.headline, summary: f.summary, body: f.body || f.summary, publisher: f.publisher, link: f.link, publishedAt: now - 3600000 };
}

test('Sajadiyali dog rescue in Lalpur taluka is rejected before a draft', () => {
  const c = candidate(5000004411);
  const byUrl = evaluateNewsCandidate(c, { now });
  assert.equal(byUrl.isNews, false);
  assert.equal(byUrl.hardFailReason, 'outside_kalavad_taluka');
  assert.ok(byUrl.reasons.includes('hard_gate:other_taluka:lalpur'), JSON.stringify(byUrl));

  const text = 'લાલપુર તાલુકાના સાજડિયાળી ગામે 70 ફૂટ ઊંડા કૂવામાં ચાર દિવસથી એક શ્વાન ફસાયેલો હતો. કાલાવડ ફાયર બ્રિગેડની ટીમે સ્થળ પર પહોંચીને ગામલોકોની મદદથી શ્વાનને સુરક્ષિત બહાર કાઢ્યો હતો.';
  const byText = evaluateNewsCandidate({ ...c, body: text, link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/dog-rescue-140135445.html' }, { now });
  assert.equal(byText.isNews, false);
  assert.ok(byText.reasons.includes('hard_gate:other_taluka:લાલપુર'), JSON.stringify(byText));
  assert.equal(matchKalavadTaluka('સાજડિયાળી ગામે શ્વાનનું રેસ્કયૂ', text).ok, false);

  const byDescription = evaluateNewsCandidate({ ...c, body: 'કૂવામાં ફસાયેલા શ્વાનને કાલાવડ ફાયર બ્રિગેડે બહાર કાઢ્યો.', articleDescription: text,
    link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/dog-rescue-140135445.html' }, { now });
  assert.equal(byDescription.isNews, false);
});

test('Navagam post 5000004771, whose article says Kalavad taluka, still passes', () => {
  const c = candidate(5000004771);
  const f = fx(5000004771);
  assert.match(c.body, /કાલાવડ તાલુકાના નવાગામ/);
  assert.equal(matchKalavadTaluka(f.headline, c.body).ok, true);
  const d = evaluateNewsCandidate({ ...c, title: f.headline }, { now });
  assert.equal(d.isNews, true, JSON.stringify(d));
});

test('a Kalavad event is kept when an incidental person lives in another taluka', () => {
  const text = 'કાલાવડ તાલુકાના શિશાંગ ગામમાં ચોરીનો ભેદ ઉકેલાયો. લાલપુર તાલુકાના રહેવાસી એક યુવકને પોલીસે પૂછપરછ માટે બોલાવ્યો.';
  assert.equal(matchKalavadTaluka('શિશાંગ ગામમાં ચોરીનો ભેદ ઉકેલાયો', text).ok, true);
  const first = 'લાલપુર તાલુકાના રહેવાસી એક યુવક અંગે પોલીસે પૂછપરછ કરી. કાલાવડ તાલુકાના શિશાંગ ગામમાં આ ઘટના બની હતી.';
  assert.equal(matchKalavadTaluka('કાલાવડમાં પોલીસે પૂછપરછ કરી', first).ok, true);
});
