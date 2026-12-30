#!/usr/bin/env node
// GitHub Actions worker for Kalavad Admin manual Instagram uploads.
// Picks up confirmed rows in public.ig_publish_requests (created by signed-in editors/admins), publishes them with the
// existing GitHub secrets IG_USER_ID / IG_ACCESS_TOKEN through lib/ig-autopublish.mjs, and writes status back.
// Supabase access goes through the HMAC-signed atur-bridge worker ops (no service-role key, no GitHub token leaves GitHub).
// Also records a non-secret readiness signal (credentials present, enabled, read-only Meta account check, last Meta error).
// --readiness-only : record readiness + read-only Meta check, never claim or publish.
// --dry-run        : claim nothing, publish nothing; just report pending count + readiness.
// Never logs tokens.

import { isAutoPublishEnabled, publishCarouselPost, publishReelVideo } from '../lib/ig-autopublish.mjs';
import { callAturBridge } from './atur-bridge-client.mjs';
import { resolveReelCover } from './reel-cover-client.mjs';

const GRAPH = 'https://graph.facebook.com/v21.0';
const READINESS_ONLY = process.argv.includes('--readiness-only');
const DRY = process.argv.includes('--dry-run') || String(process.env.IG_REQUESTS_DRY_RUN || '') === 'true';
const MAX = Math.max(1, Math.min(10, Number(process.env.IG_REQUESTS_MAX || 5)));
const RUN = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${process.env.GITHUB_REPOSITORY || ''}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : null;

const igUser = String(process.env.IG_USER_ID || '').trim();
const igToken = String(process.env.IG_ACCESS_TOKEN || '').trim();
const creds = Boolean(igUser && igToken);
const enabled = String(process.env.IG_AUTOPUBLISH_ENABLED || '').toLowerCase() === 'true';

function scrub(msg) {
  let s = String(msg || '');
  if (igToken) s = s.split(igToken).join('[redacted]');
  return s.replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]').slice(0, 400);
}

/** Read-only Meta check: GET /{ig-user-id}?fields=id,username. Never publishes. */
async function metaCheck() {
  if (!creds) return { ok: false, error: 'IG_USER_ID or IG_ACCESS_TOKEN missing in GitHub secrets' };
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(igUser)}?fields=id,username`, {
      headers: { authorization: `Bearer ${igToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const code = data?.error?.code ?? res.status;
      return { ok: false, error: `Meta Graph API error (${code}): ${data?.error?.message || 'HTTP ' + res.status}` };
    }
    return { ok: true, username: data.username || null };
  } catch (e) {
    return { ok: false, error: scrub(e?.message || e) };
  }
}

async function recordReadiness(meta, supabaseAccess) {
  try {
    await callAturBridge({
      op: 'ig_record_readiness',
      connected: creds && enabled && supabaseAccess,
      credentials_present: creds,
      enabled,
      supabase_access: supabaseAccess,
      username: meta?.username || null,
      meta_ok: meta ? meta.ok : null,
      last_meta_error: meta && !meta.ok ? scrub(meta.error) : null,
      worker_run: RUN,
    });
    return true;
  } catch (e) {
    console.log(JSON.stringify({ readiness_write: 'failed', error: scrub(e?.message || e) }));
    return false;
  }
}

async function main() {
  let pending = null;
  let supabaseAccess = true;
  try {
    pending = await callAturBridge({ op: 'ig_pending_count' });
  } catch (e) {
    supabaseAccess = false;
    console.log(JSON.stringify({ supabase: 'unreachable', error: scrub(e?.message || e) }));
  }

  const meta = await metaCheck();
  if (supabaseAccess) await recordReadiness(meta, supabaseAccess);
  console.log(JSON.stringify({
    readiness: {
      credentials_present: creds,
      enabled,
      supabase_access: supabaseAccess,
      connected: creds && enabled && supabaseAccess,
      meta_ok: meta.ok,
      username: meta.username || null,
      meta_error: meta.ok ? null : scrub(meta.error),
    },
    pending,
  }));

  if (READINESS_ONLY || DRY || !supabaseAccess) return;
  if (!pending?.queued) { console.log('No queued Admin Instagram requests.'); return; }
  if (!creds || !enabled || !isAutoPublishEnabled()) {
    console.log('Instagram uploader is not enabled or credentials are missing; leaving requests queued.');
    return;
  }

  let done = 0;
  for (let i = 0; i < MAX; i++) {
    const c = await callAturBridge({ op: 'ig_claim_publish_request', worker_run: RUN });
    if (c.skipped) { console.log(JSON.stringify({ skipped: c.skipped })); continue; }
    const req = c.request;
    if (!req) break;

    let result;
    try {
      if (req.kind === 'post') {
        const post = { ...req.post, caption: req.caption };
        result = await publishCarouselPost(post, { live: true, gatePath: 'admin_upload' });
      } else {
        const cover = await resolveReelCover(req.reel, { live: true });
        result = await publishReelVideo({ videoUrl: req.reel?.url, caption: req.caption, coverUrl: cover.coverUrl }, { live: true });
      }
    } catch (e) {
      result = { ok: false, error: scrub(e?.message || e) };
    }

    if (result?.ok && !result.skipped && !result.dryRun && result.ig_media_id) {
      await callAturBridge({
        op: 'ig_finish_publish_request', id: req.id, status: 'published',
        ig_media_id: result.ig_media_id, ig_published_at: result.ig_published_at, permalink: result.permalink || null,
      });
      console.log(JSON.stringify({ request: req.id, kind: req.kind, status: 'published', ig_media_id: result.ig_media_id }));
      done++;
    } else if (result?.retry && String(result?.reason || '').startsWith('ai_check_')) {
      // AI check could not finish (or photo repair still failing): do not publish, put the request back so it is checked again later.
      await callAturBridge({ op: 'ig_finish_publish_request', id: req.id, status: 'queued' });
      console.log(JSON.stringify({ request: req.id, status: 'queued', reason: result.reason, message: scrub(result.error) }));
      break;
    } else if (result?.dryRun) {
      await callAturBridge({ op: 'ig_finish_publish_request', id: req.id, status: 'queued' });
      console.log(JSON.stringify({ request: req.id, status: 'queued', reason: 'dry_run' }));
      break;
    } else {
      const err = scrub(result?.error || result?.reason || 'publish failed');
      await callAturBridge({ op: 'ig_finish_publish_request', id: req.id, status: 'failed', error: err });
      console.log(JSON.stringify({ request: req.id, kind: req.kind, status: 'failed', error: err }));
      if (/API access blocked|OAuth|access token|Session/i.test(err)) {
        await recordReadiness({ ok: false, error: err }, true);
      }
    }
  }
  console.log(JSON.stringify({ processed_published: done }));
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: scrub(e?.message || e) }));
  process.exit(1);
});
