import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateNewsCandidate, verifyNewsSource } from '../lib/news-engine.mjs';
import { allowlistedSocialSource, resolveSocialHandle, socialHandleFromUrl } from '../lib/social-news-pages.mjs';
import { otherTalukaForEvent } from '../lib/other-taluka.mjs';

const base = { publishedAt: Date.now() - 3600e3 };
const camp = {
  title: 'કાલાવડના નવાગામ બાલકૃષ્ણ વિદ્યાલય ખાતે પાંચ દિવસીય નિઃશુલ્ક સર્વરોગ નિદાન અને સારવાર કેમ્પ યોજાયો',
  summary: 'કાલાવડના નવાગામ સ્થિત બાલકૃષ્ણ વિદ્યાલય ખાતે પાંચ દિવસીય નિઃશુલ્ક સર્વરોગ નિદાન અને સારવાર કેમ્પ યોજાયો હતો. કેમ્પમાં સેંકડો ગ્રામજનોએ નિદાન અને સારવારનો લાભ લીધો હતો.',
  body: 'કાલાવડના નવાગામ સ્થિત બાલકૃષ્ણ વિદ્યાલય ખાતે પાંચ દિવસીય નિઃશુલ્ક સર્વરોગ નિદાન અને સારવાર કેમ્પ યોજાયો હતો. કેમ્પમાં સેંકડો ગ્રામજનોએ નિદાન અને સારવારનો લાભ લીધો હતો. તબીબોએ દર્દીઓને દવાઓ આપી હતી.',
};

test('allowlisted Facebook news page is a verified source and is credited by page name', () => {
  const v = verifyNewsSource('Facebook', 'https://www.facebook.com/JKSNEWSOFFICIAL/posts/kalavad/1804828764984037/');
  assert.equal(v.ok, true);
  assert.equal(v.sourceName, 'JKS NEWS');
  const d = evaluateNewsCandidate({ ...camp, publisher: 'Facebook', link: 'https://www.facebook.com/JKSNEWSOFFICIAL/posts/kalavad/1804828764984037/', ...base });
  assert.equal(d.hardFailReason === 'missing_verified_source', false);
  assert.equal(d.sourceName, 'JKS NEWS');
});

test('allowlisted Instagram page is verified when the URL hides the handle only if the page was resolved', () => {
  const hidden = 'https://www.instagram.com/p/DhrgsedqH4L/';
  assert.equal(verifyNewsSource('Instagram', hidden).ok, false);
  const v = verifyNewsSource('Our Kalavad', hidden);
  assert.equal(v.ok, true);
  assert.equal(v.sourceName, 'Our Kalavad');
  assert.equal(verifyNewsSource('Instagram', 'https://www.instagram.com/i_love_kalavad1/p/DhQDxwCCEqS/').sourceName, 'I LOVE KALAVAD');
});

test('personal accounts, politicians, businesses and Facebook groups stay unverified', () => {
  for (const [pub, link] of [
    ['Instagram', 'https://www.instagram.com/arjunmodhwadia/p/DhsSPHnjkuY/'],
    ['Instagram', 'https://www.instagram.com/jukeganhijamnagar/reel/DhpXFpKvlbt/'],
    ['Instagram', 'https://www.instagram.com/p/DhsSPHnjkuY/'],
    ['Instagram', 'https://www.instagram.com/reel/DhpXFpKvlbt/'],
    ['Facebook', 'https://www.facebook.com/groups/627907008059108/posts/2380097579506700/'],
    ['Facebook', 'https://www.facebook.com/Dr.kantipiparava/posts/1/'],
    ['Facebook', 'https://www.facebook.com/BBCnewsGujarati/posts/1/'],
    ['JKS NEWS', 'https://www.facebook.com/groups/123/posts/456/'],
  ]) {
    const v = verifyNewsSource(pub, link);
    assert.equal(v.ok, false, link);
  }
  const d = evaluateNewsCandidate({ ...camp, publisher: 'Instagram', link: 'https://www.instagram.com/p/DhsSPHnjkuY/', ...base });
  assert.equal(d.hardFailReason, 'missing_verified_source');
});

test('allowlisted page does not bypass the Kalavad, freshness or content checks', () => {
  const link = 'https://www.facebook.com/JKSNEWSOFFICIAL/posts/x/1/';
  const old = evaluateNewsCandidate({ ...camp, publisher: 'Facebook', link, publishedAt: Date.now() - 30 * 3600e3 });
  assert.equal(old.isNews, false);
  assert.equal(old.hardFailReason, 'outside_24h_window');
  const elsewhere = evaluateNewsCandidate({
    title: 'ધ્રોલ તાલુકાના લતીપર ગામે આજી નદીના પટમાં ગેરકાયદે રેતી ખનન ઝડપાયું',
    summary: 'ધ્રોલ તાલુકાના લતીપર ગામે આજી નદીના પટમાં ગેરકાયદે રેતી ખનન ઝડપાયું છે. ભૂસ્તરશાસ્ત્ર વિભાગે પાંચ વાહનો જપ્ત કર્યા છે.',
    body: 'ધ્રોલ તાલુકાના લતીપર ગામે આજી નદીના પટમાં ગેરકાયદે રેતી ખનન ઝડપાયું છે. ભૂસ્તરશાસ્ત્ર વિભાગે પાંચ વાહનો જપ્ત કર્યા છે.',
    publisher: 'Facebook', link, ...base,
  });
  assert.equal(elsewhere.isNews, false);
});

test('handle parsing and resolution from the post page', async () => {
  assert.equal(socialHandleFromUrl('https://www.facebook.com/JKSNEWSOFFICIAL/posts/a/1/'), 'jksnewsofficial');
  assert.equal(socialHandleFromUrl('https://www.instagram.com/reel/DhpXFpKvlbt/'), '');
  assert.equal(allowlistedSocialSource('https://www.divyabhaskar.co.in/x').social, false);
  const fake = async () => ({ ok: true, text: async () => '<meta property="og:url" content="https://www.instagram.com/our_kalavad/p/DhrgsedqH4L/" />' });
  assert.equal(await resolveSocialHandle('https://www.instagram.com/p/DhrgsedqH4L/', fake), 'our_kalavad');
  const fail = async () => ({ ok: false, text: async () => '' });
  assert.equal(await resolveSocialHandle('https://www.instagram.com/p/DhsSPHnjkuY/', fail), '');
});

test('a person\'s home taluka in another state does not move a Kalavad incident out of the taluka', () => {
  const body = 'જામનગર, તા.૨: યુ.પી. જિલ્લાના ગોંડા જિલ્લાના લકક્ષપુર તાલુકાના ઉજારપુરવા ગામે રહેતા સંચીતરાજ મજીરેપ્રસાદ રાજભર એ કાલાવડ ગ્રામ્ય પોલીસ સ્ટેશનમાં જાહેર કરેલ છે કે, અંજનાબેન રે. આણંદપર ગામે પોતાના હાથે ગળાફાંસો ખાઈ જતા કાલાવડ સરકારી હોસ્પિટલે લાવતા મરણ ગયેલાનું જાહેર કરેલ છે.';
  assert.equal(otherTalukaForEvent('કાલાવાડ પંથકમાં જમવા બાબતે પતિએ ઠપકો આપતા પરિણતાનો આપઘાત', body), '');
  assert.equal(otherTalukaForEvent('સમાચાર', 'ધ્રોલ તાલુકાના લતીપર ગામે રેતી ખનન ઝડપાયું'), 'ધ્રોલ');
});
