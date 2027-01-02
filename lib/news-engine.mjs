import { decodeNewsText } from './html-entities.mjs';
// Deterministic Kalavad News Decision Engine (AT THIS TIME Kalavad).
// Self-contained: loads bundled data/kalavad-news-engine.json (derived from gujarat-news-bank + Supabase history).
// Runs in milliseconds with zero LLM calls and zero external store dependency.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isFreshNews, skipReason } from './news-age.mjs';
import { otherTalukaForEvent } from './other-taluka.mjs';
import { allowlistedSocialSource } from './social-news-pages.mjs';
import { sanitizeHeadline, sanitizePosterText, stripNewsBoilerplate } from './gujarati-text.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL_PATH = path.resolve(__dirname, '../config/kalavad-news-engine.json');

let _model = null;
export function loadNewsEngineModel() {
  if (!_model) {
    _model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
  }
  return _model;
}

const GU_CHAR_RE = /[\u0A80-\u0AFF]/;
const PHONE_RE = /(?:\+?91[-\s]?)?[6-9]\d{9}|\b\d{5}[-\s]\d{5}\b/;
const VIDEO_STUB_RE = /(?:^|\s)(?:[-|–—]\s*)?(?:video|watch|reels?|shorts?)\s*$/i;
const FILLER_PREFIX_RE = /^(?:[\u0A80-\u0AFF\w\s]{2,30}\s+)?વિસ્તારમાંથી\s+તાજા\s+સમાચાર\s*[:\-–—]?\s*/i;

// Street names inside Rajkot/Jamnagar city ("Kalavad Road", "Kalavad Naka", "Kalavad Chokdi") are NOT Kalavad taluka news.
const RAJKOT_KALAVAD_ROAD_RE = /(?:રાજકોટ|rajkot)[^\n.]{0,80}(?:કાલાવડ|kalavad|kalawad)\s*(?:રોડ|મેઈન\s*રોડ|મેઇન\s*રોડ|road|main\s*road|નાકા|નાકુ|naka|ચોકડી|chokdi)|(?:કાલાવડ|kalavad|kalawad)\s*(?:રોડ|મેઈન\s*રોડ|મેઇન\s*રોડ|road|main\s*road)[^\n.]{0,60}(?:રાજકોટ|rajkot|મોટા\s*મવા|mota\s*mava|ક્રિસ્ટલ\s*મોલ|crystal\s*mall|આત્મીય|atmiya)/i;

// Highway between Kalavad and Jamnagar/Rajkot IS valid Kalavad taluka news if Kalavad or a Kalavad village is directly involved.
// Any "Kalavad Road" street mention (Rajkot city address), regardless of distance from the word Rajkot.
const KALAVAD_ROAD_ANY_RE = /(?:કાલાવડ|કાલાવાડ|kalavad|kalawad)\s*(?:રોડ|road)/i;
const KALAVAD_ROAD_ANY_RE_G = /(?:કાલાવડ|કાલાવાડ|kalavad|kalawad)\s*(?:રોડ|road)/gi;
// Jamnagar/Rajkot city landmarks named after Kalavad ("કાલાવડ નાકા", "કાલાવડ ચોકડી") are not Kalavad taluka.
const KALAVAD_LANDMARK_RE_G = /(?:કાલાવડ|કાલાવાડ|kalavad|kalawad)\s*(?:રોડ|road|નાકા|નાકુ|naka|ચોકડી|chokdi)/gi;
const JAMNAGAR_CITY_HEAD_RE = /જામનગરમાં|જામનગર\s*શહેર|jamnagar\s*city|in\s+jamnagar/i;
const KALAVAD_TALUKA_RE = /(?:તા\.?\s*કાલાવડ|કાલાવડ\s*તાલુક|તાલુક[ોા]\s*કાલાવડ|kalavad\s*taluka)/i;
const AMBIGUOUS_VILLAGES = new Set(['નવાગામ', 'નાગપુર', 'રામપર', 'પીપર', 'ડેરી', 'navagam', 'nagpur', 'rampar', 'pipar']);

const KALAVAD_HIGHWAY_RE = /(?:કાલાવડ|kalavad|kalawad)\s*[-–—]\s*(?:જામનગર|રાજકોટ|ધોરાજી|જેતપુર|ગોંડલ|જામજોધપુર|jamnagar|rajkot|dhoraji)\s*(?:હા[ઇઈ]વે|રોડ|highway|road)/i;

const PUBLISHER_NOISE_RE = /\s*(?:[-|–—]\s*)?(?:gujarati\s*news|news\s*gujarati|live\s*news|breaking\s*news|video|gujarat\s*news\s*online)\s*$/i;

/** Clean a raw publisher/source name for verification and Slide 2 credit. */
export function cleanPublisherName(raw) {
  let s = sanitizePosterText(decodeNewsText(raw || '', { collapse: true }));
  if (!s) return '';
  s = s.replace(PUBLISHER_NOISE_RE, '').trim();
  // Normalize common trailing punctuation
  s = s.replace(/^[-|–—:;,.\s]+|[-|–—:;,.\s]+$/g, '').trim();
  // Special case: "GSTV Gujarati news" -> "GSTV"
  s = s.replace(/\s+gujarati\s*news$/i, '').trim();
  return s;
}

/** Verify that the candidate has a real news source (publisher name + valid http(s) article URL). */
export function verifyNewsSource(publisher, url, opts = {}) {
  const model = loadNewsEngineModel();
  const cleanPub = cleanPublisherName(publisher);
  const rawUrl = String(url || '').trim();

  if (!rawUrl || !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(rawUrl)) {
    return { ok: false, sourceName: '', domain: '', reason: 'missing_article_url' };
  }

  let domain = '';
  try {
    domain = new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return { ok: false, sourceName: '', domain: '', reason: 'invalid_article_url' };
  }

  if (opts.requireResolvedUrl && domain === 'news.google.com') {
    return { ok: false, sourceName: cleanPub, domain, reason: 'unresolved_google_news_url' };
  }

  const socialDomains = new Set([
    'instagram.com', 'facebook.com', 'm.facebook.com', 'fb.com', 'fb.watch',
    'twitter.com', 'x.com', 'youtube.com', 'youtu.be', 't.me', 'wa.me',
    'whatsapp.com', 'threads.net', 'tiktok.com', 'pinterest.com', 'reddit.com',
  ]);
  if (socialDomains.has(domain)) {
    // Named local news pages on Facebook / Instagram (allowlist) count as verified sources.
    const social = allowlistedSocialSource(rawUrl, { handle: opts.socialHandle, publisher: cleanPub });
    if (social.ok) return { ok: true, sourceName: social.page.name, domain, trusted: true, socialPage: social.handle };
    return { ok: false, sourceName: '', domain, reason: social.reason || 'social_media_not_verified_news_source' };
  }

  if (!cleanPub || cleanPub.length < 2) {
    return { ok: false, sourceName: '', domain, reason: 'missing_publisher_name' };
  }

  const lowPub = cleanPub.toLowerCase();
  const unverified = new Set((model.unverified_publishers || []).map((x) => String(x).toLowerCase()));
  if (unverified.has(lowPub)) {
    return { ok: false, sourceName: '', domain, reason: `unverified_publisher:${cleanPub}` };
  }

  const trusted = (model.trusted_news_publishers || []).some((t) => lowPub.includes(t));
  return { ok: true, sourceName: cleanPub, domain, trusted };
}

/** Check whether the story strictly belongs to Kalavad taluka (not Rajkot Kalavad Road or district-wide multi-taluka roundups). */

// Gujarati village match with boundaries: the name must not be part of a longer Gujarati word
// (e.g. village "પીપર" must NOT match "પીપરટોડા"), while common case suffixes (માં, ના, ની, નો, ને, થી, એ...) are allowed.
const GU_SUFFIXES = ['માંથી', 'વાળા', 'વાળી', 'માં', 'ના', 'ની', 'નો', 'ને', 'થી', 'એ', 'મા', 'નાં'];
export function gujaratiVillageMentioned(text, village) {
  const t = String(text || '');
  const v = String(village || '').trim();
  if (!v) return false;
  const isGuLetter = (ch) => Boolean(ch) && /[\u0A80-\u0AFF]/.test(ch) && !/[\u0AE6-\u0AEF]/.test(ch);
  let idx = t.indexOf(v);
  while (idx !== -1) {
    const before = idx > 0 ? t[idx - 1] : '';
    const rest = t.slice(idx + v.length);
    const beforeOk = !isGuLetter(before);
    let afterOk = !isGuLetter(rest[0]);
    if (!afterOk) {
      for (const suf of GU_SUFFIXES) {
        if (rest.startsWith(suf) && !isGuLetter(rest[suf.length])) { afterOk = true; break; }
      }
    }
    if (beforeOk && afterOk) return true;
    idx = t.indexOf(v, idx + 1);
  }
  return false;
}


const OTHER_DISTRICT_SLUGS = [
  'chhotaudepur', 'chhota-udepur', 'morbi', 'rajkot', 'surendranagar', 'amreli', 'bhavnagar', 'junagadh', 'porbandar',
  'devbhumi-dwarka', 'dwarka', 'kutch', 'ahmedabad', 'surat', 'vadodara', 'gandhinagar', 'bharuch', 'patan', 'mehsana',
  'banaskantha', 'sabarkantha', 'aravalli', 'mahisagar', 'dahod', 'panchmahal', 'anand', 'kheda', 'navsari', 'valsad',
  'dang', 'tapi', 'narmada', 'botad', 'gir-somnath', 'somnath', 'jamjodhpur', 'dhrol', 'lalpur', 'jodiya', 'kalyanpur',
];

// Subject guard (Dec 30, 2026): Kalavad news only when Kalavad town or a Kalavad taluka village is the subject.
// Ambiguous village names that are also ordinary words or famous cities (નાગપુર = Nagpur city, ડેરી = dairy,
// નવાગામ, રામપર, પીપર) never qualify on their own. National sports, statewide policy and other-taluka stories are rejected.
const KALAVAD_SERVICE_RE_G = /(?:કાલાવડ|કાલાવાડ|kalavad|kalawad)\s*(?:ફાયર|fire)/gi;
const NATIONAL_SPORTS_RE = /ક્રિકેટ|ગાંગુલી|બી\.?સી\.?સી\.?આઈ|\bBCCI\b|બોર્ડર[\s-]*ગાવસ્કર|\bBGT\b|ટીમ\s*[ઈઇ]ન્ડિયા|\bIPL\b|ટેસ્ટ\s*(?:સીરિઝ|સિરીઝ|મેચ)|કાંગારૂ|વર્લ્ડ\s*કપ|સચિન|કોહલી|ધોની/i;
const STATEWIDE_HEAD_RE = /ગુજરાત|રાજ્ય\s*સરકાર|વાઇબ્રન્ટ|વૈશ્વિક|મહત્વના\s*સમાચાર|મુખ્ય\s*સમાચાર/i;
const OTHER_TALUKA_RE = /(લાલપુર|જામજોધપુર|ધ્રોલ|જોડિયા|કલ્યાણપુર|ભાણવડ|ખંભાળિયા|જામનગર|લોધિકા|પડધરી|ગોંડલ|ધોરાજી|ઉપલેટા|જેતપુર)\s*તાલુકા/i;
const OUTSIDE_CITY_HEAD_RE = /અમદાવાદ|ગાંધીનગર|સુરત|વડોદરા|મુંબઈ|દિલ્હી|નાગપુર|મહારાષ્ટ્ર/;
const DAIRY_SENSE_RE = /સાબરડેરી|અમૂલ|ડેરી\s*[,،]\s*મત્સ્ય|ડેરી\s*ઉદ્યોગ|ડેરીના\s*ડિરેક્ટર|ડેરી\s*બોર્ડ|ડેરી\s*ઉત્પાદ|મત્સ્યપાલન/;
const DERI_PLACE_RE = /ડેરી\s*ગામ|ગામ\s*ડેરી|કાલાવડના\s*ડેરી/;
const NAGPUR_PLACE_RE = /નાગપુર\s*ગામ|ગામ\s*નાગપુર|કાલાવડના\s*નાગપુર/;

function kalavadPlaceMentioned(text, aliases) {
  const stripped = String(text || '').replace(KALAVAD_SERVICE_RE_G, ' ').replace(KALAVAD_LANDMARK_RE_G, ' ');
  const low = stripped.toLowerCase();
  return (aliases || []).some((a) => low.includes(String(a).toLowerCase()));
}

function villageIsAmbiguous(v) {
  if (!v) return false;
  return AMBIGUOUS_VILLAGES.has(String(v.gu || '').trim()) || AMBIGUOUS_VILLAGES.has(String(v.en || '').trim().toLowerCase());
}

function ambiguousVillageIsRealPlace(v, combined) {
  const gu = String(v?.gu || '').trim();
  if (gu === 'ડેરી' || String(v?.en || '').toLowerCase() === 'deri') return DERI_PLACE_RE.test(combined) && !DAIRY_SENSE_RE.test(combined);
  if (gu === 'નાગપુર' || String(v?.en || '').toLowerCase() === 'nagpur') return NAGPUR_PLACE_RE.test(combined);
  const name = gu.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!name) return false;
  return new RegExp(name + '\\s*ગામ').test(combined);
}

function kalavadSubjectReject(head, combined, ctx) {
  const model = loadNewsEngineModel();
  const kalavadPlace = ctx.explicitTaluka || ctx.hasKalavadInHead || kalavadPlaceMentioned(combined, model.kalavad_aliases);
  const uniqueVillageInHead = (model.villages || []).some((v) => {
    if (villageIsAmbiguous(v)) return false;
    const gu = String(v.gu || '').trim();
    return gu && gujaratiVillageMentioned(head, gu);
  });
  const localSubject = kalavadPlace || uniqueVillageInHead;
  if (OTHER_TALUKA_RE.test(combined) && !ctx.explicitTaluka && !ctx.hasKalavadInHead) return 'other_taluka_subject';
  if (NATIONAL_SPORTS_RE.test(combined) && !localSubject) return 'national_or_sports_story';
  if (OUTSIDE_CITY_HEAD_RE.test(head) && !ctx.hasKalavadInHead && !uniqueVillageInHead && !ctx.explicitTaluka) return 'other_city_headline';
  if (STATEWIDE_HEAD_RE.test(head) && !ctx.hasKalavadInHead && !uniqueVillageInHead && !ctx.explicitTaluka) return 'statewide_or_roundup_headline';
  if (ctx.villageHit && villageIsAmbiguous(ctx.villageHit) && !localSubject && !ambiguousVillageIsRealPlace(ctx.villageHit, combined)) {
    return 'ambiguous_village_not_subject:' + (ctx.villageHit.gu || ctx.villageHit.en || '');
  }
  return '';
}

export function matchKalavadTaluka(title, text = '') {
  const result = matchKalavadTalukaBase(title, text);
  if (!result.ok) return result;
  const other = otherTalukaForEvent(title, text);
  if (other) return { ok: false, place: '', why: 'other_taluka:' + other, isDistrictRoundup: false };
  return result;
}

function matchKalavadTalukaBase(title, text = '') {
  const model = loadNewsEngineModel();
  const head = String(title || '');
  const combined = `${head} ${text || ''}`;
  const lowHead = head.toLowerCase();
  const lowCombined = combined.toLowerCase();

  // Reject Rajkot city's "Kalavad Road" street-name false positives unless a Kalavad village is also named
  const villageHit = (model.villages || []).find((v) => {
    const gu = String(v.gu || '').trim();
    const en = String(v.en || '').trim().toLowerCase();
    return (gu && gujaratiVillageMentioned(combined, gu)) || (en && en.length >= 4 && new RegExp(`\\b${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowCombined));
  });

  if (RAJKOT_KALAVAD_ROAD_RE.test(combined) && !villageHit && !KALAVAD_HIGHWAY_RE.test(head)) {
    return { ok: false, place: '', why: 'rajkot_kalavad_road_street', isDistrictRoundup: false };
  }

  // Post #5000002027 regression: a Rajkot story whose only "કાલાવડ" mention is a residence on "કાલાવડ રોડ"
  // (Rajkot's Kalavad Road) is not Kalavad taluka news, unless the headline itself names Kalavad (not as a road)
  // or a Kalavad taluka village is named.
  if (KALAVAD_ROAD_ANY_RE.test(combined) && !villageHit && !KALAVAD_HIGHWAY_RE.test(head)) {
    const headWithoutRoad = head.replace(KALAVAD_ROAD_ANY_RE_G, ' ');
    const kalavadInHeadNotRoad = (model.kalavad_aliases || []).some((a) => headWithoutRoad.toLowerCase().includes(a.toLowerCase()));
    const withoutRoad = combined.replace(KALAVAD_ROAD_ANY_RE_G, ' ');
    const kalavadElsewhere = (model.kalavad_aliases || []).some((a) => withoutRoad.toLowerCase().includes(a.toLowerCase()));
    if (!kalavadInHeadNotRoad && !kalavadElsewhere) {
      return { ok: false, place: '', why: 'rajkot_kalavad_road_street', isDistrictRoundup: false };
    }
  }

  const headWithoutLandmark = head.replace(KALAVAD_LANDMARK_RE_G, ' ');
  const textWithoutLandmark = combined.replace(KALAVAD_LANDMARK_RE_G, ' ');
  const hasKalavadInHead = (model.kalavad_aliases || []).some((a) => headWithoutLandmark.toLowerCase().includes(a.toLowerCase()));
  const hasKalavadInText = hasKalavadInHead || (model.kalavad_aliases || []).some((a) => textWithoutLandmark.toLowerCase().includes(a.toLowerCase()));
  const jamnagarCityHeadline = JAMNAGAR_CITY_HEAD_RE.test(head) && !hasKalavadInHead;
  const explicitTaluka = KALAVAD_TALUKA_RE.test(combined);

  // Check for district-wide multi-taluka roundups in the headline (e.g. "જામજોધપુર-જામનગર, કાલાવડ, ખંભાળિયા અને વેરાડમાં...")
  const otherPlacesInHead = [];
  for (const op of (model.other_places || [])) {
    const lowOp = op.toLowerCase();
    if (lowHead.includes(lowOp)) {
      // Allow "કાલાવડ-રાજકોટ હાઈવે" highway mentions
      if ((lowOp === 'રાજકોટ' || lowOp === 'rajkot') && KALAVAD_HIGHWAY_RE.test(head)) continue;
      if (!otherPlacesInHead.includes(lowOp)) otherPlacesInHead.push(lowOp);
    }
  }

  if (otherPlacesInHead.length >= 2 && !villageHit) {
    return {
      ok: false,
      place: '',
      why: `district_roundup:${otherPlacesInHead.slice(0, 3).join(',')}`,
      isDistrictRoundup: true,
    };
  }

  const subjectReject = kalavadSubjectReject(head, combined, { hasKalavadInHead, explicitTaluka, villageHit });
  if (subjectReject) return { ok: false, place: '', why: subjectReject, isDistrictRoundup: false };

  if (villageHit) {
    const place = villageHit.gu || villageHit.en || 'કાલાવડ';
    const villageInHead = Boolean(
      (villageHit.gu && gujaratiVillageMentioned(head, villageHit.gu)) ||
      (villageHit.en && new RegExp(`\b${String(villageHit.en).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\b`, 'i').test(lowHead))
    );
    const ambiguous = AMBIGUOUS_VILLAGES.has(String(villageHit.gu || '').trim()) || AMBIGUOUS_VILLAGES.has(String(villageHit.en || '').trim().toLowerCase());
    // Jamnagar city headline, no Kalavad in the headline: a village name that appears only in the body,
    // or an ambiguous village such as નવાગામ (also a Jamnagar city area), is not Kalavad taluka news
    // unless the article explicitly says તા. કાલાવડ / કાલાવડ તાલુકો.
    if (jamnagarCityHeadline && !explicitTaluka && (!villageInHead || ambiguous)) {
      return { ok: false, place: '', why: `jamnagar_city_village:${place}`, isDistrictRoundup: false };
    }
    const otherState = /મહારાષ્ટ્ર|महाराष्ट्र|maharashtra|નાસિક|नासिक|nashik/.test(combined);
    if (ambiguous && otherState && !explicitTaluka && !hasKalavadInHead) {
      return { ok: false, place: '', why: `ambiguous_village_other_state:${place}`, isDistrictRoundup: false };
    }
    return { ok: true, place, why: `village:${place}`, isDistrictRoundup: false };
  }

  if (hasKalavadInHead) {
    if (otherPlacesInHead.length === 1 && !KALAVAD_HIGHWAY_RE.test(head)) {
      // If another city appears BEFORE Kalavad in the headline, likely not primary Kalavad
      const opIdx = lowHead.indexOf(otherPlacesInHead[0]);
      const kIdx = Math.min(...(model.kalavad_aliases || []).map((a) => lowHead.indexOf(a.toLowerCase())).filter((i) => i >= 0));
      if (opIdx >= 0 && kIdx >= 0 && opIdx < kIdx && opIdx < 20) {
        return { ok: false, place: '', why: `other_place_primary:${otherPlacesInHead[0]}`, isDistrictRoundup: false };
      }
    }
    return { ok: true, place: 'કાલાવડ', why: 'kalavad_headline', isDistrictRoundup: false };
  }

  if (hasKalavadInText && otherPlacesInHead.length === 0) {
    if (jamnagarCityHeadline && !explicitTaluka) {
      return { ok: false, place: '', why: 'jamnagar_city_body_only', isDistrictRoundup: false };
    }
    return { ok: true, place: 'કાલાવડ', why: 'kalavad_body', isDistrictRoundup: false };
  }

  return { ok: false, place: '', why: 'no_kalavad_match', isDistrictRoundup: false };
}

function normForOverlap(s) {
  return String(s || '')
    .toLowerCase()
    .replace(FILLER_PREFIX_RE, '')
    .replace(/[^\u0A80-\u0AFFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Verify the candidate has a real article body (not just a repeated headline, video stub, or boilerplate). */
export function hasRealArticleBody(title, summary = '', body = '') {
  const cleanTitle = normForOverlap(sanitizeHeadline(title));
  const rawCands = [body, summary]
    .map((t) => sanitizePosterText(stripNewsBoilerplate(String(t || '')), { collapse: false }))
    .filter(Boolean);

  let bestExtraText = '';
  for (const cand of rawCands) {
    let cleaned = cand.replace(FILLER_PREFIX_RE, '').trim();
    // Remove exact or normalized title repetition from the body
    const rawTitleClean = sanitizeHeadline(title);
    if (rawTitleClean && cleaned.includes(rawTitleClean)) {
      cleaned = cleaned.split(rawTitleClean).join(' ').trim();
    }
    const normCand = normForOverlap(cleaned);
    // Filter out tokens that only duplicate the headline
    const titleWords = new Set(cleanTitle.split(' ').filter((w) => w.length >= 2));
    const candWords = normCand.split(' ').filter((w) => w.length >= 2);
    const novelWords = candWords.filter((w) => !titleWords.has(w));
    if (novelWords.join(' ').length > bestExtraText.length) {
      bestExtraText = novelWords.join(' ');
    }
  }

  const novelWordCount = bestExtraText ? bestExtraText.split(' ').filter(Boolean).length : 0;
  const totalBodyLen = Math.max(String(body || '').trim().length, String(summary || '').trim().length);

  if (totalBodyLen < 35) {
    return { ok: false, wordCount: novelWordCount, reason: 'body_too_short' };
  }
  if (novelWordCount < 6) {
    return { ok: false, wordCount: novelWordCount, reason: 'repeated_headline_or_stub' };
  }
  return { ok: true, wordCount: novelWordCount };
}

/** Detect the best matching beat from photo_reference_index.json (23 beats). */
export function detectNewsBeat(text) {
  const model = loadNewsEngineModel();
  const low = String(text || '').toLowerCase();
  let bestBeat = 'panchayat_civic';
  let bestHits = 0;
  let bestCategory = 'સ્થાનિક';

  for (const [beatKey, info] of Object.entries(model.beats || {})) {
    let hits = 0;
    for (const kw of (info.keywords || [])) {
      if (kw && low.includes(String(kw).toLowerCase())) hits++;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestBeat = beatKey;
      bestCategory = info.category || 'સ્થાનિક';
    }
  }
  return { beat: bestBeat, category: bestCategory, hits: bestHits };
}

/**
 * Evaluate a candidate article with the deterministic Kalavad News Decision Engine.
 *
 * Input: { title, headline?, summary?, body?, publisher?, link?, url?, publishedAt?, published_at? }
 * Options: { now?: number, skipRecencyCheck?: boolean, requireResolvedUrl?: boolean, threshold?: number }
 */
export function evaluateNewsCandidate(input = {}, opts = {}) {
  const model = loadNewsEngineModel();
  const threshold = Number.isFinite(opts.threshold) ? opts.threshold : (model.threshold ?? 55);
  const title = sanitizeHeadline(input.headline || input.title || '');
  const summary = sanitizePosterText(stripNewsBoilerplate(input.summary || input.excerpt || ''), { collapse: false });
  const body = sanitizePosterText(stripNewsBoilerplate(input.body || input.description || ''), { collapse: false });
  const publisher = decodeNewsText(input.publisher || input.source || '', { collapse: true });
  const url = input.link || input.url || '';
  const publishedAt = input.publishedAt ?? input.published_at ?? null;
  const reasons = [];

  if (!title || title.length < 12) {
    return {
      isNews: false, score: 0, beat: 'other', category: 'સ્થાનિક', place: '', sourceName: '',
      reasons: ['headline_missing_or_too_short'], hardFailReason: 'missing_headline',
    };
  }

  // HARD GATE 1: Verified news source (publisher + article URL)
  const srcCheck = verifyNewsSource(publisher, url, { requireResolvedUrl: !!opts.requireResolvedUrl });
  if (!srcCheck.ok) {
    return {
      isNews: false, score: 0, beat: 'other', category: 'સ્થાનિક', place: '', sourceName: '',
      reasons: [`hard_gate:${srcCheck.reason}`], hardFailReason: 'missing_verified_source',
    };
  }

  // HARD GATE 2: Strict 24-hour recency window
  if (!opts.skipRecencyCheck) {
    if (publishedAt == null || !isFreshNews(publishedAt, opts.now ?? Date.now())) {
      const why = publishedAt == null ? 'missing_published_at' : skipReason(publishedAt, opts.now ?? Date.now());
      return {
        isNews: false, score: 0, beat: 'other', category: 'સ્થાનિક', place: '', sourceName: srcCheck.sourceName,
        reasons: [`hard_gate:${why}`], hardFailReason: 'outside_24h_window',
      };
    }
  }

  // HARD GATE 3: Strict Kalavad taluka scope
  let km = matchKalavadTaluka(title, `${summary} ${body}`);
  if (km.ok) {
    // Check the unprocessed article fields and the publisher's URL section before creating a draft.
    const rawText = [input.body || input.description || '', input.summary || input.excerpt || '', input.articleDescription || ''].filter(Boolean).join('\n');
    const other = otherTalukaForEvent(input.headline || input.title || '', rawText, url);
    if (other) km = { ok: false, place: '', why: 'other_taluka:' + other, isDistrictRoundup: false };
  }
  // Village names shared with other districts (e.g. નવાગામ in Chhota Udepur): if the match came only from a
  // village name and the article URL is filed under a different Gujarat district / taluka, it is not Kalavad news.
  if (km.ok && String(km.why || '').startsWith('village:')) {
    const path = (() => { try { return decodeURIComponent(new URL(url).pathname).toLowerCase(); } catch { return String(url || '').toLowerCase(); } })();
    const otherDistrict = OTHER_DISTRICT_SLUGS.find((d) => path.includes(`/${d}/`) || path.includes(`-${d}-`) || path.includes(`/${d}-`));
    const mentionsKalavad = /kalavad|kalawad/.test(path) || (model.kalavad_aliases || []).some((a) => `${title} ${summary} ${body}`.toLowerCase().includes(a.toLowerCase()));
    if (otherDistrict && !mentionsKalavad) {
      km = { ok: false, place: '', why: `village_in_other_district:${otherDistrict}`, isDistrictRoundup: false };
    }
  }
  if (!km.ok) {
    return {
      isNews: false, score: 0, beat: 'other', category: 'સ્થાનિક', place: '', sourceName: srcCheck.sourceName,
      reasons: [`hard_gate:${km.why}`], hardFailReason: 'outside_kalavad_taluka',
    };
  }

  // HARD GATE 4: Real article body (not just repeated headline / video stub / boilerplate)
  const bodyCheck = hasRealArticleBody(title, summary, body);
  if (!bodyCheck.ok) {
    return {
      isNews: false, score: 0, beat: 'other', category: 'સ્થાનિક', place: km.place, sourceName: srcCheck.sourceName,
      reasons: [`hard_gate:${bodyCheck.reason}`], hardFailReason: 'missing_article_body',
    };
  }

  // DATASET-BACKED NEWS SCORE (0 - 100)
  const fullText = `${title} ${summary} ${body}`;
  const lowFull = fullText.toLowerCase();
  let score = 20; // base for passing all 4 hard gates

  // Positive 1: Trusted news publisher (+12)
  if (srcCheck.trusted) {
    score += 12;
    reasons.push('trusted_news_publisher');
  } else {
    score += 5;
    reasons.push('verified_web_publisher');
  }

  // Positive 2: Gujarati news script + typical headline length (24-130 chars) (+14)
  if (GU_CHAR_RE.test(title)) {
    score += 10;
    reasons.push('gujarati_headline');
    const len = [...title].length;
    if (len >= 24 && len <= 135) {
      score += 4;
      reasons.push('headline_length_typical');
    }
  } else {
    score -= 10;
    reasons.push('non_gujarati_headline');
  }

  // Positive 3: Beat match from photo_reference_index.json (23 beats) (+up to 16)
  const beatInfo = detectNewsBeat(fullText);
  if (beatInfo.hits > 0) {
    const boost = Math.min(16, 6 + beatInfo.hits * 3);
    score += boost;
    reasons.push(`beat:${beatInfo.beat}(${beatInfo.hits})`);
  }

  // Positive 4: Dataset headline & Saurashtra/Kalavad keywords (+up to 16)
  const kwHits = new Set();
  for (const w of (model.top_kalavad_context_keywords || [])) {
    if (w && w.length >= 2 && fullText.includes(w)) kwHits.add(w);
  }
  for (const w of (model.top_saurashtra_keywords || [])) {
    if (w && w.length >= 2 && fullText.includes(w)) kwHits.add(w);
  }
  for (const w of (model.top_gujarati_keywords || []).slice(0, 80)) {
    if (w && w.length >= 2 && fullText.includes(w)) kwHits.add(w);
  }
  if (kwHits.size > 0) {
    const boost = Math.min(16, kwHits.size * 3);
    score += boost;
    reasons.push(`dataset_keywords:${kwHits.size}`);
  }

  // Positive 5: Gujarati news headline structure (verbs / dateline colon / numbers) (+up to 12)
  const verbHits = (model.news_verb_patterns || []).filter((v) => fullText.includes(v)).length;
  if (verbHits > 0) {
    score += Math.min(8, verbHits * 4);
    reasons.push(`news_verbs:${verbHits}`);
  }
  if (/:/.test(title) || /[0-9\u0AE6-\u0AEF]/.test(title)) {
    score += 4;
    reasons.push('news_headline_structure');
  }

  // Positive 6: Substantial factual body (+up to 10)
  if (bodyCheck.wordCount >= 20) {
    score += 10;
    reasons.push(`rich_body:${bodyCheck.wordCount}w`);
  } else if (bodyCheck.wordCount >= 10) {
    score += 6;
    reasons.push(`solid_body:${bodyCheck.wordCount}w`);
  }

  // Negative 1: Promo / ad / salon / shop / phone-number sales (-45 each category)
  const promoHits = (model.negative_promo_terms || []).filter((t) => lowFull.includes(t.toLowerCase()));
  if (promoHits.length > 0) {
    score -= Math.min(55, 35 + promoHits.length * 10);
    reasons.push(`promo_penalty:${promoHits.slice(0, 3).join(',')}`);
  }
  if (PHONE_RE.test(fullText)) {
    score -= 30;
    reasons.push('phone_number_promo_penalty');
  }

  // Negative 2: Non-news / greetings / horoscopes / social reels (-45)
  const nonNewsHits = (model.negative_non_news_terms || []).filter((t) => lowFull.includes(t.toLowerCase()));
  if (nonNewsHits.length > 0) {
    score -= Math.min(55, 35 + nonNewsHits.length * 10);
    reasons.push(`non_news_penalty:${nonNewsHits.slice(0, 3).join(',')}`);
  }

  // Negative 3: Video-only stub headline penalty (-12)
  if (VIDEO_STUB_RE.test(String(input.headline || input.title || ''))) {
    score -= 12;
    reasons.push('video_suffix_penalty');
  }

  // Negative 4: Heavy hashtag / social handle spam (-25)
  const hashtagCount = (fullText.match(/#[\w\u0A80-\u0AFF]+/g) || []).length;
  if (hashtagCount >= 4) {
    score -= 25;
    reasons.push(`hashtag_spam:${hashtagCount}`);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const isNews = score >= threshold;
  if (!isNews) reasons.push(`below_threshold:${score}<${threshold}`);

  return {
    isNews,
    score,
    beat: beatInfo.beat,
    category: beatInfo.category,
    place: km.place,
    sourceName: srcCheck.sourceName,
    reasons,
    ...(isNews ? {} : { hardFailReason: undefined }),
  };
}
