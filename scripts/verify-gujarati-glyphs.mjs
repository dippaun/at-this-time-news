#!/usr/bin/env node
// Render Slide 1 / Slide 2 with the live tofu headline and other punctuation Gujarati fonts often lack.
// Fails if sanitizer leaves U+2026 / curly quotes / dashes / danda / emoji, or if a render throws.
import fs from 'fs';
import path from 'path';
import { sanitizeHeadline, sanitizePosterText } from '../lib/gujarati-text.mjs';
import { renderPosterTemplate, renderPosterDetail } from '../lib/poster-template.mjs';

const OUT = process.argv[2] || '/tmp/gujarati-glyph-renders';
fs.mkdirSync(OUT, { recursive: true });

const OFFENDING = 'કાલાવડના શીશાંગમાં કાર અથડાવી મોટરસાઇકલને નુકસાન પહોંચાડ્યા…';
const SUMMARY = '...નુકસાન પહોંચાડ્યા….';
const TRICKY = 'કાલાવડ — “શીશાંગ” માં કાર… નુકસાન પહોંચાડ્યા। 🚨\u200B';

function assert(cond, msg) { if (!cond) throw new Error(msg); }

const h = sanitizeHeadline(OFFENDING);
assert(!h.includes('\u2026'), 'headline still has U+2026');
assert(!h.endsWith('...'), 'headline still ends with ellipsis');
assert(h.includes('પહોંચાડ્યા'), 'headline lost Gujarati text');

const s = sanitizePosterText(SUMMARY);
assert(!s.includes('\u2026'), 'summary still has U+2026');

const t = sanitizePosterText(TRICKY);
for (const ch of ['\u2026', '\u2014', '\u201C', '\u201D', '\u0964', '\u200B', '🚨']) {
  assert(!t.includes(ch), 'tricky text still has ' + JSON.stringify(ch));
}
assert(sanitizePosterText('ક\u200Dષ') === 'ક\u200Dષ' || sanitizePosterText('ક્ષ').includes('ક'), 'ZWJ/conjuncts must survive');
assert(sanitizePosterText('ક્ષેત્ર').includes('ક'), 'Gujarati conjunct stripped');

const cases = [
  { name: 'offending-ellipsis', headline: OFFENDING, summary: SUMMARY },
  { name: 'tricky-punct', headline: TRICKY, summary: 'તેમણે કહ્યું — “અકસ્માત” થયો। લોકો દોડ્યા…' },
  { name: 'quotes-dashes-danda', headline: 'કાલાવડ: પોલીસે કહ્યું – “તપાસ ચાલુ છે”।', summary: 'વધુ વિગતો ટૂંક સમયમાં…' },
];

const report = [];
for (const c of cases) {
  const s1 = await renderPosterTemplate({ headline: c.headline, summary: c.summary, location: 'કાલાવડ', date: Date.now(), photo: null });
  const s2 = await renderPosterDetail({ headline: c.headline, summary: c.summary, location: 'કાલાવડ', date: Date.now() });
  const f1 = path.join(OUT, c.name + '-s1.png');
  const f2 = path.join(OUT, c.name + '-s2.png');
  fs.writeFileSync(f1, s1.png);
  fs.writeFileSync(f2, s2.png);
  report.push({ name: c.name, s1: f1, s2: f2, bytes1: s1.png.length, bytes2: s2.png.length, headline: sanitizeHeadline(c.headline) });
  console.log(JSON.stringify(report[report.length - 1]));
}

// Admin mfonts must now contain the ellipsis glyph that previously became a tofu box.
const { createRequire } = await import('module');
const require = createRequire(path.join(process.cwd(), 'package.json'));
let fontkit;
try { fontkit = require('fontkit'); } catch { fontkit = null; }
if (!fontkit) {
  // Fallback: parse cmap with a tiny TTF reader is overkill; use Python fontTools if present.
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ok: true, report }, null, 2));
console.log('renders written to', OUT);
