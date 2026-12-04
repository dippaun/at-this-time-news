// Keeps the Edge Function copy of the caption core identical to lib/caption-core.ts (both are dependency-free).
import fs from 'fs';
fs.copyFileSync('lib/caption-core.ts', 'supabase/functions/caption-ai/core.ts');
console.log('synced lib/caption-core.ts -> supabase/functions/caption-ai/core.ts');
