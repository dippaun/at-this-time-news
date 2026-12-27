#!/usr/bin/env node
// Standalone CLI for AT THIS TIME Kalavad Instagram Graph API Carousel Auto-Publisher.
// Defaults strictly to DRY-RUN unless IG_AUTOPUBLISH_ENABLED=true AND IG_USER_ID + IG_ACCESS_TOKEN are set.
// Usage: node scripts/ig-autopublish.mjs [--limit=3]

import { isAutoPublishEnabled, publishBatch } from '../lib/ig-autopublish.mjs';
import fs from 'node:fs';
import { callAturBridge } from './atur-bridge-client.mjs';
import { MAX_NEWS_AGE_HOURS } from '../lib/news-age.mjs';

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
  const useDirect = Boolean(SUPABASE_URL && SUPABASE_KEY);
  const bridgeAvailable = String(process.env.ATUR_BRIDGE_WORKER_SECRET || '').trim().length >= 16 || fs.existsSync('/home/box/.atur-bridge-worker.key');
  if (!useDirect && !bridgeAvailable) {
    console.log(JSON.stringify({ ok: true, live, dryRun: !live, note: 'Neither SUPABASE_SERVICE_ROLE_KEY nor ATUR_BRIDGE_WORKER_SECRET configured; nothing to publish.' }));
    return;
  }
  // Approved + not yet published, restricted to Kalavad stories within the strict 24h window, active posts, never promo id 7.
  let rows;
  if (useDirect) {
    const since = new Date(Date.now() - MAX_NEWS_AGE_HOURS * 3600 * 1000).toISOString();
    const until = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    rows = await supa(
      `posts?select=id,headline,caption,frame_url,slides,status,ig_media_id,ig_published_at,stories!inner(published_at,kalavad)&status=eq.approved&ig_media_id=is.null&ig_published_at=is.null&id=neq.7&active=not.is.false&stories.kalavad=eq.true&stories.published_at=gte.${encodeURIComponent(since)}&stories.published_at=lte.${encodeURIComponent(until)}&order=id.asc&limit=${LIMIT}`
    );
  } else {
    rows = (await callAturBridge({ op: 'list_ig_ready_posts', limit: LIMIT })).posts || [];
  }
  const batch = await publishBatch(rows || [], {
    maxPerRun: LIMIT,
    onPublished: async ({ postId, ig_media_id, ig_published_at }) => {
      if (useDirect) {
        await supa(`posts?id=eq.${encodeURIComponent(postId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ ig_media_id, ig_published_at }),
        });
      } else {
        await callAturBridge({ op: 'mark_ig_published', post_id: postId, ig_media_id, ig_published_at });
      }
    },
  });
  console.log(JSON.stringify({ source: useDirect ? 'supabase-direct' : 'atur-bridge', ready_post_ids: (rows || []).map((r) => r.id), ...batch }, null, 2));
  if (batch.failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});
