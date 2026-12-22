/**
 * Photo quality gate: every candidate image (publisher photo, Wikimedia Commons, free AI image) must pass before it is used on a poster.
 * Measured the way the poster shows it: the photo is scaled to COVER the v3 poster photo window (SLOT_W x SLOT_H) and cropped, then
 *   1. size       - scale factor needed to cover the slot must be <= MAX_UPSCALE (a 1080px-wide source = 1.0x; tiny thumbnails fail)
 *   2. sharpness  - variance of the Laplacian of that display-scale picture must be >= MIN_SHARP (AI images need more than real photos:
 *                   diffusion output that is upscaled looks smeared; real portraits/bokeh legitimately have little fine detail)
 * No paid calls, no network: ffmpeg decodes once, the maths is plain JS. Verdicts are cached in the image_gate table (by file name + size).
 * Thresholds were tuned on the stored Kalavad/Jasdan media (548 publisher photos, 475 Flux images); see docs/photo-gate.md.
 */
import fs from 'fs';
import { spawnSync } from 'child_process';
import { db } from './db';
import { jpegSize } from './media';
import { watermarkCheck, watermarkCheckVideo, ocrAvailable } from './watermark';

export const GATE = {
  version: 3,
  slotW: 1030, slotH: 910,        // inner size of the v3 poster photo window
  maxUpscale: 1.6,                // source must cover the slot with <=1.6x enlargement (>= ~640x570 px) ; 1080px short side = 1.0x
  minSharpReal: 3,                // publisher / Commons photos
  minSharpAi: 7,                  // Flux / Gemini images
};
export type GateKind = 'real' | 'ai';
export type GateVerdict = { ok: boolean; reason: string; w: number; h: number; up: number; sharp: number; deferred?: boolean };
/** OCR time one process may spend on stored-image sweeps (new candidates in the chain are never deferred). */
let ocrSpent = 0;
const OCR_BUDGET_MS = Number(process.env.GATE_OCR_BUDGET_MS || 150000);

/** image_src values the gate treats as AI (strict sharpness). Cards and admin-chosen images are exempt. */
export const gateKindForSrc = (src?: string | null): GateKind | null => {
  const s = String(src || '');
  if (s === 'card' || s.startsWith('admin') || s === 'override') return null;
  return ['pollinations', 'gemini', 'generated', 'ai-ref'].includes(s) ? 'ai' : 'real';
};

function sharpness(file: string): number | null {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf',
    `scale=${GATE.slotW}:${GATE.slotH}:force_original_aspect_ratio=increase:flags=bilinear,crop=${GATE.slotW}:${GATE.slotH},format=gray`,
    '-f', 'rawvideo', '-'], { maxBuffer: 8 * 1024 * 1024, timeout: 20000 });
  const W = GATE.slotW, H = GATE.slotH;
  const b = r.stdout as Buffer | null;
  if (r.status !== 0 || !b || b.length < W * H) return null;
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < H - 1; y++) {
    const o = y * W;
    for (let x = 1; x < W - 1; x++) {
      const l = -4 * b[o + x] + b[o + x - 1] + b[o + x + 1] + b[o + x - W] + b[o + x + W];
      s += l; s2 += l * l; n++;
    }
  }
  const mean = s / n;
  return s2 / n - mean * mean;
}

let tableReady = false;
function table() {
  if (tableReady) return;
  db().exec('CREATE TABLE IF NOT EXISTS image_gate (file TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, ver INTEGER NOT NULL, ok INTEGER NOT NULL, reason TEXT, w INTEGER, h INTEGER, up REAL, sharp REAL, at INTEGER, PRIMARY KEY (file, kind))');
  tableReady = true;
}
export const gateCounters = { checked: 0, rejected: 0, byReason: {} as Record<string, number> };

/** Gate one cached image file. Cached per (file, kind); a changed file size or a new GATE.version re-measures. */
export function photoGate(file: string, kind: GateKind, opts: { defer?: boolean } = {}): GateVerdict {
  const base = file.split('/').pop() || file;
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return { ok: false, reason: 'missing', w: 0, h: 0, up: 0, sharp: 0 }; }
  table();
  const row = db().prepare('SELECT * FROM image_gate WHERE file=? AND kind=?').get(base, kind) as any;
  if (row && row.size === size && row.ver === GATE.version) return { ok: !!row.ok, reason: row.reason || '', w: row.w, h: row.h, up: row.up, sharp: row.sharp };
  const dim = jpegSize(file);
  let v: GateVerdict;
  if (!dim) v = { ok: false, reason: 'unreadable', w: 0, h: 0, up: 0, sharp: 0 };
  else {
    const up = Math.max(GATE.slotW / dim.w, GATE.slotH / dim.h);
    if (up > GATE.maxUpscale) v = { ok: false, reason: 'low-res', w: dim.w, h: dim.h, up, sharp: 0 };
    else {
      const sh = sharpness(file);
      const min = kind === 'ai' ? GATE.minSharpAi : GATE.minSharpReal;
      if (sh === null) v = { ok: false, reason: 'unreadable', w: dim.w, h: dim.h, up, sharp: 0 };
      else if (sh < min) v = { ok: false, reason: 'blurry', w: dim.w, h: dim.h, up, sharp: sh };
      else {
        // watermark / overlay text (OCR): the last and most expensive check
        if (opts.defer && ocrAvailable() && ocrSpent > OCR_BUDGET_MS) return { ok: true, reason: 'ocr-deferred', w: dim.w, h: dim.h, up, sharp: sh, deferred: true };
        const t0 = Date.now(); const wm = watermarkCheck(file); ocrSpent += Date.now() - t0;
        v = wm.flagged ? { ok: false, reason: 'watermark:' + wm.reasons.join('+') + ' ' + wm.hits.slice(0, 3).join(','), w: dim.w, h: dim.h, up, sharp: sh } : { ok: true, reason: 'ok', w: dim.w, h: dim.h, up, sharp: sh };
      }
    }
  }
  db().prepare('INSERT OR REPLACE INTO image_gate (file,size,kind,ver,ok,reason,w,h,up,sharp,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(base, size, kind, GATE.version, v.ok ? 1 : 0, v.reason, v.w, v.h, Math.round(v.up * 100) / 100, Math.round(v.sharp * 10) / 10, Date.now());
  gateCounters.checked++;
  if (!v.ok) { gateCounters.rejected++; const rk = v.reason.split(/[: ]/)[0]; gateCounters.byReason[rk] = (gateCounters.byReason[rk] || 0) + 1; }
  return v;
}

/** Watermark-only gate for reel b-roll (gallery images and video clips): cached per file, videos are checked on 3 frames. */
export function watermarkGate(file: string, kind: 'image' | 'video'): { ok: boolean; reason: string } {
  const base = file.split('/').pop() || file;
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return { ok: false, reason: 'missing' }; }
  table();
  const k = 'wm-' + kind;
  const row = db().prepare('SELECT * FROM image_gate WHERE file=? AND kind=?').get(base, k) as any;
  if (row && row.size === size && row.ver === GATE.version) return { ok: !!row.ok, reason: row.reason || '' };
  const wm = kind === 'video' ? watermarkCheckVideo(file) : watermarkCheck(file);
  const v = wm.flagged ? { ok: false, reason: 'watermark:' + wm.reasons.join('+') + ' ' + wm.hits.slice(0, 3).join(',') } : { ok: true, reason: 'ok' };
  db().prepare('INSERT OR REPLACE INTO image_gate (file,size,kind,ver,ok,reason,w,h,up,sharp,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(base, size, k, GATE.version, v.ok ? 1 : 0, v.reason, 0, 0, 0, 0, Date.now());
  gateCounters.checked++; if (!v.ok) { gateCounters.rejected++; gateCounters.byReason.watermark = (gateCounters.byReason.watermark || 0) + 1; }
  return v;
}
