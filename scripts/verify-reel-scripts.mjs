#!/usr/bin/env node
// Automated checks for Kalavad reel scripts and live 24h DB selection.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  LIVE_KALAVAD_SQL,
  NEWSROOM_REF,
  anchorTransition,
  buildSpokenReelScript,
  dedupeSpokenLines,
  findVillageName,
  isNearDuplicate,
  preferReelPhoto,
  selectLiveReelItems,
  spokenHasDuplicate,
  stripFiller,
} from '../lib/reel-script.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };

const sparse = {
  headline: 'કાલાવડમાં પીવાના પાણીની તંગી',
  summary: 'કાલાવડમાં પીવાના પાણીની તંગી. આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.',
  story_body: 'કાલાવડમાં પીવાના પાણીની તંગી. આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.',
};
const sparseBuilt = buildSpokenReelScript(sparse);
check(!spokenHasDuplicate(sparseBuilt.script), '1. sparse post never repeats a spoken line');
check(!/વધુ વિગતો ઉપલબ્ધ નથી/.test(sparseBuilt.script), '1. sparse post strips વધુ વિગતો ઉપલબ્ધ નથી filler');
check(!/આ સિવાયની/.test(sparseBuilt.script), '1. sparse post strips આ સિવાયની filler');
check(isNearDuplicate(sparse.headline, sparse.summary), '1. headline ≈ summary is treated as a near-duplicate');
check(dedupeSpokenLines([sparse.headline, sparse.summary, 'આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.']).length === 1, '1. dedupe keeps a single spoken fact');

const noVillage = {
  headline: 'કાલાવડ તાલુકામાં ખેડૂતો માટે ટેકાના ભાવ જાહેર',
  summary: 'કાલાવડ પંથકના ખેડૂતોને ટેકાના ભાવની જાણ કરવામાં આવી.',
};
const noVillageBuilt = buildSpokenReelScript(noVillage);
const noVillageTransition = anchorTransition(1, findVillageName(`${noVillage.headline} ${noVillage.summary}`));
check(!findVillageName(`${noVillage.headline} ${noVillage.summary}`), '2. post without a village name is detected as village-less');
check(!/ગામ/.test(noVillageBuilt.script), '2. village-less script never forces ગામ');
check(/મહત્વના મુદ્દા|મહત્વનો મુદ્દો/.test(noVillageTransition), '2. village-less transition uses મહત્વના મુદ્દા');
check(noVillageTransition.includes('હવે આગળ વધીએ બીજા મહત્વના મુદ્દા પર') || /મહત્વના મુદ્દા પર/.test(noVillageTransition), '2. transition includes હવે આગળ વધીએ બીજા મહત્વના મુદ્દા પર wording');
check(NEWSROOM_REF.transitions.without_village[0] === 'હવે આગળ વધીએ બીજા મહત્વના મુદ્દા પર.', '2. newsroom reference stores the requested transition');

const villagePost = {
  headline: 'છતર ગામે પીવાના પાણીની સમસ્યા',
  summary: 'કાલાવડ તાલુકાના છતર ગામના લોકો પીવાના પાણી માટે રજૂઆત કરી રહ્યા છે.',
};
const villageBuilt = buildSpokenReelScript(villagePost);
const villageHits = (villageBuilt.script.match(/છતર/g) || []).length;
check(findVillageName(villagePost.headline) === 'છતર', '3. છતર is recognised as a Kalavad taluka village');
check(villageBuilt.script.includes('છતર'), '3. village script mentions છતર');
check(villageHits <= 2, '3. village name is not awkwardly repeated');
check(!spokenHasDuplicate(villageBuilt.script), '3. village script has no repeated spoken line');
const laxmi = { headline: 'લક્ષ્મીપુર ગામે ગ્રામસભા યોજાઈ', summary: 'લક્ષ્મીપુરમાં ગ્રામસભામાં વિકાસ કામોની ચર્ચા થઈ.' };
check(findVillageName(laxmi.headline) === 'લક્ષ્મીપુર', '3. લક્ષ્મીપુર is recognised as a village name');
check(buildSpokenReelScript(laxmi).script.includes('લક્ષ્મીપુર'), '3. લક્ષ્મીપુર is mentioned naturally');

const now = Date.parse('2026-12-22T12:00:00.000Z');
const liveRows = [
  {
    post_id: 1, story_id: 11, kalavad: true, status: 'draft',
    headline: 'તાજી હેડલાઇન', summary: 'તાજી વિગત',
    published_at: '2026-12-22T08:00:00.000Z',
    media_override: { url: 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/ai/ref-11.jpg', source: 'ai-ref' },
    image_url: 'https://example-publisher.test/watermarked.jpg',
  },
  {
    post_id: 2, story_id: 12, kalavad: true, status: 'draft',
    headline: 'જૂની હેડલાઇન', summary: 'જૂની વિગત',
    published_at: '2026-12-20T08:00:00.000Z',
    image_url: 'https://example-publisher.test/old.jpg',
  },
  {
    post_id: 3, story_id: 13, kalavad: false, tag: 'jasdan', status: 'draft',
    headline: 'જસદણ', summary: 'જસદણ',
    published_at: '2026-12-22T09:00:00.000Z',
  },
];
const live = selectLiveReelItems(liveRows, now);
check(live.length === 1 && live[0].story_id === 11, '4. live query keeps only fresh last-24h Kalavad items');
check(live[0].photo_via === 'ai-ref' && /ai\/ref-11/.test(live[0].photo_url), '4. live selection prefers media_override ai-ref photos');
check(preferReelPhoto(liveRows[0], liveRows[0]).via === 'ai-ref', '4. preferReelPhoto chooses ai-ref override over third-party media');
check(/interval '24 hours'/.test(LIVE_KALAVAD_SQL) && /media_override/.test(LIVE_KALAVAD_SQL) && /public\.posts/.test(LIVE_KALAVAD_SQL) && /public\.stories/.test(LIVE_KALAVAD_SQL), '4. live SQL reads posts+stories with a 24-hour window');

const reelReq = fs.readFileSync(path.join(ROOT, 'supabase/functions/reel-requests/index.ts'), 'utf8');
check(/action === 'live_kalavad'/.test(reelReq) && /interval '24 hours'/.test(reelReq), '4. reel-requests exposes live_kalavad with 24-hour SQL');
const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/anchor-reel.yml'), 'utf8');
check(/hydrate_reel.py --live-kalavad/.test(workflow), '4. anchor-reel workflow hydrates live Kalavad stories');
check(stripFiller('હેડલાઇન. આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.') === 'હેડલાઇન.', 'filler stripper removes the no-details sentence');
check(!/Divya Bhaskar|TV9|Sandesh/.test(sparseBuilt.script + villageBuilt.script), 'spoken scripts never mention third-party news sources');

const py = spawnSync('python3', ['-c', `
import sys
sys.path.insert(0, 'tools/anchor-reel')
import reel_script as r
assert r.find_village_name('છતર ગામે પાણી') == 'છતર'
assert r.find_village_name('કાલાવડમાં પાણીની તંગી') == ''
assert 'મહત્વના મુદ્દા' in r.anchor_transition(0, '')
lines = r.dedupe_spoken_lines(['કાલાવડમાં પાણીની તંગી.', 'કાલાવડમાં પાણીની તંગી. આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.'])
assert len(lines) == 1, lines
photo = r.prefer_reel_photo({'media_override': {'url': 'https://x/storage/v1/object/public/post-media/ai/ref-1.jpg', 'source': 'ai-ref'}}, {'image_url': 'https://publisher.test/wm.jpg'})
assert photo['via'] == 'ai-ref'
print('python helpers ok')
`], { cwd: ROOT, encoding: 'utf8' });
check(py.status === 0, 'python reel_script helpers match the Node checks' + (py.status ? ': ' + (py.stderr || py.stdout) : ''));

if (fail) { console.error(fail + ' check(s) failed'); process.exit(1); }
console.log('all reel-script checks passed');
