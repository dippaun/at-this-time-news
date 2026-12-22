// Kalavad Gujarat photo reference bank: keyword beat matching against photo_reference_index.json.
// Reference JPEGs are style guides only — never published, never copied onto a draft.
export const REF_BUCKET = 'kalavad-photo-refs';
export const INDEX_PATH = 'photo_reference_index.json';

export type SceneProfile = { composition?: string; lighting?: string; attire?: string; vehicles?: string; architecture?: string };
export type RefImage = { path: string; usage?: string };
export type BeatInfo = {
  label?: string;
  keywords_gu?: string[];
  keywords_en?: string[];
  references?: RefImage[];
  scene_profile?: SceneProfile;
};
export type PhotoIndex = { beats: Record<string, BeatInfo> };
export type BeatMatch = {
  beat: string;
  label: string;
  score: number;
  matched_keywords: string[];
  refs: string[];
  scene: SceneProfile;
};

const EXTRA: Record<string, string[]> = {
  cotton: ['કપાસ', 'cotton', 'kapas'],
  groundnut: ['મગફળી', 'groundnut', 'ટેકાના ભાવે મગફળી'],
  mandi_market: ['માર્કેટિંગ યાર્ડ', 'માર્કેટ યાર્ડ', 'એપીએમસી', 'યાર્ડ', 'mandi', 'apmc', 'ટેકાના ભાવ'],
  rain_monsoon: ['વરસાદ', 'ચોમાસુ', 'ચોમાસું', 'મેઘમહેર', 'monsoon', 'rain'],
  flood_waterlogging: ['પૂર', 'જળબંબાકાર', 'પાણી ભરાયા', 'flood'],
  dam_river_water: ['ડેમ', 'તળાવ', 'કૂવો', 'કુંડી', 'પાણી પુરવઠો', 'ટેન્કર', 'check dam'],
  road_highway: ['રસ્તો', 'રસ્તા', 'માર્ગ', 'હાઇવે', 'હાઈવે', 'પુલ', 'ખાડા', 'road', 'highway'],
  police_crime: ['પોલીસ', 'ધાડ', 'ચોરી', 'લૂંટ', 'ધરપકડ', 'જુગાર', 'police'],
  accident: ['અકસ્માત', 'ટક્કર', 'પલટી', 'accident'],
  temple_religion: ['મંદિર', 'અન્નકૂટ', 'આરતી', 'temple'],
  festival_culture: ['મહોત્સવ', 'મેળો', 'નવરાત્રિ', 'ગરબા', 'સમારોહ'],
  panchayat_civic: ['પંચાયત', 'ગ્રામસભા', 'સરપંચ'],
  livestock_dairy: ['પશુ', 'ભેંસ', 'ગાય', 'માલધારી', 'cattle'],
  electricity_power: ['વીજળી', 'વીજ', 'પીજીવીસીએલ', 'pgvcl'],
  school_education: ['શાળા', 'વિદ્યાર્થી', 'પરીક્ષા', 'school'],
  hospital_health: ['હોસ્પિટલ', 'દવાખાનું', 'આરોગ્ય', 'hospital'],
  agriculture_farmer: ['ખેડૂત', 'ખેતી', 'વાડી', 'પાક', 'farmer'],
  court_legal: ['કોર્ટ', 'અદાલત', 'હાઇકોર્ટ', 'court'],
  protest_rally: ['વિરોધ', 'રેલી', 'આંદોલન', 'protest'],
  sports_cricket: ['ક્રિકેટ', 'ટુર્નામેન્ટ', 'cricket'],
  weather_heat: ['ગરમી', 'હીટવેવ', 'દુષ્કાળ', 'heat'],
  weather_cold: ['ઠંડી', 'ધુમ્મસ', 'શિયાળો', 'cold', 'fog'],
  cyclone_storm: ['વાવાઝોડું', 'ચક્રવાત', 'તોફાન', 'cyclone'],
};

/** Specific beats outrank the general agriculture beat when both match. */
const SPECIFIC_BONUS: Record<string, number> = {
  cotton: 1.4, groundnut: 1.4, mandi_market: 1.2, flood_waterlogging: 1.2, accident: 1.1, police_crime: 1.1, temple_religion: 1.15,
};

const RELATED: Record<string, string[]> = {
  mandi_market: ['groundnut', 'cotton', 'agriculture_farmer'],
  cotton: ['agriculture_farmer', 'groundnut'],
  groundnut: ['agriculture_farmer', 'mandi_market'],
  agriculture_farmer: ['cotton', 'groundnut'],
  rain_monsoon: ['flood_waterlogging', 'cyclone_storm', 'dam_river_water'],
  flood_waterlogging: ['rain_monsoon', 'dam_river_water'],
  dam_river_water: ['flood_waterlogging', 'rain_monsoon'],
  road_highway: ['accident', 'police_crime'],
  accident: ['road_highway', 'police_crime'],
  police_crime: ['court_legal', 'road_highway'],
  electricity_power: ['panchayat_civic', 'road_highway'],
  protest_rally: ['panchayat_civic'],
  sports_cricket: ['school_education'],
  weather_heat: ['agriculture_farmer', 'dam_river_water'],
  weather_cold: ['rain_monsoon', 'cyclone_storm'],
  cyclone_storm: ['rain_monsoon', 'flood_waterlogging'],
  temple_religion: ['festival_culture'],
  festival_culture: ['temple_religion'],
  school_education: ['panchayat_civic'],
  hospital_health: ['panchayat_civic'],
  court_legal: ['police_crime'],
  panchayat_civic: ['protest_rally', 'road_highway'],
  livestock_dairy: ['agriculture_farmer'],
};

const norm = (s: string) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

function contains(hay: string, needle: string): boolean {
  const n = norm(needle);
  if (!n) return false;
  if (/[a-z]/.test(n)) return new RegExp('(?<![a-z])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])').test(hay);
  return hay.includes(n);
}

export function scoreBeats(text: string, index: PhotoIndex): { beat: string; score: number; hits: string[] }[] {
  const hay = norm(text);
  const scored: { beat: string; score: number; hits: string[] }[] = [];
  for (const [beat, info] of Object.entries(index.beats || {})) {
    const hits: string[] = [];
    let score = 0;
    const kws = [...(info.keywords_gu || []), ...(info.keywords_en || []), ...(EXTRA[beat] || [])];
    const seen = new Set<string>();
    for (const kw of kws) {
      const key = norm(kw);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (contains(hay, kw)) {
        hits.push(kw);
        score += 1 + Math.min(key.length, 18) / 12;
      }
    }
    if (hits.length) {
      score *= SPECIFIC_BONUS[beat] || 1;
      scored.push({ beat, score, hits });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.beat.localeCompare(b.beat));
  return scored;
}

export function matchPhotoRefs(index: PhotoIndex, headline: string, summary = '', body = '', top = 2, variant = 0): BeatMatch {
  const text = `${headline || ''} ${summary || ''} ${body || ''}`;
  let ranked = scoreBeats(text, index);
  if (!ranked.length) ranked = [{ beat: index.beats?.agriculture_farmer ? 'agriculture_farmer' : Object.keys(index.beats || {})[0] || 'agriculture_farmer', score: 0, hits: [] }];
  const best = ranked[0];
  const have = new Set(ranked.map((r) => r.beat));
  for (const rel of RELATED[best.beat] || []) {
    if (!have.has(rel) && index.beats?.[rel]) { ranked.push({ beat: rel, score: 0, hits: [] }); have.add(rel); }
  }
  const refs: string[] = [];
  for (const row of ranked) {
    const list = (index.beats[row.beat]?.references || []).map((r) => r.path).filter(Boolean);
    if (!list.length) continue;
    const start = ((variant % list.length) + list.length) % list.length;
    const ordered = [...list.slice(start), ...list.slice(0, start)];
    for (const p of ordered) {
      if (!refs.includes(p)) refs.push(p);
      if (refs.length >= top) break;
    }
    if (refs.length >= top) break;
  }
  const info = index.beats[best.beat] || {};
  return {
    beat: best.beat,
    label: info.label || best.beat,
    score: Math.round(best.score * 100) / 100,
    matched_keywords: best.hits,
    refs: refs.slice(0, top),
    scene: info.scene_profile || {},
  };
}

export function groundingPrompt(match: BeatMatch, headline: string, facts: string, storyPrompt: string): string {
  const p = match.scene || {};
  return [
    'Generate a brand-new original photorealistic news photograph. Do NOT copy, crop, republish, or recreate any attached reference photo.',
    'Use the attached images ONLY as composition, lighting, attire, vehicle, and rural Gujarat / Saurashtra scene-style references.',
    `Story headline: ${headline}`,
    facts ? `Story facts: ${facts.slice(0, 700)}` : '',
    storyPrompt ? `Subject: ${storyPrompt}` : '',
    `Matched beat: ${match.label} (${match.beat}). Keywords: ${(match.matched_keywords || []).slice(0, 8).join(', ') || 'general Kalavad news'}.`,
    p.composition ? `Composition: ${p.composition}` : '',
    p.lighting ? `Lighting: ${p.lighting}` : '',
    p.attire ? `Attire: ${p.attire}` : '',
    p.vehicles ? `Vehicles: ${p.vehicles}` : '',
    p.architecture ? `Architecture: ${p.architecture}` : '',
    'Authentic rural Gujarat / Saurashtra, India photojournalism: Indian farmers and villagers, Indian clothing, Indian vehicles, village buildings, natural daylight.',
    'People only from behind or far away. No identifiable faces. No named officials or politicians.',
    'Zero Western stock look. Zero watermarks, logos, TV tickers, caption bars, readable text, number plates, or news overlays.',
    'Landscape 5:4 documentary photograph, not illustration, not CGI, not a collage.',
  ].filter(Boolean).join(' ');
}
