#!/usr/bin/env node
// Beat matching for the Kalavad Gujarat photo reference bank.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const root = process.cwd();
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true });

// Load the shared matcher as plain JS by evaluating the TypeScript via jiti after a tiny Deno-less rewrite is unnecessary:
// the matcher is TypeScript with no Deno APIs, so jiti can import it.
const { matchPhotoRefs, scoreBeats } = jiti(path.join(root, 'supabase', 'functions', '_shared', 'photo-refs.ts'));

const indexPath = [
  path.join(root, 'photo_reference_index.json'),
  '/cursor/stores/bot/gujarat-news-bank/photo_reference_index.json',
].find((p) => fs.existsSync(p));

let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };

if (!indexPath) {
  console.log('SKIP live index not on disk; running fixture checks only');
}

const fixture = {
  beats: {
    agriculture_farmer: { label: 'Agriculture', keywords_gu: ['ખેડૂત'], keywords_en: ['farmer'], references: [{ path: 'visual-refs/agriculture_farmer/a.jpg' }], scene_profile: {} },
    cotton: { label: 'Cotton', keywords_gu: ['કપાસ'], keywords_en: ['cotton'], references: [{ path: 'visual-refs/cotton/c.jpg' }, { path: 'visual-refs/cotton/c2.jpg' }], scene_profile: { composition: 'field' } },
    accident: { label: 'Accident', keywords_gu: ['અકસ્માત'], keywords_en: ['accident'], references: [{ path: 'visual-refs/accident/x.jpg' }], scene_profile: {} },
    mandi_market: { label: 'Mandi', keywords_gu: ['યાર્ડ'], keywords_en: ['apmc'], references: [{ path: 'visual-refs/mandi_market/m.jpg' }], scene_profile: {} },
  },
};

const cotton = matchPhotoRefs(fixture, 'કાલાવડમાં કપાસની આવક વધી', 'ખેડૂતો યાર્ડમાં કપાસ લાવ્યા', '', 2);
check(cotton.beat === 'cotton', `cotton headline prefers cotton over agriculture/mandi (got ${cotton.beat})`);
check(cotton.refs.length >= 1 && cotton.refs.every((p) => p.includes('cotton') || p.includes('agriculture') || p.includes('mandi')), 'cotton match returns reference paths');

const acc = matchPhotoRefs(fixture, 'કાલાવડ પાસે અકસ્માત', '', '', 2);
check(acc.beat === 'accident', `accident headline matches accident (got ${acc.beat})`);

if (indexPath) {
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  check(Object.keys(index.beats || {}).length === 23, `live index has 23 beats (got ${Object.keys(index.beats || {}).length})`);
  const liveCotton = matchPhotoRefs(index, 'કાલાવડ માર્કેટિંગ યાર્ડમાં કપાસની આવક', 'ખેડૂતો કપાસ લાવ્યા', '', 2);
  check(['cotton', 'mandi_market'].includes(liveCotton.beat), `live cotton/mandi headline matched ${liveCotton.beat}`);
  check(liveCotton.refs.length >= 1 && liveCotton.refs.length <= 2, `live match returns 1-2 refs (got ${liveCotton.refs.length})`);
  check(liveCotton.refs.every((p) => String(p).startsWith('visual-refs/')), 'live refs stay inside visual-refs/');
  const ranked = scoreBeats('કાલાવડમાં કપાસ', index);
  check(ranked[0]?.beat === 'cotton', `live scoreBeats ranks cotton first (got ${ranked[0]?.beat})`);
}

const ma = fs.readFileSync(path.join(root, 'supabase', 'functions', 'media-ai', 'index.ts'), 'utf8');
check(/source: 'ai-ref'/.test(ma) && /ai\/ref-/.test(ma), 'media-ai uploads ai/ref- files and returns source ai-ref');
check(/x-sync-secret/.test(ma) && /serviceMode/.test(ma), 'media-ai accepts service-mode sync secret');
check(/inlineData/.test(ma), 'media-ai passes reference JPEGs as Gemini inlineData');
check(/credits_depleted/.test(ma) && /GeminiCreditsError/.test(ma) && /prepayment credits are depleted/.test(ma), 'media-ai short-circuits Gemini 402 / depleted prepaid credits');
check(/storyFacts\(p, b\)/.test(ma) && /p\?\.excerpt/.test(ma), 'media-ai reads excerpt through optional chaining');
check(/Manual Admin remakes use the editor\/admin JWT/.test(ma) && /isFreshNews/.test(ma), 'media-ai limits automated service-mode photos to fresh Kalavad stories');
check(/error: 'no_content'/.test(ma) && /editorManual/.test(ma), 'media-ai skips automated photos for no-news-content posts and keeps manual remakes');

console.log(fail ? `\n${fail} check(s) FAILED` : '\nAll checks passed');
process.exit(fail ? 1 : 0);
