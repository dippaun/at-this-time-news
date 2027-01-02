import { decodeNewsText, decodeNewsRecord } from './html-entities.mjs';
import { reelStoryTextProblem, storedReelVerdict, reelVerdictPasses, reelVerdictStale, prepareVerifiedReelRows } from './reel-story-gate.mjs';
// Shared Kalavad reel script helpers: newsroom transitions, village-name guard,
// spoken-line dedup, filler stripping, and live 24h DB photo/copy selection.
// Used by Node reel scripts and the verification suite. Keep in sync with
// tools/anchor-reel/reel_script.py and supabase/functions/_shared/reel-script.ts.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isFreshNews, MAX_NEWS_AGE_HOURS } from './news-age.mjs';
import { sanitizePosterText } from './gujarati-text.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF_PATH = path.join(ROOT, 'config', 'gujarati-newsroom-script.json');

export const NEWSROOM_REF = JSON.parse(fs.readFileSync(REF_PATH, 'utf8'));
export const MAX_REEL_AGE_HOURS = MAX_NEWS_AGE_HOURS;

const FILLER = (NEWSROOM_REF.filler_phrases || []).slice().sort((a, b) => b.length - a.length);
const VILLAGES = (NEWSROOM_REF.villages || [])
  .map((v) => String(v.gu || '').trim())
  .filter(Boolean)
  .sort((a, b) => b.length - a.length);
const GENERIC = new Set(NEWSROOM_REF.generic_places || []);
const PUBLISHERS = /\b(Aajkaal ?Daily|Aajkaal|Divya ?Bhaskar|Sandesh( News)?|Gujarat Samachar|TV9( Gujarati)?|ABP Asmita|VTV( Gujarati| Digital)?|Zee 24 Kalak|GSTV|News18( Gujarati)?|BBC( News)?( Gujarati)?|Akila|Khabar Gujarat|Google News)\b|આજકાલ( ડેલી)?|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર|ટીવી ?9|એબીપી અસ્મિતા|ઝી 24 કલાક|ખબર ગુજરાત/gi;
const SOURCE_HANDLES = /@[\w.]+|instagram\.com|facebook\.com|youtube\.com|youtu\.be/gi;

export const LIVE_KALAVAD_SQL = `
select p.id as post_id, p.story_id, p.headline, p.summary, p.caption, p.location, p.status, p.media_override,
       p.frame_url, p.reel_frame_url, p.slides, p.edited_at, p.admin_version, p.active,
       s.id as story_id, s.title, s.excerpt, s.body, s.link, s.image_url, s.published_at, s.place, s.kalavad, s.tag, s.kprimary
  from public.posts p
  join public.stories s on s.id = p.story_id
 where coalesce(s.kalavad, false) = true
   and coalesce(p.active, true) = true
   and coalesce(p.status, '') <> 'rejected'
   and coalesce(p.validation->>'duplicate_of', '') = ''
   and coalesce(p.validation->>'duplicate_reason', '') = ''
   and not exists (
     select 1 from public.reels r
      where p.id = any(coalesce(r.post_ids, '{}'))
         or coalesce(r.story_ids, '[]'::jsonb) @> to_jsonb(s.id)
   )
   and s.published_at >= now() - interval '24 hours'
 order by coalesce(p.edited_at, p.pipeline_updated_at, s.published_at) desc, s.published_at desc
`.trim();

export function stripPublishers(text) {
  return decodeNewsText(text || '').replace(PUBLISHERS, ' ').replace(SOURCE_HANDLES, ' ').replace(/\s+/g, ' ').trim();
}

export function stripFiller(text) {
  let t = sanitizePosterText(String(text || ''), { collapse: false });
  for (const phrase of FILLER) {
    if (!phrase) continue;
    t = t.split(phrase).join(' ');
  }
  t = t.replace(/આ સિવાયની\s+વધુ\s+(વિગતો|માહિતી)\s+ઉપલબ્ધ\s+નથી[.]?/g, ' ');
  t = t.replace(/વધુ\s+(વિગતો|માહિતી)\s+(ઉપલબ્ધ નથી|ટૂંક સમયમાં)[.]?/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function normalizeSpoken(text) {
  return stripFiller(stripPublishers(text))
    .replace(/[।.!?,"'`“”‘’:;|/\\()[\]{}]/g, ' ')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function tokens(text) {
  return new Set((normalizeSpoken(text).match(/[\u0A80-\u0AFF]{2,}|[a-z0-9]{2,}/gi) || []).map((w) => w.toLowerCase()));
}

export function isNearDuplicate(a, b) {
  const na = normalizeSpoken(a);
  const nb = normalizeSpoken(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 12 && longer.includes(shorter)) return true;
  const ta = tokens(na);
  const tb = tokens(nb);
  if (!ta.size || !tb.size) return false;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / Math.min(ta.size, tb.size) >= 0.72;
}

export function splitSpokenSentences(text) {
  const clean = stripFiller(stripPublishers(text));
  if (!clean) return [];
  return clean
    .split(/(?<=[।.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s && !isFillerOnly(s));
}

export function isFillerOnly(text) {
  const n = normalizeSpoken(text);
  if (!n) return true;
  return /^(આ સિવાયની )?(વધુ )?(વિગતો|માહિતી) (ઉપલબ્ધ નથી|ટૂંક સમયમાં)$/.test(n);
}

export function dedupeSpokenLines(lines) {
  const kept = [];
  for (const raw of lines || []) {
    const line = stripFiller(stripPublishers(String(raw || ''))).replace(/\s+/g, ' ').trim();
    if (!line || isFillerOnly(line)) continue;
    if (kept.some((k) => isNearDuplicate(k, line))) continue;
    kept.push(line);
  }
  return kept;
}

export function findVillageName(text) {
  const hay = String(text || '');
  if (!hay) return '';
  for (const name of VILLAGES) {
    if (name && hay.includes(name)) return name;
  }
  const m = hay.match(/([\u0A80-\u0AFF]{2,18}(?:\s+[\u0A80-\u0AFF]{2,12})?)\s+ગામ(?:ે|માં|ના|નું|ની)?/);
  if (m) {
    const name = m[1].trim();
    if (name && !GENERIC.has(name) && name !== 'કાલાવડ' && !/તાલુકા|પંથક|જિલ્લા/.test(name)) return name;
  }
  return '';
}

export function mentionsBareGaam(text) {
  const t = String(text || '');
  if (!/ગામ/.test(t)) return false;
  const village = findVillageName(t);
  if (village) {
    const stripped = t.split(village).join(' ');
    return /(?:^|[\s,])ગામ(?:ે|માં|ના|નું|ની)?(?:$|[\s,।.])/.test(stripped) && !stripped.includes(village);
  }
  return /ગામ/.test(t);
}

// Deep (28 Dec 2026): between stories use ONLY simple numbered transitions ("બીજા સમાચાર.", "ત્રીજા સમાચાર.", ...).
// No "હવે વધીએ અગત્યના સમાચાર ઉપર" / "હવે આગળ વધીએ..." / "હવે વાત કરીએ..." bridge lines.
export const NUMBERED_TRANSITIONS = [
  'પહેલા સમાચાર.',
  'બીજા સમાચાર.',
  'ત્રીજા સમાચાર.',
  'ચોથા સમાચાર.',
  'પાંચમા સમાચાર.',
  'છઠ્ઠા સમાચાર.',
  'સાતમા સમાચાર.',
  'આઠમા સમાચાર.',
  'નવમા સમાચાર.',
  'દસમા સમાચાર.',
];

/** index = 0-based index of the bridge (bridge before story index+2 uses index). Returns the numbered transition for story index+2. */
export function anchorTransition(index, village = '') {
  return ''; // Deep 2 Jan 2027: no connectors between stories
  const i = Math.max(0, Number(index) || 0);
  const storyNo = i + 2; // bridge index 0 precedes the 2nd story
  return NUMBERED_TRANSITIONS[Math.min(storyNo, NUMBERED_TRANSITIONS.length) - 1];
}

/** Numbered transition spoken before story number n (1-based). Story 1 starts directly (no bridge). */
export function numberedTransitionForStory(n) {
  return ''; // Deep 2 Jan 2027: no connectors between stories
  const k = Math.max(1, Number(n) || 1);
  if (k === 1) return '';
  return NUMBERED_TRANSITIONS[Math.min(k, NUMBERED_TRANSITIONS.length) - 1];
}

export function openWithoutVillage() {
  return NEWSROOM_REF.transitions.open_without_village[0];
}

function endSentence(s) {
  const t = String(s || '').replace(/[,\s]+$/, '').trim();
  if (!t) return '';
  return /[।.!?]$/.test(t) ? t : t + '.';
}

function speakableHeadline(headline, village) {
  let t = stripFiller(stripPublishers(headline)).replace(/^([^,]{2,30}),\s*/, '$1માં ');
  t = t.replace(/\s*[:：]\s*/g, ' ');
  if (village && !t.includes(village)) t = `${village} ગામે ${t}`;
  if (!village) t = t.replace(/(^|[\s,])ગામ(?:ે|માં|ના|નું|ની)?/g, '$1મહત્વના મુદ્દા');
  return endSentence(t);
}

/** Build a sparse/full single-story spoken script with no repeated lines. */
export function buildSpokenReelScript(post, opts = {}) {
  post = decodeNewsRecord(post);
  const intro = decodeNewsText(opts.intro) || 'નમસ્કાર, એટ ધીસ ટાઈમ કાલાવડમાં આપનું સ્વાગત છે.';
  const outro = decodeNewsText(opts.outro) || 'કાલાવડ તાલુકાના તાજા અને વિશ્વસનીય સમાચાર માટે જોડાયેલા રહો, એટ ધીસ ટાઈમ કાલાવડ સાથે.';
  const headline = post.headline || post.story_title || post.title || '';
  const summary = post.summary || post.story_excerpt || post.excerpt || '';
  const body = post.story_body || post.body || '';
  const bullets = Array.isArray(post.points) ? post.points : [];
  const hay = [headline, summary, body, post.location, post.story_place, post.caption].filter(Boolean).join(' ');
  const village = findVillageName(hay);
  const candidates = [
    speakableHeadline(headline, village),
    ...splitSpokenSentences(summary),
    ...splitSpokenSentences(body).slice(0, 4),
    ...bullets.flatMap((b) => splitSpokenSentences(b)),
  ];
  let lines = dedupeSpokenLines(candidates);
  if (!village) {
    lines = lines.map((l) => l.replace(/(^|[\s,])ગામ(?:ે|માં|ના|નું|ની)?/g, '$1મહત્વના મુદ્દા'));
    lines = dedupeSpokenLines(lines);
  }
  if (!lines.length && headline) lines = [speakableHeadline(headline, village)];
  const spoken = [intro, ...lines.map(endSentence), outro].filter(Boolean);
  const script = decodeNewsText(dedupeSpokenLines(spoken).join(' '), { collapse: true });
  return { script, lines, village, sparse: lines.length <= 1 };
}

export function sanitizeReelCaption(caption) {
  let t = stripFiller(stripPublishers(sanitizePosterText(caption, { collapse: false })));
  t = t.replace(/AajkaalDaily|Khabar Gujarat|News\b/gi, ' ');
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
}

export function parseOverride(mo) {
  if (!mo) return null;
  if (typeof mo === 'string') {
    try { mo = JSON.parse(mo); } catch { return null; }
  }
  return mo && typeof mo === 'object' ? mo : null;
}

export function isAiRefPhoto(url, source = '') {
  const u = String(url || '');
  const s = String(source || '');
  return s === 'ai-ref' || s === 'ai' || /\/storage\/v1\/object\/public\/post-media\/ai\/ref-/.test(u) || /\/gen-ref-/.test(u);
}

export function isOwnPostMedia(url) {
  return /\/storage\/v1\/object\/public\/post-media\//.test(String(url || ''));
}

export function isThirdPartyMedia(url) {
  const u = String(url || '');
  if (!u) return false;
  if (isOwnPostMedia(u) || /\/api\/media\//.test(u) || /dippaun\.github\.io/.test(u)) return false;
  return /^https?:\/\//.test(u);
}

/** Prefer editor media_override, especially watermark-free ai-ref photos. */
export function preferReelPhoto(post = {}, story = {}) {
  const mo = parseOverride(post.media_override);
  if (mo?.url && (isAiRefPhoto(mo.url, mo.source) || isOwnPostMedia(mo.url))) {
    return { url: mo.kind === 'video' ? (mo.poster || mo.url) : mo.url, via: mo.source || 'media_override' };
  }
  const own = [post.frame_url, story.image_url, post.reel_frame_url].find((u) => u && (isAiRefPhoto(u) || isOwnPostMedia(u) || /\/api\/media\/gen-ref-/.test(u)));
  if (own) return { url: own, via: isAiRefPhoto(own) ? 'ai-ref' : 'own-media' };
  if (mo?.url) return { url: mo.url, via: 'media_override' };
  return { url: '', via: 'none' };
}

export function latestEditedCopy(post = {}, story = {}) {
  post = decodeNewsRecord(post);
  story = decodeNewsRecord(story);
  return {
    headline: post.headline || story.title || '',
    summary: post.summary || story.excerpt || '',
    body: story.body || post.summary || story.excerpt || '',
    location: post.location || story.place || 'કાલાવડ',
    caption: post.caption || '',
  };
}

export function isKalavadRow(row = {}) {
  if (row.kalavad === true || row.kalavad === 1 || row.kprimary === 1 || row.story_kalavad === true) return true;
  const tag = String(row.tag || row.story_tag || '');
  return tag === 'kalavad' || tag === 'કાલાવડ';
}

/** Filter live Supabase-shaped rows to fresh last-24h Kalavad items and attach latest copy + photo. */

const SEASONAL_FESTIVALS = [
  { re: /અષાઢી\s*બીજ|ashadhi\s*bij|રથયાત્રા|rathyatra/i, months: [6, 7] },
  { re: /હોળી|ધૂળેટી|\bholi\b|\bdhuleti\b/i, months: [2, 3] },
  { re: /દિવાળી|દીપાવલી|બેસતું\s*વર્ષ|\bdiwali\b/i, months: [10, 11] },
  { re: /નવરાત્રી|નવરાત્રિ|\bnavratri\b/i, months: [9, 10, 11] },
  { re: /ઉત્તરાયણ|મકર\s*સંક્રાંતિ|\buttarayan\b/i, months: [1] },
  { re: /જન્માષ્ટમી|\bjanmashtami\b/i, months: [8, 9] },
];

export function isOutOfSeasonFestival(text, now = Date.now()) {
  const s = decodeNewsText(text || '');
  if (!s) return false;
  const ist = new Date(Number(now) + 5.5 * 3600 * 1000);
  const month = ist.getUTCMonth() + 1;
  for (const f of SEASONAL_FESTIVALS) {
    if (f.re.test(s) && !f.months.includes(month)) return true;
  }
  return false;
}

export function isDuplicatePost(row = {}) {
  if (!row || typeof row !== 'object') return false;
  if (row.duplicate_of) return true;
  let val = row.validation;
  if (typeof val === 'string') {
    try { val = JSON.parse(val); } catch { val = null; }
  }
  if (val && typeof val === 'object') {
    if (val.duplicate_of || val.duplicate_reason) return true;
  }
  return false;
}

export function selectLiveReelItems(rows, now = Date.now(), opts = {}) {
  const out = [];
  const seen = new Set();
  for (const row of rows || []) {
    const published = row.published_at || row.story_published_at;
    if (!isKalavadRow(row)) continue;
    if (!isFreshNews(published, now)) continue;
    if (String(row.status || '') === 'rejected') continue;
    if (isDuplicatePost(row)) continue;
    if (reelStoryTextProblem(row)) continue;
    const reelVerdict = storedReelVerdict(row);
    let reelAi = reelVerdict.value;
    if ((!reelVerdict.present || reelVerdictStale(row)) && opts.deferUnchecked) {
      // Hydration only: the renderer runs the existing AI check before choosing this story.
      reelAi = null;
    } else if (!reelVerdict.present || reelVerdictStale(row)) {
      continue; // Unchecked stories must go through selectVerifiedLiveReelItems first.
    } else if (!reelVerdictPasses(reelAi)) {
      continue;
    }
    const copyPreview = [row.headline, row.title, row.summary, row.excerpt].filter(Boolean).join(' ');
    if (isOutOfSeasonFestival(copyPreview, now)) continue;
    const usedStories = opts?.usedStoryIds ? new Set([...opts.usedStoryIds].map(String)) : null;
    const usedPosts = opts?.usedPostIds ? new Set([...opts.usedPostIds].map(String)) : null;
    const key = String(row.story_id || row.id || row.post_id);
    const postKey = row.post_id != null ? String(row.post_id) : (row.id != null ? String(row.id) : '');
    if (usedStories && usedStories.has(key)) continue;
    if (usedPosts && postKey && usedPosts.has(postKey)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    const copy = latestEditedCopy(row, row);
    const photo = preferReelPhoto(row, row);
    out.push({
      ...row,
      ...copy,
      photo_url: photo.url,
      photo_via: photo.via,
      published_at: published,
    });
  }
  return out;
}

export function spokenHasDuplicate(script) {
  const parts = splitSpokenSentences(script);
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (isNearDuplicate(parts[i], parts[j])) return true;
    }
  }
  return false;
}

/** Select reel stories, running the existing AI check for stories without a current verdict. */
export async function selectVerifiedLiveReelItems(rows = [], now = Date.now(), opts = {}) {
  const candidates = selectLiveReelItems(rows, now, { ...opts, deferUnchecked: true });
  const original = new Map();
  for (const row of rows || []) original.set(String(row.story_id || row.id || row.post_id), row);
  // Preserve original rows so the AI check sees the same content as the feed publisher.
  const toCheck = candidates.map((r) => {
    const o = original.get(String(r.story_id || r.id || r.post_id));
    return o && String(o.post_id ?? '') === String(r.post_id ?? '') ? o : r;
  });
  const verified = await prepareVerifiedReelRows(toCheck, opts);
  return selectLiveReelItems(verified, now, { ...opts, deferUnchecked: false });
}
