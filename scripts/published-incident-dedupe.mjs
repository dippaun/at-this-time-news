// Conservative cross-outlet matching against stories recently published to Instagram.
import fs from 'node:fs';
import { stripRelatedNewsTail } from '../lib/gujarati-text.mjs';

export const PUBLISHED_INCIDENT_DAYS = 5;
const model = JSON.parse(fs.readFileSync(new URL('../config/kalavad-news-engine.json', import.meta.url), 'utf8'));

export function normalizeNews(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/[\u200c\u200d]/g, '')
    .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - 0x0ae6))
    .toLowerCase()
    .replace(/\s*[-–—|]\s*(?:divya bhaskar|gujarat samachar|sandesh|tv9 gujarati|abp asmita|vtv gujarati|gstv|zee 24 kalak|news18 gujarati|akila news|khabar gujarat|my samachar|abtak media|rakhewal daily|gujarat post)\s*$/i, '')
    .replace(/ી/g, 'િ')
    .replace(/ૂ/g, 'ુ')
    .replace(/ી/g, 'િ')
    .replace(/ई/g, 'इ')
    .replace(/ળ/g, 'લ')
    .replace(/વૃઘ્ધ/g, 'વૃદ્ધ');
}
const N = normalizeNews;
const esc = (s) => s.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
const R = (pattern) => new RegExp(N(pattern), 'u');

const BROAD = new Map();
for (const a of [...(model.kalavad_aliases || []), 'kalavad']) BROAD.set(N(a), 'broad:kalavad');
BROAD.set(N('જામનગર'), 'broad:jamnagar');
BROAD.set('jamnagar', 'broad:jamnagar');
for (const p of model.other_places || []) if (!BROAD.has(N(p))) BROAD.set(N(p), 'broad:' + N(p));

const PLACES = new Map();
for (const v of model.villages || []) {
  const key = N(v.en).replace(/\s+/g, '');
  for (const alias of [v.gu, v.en]) if (alias) PLACES.set(N(alias), key);
}
for (const [a, b] of [
  ['ચમન ટેકરી', 'chaman-tekri'], ['કુંભનાથપરા', 'kumbhnathpara'], ['શિશાંગ', 'shishang'],
]) PLACES.set(N(a), b);
for (const [a, b] of BROAD) if (!PLACES.has(a)) PLACES.set(a, b);

const SUFFIX = N('(?:માં|ના|ની|નું|નુ|નો|ને|થી|એ|ેથી|થી|માંથી|માંની|માંના|માંનું|ની|પર|તરફ)?');
const WORD = '[\\u0A80-\\u0AFFa-zA-Z0-9]';
const aliasEntries = [...PLACES.entries()].sort((a, b) => b[0].length - a[0].length);
const aliasRe = new RegExp('(?<!' + WORD + ')(?:' + aliasEntries.map(([a]) => a.split(/\s+/).map(esc).join('\\s*')).join('|') + ')' + SUFFIX + '(?!' + WORD + ')', 'gu');
const compactPlaces = new Map([...PLACES].map(([a, b]) => [a.replace(/\s+/g, ''), b]));

function canonicalKnown(token) {
  const compact = token.replace(/\s+/g, '');
  if (compactPlaces.has(compact)) return compactPlaces.get(compact);
  const suffixes = ['માંથી', 'માંની', 'માંના', 'માંનું', 'માં', 'ના', 'ની', 'નું', 'નુ', 'નો', 'ને', 'થી', 'એ', 'ેથી', 'પર', 'તરફ'].map(N);
  for (const s of suffixes) {
    if (compact.endsWith(s) && compactPlaces.has(compact.slice(0, -s.length))) return compactPlaces.get(compact.slice(0, -s.length));
  }
  return null;
}

const NOT_VILLAGE = new Set(['આ', 'તે', 'તેમના', 'પોતાના', 'એક', 'અન્ય', 'આખા', 'સમગ્ર', 'અનેક', 'ઘણા', 'કેટલાક', 'તાલુકાના', 'જિલ્લાના', 'નજીકના', 'આસપાસના', 'નાના', 'મોટા', 'દરેક', 'ઉક્ત', 'સદર', 'જે', 'the', 'nearby'].map(N));

function extractPlaces(text) {
  const t = N(text);
  const found = [];
  for (const m of t.matchAll(aliasRe)) {
    const key = canonicalKnown(m[0]);
    if (key) found.push({ key, index: m.index });
  }
  // Villages absent from the saved vocabulary: "<name> ગામમાં".
  const dyn = new RegExp(N('(?:^|[\\s,:;(-])([\\u0A80-\\u0AFF]{3,})\\s+ગામ(?:માં|ની|ના|નું|નુ|નો|ે|ેથી|ે|થી)?(?![\\u0A80-\\u0AFF])'), 'gu');
  for (const m of t.matchAll(dyn)) {
    let name = m[1];
    if (name.endsWith(N('ના')) && canonicalKnown(name)) continue;
    if (NOT_VILLAGE.has(name) || canonicalKnown(name)) continue;
    // Skip unknown adjectival connectors.
    if (name.endsWith(N('તાલુકા'))) continue;
    found.push({ key: 'village:' + name, index: m.index });
  }
  return found.sort((a, b) => a.index - b.index).map((x) => x.key);
}
const specific = (arr) => arr.filter((p) => !p.startsWith('broad:'));
const uniq = (arr) => [...new Set(arr)];

function leadingBody(text, max = 1100) {
  return stripRelatedNewsTail(String(text || '')).slice(0, max);
}

function primaryPlaces(doc) {
  const titlePlaces = extractPlaces(doc.title);
  const ts = uniq(specific(titlePlaces));
  if (ts.length) return { places: ts, specific: true };
  const meta = uniq(specific(extractPlaces(doc.place)));
  const lead = leadingBody(doc.body, 450);
  const ls = uniq(specific(extractPlaces(lead)));
  // Prefer the first specific location in the opening paragraph, which normally names where it happened.
  if (meta.length && ls.includes(meta[0])) return { places: [meta[0]], specific: true };
  if (ls.length) return { places: [ls[0]], specific: true };
  if (meta.length) return { places: [meta[0]], specific: true };
  const broad = uniq([...titlePlaces, ...extractPlaces(doc.place), ...extractPlaces(lead)].filter((p) => p.startsWith('broad:')));
  return { places: broad, specific: false };
}

function samePlace(a, b) {
  const pa = a.where;
  const pb = b.where;
  if (pa.specific && pb.specific) {
    const common = pa.places.filter((p) => pb.places.includes(p));
    return common.length ? { ok: true, broad: false, places: common } : { ok: false };
  }
  if (pa.specific !== pb.specific) {
    // One outlet may name only the town. Require the other article's opening text to identify the same village.
    const sp = pa.specific ? pa : pb;
    const op = pa.specific ? b : a;
    const otherText = extractPlaces(op.title + ' ' + leadingBody(op.body, 700));
    const common = sp.places.filter((p) => otherText.includes(p));
    if (common.length) return { ok: true, broad: false, places: common };
    return { ok: false };
  }
  const common = pa.places.filter((p) => pb.places.includes(p));
  return common.length ? { ok: true, broad: true, places: common } : { ok: false };
}

// Synonyms across outlets. Each group contributes at most one feature.
const CONCEPTS = {
  land: 'જમીન|જમિન|ખેતર|\\bland\\b',
  dispute: 'વિવાદ|તકરાર|ઝઘડ|મામલો|મામલે|મામલા|\\bdispute\\b',
  death: 'મોત|મૃત્યુ|અવસાન|દેહાંત|જીવ ગયો|જાન ગયા|મૃત\\b|\\bdead\\b|\\bdeath\\b|\\bkilled\\b|\\bdied\\b',
  elderly: 'વૃદ્ધ|વડીલ|ઘરડ|\\belderly\\b|\\bold woman\\b',
  mother: 'માતા|માતુશ્રી|\\bmother\\b',
  son: 'પુત્ર|દીકર|\\bson\\b',
  attack: 'હુમલ|મારામારી|માર માર|ધક્ક|ધકક|હુલ્લડ|હુલ્લડ|\\battack|\\bassault',
  intervene: 'વચ્ચે પડ|છોડાવ|\\binterven',
  donated: 'બક્ષિસ|બક્ષીસ|ભેટમાં|દાનમાં',
  gambling: 'જુગાર|તીનપત્તી|તિનપત્તી|ગંજીપ|\\bgambling\\b',
  drugs: 'ગાંજ|ચરસ|નશીલ|ડ્રગ્સ|એનડીપીએસ|\\bdrugs\\b|\\bganja\\b',
  electricity: 'વીજળી|વીજ|\\belectricity\\b',
  theft: 'ચોરી|ચોરી|ચોર|લૂંટ|\\btheft\\b|\\brobbery\\b',
  fire: 'આગ લાગ|આગથી|આગમાં|આગ|ભીષણ આગ|\\bfire\\b',
  accident: 'અકસ્માત|અડફેટ|ટક્કર|અથડા|\\baccident\\b|\\bcollision\\b',
  truck: 'ટ્રક|ટેન્કર|ડમ્પર|\\btruck\\b',
  bike: 'બાઈક|બાઇક|બાઇક|મોટરસાઇકલ|મોટરસાઈકલ|સ્કૂટી|સ્કૂટર|\\bbike|\\bmotorcycle',
  car: 'કાર|\\bcar\\b',
  highway: 'હાઈવે|હાઇવે|હાઈવે|\\bhighway\\b',
  school: 'શાળા|શાલા|નિશાળ|\\bschool\\b',
  teacher: 'શિક્ષક|આચાર્ય|પ્રિન્સિપાલ|\\bteacher\\b|\\bprincipal\\b',
  farewell: 'વિદાય|બદલી|\\bfarewell\\b',
  pond: 'તળાવ|\\bpond\\b|\\blake\\b',
  water: 'પાણી|\\bwater\\b',
  shortage: 'અછત|તંગી|\\bshortage\\b',
  sports: 'રમત ગમત|રમતગમત|\\bsports\\b',
  children: 'બાળક|ભૂલક|વિદ્યાર્થી|\\bchild|\\bstudent',
  encroachment: 'દબાણ',
  prime: 'વડાપ્રધાન|પીએમ|\\bprime minister\\b',
  leopard: 'દીપડ|સિંહ|\\bleopard\\b',
  rain: 'વરસાદ|\\brain\\b',
  road: 'રસ્ત|માર્ગ|રોડ|\\broad\\b',
  crop: 'પાક|ખેડૂત|\\bfarmer|\\bcrop',
  temple: 'મંદિર|\\btemple\\b',
};
const conceptRes = Object.entries(CONCEPTS).map(([k, p]) => [k, R(p)]);

const STOP = new Set(('કાલાવડ જામનગર ગુજરાત સૌરાષ્ટ્ર વિસ્તાર વિસ્તારમાંથી તાજા સમાચાર ગામ ગામમાં ગામે ગામની ગામના ગામનું તાલુકા તાલુકાના તાલુકામાં તાલુકાની જિલ્લા જિલ્લાના જીલ્લાના પોલીસ પોલીસે પોલીસને ગ્રામ્ય સામે દ્વારા સહિત તેમજ અને અથવા માટે દરમિયાન બાદ પછી થયું થયો થયા થઈ થતા થતાં કર્યું કર્યો કરી કરવામાં આવ્યો આવી આવ્યું હતું હતો હતી છે હોય થયેલો બનાવ ઘટના અંગે એક આ તે તેના તેમના પરથી માંથી સુધી નજીક આજે ગઈકાલે કરુણ શખ્સો શખ્સ વ્યક્તિ યુવક યુવાન લોકો ઝડપાયા ઝડપી પાડ્યા પકડાયા ફરિયાદ ફરીયાદ ગુનો ગુના દાખલ નોંધાયા સ્રોત આજ કાર્યવાહી જાહેરમાં શહેર શહેરમાં ' +
 'the a an in on at of to and for from with after by is was are news kalavad jamnagar gujarat village police').split(/\s+/).map(N));

const FOLLOWUPS = {
  arrest: 'ધરપકડ|કસ્ટડી|રિમાન્ડ|\\barrest|\\bcustody\\b',
  court: 'કોર્ટ|અદાલત|જામીન|જામિન|ચાર્જશીટ|ચાર્જશીટ|સજા|દોષિત|\\bcourt\\b|\\bbail\\b|\\bsentenc|\\bchargesheet\\b',
  compensation: 'વળતર|આર્થિક સહાય|સહાય જાહેર|મદદ જાહેર|વીમા|\\bcompensation\\b',
  protest: 'વિરોધ|આંદોલન|ધરણા|ધરણાં|હડતાલ|\\bprotest\\b',
  funeral: 'અંતિમ સંસ્કાર|અંતિમવિધિ|અંત્યેષ્ટિ|બેસણું|શોકસભા|શ્રદ્ધાંજલિ|\\bfuneral\\b',
  settlement: 'સમાધાન|પતાવટ|\\bsettlement\\b',
  inquiry: 'ચુસ્ત તપાસ|ઉચ્ચ સ્તરીય તપાસ|એસઆઈટી|એસઆઇટી|સસ્પેન્ડ|નિલંબિત|તપાસ ટીમ|\\bsuspended\\b',
  rescue: 'બચાવી લેવા|સફળતાપૂર્વક બચાવ|રજા આપવામાં|હોસ્પિટલમાંથી રજા|\\bdischarged\\b|\\brescued\\b',
  death: 'મોત|મૃત્યુ|અવસાન|\\bdied\\b|\\bdeath\\b',
  completion: 'કામ પૂર્ણ|પૂર્ણ થયું|ઉદ્ઘાટન|ખાતમુહૂર્ત|ચાલુ કરાયું|\\binaugurat|\\bcompleted\\b',
  separate: 'ફરી એક|ફરીથી|અન્ય બનાવ|બીજી ઘટના|બીજો બનાવ|નવો બનાવ|નવી ઘટના|અલગ બનાવ|\\banother incident\\b',
};
const followRes = Object.entries(FOLLOWUPS).map(([k, p]) => [k, R(p)]);

function stem(w) {
  if (!/[\u0A80-\u0AFF]/.test(w)) return w;
  const suffixes = ['ઓને', 'ઓની', 'ઓના', 'ઓનું', 'માંથી', 'માં', 'ના', 'ની', 'નું', 'નુ', 'નો', 'ને', 'થી', 'ઓ'].map(N);
  for (const s of suffixes) if (w.length - s.length >= 4 && w.endsWith(s)) { w = w.slice(0, -s.length); break; }
  return w;
}

function features(text) {
  let t = N(text).replace(/https?:\/\/\S+/g, ' ');
  const out = new Set();
  for (const [k, re] of conceptRes) {
    // Fire and car are short strings; require whole-word starts to avoid unrelated substrings.
    if (k === 'fire' || k === 'car') {
      const words = k === 'fire' ? new Set(['આગ', 'આગથી', 'આગમાં', 'આગનું', 'આગની', 'fire', 'fires'].map(N)) : new Set(['કાર', 'કારને', 'કારની', 'કારનો', 'કારમાં', 'કારથી', 'car'].map(N));
      if (t.split(/[^\p{L}\p{M}\p{N}]+/u).some((w) => words.has(w))) out.add('#' + k);
    } else if (re.test(t)) out.add('#' + k);
  }
  t = t.replace(aliasRe, ' ');
  for (let w of t.split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (!w || w.length < 3 || /^\d+$/.test(w) || STOP.has(w)) continue;
    w = stem(w);
    if (STOP.has(w)) continue;
    const concept = conceptRes.find(([k, re]) => k !== 'fire' && k !== 'car' && re.test(w));
    if (concept) continue;
    out.add(w);
  }
  return out;
}

const NUMBER_WORDS = new Map(Object.entries({
  'એક': '1', 'બે': '2', 'ત્રણ': '3', 'ચાર': '4', 'પાંચ': '5', 'છ': '6', 'સાત': '7', 'આઠ': '8', 'નવ': '9', 'દસ': '10',
  'one': '1', 'two': '2', 'three': '3', 'four': '4', 'five': '5', 'six': '6', 'seven': '7', 'eight': '8', 'nine': '9', 'ten': '10',
}).map(([a, b]) => [N(a), b]));

function peopleCount(title) {
  const t = N(title);
  const words = t.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  for (let i = 0; i < words.length - 1; i++) {
    const n = /^\d+$/.test(words[i]) ? words[i] : NUMBER_WORDS.get(words[i]);
    if (n && R('^(?:શખ્સ|વ્યક્તિ|યુવક|યુવાન|આરોપી|બાળક|મહિલા|લોકો|ખેડૂત|કિશોર|people|men|youth|accused)').test(words[i + 1])) return n;
  }
  return null;
}
function names(title) {
  return new Set(N(title).split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => N(w).length >= 4 && R('(?:ભાઈ|ભાઇ|બેન|સિંહ)(?:ના|ની|નું|નો|ને|એ)?$').test(w))
    .map((w) => w.replace(R('(?:ના|ની|નું|નો|ને)$'), '')));
}
const intersect = (a, b) => [...a].filter((x) => b.has(x));
function overlap(a, b) {
  const common = intersect(a, b);
  return {
    common,
    count: common.length,
    min: common.length / Math.max(1, Math.min(a.size, b.size)),
    dice: (2 * common.length) / Math.max(1, a.size + b.size),
  };
}

function prepare(raw) {
  const title = String(raw.title ?? raw.headline ?? '').trim();
  const body = leadingBody(raw.body ?? raw.excerpt ?? raw.summary ?? '', 1400);
  const allTitles = uniq([title, ...(Array.isArray(raw.altTitles) ? raw.altTitles : [])].filter(Boolean).map(String));
  const doc = { title, body, place: String(raw.place || '') };
  doc.where = primaryPlaces(doc);
  doc.titleFeatures = allTitles.map(features);
  doc.leadFeatures = features(title + ' ' + leadingBody(body, 750));
  return doc;
}

function publishedTime(p) {
  const v = p.ig_published_at ?? p.published_at ?? p.recorded_at;
  const t = new Date(v ?? '').getTime();
  return Number.isFinite(t) ? t : null;
}

export function compareIncidents(candidate, published) {
  const a = candidate.where ? candidate : prepare(candidate);
  const b = published.where ? published : prepare(published);
  const loc = samePlace(a, b);
  if (!loc.ok) return { duplicate: false, reason: 'different_or_unknown_place' };

  const at = N(a.title);
  // A new development is identified from the candidate headline, not from a recap in its body.
  const previousLead = N(b.title + ' ' + leadingBody(b.body, 350));
  for (const [k, re] of followRes) {
    if (re.test(at) && !re.test(previousLead)) return { duplicate: false, reason: 'new_development:' + k };
  }

  const ac = peopleCount(a.title), bc = peopleCount(b.title);
  if (ac && bc && ac !== bc) return { duplicate: false, reason: 'different_people_count' };
  const an = names(a.title), bn = names(b.title);
  if (an.size && bn.size && !intersect(an, bn).length) return { duplicate: false, reason: 'different_people' };

  const topics = ['land', 'gambling', 'drugs', 'electricity', 'fire', 'accident', 'farewell', 'pond', 'encroachment'];
  const titleTopics = (d) => topics.filter((k) => d.titleFeatures.some((f) => f.has('#' + k)));
  const ta = titleTopics(a), tb = titleTopics(b);
  if (ta.length && tb.length && !ta.some((k) => tb.includes(k))) return { duplicate: false, reason: 'different_topics' };

  let best = null;
  for (const af of a.titleFeatures) for (const bf of b.titleFeatures) {
    const o = overlap(af, bf);
    if (!best || o.dice > best.dice) best = o;
  }
  const lead = overlap(a.titleFeatures[0] || new Set(), b.leadFeatures);
  const full = overlap(a.leadFeatures, b.leadFeatures);
  const headlineMatch = best && best.count >= (loc.broad ? 4 : 3) && best.min >= (loc.broad ? 0.7 : 0.55) && best.dice >= (loc.broad ? 0.6 : 0.4);
  const bodyMatch = lead.count >= (loc.broad ? 4 : 3)
    && lead.min >= (loc.broad ? 0.75 : 0.6)
    && full.count >= (loc.broad ? 6 : 4)
    && full.min >= (loc.broad ? 0.65 : 0.55);

  // Same topic from different outlets: headlines can be worded differently, but the lead text
  // shares many distinctive facts (people, event, series). Require several shared lead features.
  const topicMatch = full.count >= 8 && full.min >= 0.28;
  if (!headlineMatch && !bodyMatch && !topicMatch) return { duplicate: false, reason: 'insufficient_overlap', shared: full.common };
  return {
    duplicate: true,
    reason: 'same_published_incident',
    places: loc.places,
    shared: (headlineMatch ? best : full).common,
  };
}

export function findPublishedIncident(candidate, publishedList = [], now = Date.now()) {
  if (!candidate || (!candidate.title && !candidate.headline)) return null;
  const a = prepare(candidate);
  const cutoff = now - PUBLISHED_INCIDENT_DAYS * 24 * 3600 * 1000;
  for (const p of publishedList) {
    if (candidate.postId != null && p.post_id != null && String(candidate.postId) === String(p.post_id)) continue;
    const t = publishedTime(p);
    if (t == null || t < cutoff || t > now + 5 * 60 * 1000) continue;
    const variants = [p.title, ...(Array.isArray(p.alt_titles) ? p.alt_titles : [])].filter(Boolean);
    const b = {
      title: variants[0] || '',
      altTitles: variants.slice(1),
      body: p.body || '',
      place: p.place || '',
    };
    if (!b.title) continue;
    const match = compareIncidents(a, b);
    if (match.duplicate) return { ...match, published_post_id: p.post_id, published_title: p.title };
  }
  return null;
}

export function itemIncident(item, decision = {}) {
  return {
    title: item.title || '',
    altTitles: uniq([item.originalTitle, item.rssTitle].filter(Boolean)),
    body: item.body || item.excerpt || '',
    place: decision.place || item.place || '',
  };
}

export function postIncident(post) {
  const s = post.stories || {};
  return {
    postId: post.id,
    title: post.headline || post.story_title || s.title || '',
    altTitles: uniq([post.story_title || s.title].filter(Boolean)),
    body: post.story_body || s.body || post.summary || post.caption || '',
    place: post.location || post.story_place || s.place || '',
  };
}

// Used immediately before automatic publishing, including posts approved earlier.
export async function filterPublishedIncidents(posts, { callBridge, direct = null, service = callPublishedIncidentService, reject = null, now = Date.now() }) {
  const history = await loadPublishedIncidents({ direct, service });
  const ready = [], duplicates = [];
  for (const post of posts || []) {
    let full = post;
    if (!post.story_body && !(post.stories && post.stories.body)) {
      if (direct) {
        const rows = await direct('posts?select=id,headline,summary,caption,location,stories(title,body,place)&id=eq.' + encodeURIComponent(post.id));
        if (!rows?.[0]) throw new Error('Could not load post ' + post.id + ' for duplicate check');
        full = { ...post, ...rows[0], id: post.id };
      } else {
        const r = await callBridge({ op: 'get_post', post_id: post.id });
        if (!r?.post) throw new Error('Could not load post ' + post.id + ' for duplicate check');
        full = { ...post, ...r.post, id: post.id };
      }
    }
    const candidate = postIncident(full);
    const match = findPublishedIncident(candidate, history, now);
    if (match) {
      duplicates.push({ id: post.id, duplicate_of: match.published_post_id, reason: match.reason });
      if (reject) await reject(post, match);
      continue;
    }
    ready.push(post);
    // Prevent two reports of the same incident in one publishing batch.
    history.push({
      post_id: post.id,
      title: candidate.title,
      alt_titles: candidate.altTitles,
      body: candidate.body,
      place: candidate.place,
      ig_published_at: new Date(now).toISOString(),
    });
  }
  return { ready, duplicates };
}

export async function callPublishedIncidentService(payload) {
  const { getBridgeSecret, ATUR_BRIDGE_URL } = await import('./atur-bridge-client.mjs');
  const crypto = await import('node:crypto');
  const url = process.env.IG_PUBLISHED_INCIDENTS_URL || new URL('ig-published-incidents', ATUR_BRIDGE_URL).href;
  const raw = JSON.stringify({ ...payload, scope: 'ig-published-incidents' });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', getBridgeSecret()).update(t + '.' + raw).digest('hex');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-atur-signature': 't=' + t + ',v1=' + sig },
    body: raw,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('ig-published-incidents HTTP ' + res.status + ': ' + text.slice(0, 200));
  return JSON.parse(text);
}

export async function loadPublishedIncidents({ direct = null, service = callPublishedIncidentService } = {}) {
  let rows;
  if (direct) {
    try {
      rows = await direct('rpc/worker_recent_ig_published', {
        method: 'POST',
        body: JSON.stringify({ p_days: PUBLISHED_INCIDENT_DAYS }),
      });
    } catch {
      const r = await service({ op: 'list', days: PUBLISHED_INCIDENT_DAYS });
      rows = r?.published;
    }
  } else {
    const r = await service({ op: 'list', days: PUBLISHED_INCIDENT_DAYS });
    rows = r?.published;
  }
  if (!Array.isArray(rows)) throw new Error('Could not load recently published Instagram incidents');
  return rows.map((r) => ({ ...r }));
}

// The older headline-similarity filter must not discard a genuine follow-up before the incident check sees it.
export function isNewDevelopment(candidateTitle, previousTitle) {
  const a = N(candidateTitle), b = N(previousTitle);
  return followRes.some(([, re]) => re.test(a) && !re.test(b));
}
