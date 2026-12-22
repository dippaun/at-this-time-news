#!/usr/bin/env node
// Render Slide 1 as 1 / 2 / 3 / 4 photo layouts and fail if a render throws or the PNG is the wrong size.
import fs from 'fs';
import path from 'path';
import { renderPosterTemplate } from '../lib/poster-template.mjs';

const OUT = process.argv[2] || '/tmp/poster-layout-renders';
fs.mkdirSync(OUT, { recursive: true });

const photo = path.join(process.cwd(), 'public', 'brand', 'atm-logo.png');
const band = path.join(process.cwd(), 'public', 'brand', 'atur-band-post.png');
const headline = 'કાલાવડમાં ખેડૂતો માટે નવી સિંચાઈ યોજના શરૂ';

function pngSize(buf) {
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const report = [];
for (const count of [1, 2, 3, 4]) {
  const photos = Array.from({ length: count }, (_, i) => ({ src: photo, fx: 40 + i * 8, fy: 38, zoom: 1 + i * 0.05 }));
  const r = await renderPosterTemplate({ headline, location: 'કાલાવડ', photo, photos, photoCount: count, band, date: Date.now() });
  const file = path.join(OUT, `layout-${count}.png`);
  fs.writeFileSync(file, r.png);
  const sz = pngSize(r.png);
  if (sz.w !== 1080 || sz.h !== 1350) throw new Error(`layout ${count} size ${sz.w}x${sz.h}`);
  if (r.meta.photoCount !== count) throw new Error(`layout ${count} meta`);
  report.push({ count, file, bytes: r.png.length, meta: r.meta });
  console.log(`layout ${count}: ${file} (${r.png.length} bytes)`);
}
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('verify-poster-layout: all checks passed');
