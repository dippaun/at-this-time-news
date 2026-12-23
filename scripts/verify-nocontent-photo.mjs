#!/usr/bin/env node
// Automated Kalavad photo generation must skip the admin "no basic news content" queue.
// Manual editor remakes (JWT / Deep studio manual:true) stay allowed.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const root = process.cwd();
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'verify-nocontent-photo.mjs'), { interopDefault: true });

let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

process.env.DATA_DIR = process.env.DATA_DIR || path.join(root, 'data-verify-nocontent');
const { isNoContentPost, textFailsBasicNews, validateStory } = jiti(path.join(root, 'lib', 'validator.ts'));

check(isNoContentPost('rejected', { validation: { ok: false } }), 'rejected + validation.ok=false is the no-content queue');
check(isNoContentPost('rejected', JSON.stringify({ validation: { ok: false, auto: true } })), 'flags JSON with failed validation is no-content');
check(!isNoContentPost('rejected', { validation: { ok: false, override: true } }), 'Approve anyway override is not no-content');
check(!isNoContentPost('pending', { validation: { ok: false } }), 'pending drafts are not no-content');
check(!isNoContentPost('rejected', { validation: { ok: true } }), 'human reject without failed validation is not no-content');
check(!isNoContentPost('draft', { ok: false }), 'draft status is not no-content');

const promo = textFailsBasicNews(
  { title: 'ABC Coaching admission open Std 10 batch', description: 'Call us on 9876543210 for paper solution and study material', tag: 'kalavad', place: 'કાલાવડ' },
  { headline: 'ABC Coaching admission open', summary: 'Visit us for free demo classes this week', caption: '' },
);
check(promo, 'promo / coaching text fails basic news before any photo is generated');

const thin = textFailsBasicNews(
  { title: '#kalavad #news', description: 'nice pic', tag: 'kalavad' },
  { headline: '#kalavad #news', summary: 'nice pic', caption: '' },
);
check(thin, 'hashtag-only caption fails basic news before any photo is generated');

const real = validateStory(
  {
    title: 'કાલાવડ તાલુકાના ખેડૂતોએ આજે માર્કેટ યાર્ડમાં કપાસની આવક નોંધાવી',
    description: 'કાલાવડ માર્કેટિંગ યાર્ડમાં આજે સવારે ખેડૂતો કપાસ લઈને આવ્યા હતા. યાર્ડમાં ભાવ અને આવકની જાહેરાત કરવામાં આવી હતી.',
    body: 'કાલાવડ માર્કેટિંગ યાર્ડમાં આજે સવારે ખેડૂતો કપાસ લઈને આવ્યા હતા. યાર્ડમાં ભાવ અને આવકની જાહેરાત કરવામાં આવી હતી. તાલુકાના અનેક ગામના ખેડૂતો હાજર રહ્યા હતા.',
    tag: 'kalavad', place: 'કાલાવડ', image_src: '', image_url: '',
  },
  { headline: 'કાલાવડ યાર્ડમાં કપાસની આવક', summary: 'ખેડૂતો આજે સવારે કપાસ લઈને યાર્ડમાં આવ્યા અને ભાવ જાહેર થયા.', caption: '' },
);
check(!textFailsBasicNews(
  {
    title: 'કાલાવડ તાલુકાના ખેડૂતોએ આજે માર્કેટ યાર્ડમાં કપાસની આવક નોંધાવી',
    description: 'કાલાવડ માર્કેટિંગ યાર્ડમાં આજે સવારે ખેડૂતો કપાસ લઈને આવ્યા હતા. યાર્ડમાં ભાવ અને આવકની જાહેરાત કરવામાં આવી હતી.',
    body: 'કાલાવડ માર્કેટિંગ યાર્ડમાં આજે સવારે ખેડૂતો કપાસ લઈને આવ્યા હતા. યાર્ડમાં ભાવ અને આવકની જાહેરાત કરવામાં આવી હતી. તાલુકાના અનેક ગામના ખેડૂતો હાજર રહ્યા હતા.',
    tag: 'kalavad', place: 'કાલાવડ',
  },
  { headline: 'કાલાવડ યાર્ડમાં કપાસની આવક', summary: 'ખેડૂતો આજે સવારે કપાસ લઈને યાર્ડમાં આવ્યા અને ભાવ જાહેર થયા.', caption: '' },
), `qualifying Kalavad news text still eligible for automated photo (validator reasons: ${(real.reasons || []).join(',') || 'none'})`);

const kp = read('lib/kalavad-photo.ts');
check(/no basic news content queue/.test(kp) && /itemInNoContentQueue/.test(kp), 'pipeline photo helper skips items already in the no-content queue');

const pipe = read('lib/pipeline.ts');
check(/textFailsBasicNews/.test(pipe) && /no basic news content \(text check\)/.test(pipe), 'createPostForItem skips automated photo when text will fail validation');

const fix = read('lib/imagefix.ts');
check(/p\.status != 'rejected'/.test(fix) && /px\.status='rejected'/.test(fix), 'guaranteeImages does not treat rejected Kalavad items as photo-generation candidates');

const ig = read('lib/imagegen.ts');
check(/px\.status='rejected'/.test(ig), 'backfillImages excludes rejected / no-content posts');

const ma = read('supabase/functions/media-ai/index.ts');
check(/function isNoContentPost/.test(ma) && /error: 'no_content'/.test(ma), 'media-ai refuses automated generation for no-content posts');
check(/b\.manual === true/.test(ma) && /editorManual/.test(ma), 'media-ai still allows Deep studio manual remakes on no-content posts');
check(/Manual Admin remakes use the editor\/admin JWT/.test(ma), 'media-ai keeps editor JWT remakes unrestricted');

const studio = read('scripts/atur-studio-action.mjs');
check(/manual:\s*true/.test(studio), 'Deep studio photo action marks the media-ai call as manual');

const live = read('scripts/atur-live-news.mjs');
check(/textFailsBasicNews/.test(live) && /skip automated photo/.test(live), 'atur-live-news skips automated photos for non-news text');

const admin = read('admin-src/main.js');
check(/deepPhoto: 'Deep ફોટો બનાવી દે\?'/.test(admin), 'Deep photo button label with question mark is unchanged');

console.log(fail ? `\n${fail} check(s) FAILED` : '\nAll checks passed');
process.exit(fail ? 1 : 0);
