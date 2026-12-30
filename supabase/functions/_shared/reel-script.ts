import { decodeNewsText } from './html-entities.ts';
import { reelStoryTextProblem, storedReelVerdict, reelVerdictPasses, reelVerdictStale, prepareVerifiedReelRows } from './reel-story-gate.ts';
// Deno copy of lib/reel-script.mjs for Edge Functions. Keep behaviour identical.
import NEWSROOM_REF from './gujarati-newsroom-script.json' with { type: 'json' };
import { isFreshNews, MAX_NEWS_AGE_HOURS } from './news-age.ts';
import { sanitizePosterText } from './gujarati-text.ts';

export { NEWSROOM_REF, MAX_NEWS_AGE_HOURS as MAX_REEL_AGE_HOURS };

const FILLER = [...(NEWSROOM_REF.filler_phrases || [])].sort((a, b) => b.length - a.length);
const VILLAGES = (NEWSROOM_REF.villages || [])
  .map((v: { gu?: string }) => String(v.gu || '').trim())
  .filter(Boolean)
  .sort((a, b) => b.length - a.length);
const GENERIC = new Set(NEWSROOM_REF.generic_places || []);
const PUBLISHERS = /\b(Aajkaal ?Daily|Aajkaal|Divya ?Bhaskar|Sandesh( News)?|Gujarat Samachar|TV9( Gujarati)?|ABP Asmita|VTV( Gujarati| Digital)?|Zee 24 Kalak|GSTV|News18( Gujarati)?|BBC( News)?( Gujarati)?|Akila|Khabar Gujarat|Google News)\b|આજકાલ( ડેલી)?|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર|ટીવી ?9|એબીપી અસ્મિતા|ઝી 24 કલાક|ખબર ગુજરાત/gi;
const SOURCE_HANDLES = /@[\w.]+|instagram\.com|facebook\.com|youtube\.com|youtu\.be/gi;

export const LIVE_KALAVAD_SQL = `
select p.id as post_id, p.story_id, p.headline, p.summary, p.caption, p.location, p.status, p.media_override,
       p.frame_url, p.reel_frame_url, p.slides, p.edited_at, p.admin_version, p.active,
       s.id as story_id, s.title, s.excerpt, s.body, s.link, s.image_url, s.published_at, s.place, s.kalavad, s.tag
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

export function stripPublishers(text: unknown) {
  return decodeNewsText(text || '').replace(PUBLISHERS, ' ').replace(SOURCE_HANDLES, ' ').replace(/\s+/g, ' ').trim();
}

export function stripFiller(text: unknown) {
  let t = sanitizePosterText(String(text || ''), { collapse: false });
  for (const phrase of FILLER) if (phrase) t = t.split(phrase).join(' ');
  t = t.replace(/આ સિવાયની\s+વધુ\s+(વિગતો|માહિતી)\s+ઉપલબ્ધ\s+નથી[.]?/g, ' ');
  t = t.replace(/વધુ\s+(વિગતો|માહિતી)\s+(ઉપલબ્ધ નથી|ટૂંક સમયમાં)[.]?/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function normalizeSpoken(text: unknown) {
  return stripFiller(stripPublishers(text))
    .replace(/[।.!?,"'`“”‘’:;|/\\()[\]{}]/g, ' ')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function tokens(text: unknown) {
  return new Set((normalizeSpoken(text).match(/[\u0A80-\u0AFF]{2,}|[a-z0-9]{2,}/gi) || []).map((w) => w.toLowerCase()));
}

export function isNearDuplicate(a: unknown, b: unknown) {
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

export function isFillerOnly(text: unknown) {
  const n = normalizeSpoken(text);
  if (!n) return true;
  return /^(આ સિવાયની )?(વધુ )?(વિગતો|માહિતી) (ઉપલબ્ધ નથી|ટૂંક સમયમાં)$/.test(n);
}

export function splitSpokenSentences(text: unknown) {
  const clean = stripFiller(stripPublishers(text));
  if (!clean) return [];
  return clean.split(/(?<=[।.!?])\s+|\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s && !isFillerOnly(s));
}

export function dedupeSpokenLines(lines: unknown[]) {
  const kept: string[] = [];
  for (const raw of lines || []) {
    const line = stripFiller(stripPublishers(String(raw || ''))).replace(/\s+/g, ' ').trim();
    if (!line || isFillerOnly(line)) continue;
    if (kept.some((k) => isNearDuplicate(k, line))) continue;
    kept.push(line);
  }
  return kept;
}

export function findVillageName(text: unknown) {
  const hay = String(text || '');
  if (!hay) return '';
  for (const name of VILLAGES) if (name && hay.includes(name)) return name;
  const m = hay.match(/([\u0A80-\u0AFF]{2,18}(?:\s+[\u0A80-\u0AFF]{2,12})?)\s+ગામ(?:ે|માં|ના|નું|ની)?/);
  if (m) {
    const name = m[1].trim();
    if (name && !GENERIC.has(name) && name !== 'કાલાવડ' && !/તાલુકા|પંથક|જિલ્લા/.test(name)) return name;
  }
  return '';
}

export function sanitizeReelCaption(caption: unknown) {
  let t = stripFiller(stripPublishers(sanitizePosterText(caption, { collapse: false })));
  t = t.replace(/AajkaalDaily|Khabar Gujarat|News\b/gi, ' ');
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
}

export function parseOverride(mo: unknown) {
  if (!mo) return null;
  if (typeof mo === 'string') {
    try { mo = JSON.parse(mo); } catch { return null; }
  }
  return mo && typeof mo === 'object' ? mo as Record<string, unknown> : null;
}

export function isAiRefPhoto(url: unknown, source: unknown = '') {
  const u = String(url || '');
  const s = String(source || '');
  return s === 'ai-ref' || s === 'ai' || /\/storage\/v1\/object\/public\/post-media\/ai\/ref-/.test(u) || /\/gen-ref-/.test(u);
}

export function isOwnPostMedia(url: unknown) {
  return /\/storage\/v1\/object\/public\/post-media\//.test(String(url || ''));
}

export function preferReelPhoto(post: Record<string, unknown> = {}, story: Record<string, unknown> = {}) {
  const mo = parseOverride(post.media_override);
  if (mo?.url && (isAiRefPhoto(mo.url, mo.source) || isOwnPostMedia(mo.url))) {
    const url = mo.kind === 'video' ? (mo.poster || mo.url) : mo.url;
    return { url: String(url), via: String(mo.source || 'media_override') };
  }
  const own = [post.frame_url, story.image_url, post.reel_frame_url].find((u) => u && (isAiRefPhoto(u) || isOwnPostMedia(u)));
  if (own) return { url: String(own), via: isAiRefPhoto(own) ? 'ai-ref' : 'own-media' };
  if (mo?.url) return { url: String(mo.url), via: 'media_override' };
  return { url: '', via: 'none' };
}

export function isKalavadRow(row: Record<string, unknown> = {}) {
  if (row.kalavad === true || row.kalavad === 1 || row.kprimary === 1 || row.story_kalavad === true) return true;
  const tag = String(row.tag || row.story_tag || '');
  return tag === 'kalavad' || tag === 'કાલાવડ';
}


const SEASONAL_FESTIVALS = [
  { re: /અષાઢી\s*બીજ|ashadhi\s*bij|રથયાત્રા|rathyatra/i, months: [6, 7] },
  { re: /હોળી|ધૂળેટી|\bholi\b|\bdhuleti\b/i, months: [2, 3] },
  { re: /દિવાળી|દીપાવલી|બેસતું\s*વર્ષ|\bdiwali\b/i, months: [10, 11] },
  { re: /નવરાત્રી|નવરાત્રિ|\bnavratri\b/i, months: [9, 10, 11] },
  { re: /ઉત્તરાયણ|મકર\s*સંક્રાંતિ|\buttarayan\b/i, months: [1] },
  { re: /જન્માષ્ટમી|\bjanmashtami\b/i, months: [8, 9] },
];

export function isOutOfSeasonFestival(text: unknown, now = Date.now()) {
  const s = decodeNewsText(text || '');
  if (!s) return false;
  const ist = new Date(Number(now) + 5.5 * 3600 * 1000);
  const month = ist.getUTCMonth() + 1;
  for (const f of SEASONAL_FESTIVALS) {
    if (f.re.test(s) && !f.months.includes(month)) return true;
  }
  return false;
}

export function isDuplicatePost(row: any = {}) {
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

export function selectLiveReelItems(rows: any[], now = Date.now(), opts: { usedStoryIds?: Iterable<number | string>; usedPostIds?: Iterable<number | string>; deferUnchecked?: boolean } = {}) {
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const row of rows || []) {
    const published = row.published_at || row.story_published_at;
    if (!isKalavadRow(row) || !isFreshNews(published, now)) continue;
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
    const photo = preferReelPhoto(row, row);
    out.push({
      ...row,
      headline: row.headline || row.title || '',
      summary: row.summary || row.excerpt || '',
      photo_url: photo.url,
      photo_via: photo.via,
      published_at: published,
    });
  }
  return out;
}

/** Select reel stories, running the existing AI check for stories without a current verdict. */
export async function selectVerifiedLiveReelItems(rows: any[] = [], now = Date.now(), opts: any = {}) {
  const candidates = selectLiveReelItems(rows, now, { ...opts, deferUnchecked: true });
  const original = new Map<string, any>();
  for (const row of rows || []) original.set(String(row.story_id || row.id || row.post_id), row);
  // Preserve original rows so the AI check sees the same content as the feed publisher.
  const toCheck = candidates.map((r: any) => {
    const o = original.get(String(r.story_id || r.id || r.post_id));
    return o && String(o.post_id ?? '') === String(r.post_id ?? '') ? o : r;
  });
  const verified = await prepareVerifiedReelRows(toCheck as any, opts as any);
  return selectLiveReelItems(verified, now, { ...opts, deferUnchecked: false });
}
