#!/usr/bin/env node
import { decodeNewsText, decodeNewsRecord } from '../lib/html-entities.mjs';
/**
 * scripts/atur-studio-action.mjs
 * Live Studio Action Helper for AT THIS TIME KALAVAD.
 *
 * Usage:
 *   node scripts/atur-studio-action.mjs --action update_photo --post <id> [--query "..."] [--photo-url "..."] [--request-id <uuid>]
 *   node scripts/atur-studio-action.mjs --action update_copy --post <id> --headline "..." [--detail "..."] [--caption "..."] [--request-id <uuid>]
 *   node scripts/atur-studio-action.mjs --action make_audio_video --post <id> [--note "..."] [--request-id <uuid>]
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import {
  callAturBridge,
  renderAndUploadPosters,
  generateKalavadRefPhoto,
  sanitizePublicGujarati,
} from './atur-bridge-client.mjs';
import { renderPosterTemplate, renderPosterDetail } from '../lib/poster-template.mjs';
import { atmDate } from '../lib/atm-layout.mjs';
import {
  buildSpokenReelScript,
  dedupeSpokenLines,
  findVillageName,
  preferReelPhoto,
  sanitizeReelCaption,
  stripFiller,
  stripPublishers,
} from '../lib/reel-script.mjs';
import { isFreshNews } from '../lib/news-age.mjs';

process.env.POSTER_MODE = 'template';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true });
const { usablePhoto } = jiti(path.join(root, 'lib', 'poster-photo.ts'));

const args = process.argv.slice(2);
const argVal = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

const ACTION = argVal('--action', '');
const POST_ID = Number(argVal('--post', '0'));
const REQUEST_ID = argVal('--request-id', null);
const QUERY = argVal('--query', '');
const PHOTO_URL = argVal('--photo-url', '');
const HEADLINE_ARG = argVal('--headline', null);
const DETAIL_ARG = argVal('--detail', null);
const CAPTION_ARG = argVal('--caption', null);
const NOTE = argVal('--note', '');

const KANIKA_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || '6oIHlOjYXVFXVKDotkyD'; // AT THIS TIME Kalavad Anchor (cloned)
const EL_MODEL = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';

async function downloadCleanPhoto(url) {
  const r = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36', accept: 'image/*' },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`Photo download HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const check = usablePhoto(buf, 500, 320);
  if (!check.ok) throw new Error(`Photo rejected: ${check.reason}`);
  return buf;
}

async function resolvePhotoForPost(post, customQuery, customUrl) {
  if (customUrl && /\/storage\/v1\/object\/public\/post-media\//.test(customUrl)) {
    return { bytes: await downloadCleanPhoto(customUrl), via: 'custom-url', detail: customUrl.slice(0, 120), url: customUrl };
  }
  const preferred = preferReelPhoto(post, { image_url: post.story_image_url });
  if (preferred.url) {
    try {
      return { bytes: await downloadCleanPhoto(preferred.url), via: preferred.via, detail: preferred.url.slice(0, 120), url: preferred.url };
    } catch (e) {
      console.error('preferred reel photo skipped:', String(e?.message || e).slice(0, 120));
    }
  }
  const generated = await generateKalavadRefPhoto({
    headline: customQuery || post.headline || post.story_title || '',
    summary: post.summary || post.story_excerpt || '',
    body: post.story_body || post.summary || '',
    postId: post.id || POST_ID,
    publishedAt: post.story_published_at || post.published_at || post.created_at,
    kalavad: true,
    manual: true, // editor clicked Deep ફોટો / studio action
  });
  if (generated) return { bytes: generated.bytes, via: generated.via, detail: generated.beat || 'ai-ref', url: generated.url };
  return null;
}


// ---------------- Gujarati TV-news anchor script (modelled on TV9 Gujarati / ABP Asmita / Sandesh News bulletins) ----------------
const ANCHOR_INTRO = 'નમસ્કાર, એટ ધીસ ટાઈમ કાલાવડમાં આપનું સ્વાગત છે.';
const ANCHOR_OUTRO = 'કાલાવડ તાલુકાના તાજા અને વિશ્વસનીય સમાચાર માટે જોડાયેલા રહો, એટ ધીસ ટાઈમ કાલાવડ સાથે.';

const GU_ABBR = [
  [/ગ્રા\.\s*પં\.(\s*)ના/g, 'ગ્રામ પંચાયત$1ના'], [/ગ્રા\.\s*પં\./g, 'ગ્રામ પંચાયત'],
  [/જિ\.\s*પં\.(\s*)ના/g, 'જિલ્લા પંચાયત$1ના'], [/જિ\.\s*પં\./g, 'જિલ્લા પંચાયત'],
  [/તા\.\s*પં\.(\s*)ના/g, 'તાલુકા પંચાયત$1ના'], [/તા\.\s*પં\./g, 'તાલુકા પંચાયત'],
  [/(^|[\s,(])રૂ\.\s*/g, '$1રૂપિયા '], [/₹\s*/g, 'રૂપિયા '],
  [/(^|[\s,(])તા\.\s*(?=[\d૦-૯])/g, '$1તારીખ '],
  [/(^|[\s,(])જિ\.\s*/g, '$1જિલ્લા '], [/(^|[\s,(])તા\.\s*/g, '$1તાલુકા '],
  [/(^|[\s,(])નં\.\s*/g, '$1નંબર '], [/(^|[\s,(])ડૉ\.\s*/g, '$1ડોક્ટર '],
  [/\bRTI\b/gi, 'આરટીઆઈ'], [/આર\.\s*ટી\.\s*આઈ\.?/g, 'આરટીઆઈ'],
  [/\bFIR\b/gi, 'એફઆઈઆર'], [/\bPI\b/g, 'પોલીસ ઇન્સ્પેક્ટર'], [/\bPSI\b/g, 'પોલીસ સબ ઇન્સ્પેક્ટર'],
  [/\bAT THIS TIME KALAVAD\b/gi, 'એટ ધીસ ટાઈમ કાલાવડ'], [/\bAT THIS TIME\b/gi, 'એટ ધીસ ટાઈમ'],
  [/%/g, ' ટકા'], [/&/g, ' અને '],
];

const PUBLISHERS = /\b(Aajkaal ?Daily|Aajkaal|Divya ?Bhaskar|Sandesh( News)?|Gujarat Samachar|TV9( Gujarati)?|ABP Asmita|VTV( Gujarati| Digital)?|Zee 24 Kalak|GSTV|News18( Gujarati)?|BBC( News)?( Gujarati)?|Akila|Nobat|Khabarchhe|Abtak ?Media)\b|આજકાલ( ડેલી)?|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર|ટીવી ?9|એબીપી અસ્મિતા|ઝી 24 કલાક/gi;

const cleanStoryText = (t) => normalizeForGujaratiTts(stripFiller(stripPublishers(String(t || '').replace(/^\s*કાલાવડ વિસ્તારમાંથી તાજા સમાચાર\s*[:：]\s*/, ''))));

/** Make text safe for natural Gujarati TTS: expand abbreviations/symbols, drop publishers, newspaper punctuation. */
export function normalizeForGujaratiTts(text) {
  let t = sanitizePublicGujarati(text).replace(PUBLISHERS, ' ');
  for (const [re, rep] of GU_ABBR) t = t.replace(re, rep);
  return t
    .replace(/[\u0A80-\u0AFF]+\.[\u0A80-\u0AFF]+\.?/g, (m) => m) // keep unknown dotted forms as-is
    .replace(/\.{2,}|…/g, ',')
    .replace(/\s*[:;|]\s*/g, ', ')
    .replace(/[\[\](){}"'“”‘’`*_#]/g, ' ')
    .replace(/(\s[-–—]\s*|(?<=\S)[-–—]\s+)/g, ', ')
    .replace(/\s+,/g, ',')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .trim();
}

const guWords = (t) => String(t || '').split(/\s+/).filter((w) => /[\u0A80-\u0AFFa-zA-Z0-9૦-૯]/.test(w)).length;


async function claudeJson(model, key, prompt, maxTokens = 1200) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0.2, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) throw new Error(`Claude ${model} HTTP ${r.status}`);
  const t = (await r.json())?.content?.[0]?.text || '';
  const sub = t.slice(t.indexOf('{'));
  try { return JSON.parse(sub.slice(0, sub.lastIndexOf('}') + 1)); } catch { /* fall through: first balanced object */ }
  let depth = 0, inStr = false, esc = false;
  for (let i = 0; i < sub.length; i++) {
    const c = sub[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(sub.slice(0, i + 1));
  }
  throw new Error('Claude reply was not JSON');
}

const cleanLines = (arr) => (Array.isArray(arr) ? arr : [])
  .map((l) => normalizeForGujaratiTts(String(l)).replace(/[,\s]+$/, ''))
  .filter(Boolean)
  .filter((l) => !/નમસ્કાર|સ્વાગત છે|જોડાયેલા રહો/.test(l))
  .map((l) => (/[।.!?]$/.test(l) ? l : l + '।'));

// Empty 'linked to X' filler that adds no fact.
const FILLER_LINE = /સાથે\s+સંકળાયેલ|સંકળાયેલો આ મામલો|સંકળાયેલું છે\s*[।.]?$|^હવે આ સમાચાર|^જોઈએ વિગત|^આ સમાચાર વિગતે/;

/** Kalavad-taluka stories open with "કાલાવડ તાલુકાના <village> ગામ...", not the district dateline or a bare village. */
function placeInKalavadTaluka(lines, sourceText) {
  if (!lines.length) return lines;
  const first = lines[0];
  if (/કાલાવડ તાલુકા/.test(first)) return lines;
  const m = first.match(/^(જામનગર જિલ્લાના |જામનગરના |જામનગર, )?([\u0A80-\u0AFF]+ ગામ)/);
  if (m && m[2] !== 'કાલાવડ ગામ') return [`કાલાવડ તાલુકાના ${m[2]}` + first.slice(m[0].length), ...lines.slice(1)];
  return lines;
}

/** Drop near-duplicate story lines (same fact said twice), using exact, substring, and token-overlap checks. */
function dropDuplicateLines(lines) {
  return dedupeSpokenLines(lines);
}

/** Fact-check: drop or rewrite story lines that state anything not supported by the source text. */
async function reviewAnchorLines(model, key, lines, sourceText) {
  try {
    const o = await claudeJson(model, key, `You are a strict Gujarati news fact-checker. SOURCE is everything we know about a story. Check each SCRIPT line.
A line is UNSUPPORTED if it states any fact, consequence, damage, action, reaction, investigation step, link, number, place or opinion that is not stated in SOURCE (natural rephrasing of SOURCE facts is fine; neutral anchor phrasing that adds no new claim is fine). A leading city in SOURCE like "જામનગર," is only a dateline.
For each unsupported line, either rewrite it so it only says what SOURCE says, or drop it (empty string). Keep supported lines unchanged. Also DROP (empty string) any line that repeats a fact already stated in an earlier line, even in different words, unless it adds a new detail. If SOURCE names a specific Kalavad taluka village, the first story line may start with that village. If SOURCE names NO village, never invent a village and never say ગામ; refer to મહત્વના મુદ્દા instead. Keep the order. Keep natural spoken Gujarati TV-anchor style, no abbreviations, no English, no colons or ellipses. Strip filler such as "આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી."
Return JSON only: {"lines": ["..."]}

SOURCE: ${sourceText}

SCRIPT LINES:
${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`);
    const out = cleanLines(o.lines);
    return out.length ? out : lines;
  } catch (e) {
    console.error('anchor script review skipped:', String(e?.message || e).slice(0, 120));
    return lines;
  }
}

async function expandOrTrimAnchorLines(model, key, lines, sourceText, words) {
  try {
    const o = await claudeJson(model, key, `Revise these Gujarati TV news anchor story lines (intro and outro are added separately and are about 22 words). The whole script including intro and outro must be 65-90 Gujarati words; it is now ${words}.
${words < 62 ? 'It is TOO SHORT: add one or two natural anchor sentences that rephrase or frame ONLY facts in SOURCE (who, where, what). Add NO new facts, consequences, reactions or numbers. Good ways to add length without new facts: a framing line such as "<place>નું આ <વિષય>, છેલ્લા કેટલાક સમયથી ચર્ચામાં છે." only when SOURCE calls it ચકચારી/ચર્ચા. NEVER repeat a fact that is already said in another line, not even in different words; if nothing new can be said, keep it short rather than repeating.' : 'It is TOO LONG: shorten without losing the main facts.'}
Natural spoken Gujarati, short sentences ending with "।", no abbreviations, no English, no colons, no ellipses, no repetition.
Return JSON only: {"lines": ["..."]}

SOURCE: ${sourceText}

LINES:
${lines.join('\n')}`);
    const out = cleanLines(o.lines);
    return out.length ? out : null;
  } catch (e) {
    console.error('anchor script length fix skipped:', String(e?.message || e).slice(0, 120));
    return null;
  }
}

async function claudeAnchorScript(post, note) {
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) return null;
  const headline = cleanStoryText(post.headline || post.story_title || '');
  const summary = cleanStoryText(post.summary || post.story_excerpt || '');
  const body = cleanStoryText(post.story_body || '');
  const sourceText = [headline, summary, body].join(' ');
  const loc = post.location || post.story_place || 'કાલાવડ';
  const prompt = `You are the senior Gujarati news anchor script writer of "એટ ધીસ ટાઈમ કાલાવડ" (AT THIS TIME KALAVAD), a Kalavad taluka news channel. Write the spoken voice-over script for a 25-35 second vertical news reel, exactly in the style of Gujarati TV news anchors on TV9 Gujarati, ABP Asmita and Sandesh News: crisp, authoritative, natural, warm-but-serious spoken Gujarati bulletin language.

Return JSON only: {"lines": ["...", "...", ...]}

STRUCTURE:
1. First line EXACTLY: "${ANCHOR_INTRO}"
2. Then 3-5 story lines (the body of the bulletin).
3. Last line EXACTLY: "${ANCHOR_OUTRO}"
Total 65-90 Gujarati words including intro and outro.

STORY RULES:
- Use ONLY facts stated in the STORY below. Never invent numbers, names, dates, places, causes, quotes or outcomes. If the story is only a headline, rephrase that headline into natural spoken sentences and add no new facts.
- The first story line must state the main news. If STORY names a specific Kalavad taluka village, mention that village once. If STORY names no village, never say ગામ and never invent a village; use કાલાવડ / મહત્વના મુદ્દા instead.
- Never repeat the same sentence, headline, or near-duplicate fact twice. If the story is thin, keep the reel short rather than padding by restating the headline.
- Strip filler such as "આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી." from spoken lines.
- Rewrite newspaper headlines into full, natural SPOKEN sentences with verbs (e.g. "...ની તજવીજ હાથ ધરવામાં આવી છે."). NEVER copy the headline verbatim. Never start with a place followed by a colon.
- Short sentences, one idea each, 8-16 words, active and clear; commas where an anchor breathes; every line ends with "।" or ".".
- No ellipses (...), no colons, no semicolons, no brackets, no dashes, no abbreviations, no symbols. Write abbreviations fully (ગ્રામ પંચાયત, રૂપિયા, તારીખ, જિલ્લા). Write numbers as Gujarati words when they are small (e.g. ચારસો એકત્રીસ), or plain digits otherwise.
- Do not name private persons, victims or accused; use roles.
- Stay neutral and factual: no opinions, no sensational filler, no "આજે/ગઈકાલે" relative days.
- Never mention any newspaper, channel, website, app or publisher (e.g. AajkaalDaily, Divya Bhaskar, Sandesh). Never write English words; the channel name is always "એટ ધીસ ટાઈમ કાલાવડ".
- Do not repeat the same sentence or fact twice. Never speak the headline and then the same headline again as the summary.
- A leading place like "જામનગર," or "રાજકોટ," is only the newspaper dateline. Never turn it into a fact (never say the matter is "linked to Jamnagar").
- LENGTH WITHOUT INVENTING: if the facts are thin, keep one crisp newsroom delivery. Do NOT pad by repeating the headline or restating the same fact. Never add consequences, damage, relief work, reactions, investigations or numbers that are not written in the STORY.
- If a headline is cut off (ends with ... or a half word), simply leave that cut-off part out.
- STRUCTURE REFERENCE (rhythm only, never copy its content): intro greeting, then the main news with the specific place first, then who is involved and what is being done, then one short neutral closing line about the story, then the sign-off.
  Aim for about 60-80 words so the voice-over lasts 25-35 seconds.
${note ? `\nEDITOR NOTE (follow if it does not break the rules above): ${note}\n` : ''}
STORY:
Headline: ${headline}
Summary: ${summary && summary !== headline ? summary : '(none)'}
Body: ${body && body !== headline && body !== summary ? body.slice(0, 3500) : '(none)'}
Place: ${loc}`;
  for (const model of [...new Set([process.env.ANTHROPIC_MODEL, 'claude-sonnet-4-6', 'claude-sonnet-5', 'claude-haiku-4-5-20251001'].filter(Boolean))]) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 1200, temperature: 0.3, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) { console.error(`anchor script: Claude ${model} HTTP ${r.status}`); continue; }
      const t = (await r.json())?.content?.[0]?.text || '';
      const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
      const lines = (Array.isArray(o.lines) ? o.lines : String(o.script || '').split(/(?<=[।.])\s+/))
        .map((l) => normalizeForGujaratiTts(String(l)).replace(/[,\s]+$/, ''))
        .filter(Boolean)
        .filter((l) => !/નમસ્કાર|સ્વાગત છે|જોડાયેલા રહો/.test(l));
      if (!lines.length) continue;
      let fixed = lines.map((l) => (/[।.!?]$/.test(l) ? l : l + '।'));
      fixed = dropDuplicateLines(await reviewAnchorLines(model, key, fixed, sourceText)).filter((l) => !FILLER_LINE.test(l));
      let script = [ANCHOR_INTRO, ...fixed, ANCHOR_OUTRO].join(' ');
      let words = guWords(script);
      let best = { fixed, words };
      for (let attempt = 0; attempt < 3 && (words < 58 || words > 95); attempt++) {

        const again = await expandOrTrimAnchorLines(model, key, fixed, sourceText, words);
        if (!again) break;
        const cand = dropDuplicateLines(await reviewAnchorLines(model, key, again, sourceText)).filter((l) => !FILLER_LINE.test(l));
        const candWords = guWords([ANCHOR_INTRO, ...cand, ANCHOR_OUTRO].join(' '));
        // keep the candidate closest to the 58-90 word window
        const dist = (w) => (w < 58 ? 58 - w : w > 90 ? w - 90 : 0);
        if (cand.length && dist(candWords) <= dist(best.words)) { fixed = cand; best = { fixed, words: candWords }; }
        words = guWords([ANCHOR_INTRO, ...fixed, ANCHOR_OUTRO].join(' '));
      }
      const village = findVillageName(sourceText);
      if (village) fixed = placeInKalavadTaluka(fixed, sourceText);
      else fixed = dropDuplicateLines(fixed.map((l) => l.replace(/(^|[\s,])ગામ(?:ે|માં|ના|નું|ની)?/g, '$1મહત્વના મુદ્દા')));
      script = [ANCHOR_INTRO, ...dropDuplicateLines(fixed), ANCHOR_OUTRO].join(' ');
      words = guWords(script);
      return { script, via: `claude:${model}` };
    } catch (e) {
      console.error(`anchor script: Claude ${model} failed:`, String(e?.message || e).slice(0, 160));
    }
  }
  return null;
}

/** Rule-based spoken fallback when Claude is unavailable: headline -> spoken sentence, no duplicates/publishers. */
function fallbackAnchorScript(post) {
  const built = buildSpokenReelScript({
    ...post,
    headline: normalizeForGujaratiTts(post.headline || post.story_title || ''),
    summary: normalizeForGujaratiTts(stripFiller(post.summary || post.story_excerpt || '')),
    story_body: normalizeForGujaratiTts(stripFiller(post.story_body || '')),
  }, { intro: ANCHOR_INTRO, outro: ANCHOR_OUTRO });
  return { script: built.script, via: 'fallback' };
}

async function buildAnchorScript(post, note) {
  post = decodeNewsRecord(post);
  const c = await claudeAnchorScript(post, note);
  const out = c || fallbackAnchorScript(post);
  out.script = dropDuplicateLines(decodeNewsText(out.script || '').split(/(?<=[।.!?])\s+/)).join(' ');
  out.words = guWords(out.script);
  return out;
}

async function generateKanikaVoiceover(scriptText, outMp3) {
  const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  // Same request as the proven anchor-reel pipeline (tools/anchor-reel/tts.py): eleven_v3 + Kanika, broadcast settings.
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${KANIKA_VOICE_ID}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: scriptText,
      model_id: EL_MODEL,
      voice_settings: { stability: 0.40, similarity_boost: 0.8, style: 0.45, use_speaker_boost: true },
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) {
    const msg = (await r.text().catch(() => '')).slice(0, 200);
    throw new Error(`ElevenLabs HTTP ${r.status}: ${msg}`);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(outMp3, buf);
  return buf;
}

/** Broadcast mastering: trim long edge silence, EBU R128 loudnorm to -16 LUFS / -1.5 dBTP, 44.1 kHz stereo. */
function masterVoiceover(inMp3, outWav) {
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', inMp3,
    '-af',
    'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.15,' +
    'areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.3,areverse,' +
    'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100,aformat=channel_layouts=stereo,adelay=250|250,apad=pad_dur=0.6',
    '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', outWav,
  ]);
}

function probeDurationSec(filePath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ], { encoding: 'utf8' }).trim();
  const v = Number(out);
  return Number.isFinite(v) && v > 0 ? v : 15;
}

async function main() {
  if (!ACTION || !Number.isInteger(POST_ID) || POST_ID <= 0) {
    console.error('Usage: node scripts/atur-studio-action.mjs --action <update_photo|update_copy|make_audio_video> --post <id>');
    process.exit(1);
  }

  if (REQUEST_ID) {
    await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'running', result_note: `Running ${ACTION} on post #${POST_ID}...` }).catch(() => {});
  }

  const { post } = await callAturBridge({ op: 'get_post', post_id: POST_ID });
  const pubAt = post.story_published_at || post.created_at || Date.now();
  if (ACTION === 'make_audio_video' && !isFreshNews(pubAt)) {
    throw new Error(`post #${POST_ID} is outside the live 24-hour Kalavad window`);
  }
  const loc = post.location || post.story_place || 'કાલાવડ';

  if (ACTION === 'update_photo') {
    const resolved = await resolvePhotoForPost(post, QUERY, PHOTO_URL);
    const slug = `post-${POST_ID}-p${Date.now()}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: post.headline,
      summary: post.summary || post.story_excerpt || '',
      slide2: post.slide2 || undefined,
      points: post.caption_parts?.points,
      chips: post.keywords,
      location: loc,
      publishedAt: pubAt,
      photoBytes: resolved?.bytes || null,
    });
    // Store the photo itself too (CORS-enabled post-media URL) so the admin's live Slide 1 draws it.
    const photoUrl = resolved?.url || null;
    const upd = await callAturBridge({
      op: 'update_post',
      post_id: POST_ID,
      frame_url: posters.frame_url,
      slides: [posters.slide2_url],
      story_image_url: photoUrl || undefined,
    });
    const summaryNote = `Photo updated (${resolved ? resolved.via : 'branded-frame'}) -> ${posters.frame_url}`;
    if (REQUEST_ID) await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'done', result_note: summaryNote }).catch(() => {});
    console.log(JSON.stringify({ ok: true, action: ACTION, post_id: POST_ID, rev: upd.rev, photo_via: resolved?.via || 'branded-frame', frame_url: posters.frame_url, slide2_url: posters.slide2_url }));
    return;
  }

  if (ACTION === 'update_copy') {
    const kept = (v) => typeof v === 'string' ? decodeNewsText(v) : v;
    const newHeadline = HEADLINE_ARG != null ? sanitizePublicGujarati(HEADLINE_ARG) : kept(post.headline);
    const newSummary = DETAIL_ARG != null ? sanitizePublicGujarati(DETAIL_ARG) : kept(post.summary || post.story_excerpt || '');
    const newCaption = CAPTION_ARG != null ? sanitizePublicGujarati(CAPTION_ARG) : kept(post.caption);
    const resolved = await resolvePhotoForPost({ ...post, headline: newHeadline, summary: newSummary }, '', '');
    const slug = `post-${POST_ID}-c${Date.now()}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: newHeadline,
      summary: newSummary,
      slide2: post.slide2 || undefined,
      points: post.caption_parts?.points,
      chips: post.keywords,
      location: loc,
      publishedAt: pubAt,
      photoBytes: resolved?.bytes || null,
    });
    const photoUrl = resolved?.url && !/\/storage\/v1\/object\/public\/post-media\/ai\/ref-/.test(post.story_image_url || '') ? resolved.url : null;
    const upd = await callAturBridge({
      op: 'update_post',
      post_id: POST_ID,
      story_image_url: photoUrl || undefined,
      headline: newHeadline,
      summary: newSummary,
      caption: newCaption,
      frame_url: posters.frame_url,
      slides: [posters.slide2_url],
    });
    const summaryNote = `Copy & posters updated (rev ${upd.rev})`;
    if (REQUEST_ID) await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'done', result_note: summaryNote }).catch(() => {});
    console.log(JSON.stringify({ ok: true, action: ACTION, post_id: POST_ID, rev: upd.rev, headline: newHeadline, frame_url: posters.frame_url, slide2_url: posters.slide2_url }));
    return;
  }

  if (ACTION === 'make_audio_video') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `atm-reel-${POST_ID}-`));
    try {
      const headline = sanitizePublicGujarati(post.headline || post.story_title || '');
      const detail = sanitizePublicGujarati(post.summary || post.story_excerpt || '');
      const built = await buildAnchorScript(post, NOTE);
      const script = built.script;
      console.error(`anchor script (${built.via}, ${built.words} words): ${script}`);

      const audioPath = path.join(tmpDir, 'voiceover.mp3');
      await generateKanikaVoiceover(script, audioPath);
      const masteredPath = path.join(tmpDir, 'voiceover-master.wav');
      masterVoiceover(audioPath, masteredPath);
      const mp3Path = path.join(tmpDir, 'voiceover-master.mp3');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', masteredPath, '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2', mp3Path]);
      const audioBuf = fs.readFileSync(mp3Path);
      const duration = Math.max(8, Math.ceil(probeDurationSec(mp3Path) + 0.3));

      // Render high-res official Slide 1 & Slide 2 (Baloo Bhai 2 + Hind Vadodara via poster-template.mjs)
      const resolved = await resolvePhotoForPost(post, '', '');
      const dateLabel = atmDate(pubAt);
      const s1 = await renderPosterTemplate({ headline, location: loc, date: dateLabel, photo: resolved?.bytes || null, handle: '@at_this_time_kalavad' });
      const s2 = await renderPosterDetail({ headline, summary: detail, slide2: post.slide2 || undefined, points: post.caption_parts?.points, chips: post.keywords, location: loc, date: dateLabel, handle: '@at_this_time_kalavad' });

      const s1Path = path.join(tmpDir, 's1.png');
      const s2Path = path.join(tmpDir, 's2.png');
      const poster916Path = path.join(tmpDir, 'poster.jpg');
      const reelPath = path.join(tmpDir, 'reel.mp4');
      fs.writeFileSync(s1Path, s1.png);
      fs.writeFileSync(s2Path, s2.png);

      // Build 9:16 (1080x1920) poster JPG from Slide 1 on branded dark canvas
      execFileSync('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-i', s1Path,
        '-vf', 'scale=1080:1350,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0B0B0D',
        '-q:v', '3',
        poster916Path,
      ]);

      // Build 9:16 (1080x1920) animated MP4: Slide 1 first half, crossfade to Slide 2 second half, synced with Kanika MP3
      const half = Math.max(4, Math.floor(duration / 2));
      const secondDur = Math.max(4, duration - half + 1);
      execFileSync('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-loop', '1', '-t', String(half + 1), '-i', s1Path,
        '-loop', '1', '-t', String(secondDur), '-i', s2Path,
        '-i', masteredPath,
        '-filter_complex',
        `[0:v]scale=1080:1350,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0B0B0D,fps=30,format=yuv420p[v0];` +
        `[1:v]scale=1080:1350,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0B0B0D,fps=30,format=yuv420p[v1];` +
        `[v0][v1]xfade=transition=fade:duration=0.7:offset=${half - 0.7}[v]`,
        '-map', '[v]', '-map', '2:a',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
        '-shortest', '-movflags', '+faststart',
        reelPath,
      ]);

      const tag = `atur-reel-${POST_ID}-${Date.now()}`;
      const reelBuf = fs.readFileSync(reelPath);
      const posterBuf = fs.readFileSync(poster916Path);

      const [upAudio, upPoster, upVideo] = await Promise.all([
        callAturBridge({ op: 'upload_storage', bucket: 'reels', path: `${tag}/audio.mp3`, content_type: 'audio/mpeg', bytes_b64: audioBuf.toString('base64') }, 90000),
        callAturBridge({ op: 'upload_storage', bucket: 'reels', path: `${tag}/poster.jpg`, content_type: 'image/jpeg', bytes_b64: posterBuf.toString('base64') }, 90000),
        callAturBridge({ op: 'upload_storage', bucket: 'reels', path: `${tag}/reel.mp4`, content_type: 'video/mp4', bytes_b64: reelBuf.toString('base64') }, 120000),
      ]);

      const caption = sanitizeReelCaption(post.caption || `${headline}\n\n📍 ${loc} | @at_this_time_kalavad #AtThisTimeKalavad #Kalavad`);
      const reelRow = await callAturBridge({
        op: 'upsert_reel',
        tag,
        url: upVideo.public_url,
        poster: upPoster.public_url,
        title: headline.slice(0, 140),
        post_ids: [POST_ID],
        story_ids: post.story_id ? [Number(post.story_id)] : [],
        duration,
        caption,
        script: `${script}\n\n[Audio MP3: ${upAudio.public_url}]`,
      });

      if (process.env.ATUR_REEL_SAVE_DIR) {
        fs.mkdirSync(process.env.ATUR_REEL_SAVE_DIR, { recursive: true });
        fs.copyFileSync(reelPath, path.join(process.env.ATUR_REEL_SAVE_DIR, `reel-${POST_ID}.mp4`));
        fs.copyFileSync(mp3Path, path.join(process.env.ATUR_REEL_SAVE_DIR, `reel-${POST_ID}.mp3`));
        fs.writeFileSync(path.join(process.env.ATUR_REEL_SAVE_DIR, `reel-${POST_ID}.txt`), script + '\n');
      }
      const summaryNote = `Audio + 9:16 Reel ready (${duration}s): ${upVideo.public_url}`;
      if (REQUEST_ID) await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'done', result_note: summaryNote }).catch(() => {});
      console.log(JSON.stringify({
        ok: true,
        action: ACTION,
        post_id: POST_ID,
        tag,
        duration,
        audio_url: upAudio.public_url,
        video_url: upVideo.public_url,
        poster_url: upPoster.public_url,
        reel_request_id: reelRow.reel_request_id,
      }));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  throw new Error(`Unknown action: ${ACTION}`);
}

main().catch(async (err) => {
  console.error('atur-studio-action failed:', err?.message || err);
  if (REQUEST_ID) {
    await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'failed', result_note: String(err?.message || err).slice(0, 400) }).catch(() => {});
  }
  process.exit(1);
});
