#!/usr/bin/env node
import { decodeNewsText } from '../lib/html-entities.mjs';
// Standalone CLI for AT THIS TIME Kalavad Instagram Graph API Carousel Auto-Publisher.
// Defaults strictly to DRY-RUN unless IG_AUTOPUBLISH_ENABLED=true AND IG_USER_ID + IG_ACCESS_TOKEN are set.
// Usage: node scripts/ig-autopublish.mjs [--limit=3]

import { isAutoPublishEnabled, publishBatch, publishReelVideo } from '../lib/ig-autopublish.mjs';
import fs from 'node:fs';
import { callAturBridge } from './atur-bridge-client.mjs';
import { lookupReel, resolveReelCover } from './reel-cover-client.mjs';
import { MAX_NEWS_AGE_HOURS } from '../lib/news-age.mjs';
import { filterPublishedIncidents } from './published-incident-dedupe.mjs';

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Math.max(1, Number(limitArg.split('=')[1]) || 3) : Number(process.env.IG_MAX_POSTS_PER_RUN || 3);
const idsArg = process.argv.find((a) => a.startsWith('--post-ids='));
const POST_IDS = (idsArg ? idsArg.split('=')[1] : (process.env.IG_POST_IDS || '')).split(',').map((x) => x.trim()).filter(Boolean);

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

async function publishReelFromDispatch() {
  const urlArg = process.argv.find((a) => a.startsWith('--reel-url='));
  const reelUrl = String((urlArg ? urlArg.slice('--reel-url='.length) : '') || process.env.IG_REEL_URL || '').trim();
  const caption = decodeNewsText(process.env.IG_REEL_CAPTION || '');
  let cover = String(process.env.IG_REEL_COVER || '').trim();
  const tag = String(process.env.IG_REEL_TAG || '').trim();
  const requestId = String(process.env.IG_REEL_REQUEST_ID || '').trim();
  const useDirect = Boolean(SUPABASE_URL && SUPABASE_KEY);

  const live = isAutoPublishEnabled() && !process.argv.includes('--dry-run');
  let existing = null;
  let lookupWarning = '';
  try {
    existing = await lookupReel({ tag, requestId, videoUrl: reelUrl });
  } catch (e) {
    if (live) throw e;
    lookupWarning = String(e?.message || e);
  }
  if (existing && (existing.ig_media_id || existing.ig_published_at)) {
    console.log(JSON.stringify({ mode: 'reel', skipped: true, reason: 'already_published', tag: existing.tag || tag, ig_media_id: existing.ig_media_id, ig_published_at: existing.ig_published_at }));
    return;
  }
  if (!process.argv.includes('--allow-extra-reel')) {
    try {
      const todayStats = await callAturBridge({ op: 'ig_published_today' });
      const reelsToday = Number(todayStats?.reels_published_today || 0);
      const reelLimit = Number(todayStats?.reel_limit || 1);
      if (reelsToday >= reelLimit) {
        console.log(JSON.stringify({ mode: 'reel', skipped: true, reason: 'daily_reel_limit_reached', reels_published_today: reelsToday, reel_limit: reelLimit, tag: existing?.tag || tag }));
        return;
      }
    } catch { /* ignore if bridge unavailable in dry-run */ }
  }
  let resolvedCover = {};
  if (existing) {
    resolvedCover = await resolveReelCover(existing, { live });
    cover = resolvedCover.coverUrl;
  } else if (live) {
    throw new Error('Reel is not saved in Supabase; cannot use or generate its cover');
  }
  const savedTag = String(existing?.tag || tag || '');

  const result = await publishReelVideo({ videoUrl: reelUrl, caption, coverUrl: cover }, live ? {} : { live: false });
  if (result.ok && !result.dryRun && result.ig_media_id && useDirect && savedTag) {
    await supa(`reels?tag=eq.${encodeURIComponent(savedTag)}`, {
      method: 'PATCH',
      headers: { prefer: 'return=representation' },
      body: JSON.stringify({ ig_media_id: result.ig_media_id, ig_published_at: result.ig_published_at }),
    });
  }
  console.log(JSON.stringify({ mode: 'reel', reel_url: reelUrl, tag: savedTag || null, request_id: requestId || null, cover_url: cover || null, ...(resolvedCover.wouldGenerate ? { cover_would_generate: true } : {}), ...(lookupWarning ? { cover_lookup_warning: lookupWarning } : {}), ...result }, null, 2));
  if (!result.ok || result.skipped) process.exit(1);
  if (isAutoPublishEnabled() && result.dryRun) process.exit(1);
}

async function main() {
  const reelUrlArg = process.argv.find((a) => a.startsWith('--reel-url='));
  if (reelUrlArg || String(process.env.IG_REEL_URL || '').trim()) {
    await publishReelFromDispatch();
    return;
  }
  const live = isAutoPublishEnabled();
  const useDirect = Boolean(SUPABASE_URL && SUPABASE_KEY);
  const bridgeAvailable = String(process.env.ATUR_BRIDGE_WORKER_SECRET || '').trim().length >= 16 || fs.existsSync('/home/box/.atur-bridge-worker.key');
  if (!useDirect && !bridgeAvailable) {
    console.log(JSON.stringify({ ok: true, live, dryRun: !live, note: 'Neither SUPABASE_SERVICE_ROLE_KEY nor ATUR_BRIDGE_WORKER_SECRET configured; nothing to publish.' }));
    return;
  }
  // One-time explicit post-id publish (today's portal backfill). Does not change the scheduled 24h ready query.
  if (POST_IDS.length) {
    const rows = [];
    const rejected = [];
    for (const id of POST_IDS) {
      if (String(id) === '7') { rejected.push({ id, reason: 'protected_promo' }); continue; }
      const got = await callAturBridge({ op: 'get_post', post_id: id });
      const post = got.post || got;
      if (!post || post.id == null) { rejected.push({ id, reason: 'not_found' }); continue; }
      if (post.status !== 'approved') { rejected.push({ id, reason: 'not_approved', status: post.status }); continue; }
      if (post.active === false) { rejected.push({ id, reason: 'inactive' }); continue; }
      if (post.story_kalavad !== true) { rejected.push({ id, reason: 'not_kalavad' }); continue; }
      if (post.ig_media_id || post.ig_published_at) { rejected.push({ id, reason: 'already_published', ig_media_id: post.ig_media_id || null }); continue; }
      rows.push(post);
    }
    const checked = await filterPublishedIncidents(rows, {
      callBridge: callAturBridge,
      direct: useDirect ? supa : null,
    });
    rows.splice(0, rows.length, ...checked.ready);
    for (const duplicate of checked.duplicates) rejected.push(duplicate);
    const batch = await publishBatch(rows, {
      maxPerRun: Math.max(rows.length, 1),
      onPublished: async ({ postId, ig_media_id, ig_published_at }) => {
        await callAturBridge({ op: 'mark_ig_published', post_id: postId, ig_media_id, ig_published_at });
      },
    });
    console.log(JSON.stringify({ mode: 'explicit_post_ids', requested: POST_IDS, rejected, ready_post_ids: rows.map((r) => r.id), ...batch }, null, 2));
    if (batch.failed > 0) process.exit(1);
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
  let duplicateIncidents = [];
  if (rows?.length) {
    const checked = await filterPublishedIncidents(rows, {
      callBridge: callAturBridge,
      direct: useDirect ? supa : null,
    });
    rows = checked.ready;
    duplicateIncidents = checked.duplicates;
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
  console.log(JSON.stringify({ duplicate_incidents: duplicateIncidents, source: useDirect ? 'supabase-direct' : 'atur-bridge', ready_post_ids: (rows || []).map((r) => r.id), ...batch }, null, 2));
  if (batch.failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});
