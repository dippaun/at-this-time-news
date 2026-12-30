
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateNewsCandidate, matchKalavadTaluka } from '../lib/news-engine.mjs';
import { stripNewsBoilerplate } from '../lib/gujarati-text.mjs';
import { brandingUrlHint, checkSourcePhotoBranding } from '../lib/photo-branding.mjs';
import { compareIncidents } from '../scripts/published-incident-dedupe.mjs';
import { buildSubjectPrompt, chooseTopicBeat } from '../lib/ai-photo-subject.mjs';
import { extractMainArticle, bulletsStayOnStory } from '../lib/slide2-summary.mjs';

const recent = Date.now() - 3600e3;
const gangulyTitle = 'બોર્ડર-ગાવસ્કર ટ્રોફી ભારત જીતશે, પણ કાંગારૂઓથી સાવધ રહેવું પડશે: સૌરવ ગાંગુલી';
const gangulyCaption = '...છેલ્લું અપડેટ : 29 Dec 2026, 19:56 • 1 મિનિટ વાંચન સમય ભારતના પૂર્વ કેપ્ટન સૌરવ ગાંગુલીને વિશ્વાસ છે કે શુભમન ગિલની કેપ્ટનશીમાં ટીમ ઈન્ડિયા બોર્ડર-ગાવસ્કર ટ્રોફી જીતશે. 21 જાન્યુઆરીથી નાગપુરમાં શરૂ થનારી પાંચ ટેસ્ટની આ સિરીઝ WTC ફાઈનલ માટે અત્યંત મહત્વપૂર્ણ છે.';

test('rejects the Nagpur Ganguly cricket story even though Nagpur is a Kalavad village name', () => {
  const km = matchKalavadTaluka(gangulyTitle, gangulyCaption);
  assert.equal(km.ok, false);
  const d = evaluateNewsCandidate({ title: gangulyTitle, summary: gangulyCaption, body: gangulyCaption, caption: gangulyCaption, publisher: 'GSTV', link: 'https://www.gstv.in/news/sports/india-will-win-border-gavaskar-trophy-but-beware-of-kangaroos-sourav-ganguly', publishedAt: recent });
  assert.equal(d.isNews, false);
  assert.equal(d.hardFailReason, 'outside_kalavad_taluka');
});

test('rejects statewide Gujarat agriculture-hub story tagged Deri', () => {
  const title = '2030 સુધી ગુજરાતને વૈશ્વિક કૃષિ હબ બનાવવાનું લક્ષ્ય, નિકાસ વધારવા સરકારની ખાસ રણનીતિ';
  const body = 'ગુજરાતને હેલ્થ અને કૃષિ ક્ષેત્રે વૈશ્વિક સ્તરે નવી ઓળખ અપાવવા રાજ્ય સરકાર દ્વારા વાઇબ્રન્ટ ગુજરાત અંતર્ગત વિશેષ આયોજન કરવામાં આવ્યું છે. ડેરી, મત્સ્યપાલન અને સિંચાઈ પ્રોજેક્ટ પર ભાર મૂકાશે.';
  const km = matchKalavadTaluka(title, body);
  assert.equal(km.ok, false);
});

test('rejects Ahmedabad roundup that mentions dairy directors', () => {
  const title = '29 ડિસેમ્બરના મહત્વના સમાચાર: અમદાવાદમાં ફરી બોમ્બ બ્લાસ્ટની ધમકી, AMC અને CM ઓફિસને ઉડાવવાની ચેતવણી';
  const body = 'સાબરડેરીના વહીવટને લઈને મહત્વના સમાચાર સામે આવ્યા છે. બેઠક પહેલાં જ ડેરીના ડિરેક્ટરો કોર્ટના દ્વારે પહોંચ્યા.';
  assert.equal(matchKalavadTaluka(title, body).ok, false);
});

test('rejects Lalpur taluka dog rescue even when Kalavad fire brigade is mentioned', () => {
  const title = 'સાજડિયાળી ગામે 70 ફૂટ ઊંડા કૂવામાંથી શ્વાનનું રેસ્કયૂ';
  const body = 'લાલપુર તાલુકાના સાજડિયાળી ગામે ખેતરના 60થી 70 ફૂટ ઊંડા કૂવામાં ચાર દિવસથી ફસાયેલા શ્વાનને કાલાવડ ફાયર બ્રિગેડ અને લાલપુરની પશુ ચિકિત્સક ટીમે બહાર કાઢ્યો.';
  assert.equal(matchKalavadTaluka(title, body).ok, false);
});

test('still accepts genuine Kalavad village news', () => {
  const d = evaluateNewsCandidate({
    title: 'કાલાવડના સતીયા ગામમાં જમીનના વિવાદમાં 9 શખ્સોનો હુમલો, વૃદ્ધાનું મોત',
    summary: 'કાલાવડ તાલુકાના સતીયા ગામે જમીનના જૂના વિવાદમાં બે પરિવારો વચ્ચે મારામારી થઈ હતી. વચ્ચે છોડાવવા પડેલા વૃદ્ધાને ગંભીર ઈજા થતા સારવાર દરમિયાન મૃત્યુ નીપજ્યું હતું. પોલીસે 9 શખ્સો સામે ગુનો નોંધી તપાસ શરૂ કરી છે.',
    publisher: 'Divya Bhaskar',
    link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/news/kalavad-satiya-land-dispute-12345.html',
    publishedAt: recent,
  });
  assert.equal(d.isNews, true);
});

test('strips last-updated and reading-time boilerplate', () => {
  const out = stripNewsBoilerplate('છેલ્લું અપડેટ : 29 Dec 2026, 19:56 • 1 મિનિટ વાંચન સમય ભારતના પૂર્વ કેપ્ટન સૌરવ');
  assert.equal(out.includes('છેલ્લું અપડેટ'), false);
  assert.equal(out.includes('વાંચન સમય'), false);
  assert.match(out, /ભારતના પૂર્વ કેપ્ટન/);
});

test('URL hints reject agency and channel graphic filenames', () => {
  assert.equal(brandingUrlHint('https://cdn.example.com/ani-photo.jpg').reject, true);
  assert.equal(brandingUrlHint('https://demoadmin.gstv.in/media-files/media/2026/12/29/ganguly-jacket_x9MQkKcr1798543677_w1200.jpg').reject, true);
});

test('no-content queue skips the branding vision check', async () => {
  const v = await checkSourcePhotoBranding({ url: 'https://example.com/photo.jpg', skip: true });
  assert.equal(v.skipped, true);
  assert.equal(v.reject, false);
});

test('cross-outlet Ganguly stories are duplicates', () => {
  const a = { title: gangulyTitle, body: gangulyCaption, place: 'નાગપુર' };
  const b = { title: "BGT પહેલા ટીમ ઈન્ડિયાને સૌરવ ગાંગુલીએ ચેતવણી આપી, કહ્યું- 'ઘરઆંગણે પણ ઓસ્ટ્રેલિયાને હળવાશથી ન લો'", body: 'ભૂતપૂર્વ ભારતીય કેપ્ટન સૌરવ ગાંગુલીએ જાન્યુઆરીમાં બોર્ડર-ગાવસ્કર ટ્રોફી (BGT) પહેલા શુભમન ગિલની આગેવાની હેઠળની ભારતીય ટીમને સ્પષ્ટ ચેતવણી આપી છે. બોર્ડર-ગાવસ્કર ટ્રોફી 21 જાન્યુઆરીથી નાગપુરમાં શરૂ થશે.', place: 'નાગપુર' };
  assert.equal(compareIncidents(a, b).duplicate, true);
});

test('agriculture fallback prompt asks for farms and bans temples', () => {
  const title = '2030 સુધી ગુજરાતને વૈશ્વિક કૃષિ હબ બનાવવાનું લક્ષ્ય, નિકાસ વધારવા સરકારની ખાસ રણનીતિ';
  assert.equal(chooseTopicBeat(title, 'કેરી અને જીરું નિકાસ'), 'agriculture_farmer');
  const prompt = buildSubjectPrompt(title, 'કેરી નિકાસ');
  assert.match(prompt, /farm/i);
  assert.match(prompt, /Do NOT show a temple/);
});

test('main article extraction drops related-news tails', () => {
  const text = 'કાલાવડના સતીયા ગામમાં જમીન વિવાદ થયો હતો અને પોલીસે તપાસ શરૂ કરી છે. ગ્રામજનોએ શાંતિ જાળવવા અપીલ કરી હતી.\nઆ પણ વાંચો: બીજા શહેરના સમાચાર';
  const main = extractMainArticle(text, 'સતીયા');
  assert.equal(main.includes('આ પણ વાંચો'), false);
  assert.match(main, /સતીયા/);
});

test('slide 2 bullet check flags people not in the story', () => {
  const r = bulletsStayOnStory(['મુંબઈના અભિનેતાએ જાહેરાત કરી'], 'કાલાવડના સતીયા ગામમાં વિવાદ', 'કાલાવડના સતીયા ગામમાં જમીન વિવાદ થયો હતો');
  assert.equal(r.ok, false);
});
