import crypto from 'node:crypto';
import { matchKalavadTaluka, loadNewsEngineModel } from './news-engine.mjs';
import { resolveSlide2 } from './slide2.mjs';
import { isGenericStockUrl } from './stock-photo.mjs';

// Pre-post AI gate for AT THIS TIME Kalavad feed posts (Dec 30, 2026).
// Runs on the FINAL post immediately before it is published to Instagram, on every feed-post path
// (automatic pipeline, explicit post ids, Admin Upload -> ig_publish_requests worker), from publishCarouselPost.
// Gemini sees headline, full body, Slide 2 text, caption, category, location, source title/link and the actual photo.
// Fail closed: API error, timeout, malformed answer or missing image => verdict "retry" (do not publish).

export const GATE_VERSION = 2;
const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash'];

const ROUNDUP_TITLE_RE = /મહત્વના\s*સમાચાર|મુખ્ય\s*સમાચાર|ટોચના\s*સમાચાર|મોટા\s*સમાચાર|તાજા\s*સમાચાર\s*એક\s*સાથે|એક\s*નજરમાં|સમાચાર\s*એક\s*સાથે|લાઈવ\s*(?:અપડેટ|બ્લોગ|ન્યૂઝ)|લાઇવ\s*(?:અપડેટ|બ્લોગ|ન્યૂઝ)|\blive\s*(?:blog|updates?|news)\b|\btop\s*(?:news|headlines|stories)\b|\bnews\s*roundup\b|\bheadlines\s*today\b|\bdaily\s*(?:news\s*)?(?:roundup|wrap)\b|\bmorning\s*briefing\b/i;
const ROUNDUP_URL_RE = /live-news|live-blog|liveblog|live-updates?|news-today|today-news|top-news|headlines-in-gujarati|daily-breaking|roundup|morning-news|evening-news|news-bulletin/i;

/** Deterministic roundup / live-blog detection from the source title and URL. */
export function detectRoundup({ title = '', link = '', headline = '' } = {}) {
  const hits = [];
  if (ROUNDUP_TITLE_RE.test(String(title || ''))) hits.push('roundup_source_title');
  if (ROUNDUP_TITLE_RE.test(String(headline || ''))) hits.push('roundup_headline');
  if (ROUNDUP_URL_RE.test(String(link || ''))) hits.push('roundup_source_url');
  return { roundup: hits.length > 0, hits };
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function slide2Text(p) {
  try {
    const d = resolveSlide2({
      headline: p.headline, summary: p.summary, body: p.story_body || (Array.isArray(p.caption_parts?.body) ? p.caption_parts.body : null),
      keywords: p.keywords, tag: p.keyword, slide2: p.slide2, caption_parts: p.caption_parts, source: p.story_publisher,
    });
    return [d.headline, ...(d.points || [])].filter(Boolean).join('\n');
  } catch {
    return '';
  }
}

export function photoUrlOf(p) {
  const mo = p?.media_override;
  if (mo && mo.url) return mo.kind === 'video' ? (mo.poster || '') : mo.url;
  return p?.story_image_url || '';
}

/** Stable fingerprint of everything the verdict depends on. Any edit (text, caption, category, place, photo, slides) changes it. */
export function contentRevision(p, extra = {}) {
  const slides = Array.isArray(p.slides) ? p.slides : [];
  const parts = [
    'v' + GATE_VERSION, p.id, p.rev ?? '', p.headline || '', p.summary || '', p.caption || '', p.category || '', p.location || '',
    JSON.stringify(p.slide2 ?? null), JSON.stringify(p.caption_parts ?? null), p.story_title || '', p.story_link || '',
    String(p.story_body || '').slice(0, 6000), photoUrlOf(p), p.frame_url || '', slides.join('|'), extra.captionOverride || '',
  ];
  return sha(parts.join('\u241f'));
}

function villagesList() {
  const m = loadNewsEngineModel();
  return [...new Set((m.villages || []).map((v) => v.gu).filter(Boolean))].join(', ');
}

export function buildGatePrompt(c) {
  return [
    'You are the final editor for "AT THIS TIME Kalavad", a Gujarati Instagram news page that posts ONLY news about Kalavad town and villages of Kalavad taluka (Jamnagar district, Gujarat, India).',
    'Kalavad taluka villages include: ' + villagesList() + '.',
    'Check the post below and the attached photo. Answer strictly from the evidence.',
    '',
    'HEADLINE: ' + c.headline,
    'CATEGORY: ' + c.category,
    'LOCATION LABEL ON POST: ' + c.location,
    'SOURCE TITLE: ' + c.sourceTitle,
    'SOURCE LINK: ' + c.sourceLink,
    'SOURCE PUBLISHER: ' + c.publisher,
    'PHOTO URL (clue only; judge the image itself): ' + (c.photoUrl || ''),
    'POST SUMMARY: ' + c.summary,
    'SLIDE 2 TEXT (as printed on the post): ' + c.slide2,
    'FULL STORY BODY: ' + c.body,
    'INSTAGRAM CAPTION: ' + c.caption,
    '',
    'Decide:',
    '1. headline_body_same_event: true only if the headline and the body/Slide 2 text describe the SAME single news event. If the body or Slide 2 is about a different event, or mixes several unrelated stories, false.',
    '2. is_roundup: true if the source is a daily roundup, "today\'s important news", live blog or bulletin combining several unrelated stories, or if Slide 2/body covers several unrelated events.',
    '3. in_kalavad_taluka: true only if the event itself happened in, or is directly about, Kalavad town or a Kalavad taluka village. Statewide Gujarat news, other cities (Ahmedabad, Gandhinagar, Jamnagar city, Rajkot...), national sports/politics and other states are false. Beware lookalike names: "ડેરી" can mean a dairy (e.g. સાબરડેરી) and not Deri village; "નાગપુર" can be Nagpur city in Maharashtra and not Nagpur village of Kalavad. A lookalike word does not make it Kalavad news.',
    '4. category_fits: true if the category and location label fit the story.',
    '5. photo_depicts_story: true only if the attached photo shows the subject of THIS story (the event, activity, people, place or objects it is about). A generic village scene for an unrelated story is false.',
    '7. photo_is_generic_stock: true if the photo is a generic stock, symbolic, representative or file image rather than a picture of this specific story. Examples: yellow crime-scene barrier tape ("CRIME SCENE DO NOT CROSS"), symbolic handcuffs or a gavel, a generic handshake, or a decorative generic landscape. This is true even when the generic image is loosely related to the topic. A real photograph of the people, animal, farm, institution or place involved in this story is false, including a real courthouse in a court verdict story and a real photo of an animal treated by a veterinary team. An original illustrative image that specifically depicts the action and subject of this story is false.',
    '6. photo_has_other_watermark: true if the photo carries another news outlet\'s watermark, logo, channel label or date overlay. The AT THIS TIME Kalavad frame, logo and sponsor band are allowed.',
    '',
    'Return JSON only with exactly these keys: {"headline_body_same_event":bool,"is_roundup":bool,"in_kalavad_taluka":bool,"event_place":"place where the event happened","category_fits":bool,"photo_depicts_story":bool,"photo_has_other_watermark":bool,"photo_is_generic_stock":bool,"reasons":["short English reasons for any false/true problem"]}',
  ].join('\n');
}

async function fetchImage(url, fetchFn) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000) return null;
    const png = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50;
    const jpg = buf[0] === 0xff && buf[1] === 0xd8;
    const webp = buf.subarray(8, 12).toString() === 'WEBP';
    if (!png && !jpg && !webp) return null;
    return { bytes: buf, mime: png ? 'image/png' : webp ? 'image/webp' : 'image/jpeg' };
  } catch {
    return null;
  }
}

function parseVerdict(text) {
  const raw = String(text || '').trim().replace(/^\`\`\`(?:json)?/i, '').replace(/\`\`\`$/, '').trim();
  let j;
  try { j = JSON.parse(raw); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const keys = ['headline_body_same_event', 'is_roundup', 'in_kalavad_taluka', 'category_fits', 'photo_depicts_story', 'photo_has_other_watermark', 'photo_is_generic_stock'];
  for (const k of keys) if (typeof j[k] !== 'boolean') return null;
  return j;
}

async function askGemini(prompt, images, key, fetchFn, timeoutMs) {
  let last = 'gemini_unavailable';
  for (const model of MODELS) {
    try {
      const parts = [{ text: prompt }];
      for (const im of images) parts.push({ inlineData: { mimeType: im.mime, data: im.bytes.toString('base64') } });
      const res = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) { last = 'gemini_http_' + res.status; continue; }
      const j = await res.json();
      const text = j.candidates?.[0]?.content?.parts?.map((x) => x.text || '').join('') || '';
      const parsed = parseVerdict(text);
      if (!parsed) { last = 'gemini_malformed_answer'; continue; }
      return { ok: true, parsed, model };
    } catch (e) {
      last = /timeout|abort/i.test(String(e?.name || e?.message || e)) ? 'gemini_timeout' : 'gemini_error';
    }
  }
  return { ok: false, error: last };
}

const PLAIN = {
  headline_body_mismatch: 'The headline and the story text are about different events.',
  roundup: 'The source is a daily roundup / live-news page with several stories, not one Kalavad story.',
  not_kalavad: 'The story is not about Kalavad taluka.',
  category_mismatch: 'The category or location label does not fit the story.',
  photo_mismatch: 'The photo does not show this story.',
  photo_generic_stock: 'The photo is a generic stock image, not a photo of this story.',
  photo_watermark: 'The photo has another outlet\'s watermark or logo.',
};

/**
 * Evaluate one post. post = posts row joined with story_* fields (atur-bridge get_post shape).
 * Returns structured verdict: { verdict: 'pass'|'reject'|'photo_fail'|'retry', allow, reasons[], plain_reason, checks{}, content_rev, ... }
 */
export async function evaluatePrePostGate(post, opts = {}) {
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const key = opts.apiKey ?? process.env.GEMINI_API_KEY ?? '';
  const timeoutMs = opts.timeoutMs ?? 45000;
  const captionOverride = opts.captionOverride || '';
  const content_rev = contentRevision(post, { captionOverride });
  const base = { gate_version: GATE_VERSION, content_rev, post_rev: post?.rev ?? null, checked_at: new Date().toISOString() };
  const retry = (reason, extra = {}) => ({ ...base, verdict: 'retry', allow: false, retry: true, reasons: [reason], plain_reason: 'The AI check could not finish (' + reason + '). The post was not published and will be checked again later.', ...extra });

  const headline = String(post.headline || '').trim();
  const body = String(post.story_body || '').trim();
  const summary = String(post.summary || '').trim();
  if (!headline) return { ...base, verdict: 'reject', allow: false, reasons: ['headline_missing'], plain_reason: 'The post has no headline.' };

  const roundup = detectRoundup({ title: post.story_title, link: post.story_link, headline });
  const taluka = matchKalavadTaluka(headline, [summary, body].filter(Boolean).join('\n'));

  // Images: the photo used on the final slide, plus the final rendered Slide 1 and Slide 2.
  const photoUrl = opts.photoUrl ?? photoUrlOf(post);
  const slide1Url = opts.slide1Url ?? post.frame_url;
  const slide2Url = opts.slide2Url ?? (Array.isArray(post.slides) ? post.slides[0] : '');
  const [photo, s1, s2] = await Promise.all([
    opts.photoBytes ? Promise.resolve({ bytes: Buffer.from(opts.photoBytes), mime: 'image/jpeg' }) : fetchImage(photoUrl, fetchFn),
    opts.slide1Bytes ? Promise.resolve({ bytes: Buffer.from(opts.slide1Bytes), mime: 'image/jpeg' }) : fetchImage(slide1Url, fetchFn),
    opts.slide2Bytes ? Promise.resolve({ bytes: Buffer.from(opts.slide2Bytes), mime: 'image/jpeg' }) : fetchImage(slide2Url, fetchFn),
  ]);
  if (!s1) return retry('final_slide1_missing');
  if (!photo && !s1) return retry('photo_missing');
  if (!key) return retry('gemini_key_missing');

  const s2text = slide2Text(post);
  const prompt = buildGatePrompt({
    headline, category: post.category || '', location: post.location || post.story_place || '',
    photoUrl: photoUrl || '', sourceTitle: post.story_title || '', sourceLink: post.story_link || '', publisher: post.story_publisher || '',
    summary, slide2: s2text, body: (body || summary).slice(0, 6000), caption: captionOverride || post.caption || '',
  }) + '\nAttached images in order: ' + [photo ? 'the photo used on the post' : null, 'final Slide 1', s2 ? 'final Slide 2' : null].filter(Boolean).join(', ') + '. Judge the photo from the photo image (or the photo area of Slide 1).';
  const images = [photo, s1, s2].filter(Boolean);
  const g = await askGemini(prompt, images, key, fetchFn, timeoutMs);
  if (!g.ok) return retry(g.error, { deterministic: { roundup: roundup.hits, taluka: taluka.why } });

  const a = g.parsed;
  const reasons = [];
  const textFails = [];
  if (roundup.roundup) { reasons.push(...roundup.hits); textFails.push('roundup'); }
  if (a.is_roundup) { reasons.push('ai_roundup_or_multi_story'); textFails.push('roundup'); }
  if (!a.headline_body_same_event) { reasons.push('ai_headline_body_mismatch'); textFails.push('headline_body_mismatch'); }
  if (!taluka.ok) { reasons.push('taluka_check:' + (taluka.why || 'no_kalavad_match')); textFails.push('not_kalavad'); }
  if (!a.in_kalavad_taluka) { reasons.push('ai_not_kalavad_taluka' + (a.event_place ? ':' + String(a.event_place).slice(0, 60) : '')); textFails.push('not_kalavad'); }
  if (!a.category_fits) { reasons.push('ai_category_or_location_mismatch'); textFails.push('category_mismatch'); }
  const photoFails = [];
  if (!a.photo_depicts_story) { reasons.push('ai_photo_does_not_depict_story'); photoFails.push('photo_mismatch'); }
  if (a.photo_is_generic_stock || isGenericStockUrl(photoUrl)) { reasons.push('ai_photo_generic_stock'); photoFails.push('photo_generic_stock'); }
  if (a.photo_has_other_watermark) { reasons.push('ai_photo_other_outlet_watermark'); photoFails.push('photo_watermark'); }
  if (!photo) reasons.push('source_photo_unavailable_slide_checked');

  const modelReasons = Array.isArray(a.reasons) ? a.reasons.map((x) => String(x).slice(0, 200)).slice(0, 6) : [];
  const checks = {
    headline_body_same_event: a.headline_body_same_event, is_roundup: a.is_roundup || roundup.roundup, in_kalavad_taluka: a.in_kalavad_taluka && taluka.ok,
    deterministic_taluka: { ok: taluka.ok, why: taluka.why, place: taluka.place }, event_place: a.event_place || '', category_fits: a.category_fits,
    photo_depicts_story: a.photo_depicts_story, photo_has_other_watermark: a.photo_has_other_watermark, photo_is_generic_stock: a.photo_is_generic_stock || isGenericStockUrl(photoUrl), photo_url: photoUrl || null, slide1_url: slide1Url || null,
  };
  if (textFails.length) {
    const uniq = [...new Set(textFails)];
    return { ...base, verdict: 'reject', allow: false, reasons, model_reasons: modelReasons, plain_reason: uniq.map((k) => PLAIN[k]).join(' '), checks, model: g.model };
  }
  if (photoFails.length) {
    const uniq = [...new Set(photoFails)];
    return { ...base, verdict: 'photo_fail', allow: false, reasons, model_reasons: modelReasons, plain_reason: uniq.map((k) => PLAIN[k]).join(' '), checks, model: g.model };
  }
  return { ...base, verdict: 'pass', allow: true, reasons: ['coherent_kalavad_story_with_matching_photo', ...reasons], model_reasons: modelReasons, plain_reason: 'AI check passed: one Kalavad story, headline, text and photo match.', checks, model: g.model };
}

/** Merge the verdict into posts.validation without losing existing fields. */
export function mergeValidation(existing, verdict) {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  return { ...base, ai_prepost: verdict };
}
