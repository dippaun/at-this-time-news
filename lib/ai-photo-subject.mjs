
// Subject-matched AI fallback photos for AT THIS TIME Kalavad.
// The prompt is built from the headline and body subject, grounded in Gujarat reference style.
// After generation, Gemini vision scores relevance to the headline. Low score => one stricter retry.
// If it still fails, a neutral branded topic graphic is returned instead of a mismatched photo.
import { loadNewsEngineModel, detectNewsBeat } from './news-engine.mjs';

const TOPIC_SCENES = {
  agriculture_farmer: 'farmers working in a Gujarat farm with crops such as mango trees, cumin or groundnut, harvested produce in crates',
  cotton: 'cotton field in Saurashtra with farmers picking cotton',
  groundnut: 'groundnut crop and harvested groundnuts in a Saurashtra field',
  mandi_market: 'APMC market yard in a Gujarat town with farmers, traders and sacks of produce, export cargo crates',
  livestock_dairy: 'cattle and dairy animals at a village dairy in rural Gujarat',
  rain_monsoon: 'monsoon rain over Gujarat farmland and a village road',
  flood_waterlogging: 'flooded village road and fields in Gujarat',
  dam_river_water: 'village pond, check dam or water supply pipeline in rural Gujarat',
  road_highway: 'rural road or highway in Saurashtra Gujarat',
  accident: 'rescue team and emergency vehicle at a rural Gujarat incident site, no gore',
  police_crime: 'Gujarat police jeep outside a small-town police station',
  court_legal: 'district court building in a Gujarat town',
  temple_religion: 'temple in a Gujarat village during a religious occasion',
  festival_culture: 'village festival gathering in Gujarat',
  school_education: 'village school in Gujarat with students seen from behind',
  hospital_health: 'government health centre in a Gujarat town',
  electricity_power: 'electricity poles and linemen checking a meter in a Gujarat village',
  panchayat_civic: 'gram panchayat office in a Gujarat village',
  protest_rally: 'public meeting of villagers in a Gujarat town',
  sports_cricket: 'village cricket ground in Gujarat',
  weather_heat: 'dry summer fields in Saurashtra',
  weather_cold: 'winter morning in a Gujarat village',
  cyclone_storm: 'storm clouds and strong wind over a Gujarat coast village',
};

const CROP_HINTS = [
  [/કેરી|mango/i, 'mango orchard and crates of mangoes'],
  [/જીરું|જીરૂ|cumin/i, 'cumin crop and cumin seeds'],
  [/મગફળી|groundnut/i, 'groundnut crop'],
  [/કપાસ|cotton/i, 'cotton crop'],
  [/નિકાસ|export/i, 'export cargo crates and trucks at a market yard'],
  [/એપીએમસી|APMC|માર્કેટિંગ યાર્ડ|યાર્ડ/i, 'APMC market yard'],
];

export function chooseTopicBeat(headline, body = '') {
  const text = headline + ' ' + body;
  const beat = detectNewsBeat(text);
  // Agriculture stories must not fall through to a temple beat.
  if (/કૃષિ|ખેતી|ખેડૂત|પાક|નિકાસ|કેરી|જીરું|મગફળી|agriculture|farm/i.test(text) && beat.beat === 'temple_religion') {
    return 'agriculture_farmer';
  }
  if (/કૃષિ|ખેતી|ખેડૂત|agriculture/i.test(headline)) return beat.beat === 'mandi_market' ? 'mandi_market' : (TOPIC_SCENES[beat.beat] && /cotton|groundnut|agri|mandi|livestock/.test(beat.beat) ? beat.beat : 'agriculture_farmer');
  return beat.beat || 'panchayat_civic';
}

export function buildSubjectPrompt(headline, body = '', { strict = false } = {}) {
  const beat = chooseTopicBeat(headline, body);
  const scene = TOPIC_SCENES[beat] || TOPIC_SCENES.panchayat_civic;
  const extras = CROP_HINTS.filter(([re]) => re.test(headline + ' ' + body)).map(([, s]) => s);
  const religious = /મંદિર|ધામ|આરતી|temple|ધાર્મિક/i.test(headline + ' ' + body);
  const ban = religious ? '' : ' Do NOT show a temple, temple interior, religious ritual, or a generic village street unrelated to the story.';
  return [
    'Photorealistic documentary news photograph, authentic rural Gujarat / Saurashtra, India.',
    'The photo must depict the specific subject of this news story.',
    'Headline: ' + headline,
    'Story facts: ' + String(body || '').slice(0, 700),
    'Main scene: ' + scene + (extras.length ? '. Include: ' + extras.join(', ') : '') + '.',
    'Reference style: natural daylight, Indian farmers and villagers seen from behind or far away, Gujarat farmland, no glossy stock look.',
    'No text, letters, logos, watermarks, channel bugs, or date overlays.' + ban,
    strict ? 'Strict requirement: every main object must come from the headline subject. If the story is about agriculture, exports or markets, show farms, crops, farmers, an APMC market or cargo only.' : '',
  ].filter(Boolean).join(' ');
}

async function geminiImage(prompt, key) {
  for (const m of ['gemini-3.1-flash-image', 'gemini-3-pro-image']) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt + ' Landscape 5:4.' }] }], generationConfig: { responseModalities: ['IMAGE'] } }),
        signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) continue;
      const j = await r.json();
      const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
      if (part) return Buffer.from(part.inlineData.data, 'base64');
    } catch { /* next model */ }
  }
  return null;
}

export async function scoreImageRelevance(bytes, headline, key = process.env.GEMINI_API_KEY) {
  if (!bytes || !key) return { score: 0, reason: 'unavailable' };
  const ask = 'Headline of a Gujarat news story: ' + headline + '\nDoes this photograph show the subject of that headline (the crop, place, activity, people or objects the story is about)? Score relevance from 0 to 10. A temple or unrelated village scene for a non-religious story must score 2 or less. JSON only: {"score": number, "reason": "short"}.';
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: ask }, { inlineData: { mimeType: 'image/jpeg', data: Buffer.from(bytes).toString('base64') } }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) return { score: 0, reason: 'http_' + r.status };
    const j = await r.json();
    const parsed = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const score = Number(parsed.score);
    return { score: Number.isFinite(score) ? score : 0, reason: String(parsed.reason || '') };
  } catch {
    return { score: 0, reason: 'error' };
  }
}

export function topicGraphicSvg(headline, beat) {
  const label = ({
    agriculture_farmer: 'કૃષિ', cotton: 'કપાસ', groundnut: 'મગફળી', mandi_market: 'બજાર',
    police_crime: 'ક્રાઇમ', accident: 'અકસ્માત', electricity_power: 'વીજળી',
  })[beat] || 'કાલાવડ સમાચાર';
  const safe = String(label).replace(/[<>&]/g, '');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="960">'
    + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a1f2b"/><stop offset="1" stop-color="#0b0d12"/></linearGradient></defs>'
    + '<rect width="1200" height="960" fill="url(#g)"/>'
    + '<rect x="48" y="48" width="1104" height="864" rx="36" fill="none" stroke="#e31e24" stroke-width="6"/>'
    + '<text x="600" y="430" text-anchor="middle" font-family="Hind Vadodara, sans-serif" font-size="72" fill="#ffffff">AT THIS TIME</text>'
    + '<text x="600" y="530" text-anchor="middle" font-family="Hind Vadodara, sans-serif" font-size="64" fill="#f2c14e">' + safe + '</text>'
    + '</svg>';
}

export async function generateSubjectPhoto({ headline, body = '', skip = false, apiKey = process.env.GEMINI_API_KEY } = {}) {
  if (skip) return { mode: 'skipped', bytes: null, reason: 'no_content_queue' };
  const beat = chooseTopicBeat(headline, body);
  let bytes = null;
  let score = 0;
  if (apiKey) {
    bytes = await geminiImage(buildSubjectPrompt(headline, body), apiKey);
    if (bytes) {
      const rel = await scoreImageRelevance(bytes, headline, apiKey);
      score = rel.score;
      if (score < 6) {
        const retry = await geminiImage(buildSubjectPrompt(headline, body, { strict: true }), apiKey);
        if (retry) {
          const rel2 = await scoreImageRelevance(retry, headline, apiKey);
          if (rel2.score >= score) { bytes = retry; score = rel2.score; }
        }
      }
    }
  }
  if (bytes && score >= 6) return { mode: 'ai-fallback', bytes, beat, score, reason: 'subject_matched' };
  return { mode: 'topic-graphic', bytes: null, svg: topicGraphicSvg(headline, beat), beat, score, reason: 'relevance_failed_topic_graphic' };
}
