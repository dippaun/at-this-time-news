#!/usr/bin/env node
/**
 * Animated mandi (APMC) rates end card for reels: 1080x1920, ~5 s, H.264 + silent AAC; optionally appended to an existing reel MP4
 * (0.4 s cross-fade). Rates are REAL rows only: --rates is a JSON array [{yard,date,commodity,min_price,max_price,modal_price?,arrival?,unit}]
 * exported from the pipeline's SQLite (anchor-reel workflow) or fetched from Supabase. No rates -> exit code 3, the reel is left untouched.
 *
 *   node scripts/mandi-endcard.mjs --rates rates.json --out endcard.mp4 [--yard કાલાવડ] [--rows 6] [--png still.png] [--append reel.mp4]
 * Never mentions the data source. Needs: satori + @resvg/resvg-js (repo deps) and ffmpeg/ffprobe.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync } from 'child_process';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { prepareShare, shareTree, rowTree, geom, pickDefaultYard, FMT } from '../lib/mandi-layout.mjs';
import { fonts } from '../lib/mandi-node.mjs';

const arg = (k, d = '') => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
const ratesFile = arg('rates'), out = arg('out'), append = arg('append'), stillOut = arg('png'), nrows = Number(arg('rows', '6'));
const sh$ = (c, a) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 }).toString();
if (!ratesFile || (!out && !append)) { console.error('usage: --rates rates.json (--out card.mp4 | --append reel.mp4) [--yard Y] [--rows 6] [--png still.png]'); process.exit(2); }

const rates = JSON.parse(fs.readFileSync(ratesFile, 'utf8'));
const yard = arg('yard') || pickDefaultYard(rates);
const sh = yard ? prepareShare(rates, { yard, limit: nrows }) : null;
if (!sh || !sh.rows.length) { console.error('mandi end card: no real rates available, nothing appended'); process.exit(3); }
console.log('mandi end card: ' + sh.yard + ' ' + sh.date + ' (' + sh.rows.length + ' crops' + (sh.isToday ? '' : ', last available, not today') + ')');

const F = FMT.endcard, g = geom('endcard', sh);
const png = async (el, w, h, transparent) => { const svg = await satori(el, { width: w, height: h, fonts: fonts() }); return new Resvg(svg, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: false }, ...(transparent ? { background: 'rgba(0,0,0,0)' } : {}) }).render().asPng(); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mandi-ec-'));
const base = path.join(tmp, 'base.png'); fs.writeFileSync(base, await png(shareTree('endcard', sh, {}, { noRows: true }), F.w, F.h));
const rowFiles = [];
for (let i = 0; i < g.rows.length; i++) { const f = path.join(tmp, 'row' + i + '.png'); fs.writeFileSync(f, await png(rowTree('endcard', sh, i), g.innerW, g.rh, true)); rowFiles.push(f); }
if (stillOut) fs.writeFileSync(stillOut, await png(shareTree('endcard', sh), F.w, F.h));

// ---- animate: base fades in, rows slide in one by one (0.7 s + 0.32 s each), hold to ~5 s
const FPS = 30, T0 = 0.55, STEP = 0.32, DUR = Math.max(4.4, Math.min(6, T0 + g.rows.length * STEP + 2.6));
const inputs = ['-loop', '1', '-t', String(DUR), '-framerate', String(FPS), '-i', base];
for (const f of rowFiles) inputs.push('-loop', '1', '-t', String(DUR), '-framerate', String(FPS), '-i', f);
let fc = '[0:v]format=rgba[b0];'; let prev = 'b0';
rowFiles.forEach((_, i) => {
  const st = (T0 + i * STEP).toFixed(2), y = g.rowsTop + i * (g.rh + g.rowGap);
  fc += '[' + (i + 1) + ':v]format=rgba,fade=t=in:st=' + st + ':d=0.28:alpha=1[r' + i + '];';
  fc += '[' + prev + '][r' + i + ']overlay=x=' + g.rowX + '+90*pow(1-min(1\\,max(0\\,(t-' + st + ')/0.3))\\,2):y=' + y + ':eval=frame:format=auto[b' + (i + 1) + '];'; prev = 'b' + (i + 1);
});
fc += '[' + prev + ']fade=t=in:st=0:d=0.35,format=yuv420p[v]';
const card = out || path.join(tmp, 'card.mp4');
sh$('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-f', 'lavfi', '-t', String(DUR), '-i', 'anullsrc=r=44100:cl=stereo', '-filter_complex', fc, '-map', '[v]', '-map', (rowFiles.length + 1) + ':a',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', card]);
console.log('end card: ' + card + ' (' + DUR.toFixed(1) + ' s)');

if (append) {
  const probe = JSON.parse(sh$('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', append]));
  const D = Number(probe.format.duration), hasA = probe.streams.some((s) => s.codec_type === 'audio'), X = 0.4;
  const merged = path.join(tmp, 'merged.mp4');
  const fcA = '[0:v]fps=' + FPS + ',scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p,setsar=1[a];[1:v]fps=' + FPS + ',format=yuv420p,setsar=1[b];[a][b]xfade=transition=fade:duration=' + X + ':offset=' + (D - X).toFixed(2) + '[v]'
    + (hasA ? ';[0:a]aresample=44100,aformat=channel_layouts=stereo[a0];[1:a]aresample=44100,aformat=channel_layouts=stereo[a1];[a0][a1]acrossfade=d=' + X + '[aud]' : '');
  sh$('ffmpeg', ['-y', '-loglevel', 'error', '-i', append, '-i', card, '-filter_complex', fcA, '-map', '[v]', ...(hasA ? ['-map', '[aud]'] : []), '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(FPS), ...(hasA ? ['-c:a', 'aac', '-b:a', '160k'] : []), '-movflags', '+faststart', merged]);
  fs.copyFileSync(merged, append);
  console.log('appended to ' + append + ' (' + (D + DUR - X).toFixed(1) + ' s total)');
}
fs.rmSync(tmp, { recursive: true, force: true });
