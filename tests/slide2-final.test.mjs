import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFinalSlide2, checkSlide2Copy, deterministicSlide2Points, slide2LayoutFit } from '../lib/slide2-final.mjs';
import { resolveSlide2 } from '../lib/slide2.mjs';

const goat = {
  id: 5000004771,
  headline: 'મૂત્ર અવરોધથી પીડાતા બકરાની સ્થળ પર સર્જરી: જામનગરના હરતું-ફરતું પશુ દવાખાનાની ટીમે નવાગામમાં ટ્યુબ સિસ્ટોટોમી કરી; સારવાર નિઃશુલ્ક',
  location: 'નવાગામ',
  story_publisher: 'Divya Bhaskar',
  story_link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/jamnagar-navagam-goat-surgery-free-veterinary-treatment-mobile-clinic-140132971.html',
  slide2: null,
  story_body: 'જામનગર જિલ્લાના કાલાવડ તાલુકાના નવાગામમાં મૂત્ર અવરોધથી પીડાતા બકરાની સ્થળ પર ટ્યુબ સિસ્ટોટોમી સર્જરી કરવામાં આવી. હરતું-ફરતું પશુ દવાખાનાની ટીમે સારવાર નિઃશુલ્ક કરી હતી. પશુપાલક નવઘણભાઈનો નર બકરો 10 દિવસથી પેશાબની સમસ્યાથી પીડાતો હતો. બકરાની સ્થિતિને ધ્યાનમાં રાખીને નવઘણભાઈએ 1962 ટોલ-ફ્રી હેલ્પલાઇન પર ફોન કર્યો હતો. ફોન મળતાં જ દવાખાનાની ટીમ ગામે પહોંચી હતી. તપાસમાં બકરાને મૂત્ર અવરોધ હોવાનું સામે આવ્યું હતું. પશુચિકિત્સા અધિકારી ડૉ. શેરસિંહ રાજપૂતે પાયલટ સમીર હાલેપોત્રાના સહયોગથી સર્જરી કરી હતી. મૂત્રાશયમાં ટ્યુબ મૂકીને પેશાબના નિકાલની વ્યવસ્થા કરવામાં આવી હતી. થોડા સમય પહેલાં કાલાવડ તાલુકાના વિરવાવ ગામે પશુપાલક ગોપાલ ભરવાડના નવજાત ઘેટાંના બચ્ચાની પણ સર્જરી કરવામાં આવી હતી. બચ્ચાને જન્મજાત એટ્રેસિયા હતી, જેના કારણે તેનું ગુદાદ્વાર ખુલ્લું ન હોવાથી તે મળત્યાગ કરી શકતું ન હતું. પશુપાલકોને ખાસ અપીલ હરતું-ફરતું પશુ દવાખાનું અઠવાડિયામાં સોમવારથી શનિવાર સુધી કાર્યરત રહે છે.',
};
goat.summary = goat.story_body.slice(0, 500);

// The Slide 2 that went live on 5000004771: raw article merged into long bullets, Virvav story included.
const liveBadPoints = [
  'જામનગર જિલ્લાના કાલાવડ તાલુકાના નવાગામમાં મૂત્ર અવરોધથી પીડાતા બકરાની સ્થળ પર ટ્યુબ સિસ્ટોટોમી સર્જરી કરવામાં આવી. હરતું-ફરતું પશુ દવાખાનાની ટીમે સારવાર નિઃશુલ્ક કરી હતી. નર બકરો 10 દિવસથી પેશાબની સમસ્યાથી પીડાતો હતો પશુપાલક નવઘણભાઈનો નર બકરો 10 દિવસથી પેશાબની સમસ્યાથી પીડાતો હતો.',
  'બકરાની સ્થિતિને ધ્યાનમાં રાખીને નવઘણભાઈએ 1962 ટોલ-ફ્રી હેલ્પલાઇન પર ફોન કર્યો હતો. મૂત્રાશયમાં ટ્યુબ મૂકી નિ:શુલ્ક ઓપરેશન કરાયું ફોન મળતાં જ દવાખાનાની ટીમ ગામે પહોંચી હતી. તપાસમાં બકરાને મૂત્ર અવરોધ હોવાનું સામે આવ્યું હતું. પશુચિકિત્સા અધિકારી ડૉ. શેરસિંહ રાજપૂતે પાયલટ સમીર હાલેપોત્રાના સહયોગથી સર્જરી કરી હતી. થોડા સમય પહેલાં કાલાવડ તાલુકાના વિરવાવ ગામે પશુપાલક ગોપાલ ભરવાડના નવજાત ઘેટાંના બચ્ચાની પણ સર્જરી કરવામાં આવી હતી.',
  'પશુપાલકોને આર્થિક નુકસાનમાંથી રાહત હરતું-ફરતું પશુ દવાખાના દ્વારા ગામમાં જ આવી ગંભીર અને જટિલ પશુ સર્જરી કરવામાં આવતી હોવાથી પશુપાલકોને પશુઓને સારવાર માટે દૂરની હોસ્પિટલ સુધી લઈ જવાની મુશ્કેલી અને પરિવહન ખર્ચમાંથી રાહત મળે છે. સમયસર સારવાર અને સ્થળ પર જ સર્જરી ઉપલબ્ધ થવાથી પશુઓના જીવનનું રક્ષણ થાય છે.',
];

test('the live 5000004771 Slide 2 copy is rejected (raw article, second story, missing source)', () => {
  const c = checkSlide2Copy({ headline: goat.headline, points: liveBadPoints, footer: 'સંપૂર્ણ વિગત કૅપ્શનમાં વાંચો', body: goat.story_body, place: 'નવાગામ' });
  assert.equal(c.ok, false);
  assert.ok(c.reasons.includes('slide2_source_missing'), c.reasons.join());
  assert.ok(c.reasons.some((r) => r.startsWith('slide2_second_story')), c.reasons.join());
  assert.ok(c.reasons.includes('slide2_raw_article_text') || c.reasons.includes('slide2_point_too_long'), c.reasons.join());
});

test('derived Slide 2 (Admin preview / fallback render) is a short main-story summary with the source line', () => {
  const d = resolveSlide2({ headline: goat.headline, summary: goat.summary, body: goat.story_body, source: 'Divya Bhaskar' });
  const text = d.points.join(' ');
  assert.doesNotMatch(text, /વિરવાવ|ઘેટાંના બચ્ચા/);
  assert.equal(d.footer, 'સ્રોત: Divya Bhaskar');
  const c = checkSlide2Copy({ headline: goat.headline, points: d.points, footer: d.footer, body: goat.story_body, place: 'નવાગામ' });
  assert.equal(c.ok, true, c.reasons.join());
});

test('final Slide 2 uses the Gemini summary, drops a second-story bullet, credits the source', async () => {
  const summarize = async () => ({ ok: true, points: [
    'નવાગામમાં મૂત્ર અવરોધથી પીડાતા બકરાની સ્થળ પર ટ્યુબ સિસ્ટોટોમી સર્જરી કરવામાં આવી હતી.',
    'પશુપાલક નવઘણભાઈએ 1962 ટોલ-ફ્રી હેલ્પલાઇન પર કૉલ કર્યો હતો અને ટીમે નિઃશુલ્ક સારવાર કરી હતી.',
    'વિરવાવ ગામે નવજાત ઘેટાંના બચ્ચાની પણ સર્જરી કરવામાં આવી હતી.',
    'ડૉ. શેરસિંહ રાજપૂતે પાયલટ સમીર હાલેપોત્રાના સહયોગથી બકરાના મૂત્રાશયમાં ટ્યુબ મૂકી હતી.',
  ] });
  const r = await buildFinalSlide2(goat, { summarize });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.mode, 'gemini_summary');
  assert.equal(r.slide2.footer, 'સ્રોત: Divya Bhaskar');
  assert.ok(!r.slide2.points.some((p) => p.includes('વિરવાવ')));
  assert.ok(r.slide2.points.length >= 2);
});

test('final Slide 2 falls back to a deterministic main-story summary when Gemini fails', async () => {
  const r = await buildFinalSlide2(goat, { summarize: async () => { throw new Error('down'); } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.mode, 'deterministic_summary');
  assert.ok(!r.slide2.points.some((p) => p.includes('વિરવાવ')));
  assert.equal(r.slide2.footer, 'સ્રોત: Divya Bhaskar');
  const det = deterministicSlide2Points({ headline: goat.headline, body: goat.story_body, summary: goat.summary, place: 'નવાગામ' });
  assert.ok(det.length >= 2 && det.length <= 5);
});

test('final Slide 2 fails closed without a verified source', async () => {
  const r = await buildFinalSlide2({ ...goat, story_publisher: '', story_link: '' }, { useGemini: false });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('slide2_source_missing'));
});

test('clipped or tiny Slide 2 layout is rejected', () => {
  const long = Array.from({ length: 5 }, () => goat.story_body);
  const layout = slide2LayoutFit({ headline: goat.headline, points: long });
  const c = checkSlide2Copy({ headline: goat.headline, points: ['નવાગામમાં બકરાની સ્થળ પર સર્જરી કરવામાં આવી હતી.', 'ટીમે નિઃશુલ્ક સારવાર કરી હતી.'], footer: 'સ્રોત: Divya Bhaskar', layout });
  assert.equal(layout.fits, false);
  assert.ok(c.reasons.includes('slide2_text_clipped'));
});
