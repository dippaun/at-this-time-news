import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateNewsCandidate,
  verifyNewsSource,
  matchKalavadTaluka,
  hasRealArticleBody,
  cleanPublisherName,
} from '../lib/news-engine.mjs';
import { inspectPhotoCandidate, resolveArticlePhoto } from '../lib/real-photo.mjs';
import { resolveSlide2, formatSourceLine, SLIDE2_FOOTER } from '../lib/slide2.mjs';
import { sanitizeHeadline, stripNewsBoilerplate } from '../lib/gujarati-text.mjs';
import { renderPosterDetail } from '../lib/poster-template.mjs';
import {
  isAutoPublishEnabled,
  buildCarouselPayload,
  publishCarouselPost,
  publishBatch,
} from '../lib/ig-autopublish.mjs';

const NOW = Date.parse('2026-12-27T05:00:00Z');
const RECENT = new Date(NOW - 2 * 3600 * 1000).toISOString();
const STALE = new Date(NOW - 30 * 3600 * 1000).toISOString();

// =========================================================================
// 1. DETERMINISTIC NEWS DECISION ENGINE
// =========================================================================
test('News Engine: accepts genuine fresh Kalavad taluka news with verified source and real body', () => {
  const res = evaluateNewsCandidate({
    title: 'કાલાવડના સતીયા ગામમાં જમીનના વિવાદમાં 9 શખ્સોનો હુમલો, વૃદ્ધાનું મોત',
    summary: 'કાલાવડ તાલુકાના સતીયા ગામે જમીનના જૂના વિવાદમાં બે પરિવારો વચ્ચે મારામારી થઈ હતી. વચ્ચે છોડાવવા પડેલા વૃદ્ધાને ગંભીર ઈજા થતા સારવાર દરમિયાન મૃત્યુ નીપજ્યું હતું. પોલીસે 9 શખ્સો સામે ગુનો નોંધી તપાસ શરૂ કરી છે.',
    publisher: 'Divya Bhaskar',
    link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/kalavad-satiya-land-dispute-12345.html',
    publishedAt: RECENT,
  }, { now: NOW });

  assert.equal(res.isNews, true);
  assert.ok(res.score >= 70, `expected score >= 70, got ${res.score}`);
  assert.equal(res.sourceName, 'Divya Bhaskar');
  assert.equal(res.place, 'સતીયા');
  assert.equal(res.beat, 'police_crime');
});

test('News Engine: HARD GATE drops item with missing or social-only source', () => {
  const noPub = evaluateNewsCandidate({
    title: 'કાલાવડમાં ભારે વરસાદથી ખેડૂતોને નુકસાન',
    body: 'કાલાવડ તાલુકાના અનેક ગામોમાં આજે સવારથી ભારે વરસાદ વરસ્યો છે. ખેતરોમાં પાણી ભરાઈ જતા પાકને નુકસાન થવાની ભીતિ છે.',
    publisher: '',
    link: 'https://example.com/news/1',
    publishedAt: RECENT,
  }, { now: NOW });
  assert.equal(noPub.isNews, false);
  assert.equal(noPub.hardFailReason, 'missing_verified_source');

  const insta = evaluateNewsCandidate({
    title: 'જય પટેલની રીલ, 23 ડિસેમ્બર 2026 કાલાવડ',
    body: 'કાલાવડ ખાતે આજે સવારે નવો વિડિયો શૂટ કરવામાં આવ્યો હતો અને લોકોને શેર કરવા અપીલ કરી છે.',
    publisher: 'Instagram',
    link: 'https://www.instagram.com/reel/abc123/',
    publishedAt: RECENT,
  }, { now: NOW });
  assert.equal(insta.isNews, false);
  assert.equal(insta.hardFailReason, 'missing_verified_source');
});

test('News Engine: HARD GATE enforces strict 24-hour recency window', () => {
  const stale = evaluateNewsCandidate({
    title: 'કાલાવડ માર્કેટિંગ યાર્ડમાં કપાસ અને મગફળીની મબલખ આવક',
    body: 'કાલાવડ એપીએમસીમાં આજે સવારે 5000 મણ કપાસ અને મગફળીની આવક નોંધાઈ હતી. ખેડૂતોને સારા ભાવ મળતા ખુશી જોવા મળી હતી.',
    publisher: 'Gujarat Samachar',
    link: 'https://www.gujaratsamachar.com/news/jamnagar/kalavad-yard-123',
    publishedAt: STALE,
  }, { now: NOW });
  assert.equal(stale.isNews, false);
  assert.equal(stale.hardFailReason, 'outside_24h_window');
});

test('News Engine: HARD GATE rejects non-Kalavad, Rajkot Kalavad Road, and district-wide multi-taluka roundups', () => {
  const ahmedabad = evaluateNewsCandidate({
    title: 'અમદાવાદમાં બે કોન્સ્ટેબલનો સાથીકર્મી પર જીવલેણ હુમલો',
    body: 'અમદાવાદ શહેરના સરખેજ વિસ્તારમાં પોલીસ સ્ટેશન બહાર મારામારીની ઘટના બની હતી અને પોલીસે તપાસ શરૂ કરી છે.',
    publisher: 'Divya Bhaskar',
    link: 'https://www.divyabhaskar.co.in/news/ahmedabad-123',
    publishedAt: RECENT,
  }, { now: NOW });
  assert.equal(ahmedabad.isNews, false);
  assert.equal(ahmedabad.hardFailReason, 'outside_kalavad_taluka');

  const rajkotRoad = matchKalavadTaluka('રાજકોટના કાલાવડ રોડ પર મોટા મવા પાસે નવો બ્રિજ ખુલ્લો મૂકાયો');
  assert.equal(rajkotRoad.ok, false);
  assert.equal(rajkotRoad.why, 'rajkot_kalavad_road_street');

  // Post #5000002023 regression: district-wide roundup across 4 talukas
  const roundup = matchKalavadTaluka('જામજોધપુર-જામનગર, કાલાવડ, ખંભાળિયા અને વેરાડમાં પોલીસના દરોડા');
  assert.equal(roundup.ok, false);
  assert.equal(roundup.isDistrictRoundup, true);
});

test('News Engine: HARD GATE drops repeated-headline stubs and filler-only bodies', () => {
  const stub = evaluateNewsCandidate({
    title: 'નિકાવા પાસે ટ્રક અને બાઈક વચ્ચે અકસ્માત: યુવાનનું મોત - VIDEO',
    summary: 'કાલાવડ વિસ્તારમાંથી તાજા સમાચાર: નિકાવા પાસે ટ્રક અને બાઈક વચ્ચે અકસ્માત: યુવાનનું મોત - VIDEO',
    body: '',
    publisher: 'Khabar Gujarat',
    link: 'https://khabargujarat.com/news/nikava-accident',
    publishedAt: RECENT,
  }, { now: NOW });
  assert.equal(stub.isNews, false);
  assert.equal(stub.hardFailReason, 'missing_article_body');
});

test('News Engine: penalizes and rejects promos, salon ads, and phone-number sales', () => {
  const promo = evaluateNewsCandidate({
    title: 'કાલાવડ સલૂન નેનોપ્લાસ્ટિયા ટ્રીટમેન્ટ ભવ્ય ઓપનિંગ બમ્પર ઓફર',
    body: 'કાલાવડ શહેરમાં નવું બ્યુટી પાર્લર અને સલૂન ખુલ્યું છે. 50% ડિસ્કાઉન્ટ અને બુકિંગ ચાલુ છે. વધુ માહિતી માટે સંપર્ક કરો 9876543210.',
    publisher: 'Local Web',
    link: 'https://localweb.example.in/kalavad-salon-offer',
    publishedAt: RECENT,
  }, { now: NOW });
  assert.equal(promo.isNews, false);
  assert.ok(promo.score < 55, `expected promo score < 55, got ${promo.score}`);
});

test('News Engine: cleans noisy publisher names like "GSTV Gujarati news"', () => {
  assert.equal(cleanPublisherName('GSTV Gujarati news'), 'GSTV');
  assert.equal(cleanPublisherName('Divya Bhaskar - VIDEO'), 'Divya Bhaskar');
  const v = verifyNewsSource('GSTV Gujarati news', 'https://www.gstv.in/news/kalavad-1');
  assert.equal(v.ok, true);
  assert.equal(v.sourceName, 'GSTV');
});

// =========================================================================
// 2. REAL-PHOTO-FIRST VS AI-FALLBACK LOGIC
// =========================================================================
test('Real-Photo-First: uses clean article photo directly and NEVER calls AI generator', async () => {
  let aiCalled = false;
  const fakeJpg = Buffer.alloc(16000, 0x11);
  const res = await resolveArticlePhoto({
    candidates: ['https://images.divyabhaskar.co.in/kalavad-road-accident-1200.jpg'],
    isNews: true,
    headline: 'કાલાવડ હાઈવે પર અકસ્માત',
    fetchPhoto: async () => ({ bytes: fakeJpg, contentType: 'image/jpeg', width: 1200, height: 800 }),
    generateAiFallback: async () => {
      aiCalled = true;
      return { url: 'https://ai.example/gen.jpg', bytes: fakeJpg, beat: 'accident' };
    },
  });

  assert.equal(res.mode, 'real');
  assert.equal(aiCalled, false);
  assert.equal(res.url, 'https://images.divyabhaskar.co.in/kalavad-road-accident-1200.jpg');
});

test('Real-Photo-First: falls back to AI ONLY when source photo is watermarked or missing', async () => {
  let aiCalls = 0;
  const fakeJpg = Buffer.alloc(20000, 0x22);
  const res = await resolveArticlePhoto({
    candidates: [
      'https://cdn.example.com/tv9-gujarati-watermark-logo.jpg',
      'https://cdn.example.com/site-logo-favicon.png',
    ],
    isNews: true,
    headline: 'કાલાવડમાં વરસાદ',
    generateAiFallback: async () => {
      aiCalls++;
      return { url: 'https://supabase.example/ai-ref.jpg', bytes: fakeJpg, beat: 'rain_monsoon' };
    },
  });

  assert.equal(res.mode, 'ai-fallback');
  assert.equal(aiCalls, 1);
  assert.equal(res.reason, 'fallback_source_watermarked');
  assert.equal(res.rejectedCandidates.length, 2);
});

test('Real-Photo-First: NEVER generates AI image when isNews is false', async () => {
  let aiCalled = false;
  const res = await resolveArticlePhoto({
    candidates: [],
    isNews: false,
    headline: 'Not real news',
    generateAiFallback: async () => {
      aiCalled = true;
      return { url: 'https://ai.example/should-not-run.jpg' };
    },
  });
  assert.equal(res.mode, 'skipped');
  assert.equal(aiCalled, false);
});

test('Photo Inspector: rejects low-resolution thumbnails and watermark flags', () => {
  assert.equal(inspectPhotoCandidate({ url: 'https://a.com/img.jpg', width: 200, height: 150, byteLength: 15000 }).usable, false);
  assert.equal(inspectPhotoCandidate({ url: 'https://a.com/img.jpg', width: 1200, height: 800, byteLength: 25000, watermarkFlagged: true }).isWatermarked, true);
  assert.equal(inspectPhotoCandidate({ url: 'https://a.com/img.jpg', width: 1200, height: 800, byteLength: 25000 }).usable, true);
});

// =========================================================================
// 3. SLIDE 2 SOURCE ATTRIBUTION + BOILERPLATE CLEANUP
// =========================================================================
test('Slide 2: credits main source on the last line ("સ્રોત: <Publisher>") and strips scraped boilerplate', async () => {
  assert.equal(formatSourceLine('GSTV Gujarati news'), 'સ્રોત: GSTV');
  assert.equal(formatSourceLine('Divya Bhaskar'), 'સ્રોત: Divya Bhaskar');
  assert.equal(sanitizeHeadline('નિકાવા પાસે અકસ્માત: યુવાનનું મોત - VIDEO'), 'નિકાવા પાસે અકસ્માત: યુવાનનું મોત');
  assert.equal(
    stripNewsBoilerplate('કાલાવડ વિસ્તારમાંથી તાજા સમાચાર: Summarized by AI; it may make mistakes. કાલાવડમાં ભારે વરસાદ નોંધાયો. Gujarati news'),
    'કાલાવડમાં ભારે વરસાદ નોંધાયો.'
  );

  const s2WithSource = resolveSlide2({
    headline: 'કાલાવડના છતર ગામે શિક્ષકનો વિદાય સમારોહ યોજાયો',
    summary: 'છતર તાલુકા શાળામાં 13 વર્ષ સેવા આપ્યા બાદ શિલ્પાબેન ચૌહાણની બદલી થતા ગ્રામજનોએ ભાવભીની વિદાય આપી હતી.',
    source: 'Divya Bhaskar',
  });
  assert.equal(s2WithSource.footer, 'સ્રોત: Divya Bhaskar');

  // Backwards compatibility when no source is passed
  const s2NoSource = resolveSlide2({
    headline: 'કાલાવડ સમાચાર',
    summary: 'કાલાવડ તાલુકામાં આજે વિકાસના કામોનું મુહૂર્ત કરવામાં આવ્યું હતું.',
  });
  assert.equal(s2NoSource.footer, SLIDE2_FOOTER);

  // Actually render Slide 2 PNG via Satori + Resvg to prove zero font/layout crash
  const rendered = await renderPosterDetail({
    headline: 'કાલાવડના છતર ગામે શિક્ષકનો વિદાય સમારોહ યોજાયો',
    summary: 'છતર તાલુકા શાળામાં 13 વર્ષ સેવા આપ્યા બાદ શિલ્પાબેન ચૌહાણની બદલી થતા ગ્રામજનોએ ભાવભીની વિદાય આપી હતી.',
    source: 'Divya Bhaskar',
    location: 'છતર',
    date: NOW,
  });
  assert.ok(Buffer.isBuffer(rendered.png) && rendered.png.length > 10000);
});

// =========================================================================
// 4. INSTAGRAM GRAPH API AUTO-PUBLISHER (DRY-RUN DEFAULT & DOUBLE-POST GUARD)
// =========================================================================
test('IG Auto-Publisher: defaults strictly to DRY-RUN with zero network calls', async () => {
  assert.equal(isAutoPublishEnabled({}), false);
  assert.equal(isAutoPublishEnabled({ IG_AUTOPUBLISH_ENABLED: 'false', IG_USER_ID: '123', IG_ACCESS_TOKEN: 'tok' }), false);
  assert.equal(isAutoPublishEnabled({ IG_AUTOPUBLISH_ENABLED: 'true', IG_USER_ID: '123', IG_ACCESS_TOKEN: 'tok' }), true);

  let fetchCalled = false;
  const res = await publishCarouselPost(
    {
      id: 9001,
      headline: 'કાલાવડ સમાચાર',
      caption: 'કાલાવડ સમાચાર\nસ્રોત: Divya Bhaskar',
      frame_url: 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/s1.jpg',
      slides: ['https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/s2.jpg'],
    },
    {
      env: { IG_AUTOPUBLISH_ENABLED: 'false' }, prePostGate: false, rerenderBand: false,
      fetchFn: async () => {
        fetchCalled = true;
        throw new Error('must not call network in dry-run');
      },
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.dryRun, true);
  assert.equal(fetchCalled, false);
  assert.equal(res.payload.children.length, 2);
});

test('IG Auto-Publisher: double-post guard skips already published posts', () => {
  const already = buildCarouselPayload({
    id: 9002,
    frame_url: 'https://example.com/s1.jpg',
    slides: ['https://example.com/s2.jpg'],
    caption: 'Test',
    ig_media_id: '179999999999',
  });
  assert.equal(already.ok, false);
  assert.equal(already.reason, 'already_published');
});

test('IG Auto-Publisher: live mode executes full 4-step Meta Carousel API and enforces maxPerRun', async () => {
  const calls = [];
  const publishedUpdates = [];
  let seq = 1;
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init.method });
    if (url.includes('/media_publish')) {
      return { ok: true, status: 200, json: async () => ({ id: `ig_pub_${seq++}` }) };
    }
    if (String(url).includes('/media?') && String(url).includes('fields=')) {
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    }
    if (init?.method === 'GET' && /supa\.co/.test(String(url))) {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      return { ok: true, status: 200, arrayBuffer: async () => jpeg, json: async () => ({}) };
    }
    if (init?.method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ status_code: 'FINISHED' }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: `container_${seq++}` }) };
  };

  const posts = [
    { id: 1, caption: 'Post 1', frame_url: 'https://supa.co/1-s1.jpg', slides: ['https://supa.co/1-s2.jpg'] },
    { id: 2, caption: 'Post 2', frame_url: 'https://supa.co/2-s1.jpg', slides: ['https://supa.co/2-s2.jpg'] },
  ];

  const batch = await publishBatch(posts, {
    live: true, prePostGate: false, rerenderBand: false,
    maxPerRun: 1,
    delayMs: 0,
    igUserId: '17841400000',
    accessToken: 'test_token_only',
    fetchFn: mockFetch,
    sleep: async () => {},
    onPublished: async (upd) => publishedUpdates.push(upd),
  });

  assert.equal(batch.live, true);
  assert.equal(batch.published, 1);
  assert.equal(batch.skipped, 1);
  assert.equal(publishedUpdates.length, 1);
  assert.equal(publishedUpdates[0].postId, 1);
  assert.ok(publishedUpdates[0].ig_media_id.startsWith('ig_pub_'));
  // duplicate-caption check + 2 slide image checks + 2 child containers + 1 parent carousel + 1 status poll + 1 publish = 8 calls for 1 post
  assert.equal(calls.length, 8);
});

// =========================================================================
// AUTO-APPROVE VERIFIED KALAVAD NEWS (for Instagram auto-publish)
// =========================================================================
import { isAutoApproveEnabled, decideAutoApproveStatus } from '../lib/auto-approve.mjs';

const APPROVE_NOW = Date.now();
const goodStory = () => ({
  title: 'કાલાવડના સતીયા ગામમાં જમીનના વિવાદમાં 9 શખ્સોનો હુમલો, વૃદ્ધાનું મોત',
  summary: 'કાલાવડ તાલુકાના સતીયા ગામે જમીનના જૂના વિવાદમાં બે પરિવારો વચ્ચે મારામારી થઈ હતી. વચ્ચે છોડાવવા પડેલા વૃદ્ધાને ગંભીર ઈજા થતા સારવાર દરમિયાન મૃત્યુ નીપજ્યું હતું.',
  body: 'કાલાવડ તાલુકાના સતીયા ગામે જમીનના જૂના વિવાદમાં બે પરિવારો વચ્ચે મારામારી થઈ હતી. વચ્ચે છોડાવવા પડેલા વૃદ્ધાને ગંભીર ઈજા થતા સારવાર દરમિયાન મૃત્યુ નીપજ્યું હતું. પોલીસે 9 શખ્સો સામે ગુનો નોંધી તપાસ શરૂ કરી છે.',
  caption: 'કાલાવડના સતીયા ગામમાં જમીનના વિવાદમાં 9 શખ્સોનો હુમલો, વૃદ્ધાનું મોત\n\nસ્રોત: Divya Bhaskar',
  publisher: 'Divya Bhaskar',
  link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/kalavad-satiya-land-dispute-12345.html',
  publishedAt: new Date(APPROVE_NOW - 2 * 3600 * 1000).toISOString(),
  photoMode: 'real',
  frameUrl: 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/atur/auto-1-s1.jpg',
  slide2Url: 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/posters/atur/auto-1-s2.jpg',
  slide1Bytes: 180000,
  slide2Bytes: 160000,
});
const withDecision = (s) => ({
  ...s,
  decision: evaluateNewsCandidate({ title: s.title, summary: s.summary, body: s.body, publisher: s.publisher, link: s.link, publishedAt: s.publishedAt }, { now: APPROVE_NOW }),
});
const ON = { AUTO_APPROVE_VERIFIED_NEWS: 'true' };

test('Auto-approve: flag logic (explicit true, explicit false wins, IG flag fallback)', () => {
  assert.equal(isAutoApproveEnabled({ AUTO_APPROVE_VERIFIED_NEWS: 'true' }), true);
  assert.equal(isAutoApproveEnabled({ AUTO_APPROVE_VERIFIED_NEWS: 'false', IG_AUTOPUBLISH_ENABLED: 'true' }), false);
  assert.equal(isAutoApproveEnabled({ IG_AUTOPUBLISH_ENABLED: 'true' }), true);
  assert.equal(isAutoApproveEnabled({}), false);
});

test('Auto-approve: fully verified Kalavad story with clean slides is approved', () => {
  const r = decideAutoApproveStatus(withDecision(goodStory()), ON, APPROVE_NOW);
  assert.equal(r.status, 'approved', JSON.stringify(r.reasons));
});

test('Auto-approve: disabled flag keeps verified story as draft', () => {
  const r = decideAutoApproveStatus(withDecision(goodStory()), { AUTO_APPROVE_VERIFIED_NEWS: 'false', IG_AUTOPUBLISH_ENABLED: 'true' }, APPROVE_NOW);
  assert.equal(r.status, 'draft');
});

test('Auto-approve: NEVER approves no-content queue, rejected, stale, unsourced, off-taluka, boilerplate, or failed slides', () => {
  const base = goodStory();
  const cases = {
    no_content: { ...base, queue: 'no_content' },
    rejected: { ...base, status: 'rejected' },
    stale: { ...base, publishedAt: new Date(APPROVE_NOW - 30 * 3600 * 1000).toISOString() },
    unsourced: { ...base, publisher: '', link: 'https://example.com/x' },
    rajkot_kalavad_road: {
      ...base,
      title: 'ચશ્માના વેપારી સાથે લક્ઝુરિયસ કારનો સોદો કરી રૂા. 8.75 લાખની છેતરપિંડી',
      summary: 'રાજકોટ : કારના સોદામાં છેતરપિંડીના બનાવો હવે સામાન્ય બની ગયા છે. ચશ્માની દુકાન ધરાવતા દિવ્યેશ અમૃતલાલ સાકરિયા સાથે કારનો સોદો કરી તેના જ મિત્ર જયદીપ સુરેન્દ્ર ગઢિયાએ રૂા. ૮.૭૫ લાખની ઠગાઇ કરી હતી.',
      body: 'રાજકોટ : કરણસિંહજી મેઇન રોડ પર ચશ્માની દુકાન ધરાવતા દિવ્યેશ અમૃતલાલ સાકરિયા (ઉ.વ.૫૦) સાથે કારનો સોદો કરી તેના જ મિત્ર જયદીપ સુરેન્દ્ર ગઢિયા (રહે. ડેકોરા વેસ્ટ હિલ્સ, કાલાવડ રોડ)એ રૂા. ૮.૭૫ લાખની ઠગાઇ કર્યાની રાજકોટ તાલુકા પોલીસ મથકમાં ફરિયાદ નોંધાઇ છે.',
      publisher: 'Gujarat Samachar',
      link: 'https://www.gujaratsamachar.com/news/rajkot/rs-875-lakh-fraud-13035433586',
    },
    boilerplate: { ...base, body: base.body + ' Summarized by AI; it may make mistakes.' },
    nav_leak: { ...base, body: base.body + ' English Download Mobile App Add as Google source Home E-Paper' },
    slide2_missing: { ...base, slide2Url: '' },
    dry_run_slide: { ...base, frameUrl: 'dry-run://posters/atur/x-s1.jpg' },
    render_failed: { ...base, renderFailed: true },
    branded_placeholder: { ...base, photoMode: 'branded-frame' },
  };
  for (const [name, c] of Object.entries(cases)) {
    const r = decideAutoApproveStatus(withDecision(c), ON, APPROVE_NOW);
    assert.equal(r.status, 'draft', name + ' must stay draft: ' + JSON.stringify(r.reasons));
  }
  // Even if an upstream decision wrongly says isNews, the recheck must block the Rajkot Kalavad Road story.
  const road = withDecision(cases.rajkot_kalavad_road);
  road.decision = { isNews: true, sourceName: 'Gujarat Samachar' };
  assert.equal(decideAutoApproveStatus(road, ON, APPROVE_NOW).status, 'draft');
});

test('Auto-approve: Slide 2 back side must carry full substantive content (no stub / empty back side)', () => {
  const base = goodStory();
  const stub = { ...base, slide2Points: ['કાલાવડમાં સમાચાર...'] };
  const empty = { ...base, slide2Points: [] };
  const one = { ...base, slide2Points: ['કાલાવડ તાલુકાના સતીયા ગામે જમીનના જૂના વિવાદમાં બે પરિવારો વચ્ચે મારામારી થઈ હતી.'] };
  for (const [name, c] of Object.entries({ stub, empty, one })) {
    const r = decideAutoApproveStatus(withDecision(c), ON, APPROVE_NOW);
    assert.equal(r.status, 'draft', name + ' must stay draft: ' + JSON.stringify(r.reasons));
  }
  const full = decideAutoApproveStatus(withDecision(base), ON, APPROVE_NOW);
  assert.equal(full.status, 'approved', JSON.stringify(full.reasons));
});

test('Slide 2 copy: full article body becomes complete bullets (no "..." stubs, nothing dropped)', async () => {
  const { resolveSlide2, slide2ContentCheck } = await import('../lib/slide2.mjs');
  const headline = 'કાલાવડમાં જાહેરમાં તીનપત્તીનો જુગાર રમતા બે શખ્સો ઝડપાયા, રૂ.900 રોકડ કબજે';
  const body = [
    'જામનગર: કાલાવડ તાલુકાના મીઠી વીરડી ગામે ફોરેસ્ટ કચેરી પાસે જાહેરમાં ગંજીપત્તાના પાનાં વડે તીનપત્તીનો જુગાર રમી રહેલા બે શખ્સોને કાલાવડ ટાઉન પોલીસે ઝડપી લીધા છે. પોલીસ દ્વારા બંને શખ્સો પાસેથી તથા જુગારના સ્થળેથી કુલ રૂ.900ની રોકડ અને ગંજીપત્તાનાં 52 પાનાં કબજે કરવામાં આવ્યાં છે.',
    'દરોડા દરમિયાન જુગાર રમતા રાજુભાઈ રવજીભાઈ વાઘેલા (ઉ.વ.27) અને સુનીલભાઈ ગાંડુભાઈ વાઘેલા (ઉ.વ.25), બંને રહે. મીઠી વીરડી, ભલાવડ, તા. કાલાવડને ઝડપી લેવામાં આવ્યા હતા. પોલીસને રાજુભાઈ પાસેથી રૂ.350, સુનીલભાઈ પાસેથી રૂ.400 અને જુગારના સ્થળેથી રૂ.150 મળી કુલ રૂ.900ની રોકડ મળી આવી હતી.',
    'પોલીસે બંને શખ્સો વિરુદ્ધ જુગારધારા કલમ 12 મુજબ ગુનો નોંધી આગળની તપાસ હાથ ધરી છે.',
  ].join('\n');
  const r = resolveSlide2({ headline, summary: body.slice(0, 200), body, source: 'Gujarat Samachar' });
  const joined = r.points.join(' ');
  assert.ok(r.points.length >= 3 && r.points.length <= 5, JSON.stringify(r.points));
  assert.ok(!/\.\.\./.test(joined), 'no ellipsis stubs');
  assert.ok(joined.includes('આગળની તપાસ હાથ ધરી છે'), 'last sentence kept');
  assert.ok(joined.includes('ગંજીપત્તાનાં 52 પાનાં કબજે કરવામાં આવ્યાં છે'), 'truncated summary sentence restored from body');
  assert.ok(joined.includes('રૂ.350, સુનીલભાઈ'), 'amount list not split');
  assert.equal(slide2ContentCheck(r.points).ok, true);
});

test('Slide layout: shared ATM layout auto-fits Gujarati headline/bullets without clipping containers', async () => {
  const { atmDetailTree, atmPostTree } = await import('../lib/atm-layout.mjs');
  const headline = 'કાલાવડમાં જાહેરમાં તીનપત્તીનો જુગાર રમતા બે શખ્સો ઝડપાયા, રૂ.900 રોકડ કબજે';
  const points = JSON.parse('["કાલાવડ તાલુકાના મીઠી વીરડી ગામે ફોરેસ્ટ કચેરી પાસે જાહેરમાં તીનપત્તીનો જુગાર રમતા બે શખ્સોને કાલાવડ ટાઉન પોલીસે ઝડપી લીધા છે.","પોલીસે બંને શખ્સો પાસેથી તથા જુગારના સ્થળેથી કુલ રૂ.900ની રોકડ અને ગંજીપત્તાનાં 52 પાનાં કબજે કર્યા છે.","ઝડપાયેલા બંને આરોપીઓ રહે. મીઠી વીરડી, ભલાવડ, તા. કાલાવડના છે; પોલીસે પંચો સાથે સ્થળ પર દરોડો પાડ્યો હતો.","પોલીસે બંને શખ્સો વિરુદ્ધ જુગારધારા કલમ 12 મુજબ ગુનો નોંધી આગળની તપાસ હાથ ધરી છે."]');
  const flat = [];
  const walk = (n) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(walk); if (n.props) { flat.push(n.props); walk(n.props.children); } };
  walk(atmDetailTree({ headline, points, band: 'x', bandH: 270, location: 'કાલાવડ' }));
  const head = flat.find((p) => p.children === headline);
  assert.ok(head, 'headline node');
  assert.equal(head.style.lineClamp, undefined, 'headline not line-clamped');
  assert.equal(head.style.flexShrink, 0, 'headline never shrunk by flexbox');
  assert.ok(head.style.lineHeight >= 1.4, 'generous Gujarati line-height');
  assert.ok(head.style.paddingBottom >= 4, 'bottom pad for matras');
  walk(atmPostTree({ headline, band: 'x', bandH: 270, location: 'કાલાવડ' }));
  const h1 = flat.filter((p) => p.children === headline);
  assert.ok(h1.every((p) => p.style.lineClamp === undefined && p.style.lineHeight >= 1.4));
});
