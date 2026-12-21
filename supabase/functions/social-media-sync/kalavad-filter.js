// Strict Kalavad taluka filter for social videos / posts.
// Keep: Kalavad town + the taluka villages in config/keywords.json (and admin-added villages).
// Drop: Rajkot / Jamnagar city news, Kalavad Road street names, neighbouring talukas, ads and vlogs.
export const FALLBACK_VILLAGES = [{"en":"Anandpar","gu":"આણંદપર"},{"en":"Arala","gu":"અરલા"},{"en":"Balambhadi","gu":"બાલંભડી"},{"en":"Bamangam","gu":"બામણગામ"},{"en":"Banga","gu":"બાંગા"},{"en":"Bava Khakhariya","gu":"બાવા ખાખરિયા"},{"en":"Bediya","gu":"બેડિયા"},{"en":"Beraja","gu":"બેરાજા"},{"en":"Bhagat Khijadiya","gu":"ભગત ખીજડિયા"},{"en":"Bhangda","gu":"ભાંગડા"},{"en":"Bhayu Khakhariya","gu":"ભાયુ ખાખરિયા"},{"en":"Bhimanugam","gu":"ભીમાનુગામ"},{"en":"Chhatar","gu":"છતર"},{"en":"Chela Bedi","gu":"ચેલા બેડી"},{"en":"Dangarvada","gu":"ડાંગરવાડા"},{"en":"Dhundhoraji","gu":"ધુંધોરાજી"},{"en":"Dudhala","gu":"દુધાળા"},{"en":"Dungrani Devaliya","gu":"ડુંગરાણી દેવળિયા"},{"en":"Fagas","gu":"ફગાસ"},{"en":"Galpadar","gu":"ગાલપાદર"},{"en":"Golaniya","gu":"ગોલાણિયા"},{"en":"Hansthal","gu":"હંસથલ"},{"en":"Haripar","gu":"હરીપર"},{"en":"Jalansar","gu":"જલણસર"},{"en":"Jamvali","gu":"જામવાળી"},{"en":"Jashapar","gu":"જશાપર"},{"en":"Jivapar","gu":"જીવાપર"},{"en":"Juvanpar","gu":"જુવાનપર"},{"en":"Kalmeghada","gu":"કાલમેઘડા"},{"en":"Khad Dhoraji","gu":"ખડ ધોરાજી"},{"en":"Khan Kotda","gu":"ખાન કોટડા"},{"en":"Khandhera","gu":"ખંઢેરા"},{"en":"Kharedi","gu":"ખરેડી"},{"en":"Khimani Sanosara","gu":"ખીમાણી સણોસરા"},{"en":"Kotha Bhadukiya","gu":"કોઠા ભાડુકિયા"},{"en":"Laloi","gu":"લાલોઈ"},{"en":"Machhalivad","gu":"મચ્છલીવડ"},{"en":"Machharda","gu":"મચ્છરડા"},{"en":"Makaji Meghpar","gu":"મકાજી મેઘપર"},{"en":"Makha Karod","gu":"મખા કરોડ"},{"en":"Makrani Sanosara","gu":"મકરાણી સણોસરા"},{"en":"Mevasa","gu":"મેવાસા"},{"en":"Moridad","gu":"મોરીદડ"},{"en":"Morvadi","gu":"મોરવાડી"},{"en":"Mota Bhadukiya","gu":"મોટા ભાડુકિયા"},{"en":"Mota Panchdevda","gu":"મોટા પાંચદેવડા"},{"en":"Mota Vadala","gu":"મોટા વડાળા"},{"en":"Moti Bhagedi","gu":"મોટી ભગેડી"},{"en":"Moti Matli","gu":"મોટી માટલી"},{"en":"Moti Nagajar","gu":"મોટી નાગાજર"},{"en":"Moti Vavdi","gu":"મોટી વાવડી"},{"en":"Mulila","gu":"મુળીલા"},{"en":"Nagpur","gu":"નાગપુર"},{"en":"Nana Badanpar","gu":"નાના બાડાનપર"},{"en":"Nana Panchdevda","gu":"નાના પાંચદેવડા"},{"en":"Nana Vadala","gu":"નાના વડાળા"},{"en":"Nani Bhagedi","gu":"નાની ભગેડી"},{"en":"Nani Bhalsan","gu":"નાની ભલસાણ"},{"en":"Nani Nagajar","gu":"નાની નાગાજર"},{"en":"Nani Vavdi","gu":"નાની વાવડી"},{"en":"Napaniya Khijadiya","gu":"નપાણિયા ખીજડિયા"},{"en":"Navagam","gu":"નવાગામ"},{"en":"Navania Khakhariya","gu":"નવાનિયા ખાખરિયા"},{"en":"Nikava","gu":"નિકાવા"},{"en":"Pata Meghpar","gu":"પાટા મેઘપર"},{"en":"Pithadiya","gu":"પીઠડિયા"},{"en":"Prabhuji Pipaliya","gu":"પ્રભુજી પીપળિયા"},{"en":"Rajda","gu":"રાજડા"},{"en":"Rajsthali","gu":"રાજસ્થળી"},{"en":"Rampar","gu":"રામપર"}];

const ALIAS = ['કાલાવડ', 'કાલાવાડ', 'કલાવડ', 'kalavad', 'kalawad', 'kalavadd'];
const STREET = /(કાલાવડ|કાલાવાડ|કલાવડ|kalavad|kalawad)\s*(મે[ઈઇ]ન\s*|main\s*)?(રોડ|road|નાકા|naka|ચોકડી|chokdi|સર્કલ|circle)/i;
const ROAD = /(જામનગર|રાજકોટ|jamnagar|rajkot)\s*[-–—]\s*(કાલાવડ|kalavad|kalawad)\s*(રોડ|હા[ઇઈ]વે|highway|road)|(કાલાવડ|kalavad|kalawad)\s*[-–—]\s*(જામનગર|રાજકોટ|jamnagar|rajkot)\s*(રોડ|હા[ઇઈ]વે|highway|road)/i;
const CITY = /(રાજકોટ|rajkot|જામનગર\s*(શહેર|મહાનગર|મહાનગરપાલિકા)|jamnagar\s*(city|municipal)|મહાનગરપાલિકા)/i;
const OTHER_TALUKA = /(લાલપુર|ધ્રોલ|જામજોધપુર|જોડિયા|lalpur|dhrol|jamjodhpur|jodiya)/i;
const NEWSY = /(અકસ્માત|આગ|પોલીસ|ધરપકડ|હત્યા|ચોરી|વરસાદ|ખેડૂત|નગરપાલિકા|પંચાયત|શાળા|હોસ્પિટલ|ઉદ્ઘાટન|મેળો|યાર્ડ|accident|fire|police|arrest|rain|farmer|hospital|school|inaugurat|apmc)/i;
const PROMO = /(sale|offer|discount|admission open|call now|order now|whatsapp now|subscribe|વ્લોગ|vlog|ઓફર|ડિસ્કાઉન્ટ|સબસ્ક્રાઇબ)/i;
const AMBIGUOUS = new Set(['banga', 'nagpur', 'navagam', 'haripar', 'rampar', 'mevasa', 'rajda']);

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ');
const hasAlias = (t) => ALIAS.some((a) => (/^[a-z]+$/.test(a) ? new RegExp('(?<![a-z])' + a + '(?![a-z])').test(t) : t.includes(a)));

export function villageHits(text, villages = FALLBACK_VILLAGES) {
  const t = norm(text);
  const ctx = hasAlias(t) || /જામનગર|jamnagar|taluka|તાલુકા/.test(t);
  return (villages || []).filter((v) => {
    const en = String(v.en || '').toLowerCase(), gu = String(v.gu || '').toLowerCase();
    const hit = (gu && t.includes(gu)) || (en && new RegExp('(?<![a-z])' + en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])').test(t));
    if (!hit) return false;
    if (AMBIGUOUS.has(en) && !ctx) return false;
    return true;
  });
}

/** { ok, place, reason } — ok means the caption is about Kalavad town or a Kalavad-taluka village. */
export function kalavadTaluka(text, villages = FALLBACK_VILLAGES) {
  const raw = String(text || '');
  const t = norm(raw);
  const town = hasAlias(t);
  const villagesHit = villageHits(t, villages);
  const street = STREET.test(raw) || ROAD.test(raw);
  if (street && !villagesHit.length && !/તાલુકા|taluka|નગરપાલિકા|યાર્ડ|apmc|પોલીસ/.test(t)) {
    return { ok: false, place: '', reason: 'Kalavad Road / street name, not Kalavad taluka' };
  }
  if (!town && !villagesHit.length) {
    if (CITY.test(raw)) return { ok: false, place: '', reason: 'Rajkot / Jamnagar city news' };
    if (OTHER_TALUKA.test(raw)) return { ok: false, place: '', reason: 'neighbouring taluka, not Kalavad' };
    return { ok: false, place: '', reason: 'no Kalavad town or taluka village' };
  }
  if (CITY.test(raw) && street && !villagesHit.length) {
    return { ok: false, place: '', reason: 'Rajkot Kalavad Road, not Kalavad taluka' };
  }
  const place = villagesHit[0]?.gu || 'કાલાવડ';
  return { ok: true, place, reason: town ? 'Kalavad town' : 'Kalavad taluka village' };
}

export function kalavadScore(it, villages = FALLBACK_VILLAGES) {
  const cap = String(it.caption || '');
  const geo = kalavadTaluka(cap, villages);
  if (!geo.ok) return { score: 8, reason: geo.reason, place: '', ok: false };
  let s = 55;
  if (NEWSY.test(cap)) s += 25;
  if (PROMO.test(cap)) s -= 30;
  if (cap.length < 25) s -= 10;
  if (it.posted_at && Date.now() - Date.parse(it.posted_at) < 3 * 86400e3) s += 10;
  if (it.media_type === 'video') s += 5;
  return { score: Math.max(0, Math.min(100, s)), reason: geo.reason, place: geo.place, ok: true };
}

export function youtubeId(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : '';
}

export function playableVideo(it) {
  if (!it) return null;
  const yt = youtubeId(it.permalink) || youtubeId(it.media_url) || youtubeId(it.stored_video_url);
  if (it.platform === 'youtube' || yt) {
    const id = yt || String(it.external_id || '');
    if (!/^[\w-]{11}$/.test(id)) return null;
    return { kind: 'youtube', url: 'https://www.youtube.com/watch?v=' + id, embed: 'https://www.youtube-nocookie.com/embed/' + id, poster: it.stored_media_url || it.thumb_url || ('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg') };
  }
  if (it.media_type === 'video') {
    const mp4 = it.stored_video_url || (/^https:\/\//.test(it.media_url || '') && !/youtube\.com|youtu\.be/.test(it.media_url) ? it.media_url : '');
    if (!mp4) return null;
    return { kind: 'mp4', url: mp4, embed: '', poster: it.stored_media_url || it.thumb_url || '' };
  }
  return null;
}
