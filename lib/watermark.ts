/**
 * Watermark / overlay detector (free, local: tesseract OCR gu+en over the whole picture and over the corners / top / bottom strips).
 * A picture is flagged when OCR finds, with usable confidence:
 *   - a domain, URL or @handle                           (reason: url)
 *   - a news channel / paper / agency or stock-photo name  (reason: name)  e.g. TOI, GSTV, ThePrint, Gujarat First, Divya Bhaskar, Getty, Shutterstock
 *   - clearly readable text in a corner (logo / TV bug)    (reason: corner)
 *   - lots of readable text on a photo (graphic / ad card)  (reason: text-heavy)
 * Errs on the side of rejecting. If tesseract is missing: fail-closed when WATERMARK_REQUIRE_OCR=1 (CI), else pass with a warning.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

export type WmVerdict = { flagged: boolean; reasons: string[]; hits: string[]; ocr: boolean };

const NAMES_LATIN = /(?<![a-z])(toi|gstv|theprint|gujarat ?first|gujarat ?news|gujarat ?samachar|abp|asmita|tv9|news ?18|ndtv|aaj ?tak|india ?today|zee|sandesh|divya|bhaskar|vtv|akila|mantavya|republic|ani|pti|reuters|getty|shutterstock|istock|alamy|dreamstime|depositphotos|123rf|adobe ?stock|pexels|pixabay|freepik|jagran|navbharat|dd ?news|sakshi|news ?nation|first ?india|exclusive|breaking|live)(?![a-z])/i;
const NAMES_GUJ = /(ન્યૂઝ|ન્યુઝ|સંદેશ|ભાસ્કર|સમાચાર|અકિલા|મંતવ્ય|વીટીવી|અસ્મિતા|જીએસટીવી|ટીવી ?9|પ્રસારણ|ફાઈલ ફોટો|પ્રતીકાત્મક)/;
const NAMES = { exec: (t: string) => NAMES_LATIN.exec(t) || NAMES_GUJ.exec(t) };
const SHORT_NAMES = new Set(['toi', 'abp', 'ani', 'pti', 'zee', 'tv9', 'live', 'vtv']); // short names need higher OCR confidence
const URLISH = /(www\.|https?:|\.com\b|\.in\b|\.co\b|\.tv\b|\.net\b|\.org\b|\.news\b|\.info\b|@[a-z0-9_.]{3,}|facebook|instagram|youtube|whatsapp|twitter|telegram)/i;
const LETTERS = /[A-Za-z\u0A80-\u0AFF]{3}/;

let ocrReady: boolean | null = null;
export const ocrAvailable = () => {
  if (ocrReady === null) { const r = spawnSync('tesseract', ['--version'], { timeout: 5000 }); ocrReady = r.status === 0; }
  return ocrReady;
};

type W = { t: string; c: number };
function tsv(file: string, lang: string): W[] {
  const r = spawnSync('tesseract', [file, 'stdout', '-l', lang, '--psm', '11', 'tsv'], { encoding: 'utf8', timeout: 60000, maxBuffer: 16 << 20, env: { ...process.env, OMP_THREAD_LIMIT: '1' } });
  if (r.status !== 0) return [];
  const out: W[] = [];
  for (const line of String(r.stdout).split('\n').slice(1)) {
    const p = line.split('\t'); if (p.length < 12) continue;
    const c = Number(p[10]); const t = p[11].trim().replace(/[^\w@.:/\-\u0A80-\u0AFF]/g, '');
    if (t && c >= 0) out.push({ t, c });
  }
  return out;
}
const REGIONS: Record<string, [number, number, number, number]> = { tl: [0, 0, 0.3, 0.2], tr: [0.7, 0, 1, 0.2], bl: [0, 0.8, 0.3, 1], br: [0.7, 0.8, 1, 1], bot: [0, 0.84, 1, 1], top: [0, 0, 1, 0.14] };
function crop(file: string, r: [number, number, number, number], out: string): boolean {
  const [x0, y0, x1, y1] = r;
  const vf = `crop=iw*${x1 - x0}:ih*${y1 - y0}:iw*${x0}:ih*${y0},scale='max(iw,min(900,iw*3))':-2:flags=lanczos`;
  const s = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', file, '-frames:v', '1', '-vf', vf, out], { timeout: 20000 });
  return s.status === 0 && fs.existsSync(out);
}

function judge(full: W[], regions: Record<string, W[]>): { reasons: string[]; hits: string[] } {
  const reasons = new Set<string>(); const hits: string[] = [];
  const hit = (why: string, t: string, where: string) => { reasons.add(why); if (hits.length < 6) hits.push(`${why}:${t}@${where}`); };
  const all: [string, W][] = [...full.map((w) => ['full', w] as [string, W]), ...Object.entries(regions).flatMap(([k, ws]) => ws.map((w) => [k, w] as [string, W]))];
  for (const [where, w] of all) {
    if (w.c < 45 || w.t.length < 3) continue;
    if (URLISH.test(w.t)) { hit('url', w.t, where); continue; }
    const m = NAMES.exec(w.t);
    if (m && (!SHORT_NAMES.has(m[0].toLowerCase().replace(/\s/g, '')) || w.c >= 60) && (m[0].length >= 3 || w.c >= 70)) hit('name', w.t, where);
  }
  for (const k of ['tl', 'tr', 'bl', 'br']) for (const w of regions[k] || []) if (w.c >= 75 && w.t.length >= 4 && LETTERS.test(w.t)) hit('corner', w.t, k);
  const strong = full.filter((w) => w.c >= 70 && w.t.length >= 3 && LETTERS.test(w.t)).length;
  if (strong >= 6) hit('text-heavy', String(strong) + ' words', 'full');
  return { reasons: [...reasons], hits };
}

/** OCR-based watermark check of one image file. */
export function watermarkCheck(file: string): WmVerdict {
  if (!ocrAvailable()) {
    if (process.env.WATERMARK_REQUIRE_OCR === '1') return { flagged: true, reasons: ['ocr-unavailable'], hits: [], ocr: false };
    return { flagged: false, reasons: [], hits: [], ocr: false };
  }
  const full = tsv(file, 'eng+guj');
  let j = judge(full, {});
  if (j.reasons.length) return { flagged: true, ...j, ocr: true };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-'));
  try {
    const regions: Record<string, W[]> = {};
    for (const [k, box] of Object.entries(REGIONS)) {
      const out = path.join(tmp, k + '.png');
      if (crop(file, box, out)) regions[k] = tsv(out, 'eng');
    }
    j = judge(full, regions);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { flagged: j.reasons.length > 0, ...j, ocr: true };
}

/** A video is checked on 3 frames (10%, 50%, 90%). Any flagged frame flags the clip. */
export function watermarkCheckVideo(file: string): WmVerdict {
  const dur = Number(String(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8', timeout: 15000 }).stdout).trim()) || 5;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-'));
  try {
    let last: WmVerdict = { flagged: false, reasons: [], hits: [], ocr: ocrAvailable() };
    for (const f of [0.1, 0.5, 0.9]) {
      const png = path.join(tmp, 'f' + f + '.png');
      const s = spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(dur * f), '-i', file, '-frames:v', '1', png], { timeout: 30000 });
      if (s.status !== 0 || !fs.existsSync(png)) continue;
      const v = watermarkCheck(png);
      if (v.flagged) return v;
      last = v;
    }
    return last;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
