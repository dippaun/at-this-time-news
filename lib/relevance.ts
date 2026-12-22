/**
 * Photo relevance: does a photo have a basis in the story?
 *  - Wikimedia Commons photos carry their file title (items.image_prompt = "commons: File:... | author | licence").
 *    A Commons photo is relevant only when its title names the story's own subject (the crop, market, event ...).
 *    A place name alone (Jamnagar / Kalavad) is NOT a basis: that is how an archival photo of a 20th-century religious
 *    gathering in Jamnagar ("Syedna taher saifuddin jamnagar rasme saifee") ended up on a dragon-fruit farming story.
 *  - Archival photos (black & white / sepia, or titles naming historical / religious-archive material) are rejected for
 *    present-day news unless the story itself is about history.
 * Used by the image chain (imagefix.ts) and the news validator (validator.ts, reason no_photo_basis).
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { MEDIA_DIR, LOCAL_PREFIX } from './media';
import { westernStockReject } from './india-photo';

/** [story mentions, Commons search, title must match] — specific subjects first, places last. */
export const SUBJECTS: [RegExp, string, RegExp, boolean][] = [
  // specific subjects (the 4th field = specific)
  [/ડ્રેગન\s?ફ્રૂટ|ડ્રેગનફ્રુટ|dragon ?fruit|pitaya|pitahaya/i, 'pitaya farm', /dragon ?fruit|dragaon ?fruit|pitaya|pitahaya|hylocereus/i, true],
  [/કપાસ|cotton/i, 'cotton field India', /cotton/i, true],
  [/મગફળી|groundnut|peanut/i, 'groundnut harvest India', /groundnut|peanut/i, true],
  [/જીરું|જીરા|cumin|jeera/i, 'cumin seeds', /cumin|jeera/i, true],
  [/ડુંગળી|onion/i, 'onions market India', /onion/i, true],
  [/લસણ|garlic/i, 'garlic India', /garlic/i, true],
  [/ઘઉં|wheat/i, 'wheat field India', /wheat/i, true],
  [/એરંડા|castor/i, 'castor field India', /castor/i, true],
  [/તલ\b|sesame/i, 'sesame seeds', /sesame/i, true],
  [/શાકભાજી|vegetable/i, 'vegetable market Gujarat', /vegetable/i, true],
  [/યાર્ડ|apmc|એપીએમસી|હરાજી|mandi/i, 'APMC market yard Gujarat', /apmc|market yard|mandi|agricultural market/i, true],
  [/પોલીસ સ્ટેશન|police station/i, 'police station Gujarat', /police/i, true],
  [/હાઇકોર્ટ|high court/i, 'Gujarat High Court', /high court/i, true],
  [/રાજકોટ.*(રેલ|સ્ટેશન)|rajkot railway|rajkot junction/i, 'Rajkot Junction railway station', /rajkot/i, true],
  // places (weak: only a basis when the story has no specific subject)
  [/કાલાવડ|કાલાવાડ|kalavad|kalawad/i, 'Kalavad Gujarat', /kalavad|kalawad/i, false],
  [/જામનગર|jamnagar/i, 'Jamnagar', /jamnagar/i, false],
];

const ARCHIVAL_TITLE = /archiv|historic|\b(1[6-9]\d\d|20[0-1]\d)\b|vintage|sepia|black[- ]and[- ]white|black & white|\bb&w\b|old photo|syedna|sayedna|saifuddin|rasme|darbar of|coronation|postcard|circa|statue|sculpture|monument|building shaped/i;
/** Commons photos that show the subject but carry someone else's brand / product packaging as the main foreground (fertiliser sacks etc.). */
const BRANDED_TITLE = /Nandyal District \(83638\)|Nandyal District \(46660\)|Nandyal District \(54401\)|Nandyal District \(11333\)/i;
const HISTORY_STORY = /ઇતિહાસ|ઈતિહાસ|ઐતિહાસિક|જૂનો ફોટો|જૂની તસવીર|history|historic|heritage|archive|સ્મૃતિ|શતાબ્દી|centenary/i;

export const commonsTitle = (prompt?: string | null) => { const m = String(prompt || '').match(/^commons:\s*([^|]+)/i); return m ? m[1].trim() : ''; };

/** Subjects the story is about: specific ones if any, otherwise the places it names. */
export function storySubjects(text: string) {
  const all = SUBJECTS.filter(([re]) => re.test(text));
  const spec = all.filter((s) => s[3]);
  return spec.length ? spec : all;
}

/** Is this Commons file title a basis for the story? Returns '' when relevant, else the reason. */
export function commonsRelevance(storyText: string, title: string): string {
  if (!title) return '';
  if (ARCHIVAL_TITLE.test(title) && !HISTORY_STORY.test(storyText)) return `archival photo (${title.slice(0, 60)})`;
  if (BRANDED_TITLE.test(title)) return `photo with another brand's packaging (${title.slice(0, 60)})`;
  if (westernStockReject(title)) return `Western / foreign stock photo (${title.slice(0, 60)})`;
  const subs = storySubjects(storyText);
  if (!subs.length) return '';
  if (subs.some((s) => s[2].test(title))) return '';
  return `Commons photo "${title.replace(/^File:/, '').slice(0, 60)}" does not show the story's subject`;
}

const toneCache = new Map<string, { gray: boolean; sat: number } | null>();
/** Mean colour saturation of a photo; black & white / sepia archival photos are nearly colourless. */
export function colourTone(file: string): { gray: boolean; sat: number } | null {
  if (toneCache.has(file)) return toneCache.get(file)!;
  const W = 96, H = 96;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 4 * 1024 * 1024, timeout: 15000 });
  const b = r.stdout as Buffer | null;
  let out: { gray: boolean; sat: number } | null = null;
  if (r.status === 0 && b && b.length >= W * H * 3) {
    let sum = 0, coloured = 0; const n = W * H;
    for (let i = 0; i < n; i++) {
      const R = b[i * 3], G = b[i * 3 + 1], B = b[i * 3 + 2]; const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      const s = mx ? (mx - mn) / mx : 0; sum += s; if (s > 0.18) coloured++;
    }
    const sat = sum / n;
    out = { sat, gray: sat < 0.06 && coloured / n < 0.05 };
  }
  toneCache.set(file, out);
  return out;
}
export const storyIsHistorical = (text: string) => HISTORY_STORY.test(text);

/** Black & white / sepia archival photo on a present-day story: no basis in today's news. */
export function archivalPhoto(file: string, storyText: string): boolean {
  return !storyIsHistorical(storyText) && !!colourTone(file)?.gray;
}

/** Stored image with no basis in its story (irrelevant / archival Commons photo, archival B&W photo). '' = fine. */
export function imageBasisProblem(it: { image_src?: string; image_url?: string; image_prompt?: string; headline?: string; title?: string; place?: string; kplace?: string }): string {
  const src = String(it.image_src || '');
  if (!it.image_url || !String(it.image_url).startsWith(LOCAL_PREFIX) || src === 'card' || src.startsWith('admin')) return '';
  const text = `${it.headline || ''} ${it.title || ''} ${it.place || ''} ${it.kplace || ''}`;
  if (src === 'commons') { const why = commonsRelevance(text, commonsTitle(it.image_prompt)); if (why) return why; }
  const f = path.join(MEDIA_DIR, path.basename(it.image_url));
  if (['publisher', 'commons', 'youtube'].includes(src) && fs.existsSync(f) && archivalPhoto(f, text)) return 'black & white archival photo';
  return '';
}
