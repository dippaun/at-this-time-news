// Detect when an article explicitly places the news event in a taluka other than Kalavad.
const GU = ['જામ જોધપુર','જામજોધપુર','જામ ખંભાળિયા','જામખંભાળિયા','ખંભાળિયા','લાલપુર','જોડિયા','ધ્રોલ','જામનગર','કાલાવડ','કાલાવાડ',
 'દ્વારકા','ઓખામંડળ','કલ્યાણપુર','ભાણવડ','રાજકોટ','જસદણ','જસદન','ગોંડલ','ધોરાજી','જેતપુર','ઉપલેટા','વીંછિયા','વિંછિયા','આટકોટ',
 'કોટડા સાંગાણી','કોટડા','લોધિકા','પડધરી','મોરબી','વાંકાનેર','માળિયા','હળવદ','હલવદ','ટંકારા','સુરેન્દ્રનગર','લીંબડી','ચોટીલા','સાયલા',
 'મૂળી','ધ્રાંગધ્રા','વઢવાણ','અમરેલી','રાજુલા','લાઠી','બાબરા','સાવરકુંડલા','ધારી','જૂનાગઢ','માણાવદર','કેશોદ','વિસાવદર',
 'પોરબંદર','રાણાવાવ','કુતિયાણા','ભાવનગર','સિહોર','પાલીતાણા','મહુવા','બોટાદ','અમદાવાદ','ગાંધીનગર','કચ્છ','ભુજ','મહેસાણા','પાટણ','ઉના','તાલાલા'].sort((a,b)=>b.length-a.length);
const EN = ['jam jodhpur','jamjodhpur','khambhalia','lalpur','jodiya','dhrol','jamnagar','kalavad','kalawad','dwarka','bhanvad',
 'rajkot','jasdan','gondal','dhoraji','jetpur','upleta','kotda sanghani','lodhika','paddhari','morbi','wankaner','maliya',
 'surendranagar','amreli','junagadh','porbandar','bhavnagar','botad'].sort((a,b)=>b.length-a.length);
const KALAVAD = new Set(['કાલાવડ','કાલાવાડ','kalavad','kalawad']);
const G = '\u0A80-\u0AFF';
const en = EN.map(s => s.replace(/ /g, String.raw`[\s-]+`)).join('|');

const RES = [
  new RegExp('()(' + GU.join('|') + String.raw`)\s*તાલુ[` + G + ']*', 'gu'),
  new RegExp(String.raw`()તા\.\s*(` + GU.join('|') + ')', 'gu'),
  new RegExp(String.raw`()\b(` + en + String.raw`)\s+(?:taluka|taluk|tehsil)\b`, 'gi'),
  new RegExp(String.raw`()\b(?:taluka|taluk)\s+(` + en + String.raw`)\b`, 'gi'),
];

function mentions(sentence) {
  const out = [];
  for (const re of RES) {
    for (const m of sentence.matchAll(re)) {
      const start = m.index || 0;
      if (start > 0 && /[\u0A80-\u0AFF]/.test(sentence[start - 1]) && /[\u0A80-\u0AFF]/.test(sentence[start])) continue;
      if (!out.some(o => Math.abs(o.start - start) < 2)) out.push({ name: m[2].toLowerCase(), start, end: start + m[0].length });
    }
  }
  // Any other named taluka, when the phrase directly places the event in a village or town.
  for (const m of sentence.matchAll(/(^|[^\u0A80-\u0AFF])([\u0A80-\u0AFF]{3,})\s+તાલુકાના\s+[\u0A80-\u0AFF]+\s+(?:ગામ|શહેર)/gu)) {
    const name = m[2];
    if (/^(આખા|અન્ય|પડોશી|પાડોશી|જિલ્લાના|દરેક|તમામ|સમગ્ર|અમારા|આપણા|બંને|જુદા|આસપાસના)$/.test(name)) continue;
    const start = (m.index || 0) + m[1].length;
    if (!out.some(o => o.start <= start && o.end > start)) out.push({ name, start, end: start + name.length });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** A person's hometown or a helper's base does not by itself locate the event. */
function incidental(sentence, m) {
  const before = sentence.slice(Math.max(0, m.start - 25), m.start);
  const phrase = sentence.slice(m.start, m.end);
  const prior = sentence.slice(Math.max(0, m.start - 60), m.start);
  const idx = Math.max(prior.lastIndexOf('રહે#'), prior.lastIndexOf('રહેવાસી'), prior.lastIndexOf('વતની'));
  if (idx >= 0 && !prior.slice(idx).includes(')') && (phrase.startsWith('તા') || prior.lastIndexOf('(') >= 0)) return true;
  const after = sentence.slice(m.end, m.end + 80);
  if (/(?:રહે#|રહેવાસી|વતની|મૂળ)#?\s*$/.test(before)) return true;
  if (phrase.includes('તાલુકાન') || /^\s*તાલુકા/.test(after)) {
    const allWords = after.trim().split(/\s+/);
    const near = allWords.slice(0, 3).join(' ');
    if (/(રહેવાસી|રહેતો|રહેતા|રહે છે|વતની|મૂળ)/.test(near) && !/(ગામે|ગામમાં|શહેરમાં)/.test(near.split(/રહેવાસી|રહેતો|રહેતા|રહે છે|વતની|મૂળ/)[0])) return true;
    // "<taluka> તાલુકાના <village> ગામે રહેતા ..." names where the person lives, not where the event happened.
    if (/^તાલુકાના\s+[઀-૿]+\s+(ગામે|ગામમાં|ગામના|ગામની)\s+(રહેતા|રહેતો|રહેતી|રહેનાર|રહેવાસી|વતની)(\s|$)/.test(allWords.slice(0, 4).join(' '))) return true;
  }
  if (/તાલુકાની$/.test(phrase) && /^\s*(ફાયર|પશુ|રેસ્ક|પોલીસ)/.test(after) && /(ટીમ|બ્રિગેડ|મદદ)/.test(after.slice(0, 40)) && /(મદદ|સાથે|બહાર કાઢ્ય)/.test(after)) return true;
  return false;
}

function scan(part) {
  // Protect the abbreviation તા. from sentence splitting.
  const protectedText = String(part || '').replace(/તા\./g, 'તા#');
  const out = [];
  for (const sent of protectedText.split(/[\n।!?]+|\.\s+/u)) {
    if (!sent.trim()) continue;
    const restored = sent.replace(/તા#/g, 'તા.');
    for (const m of mentions(restored)) {
      const fixed = { ...m };
      if (!incidental(restored.replace(/તા\./g, 'તા#'), fixed)) out.push(m.name);
    }
  }
  return out;
}

/** Returns the other taluka named for the event, or '' when the event is not explicitly placed elsewhere. */
export function otherTalukaForEvent(title = '', text = '', link = '') {
  const h = scan(title);
  if (h.length && !KALAVAD.has(h[0])) return h[0];
  const b = scan(text);
  // The article's first explicit event location is the lead. A Kalavad headline does not override a body
  // that places the actual event in another taluka (for example, a Kalavad fire brigade helping in Lalpur).
  if (b.length && !KALAVAD.has(b[0])) return b[0];
  if (h.length && KALAVAD.has(h[0])) return '';
  if (b.length && KALAVAD.has(b[0])) return '';
  try {
    const p = decodeURIComponent(new URL(String(link || '')).pathname).toLowerCase();
    const m = p.match(/\/local\/gujarat\/[^\/]+\/([^\/]+)\/news\//u);
    if (m) {
      const slug = m[1].replace(/-/g, ' ');
      if (!KALAVAD.has(slug) && EN.includes(slug)) return slug;
    }
  } catch {}
  return '';
}
