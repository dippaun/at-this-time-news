#!/usr/bin/env node
// Standalone CLI for AT THIS TIME Kalavad Instagram Graph API Carousel Auto-Publisher.
// Defaults strictly to DRY-RUN unless IG_AUTOPUBLISH_ENABLED=true AND IG_USER_ID + IG_ACCESS_TOKEN are set.
// Usage: node scripts/ig-autopublish.mjs [--limit=3]

import { isAutoPublishEnabled, publishBatch } from '../lib/ig-autopublish.mjs';

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Math.max(1, Number(limitArg.split('=')[1]) || 3) : Number(process.env.IG_MAX_POSTS_PER_RUN || 3);

async function supa(pathAndQuery, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers: {
      apikey: SUPABASE_KEY,
      authorization: `Bearer ${SUPABASE_KEY}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}

async function main() {
  const live = isAutoPublishEnabled();
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.log(JSON.stringify({ ok: true, live, dryRun: !live, note: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured; nothing to publish.' }));
    return;
  }
  const rows = await supa(
    `posts?select=id,headline,caption,frame_url,slides,status,ig_media_id,ig_published_at&status=eq.approved&ig_media_id=is.null&ig_published_at=is.null&order=id.asc&limit=${LIMIT}`
  );
  const batch = await publishBatch(rows || [], {
    maxPerRun: LIMIT,
    onPublished: async ({ postId, ig_media_id, ig_published_at }) => {
      await supa(`posts?id=eq.${encodeURIComponent(postId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ ig_media_id, ig_published_at }),
      });
    },
  });
  console.log(JSON.stringify(batch, null, 2));
  if (batch.failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});
