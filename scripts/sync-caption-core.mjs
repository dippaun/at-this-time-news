// Keeps the Edge Function copy of the caption core identical to lib/caption-core.ts, except for the decoder import path.
import fs from 'fs';
const core = fs.readFileSync('lib/caption-core.ts', 'utf8');
fs.writeFileSync('supabase/functions/caption-ai/core.ts', core.replace("from './html-entities.mjs'", "from '../_shared/html-entities.ts'"));
fs.copyFileSync('lib/html-entities.mjs', 'supabase/functions/_shared/html-entities.ts');
console.log('synced lib/caption-core.ts -> supabase/functions/caption-ai/core.ts');
