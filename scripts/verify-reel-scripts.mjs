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
check(noVillageTransition === '', '2. no connector before a village-less story (Deep 2 Jan 2027)');
check(anchorTransition(0, '') === '' && anchorTransition(0, 'છતર') === '', '2. story 2 starts directly, no connector');
check(!/વધીએ|વાત કરીએ/.test([0, 1, 2, 3, 4, 5].map((i) => anchorTransition(i, 'છતર')).join(' ')), '2. no હવે વધીએ / વાત કરીએ bridge lines');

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
    headline: 'કાલાવડમાં તાજી હેડલાઇન', summary: 'કાલાવડમાં તાજી વિગત',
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
for (const row of liveRows) { if (!row.validation) row.validation = { ai_prepost: { verdict: 'pass', allow: true, gate_version: 2 } }; }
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
assert r.anchor_transition(0, '') == '', r.anchor_transition(0, '')
lines = r.dedupe_spoken_lines(['કાલાવડમાં પાણીની તંગી.', 'કાલાવડમાં પાણીની તંગી. આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.'])
assert len(lines) == 1, lines
photo = r.prefer_reel_photo({'media_override': {'url': 'https://x/storage/v1/object/public/post-media/ai/ref-1.jpg', 'source': 'ai-ref'}}, {'image_url': 'https://publisher.test/wm.jpg'})
assert photo['via'] == 'ai-ref'
print('python helpers ok')
`], { cwd: ROOT, encoding: 'utf8' });
check(py.status === 0, 'python reel_script helpers match the Node checks' + (py.status ? ': ' + (py.stderr || py.stdout) : ''));


// 7. Selection exclusions: rejected, duplicate_of, out-of-season festival, and already-in-another-reel
const dec30 = Date.parse('2026-12-30T06:00:00Z');
const candRows = [
  { post_id: 101, story_id: 201, kalavad: true, status: 'approved', published_at: '2026-12-30T04:00:00Z', headline: 'કાલાવડમાં પાણીની પાઈપલાઈનનું સમારકામ', summary: 'કાલાવડમાં સમારકામ પૂર્ણ' },
  { post_id: 102, story_id: 202, kalavad: true, status: 'rejected', published_at: '2026-12-30T04:00:00Z', headline: 'કાલાવડમાં રદ કરાયેલ પોસ્ટ', summary: 'રદ' },
  { post_id: 103, story_id: 203, kalavad: true, status: 'approved', validation: { duplicate_of: 99, duplicate_reason: 'same_incident_already_published_to_instagram' }, published_at: '2026-12-30T04:00:00Z', headline: 'કાલાવડના સતીયા ગામમાં જમીન વિવાદ', summary: 'ડુપ્લિકેટ' },
  { post_id: 104, story_id: 204, kalavad: true, status: 'approved', published_at: '2026-12-30T04:00:00Z', headline: 'અષાઢી બીજે કાલાવડના જુના રણુંજા ધામમાં જય બાબારી', summary: 'અષાઢી બીજ ઉત્સવ' },
  { post_id: 105, story_id: 205, kalavad: true, status: 'approved', published_at: '2026-12-30T04:00:00Z', headline: 'કાલાવડમાં પહેલેથી રીલમાં આવેલા સમાચાર', summary: 'પહેલેથી રીલમાં' },
];
for (const row of candRows) { if (!row.validation) row.validation = { ai_prepost: { verdict: 'pass', allow: true, gate_version: 2 } }; }
const picked = selectLiveReelItems(candRows, dec30, { usedStoryIds: [205], usedPostIds: [105] });
check(picked.length === 1 && picked[0].post_id === 101, '7. selectLiveReelItems excludes rejected, duplicate_of, out-of-season festival, and already-used reel stories');
check(/duplicate_of/.test(LIVE_KALAVAD_SQL) && /public\.reels/.test(LIVE_KALAVAD_SQL), '7. LIVE_KALAVAD_SQL excludes duplicate_of and stories already in public.reels');

// 8. Branding, framing, music-off, cover single-horizon, and 1-reel/day cap checks
const bulPy = fs.readFileSync(path.join(ROOT, 'tools/anchor-reel/bulletin.py'), 'utf8');
const compPy = fs.readFileSync(path.join(ROOT, 'tools/anchor-reel/bulletin_compose.py'), 'utf8');
const musicPy = fs.readFileSync(path.join(ROOT, 'tools/anchor-reel/music.py'), 'utf8');
const wfYml = fs.readFileSync(path.join(ROOT, '.github/workflows/anchor-reel.yml'), 'utf8');
const coverTs = fs.readFileSync(path.join(ROOT, 'supabase/functions/reel-cover/index.ts'), 'utf8');
const bridgeTs = fs.readFileSync(path.join(ROOT, 'supabase/functions/atur-bridge/index.ts'), 'utf8');
const igAutoJs = fs.readFileSync(path.join(ROOT, 'scripts/ig-autopublish.mjs'), 'utf8');

check(bulPy.includes("TITLE_K = 'કાલાવડના મુખ્ય સમાચાર'") && !bulPy.includes('કાલાવડ ના') && !bulPy.includes('આજના મુખ્ય સમાચાર'), '8. bulletin.py uses કાલાવડના મુખ્ય સમાચાર with no કાલાવડ ના or આજના');
check(!compPy.includes('કાલાવડ ના') && !compPy.includes('આજના મુખ્ય સમાચાર'), '8. bulletin_compose.py has no કાલાવડ ના or આજના મુખ્ય સમાચાર');
check(compPy.includes("os.environ.get('REF_FRAMING', '0') == '1'") && compPy.includes('br = (1.0 if (BOXED or'), '8. bulletin_compose.py keeps anchor size and position constant by default (no zooms or breathing scale)');
const lipPy = fs.readFileSync(path.join(ROOT, 'tools/anchor-reel/lipsync_v2.py'), 'utf8');
check(lipPy.includes('def speech_gate') && lipPy.includes('def smooth_landmarks') && lipPy.includes('0.72 * back + 0.28 * prev_back'), '8. lipsync_v2.py smooths landmarks, gates silences, and applies temporal EMA to prevent lip flooding');
check(musicPy.includes('NO_MUSIC') && !wfYml.includes("NO_MUSIC: '1'") && wfYml.includes("REEL_MUSIC_BED: 'bed-refstyle'") && wfYml.includes("ELEVENLABS_SPEED: '1.20'") && wfYml.includes('bNLE47K5nF6qGOVFgMrQ') && !wfYml.includes('B496r4Ryt2z9FnHbUGsQ'), '8. reference-style music bed enabled and chosen Purna ElevenLabs voice set in anchor-reel.yml');
check(coverTs.includes('ONLY ONE HORIZON LINE') && coverTs.includes('ONLY ONE SKY'), '8. reel-cover prompt enforces single-horizon continuous scene');
check(bridgeTs.includes('reels_published_today') && igAutoJs.includes('daily_reel_limit_reached'), '8. 1-reel-per-IST-day cap wired in atur-bridge and ig-autopublish');


// Deep (2 Jan 2027, 9:10 PM): no connectors or transition phrases between stories.
{
  const r = spawnSync('python3', ['-c', `
import sys
sys.path.insert(0, 'tools/anchor-reel')
import bulletin as b
assert b.CONNECTOR_POOL == []
for k in range(6):
    assert b.transition(k) == '', k
for t in ['આગળના સમાચાર.', 'આ અંગે.', 'તે અંગે.', 'અન્ય મહત્વના સમાચાર', 'બીજા સમાચાર.', 'હવે આગળ વધીએ.']:
    assert b.strip_connectors([t]) == [], t
assert b.strip_connectors(['બીજા સમાચાર. કાલાવડમાં કેમ્પ.']) == ['કાલાવડમાં કેમ્પ.']
assert b.strip_connectors(['તે ઉપરાંત ખેડૂતોને લાભ મળશે.']) == ['તે ઉપરાંત ખેડૂતોને લાભ મળશે.']
assert 'NO connectors' in b.script_prompt({'title': 'x'}, 'y')
print('no connectors ok')
`], { cwd: ROOT, encoding: 'utf8' });
  check(r.status === 0, 'bulletin speaks no connectors between stories' + (r.status ? ': ' + (r.stderr || r.stdout) : ''));
}

// Reel headline must not repeat the કાલાવડ prefix; automatic reels need a real or AI photo.
{
  const r = spawnSync('python3', ['-c', `
import sys, inspect
sys.path.insert(0, 'tools/anchor-reel')
import bulletin as b
other = {'headline': 'સુરસાંગડા નદી પુનર્જીવનનું ખાતમુહૂર્ત'}
for prefix in ['કાલાવડની ', 'કાલાવડના ', 'કાલાવડમાં ', 'કાલાવડનું ', 'કાલાવડ: ', 'કાલાવડ, ', 'કાલાવડ ', 'કાલાવડ: કાલાવડની ', 'કાલાવડમાંથી ']:
    h = b.reel_headline([{'headline': prefix + 'શ્રી હીરપરા કન્યા વિદ્યાલયનું નિરીક્ષણ'}, other])
    assert h.split(chr(10))[0] == 'કાલાવડ: શ્રી હીરપરા કન્યા વિદ્યાલયનું નિરીક્ષણ,', (prefix, h)
    h2 = b.reel_headline([other, {'headline': prefix + 'મહિલા તપાસ કેમ્પ'}])
    assert h2.split(chr(10))[1] == 'મહિલા તપાસ કેમ્પ', (prefix, h2)
assert b.reel_headline([{'headline': 'કાલાવડ-રાજકોટ હાઈવે પર કામ'}, other]).startswith('કાલાવડ: કાલાવડ-રાજકોટ હાઈવે')
assert b.reel_headline([{'headline': 'મોટાકાલાવડ ગામે પાણી'}, other]).startswith('કાલાવડ: મોટાકાલાવડ ગામે પાણી')
assert b.automatic_story_has_photo({'photo': 'a.jpg', 'photo_kinds': ['real']})
assert b.automatic_story_has_photo({'photo': 'a.jpg', 'photo_kinds': ['ai']})
assert not b.automatic_story_has_photo({'photo': 'a.jpg', 'photo_kinds': ['fallback']})
assert not b.automatic_story_has_photo({'photo': '', 'photo_kinds': []})
assert inspect.getsource(b.run).count('automatic_story_has_photo(s)') == 2
assert 'automatic_story_has_photo' not in inspect.getsource(b.run_exact)
print('headline and automatic photo checks ok')
`], { cwd: ROOT, encoding: 'utf8' });
  check(r.status === 0, 'reel headline has one કાલાવડ prefix and automatic reels require real or AI photos' + (r.status ? ': ' + (r.stderr || r.stdout) : ''));
}

if (fail) { console.error(fail + ' check(s) failed'); process.exit(1); }
console.log('all reel-script checks passed');
