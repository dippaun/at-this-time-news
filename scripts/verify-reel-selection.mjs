// CLI for the automatic bulletin renderer. Reads local candidates + Supabase rows on stdin.
// Read-only: never renders, repairs, saves or publishes.
import fs from 'fs';
import { verifyReelRow, reelPostForCheck, reelStoryTextProblem } from '../lib/reel-story-gate.mjs';
import { evaluatePrePostGate } from '../lib/prepost-ai-gate.mjs';

const norm = (s) => String(s || '').normalize('NFC').replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();

function chooseRemote(local, remote) {
  const link = String(local.link || '');
  let matches = (remote || []).filter((r) => {
    const sameId = String(r.story_id) === String(local.id);
    const sameLink = !!link && link === String(r.story_link || '');
    if (sameId && (!link || !r.story_link || sameLink)) return true;
    return sameLink;
  });
  if (!matches.length) return null;
  const h = norm(local.headline || local.title);
  matches = [...matches].sort((a, b) => {
    const am = norm(a.headline) === h ? 0 : 1;
    const bm = norm(b.headline) === h ? 0 : 1;
    return am - bm;
  });
  const preferred = matches.filter((r) => norm(r.headline) === h);
  // Prefer an active, non-rejected post among posts with the same headline.
  const pool = preferred.length ? preferred : matches;
  return pool.find((r) => r.active !== false && r.status !== 'rejected') || pool[0];
}

export async function verifyBulletinSelection(input, opts = {}) {
  const localRows = Array.isArray(input?.local) ? input.local : [];
  const remote = Array.isArray(input?.remote) ? input.remote : [];
  const results = new Array(localRows.length);
  const cache = new Map();
  let next = 0;
  const checker = opts.check || ((p) => evaluatePrePostGate(p, { timeoutMs: 30000 }));
  async function one(i) {
    const local = localRows[i];
    try {
      const remoteRow = chooseRemote(local, remote);
      if (!remoteRow) return { index: i, allow: false, reason: 'not_in_supabase' };
      let val = remoteRow.validation;
      if (typeof val === 'string') { try { val = JSON.parse(val); } catch { val = null; } }
      if (val?.duplicate_of || val?.duplicate_reason) return { index: i, allow: false, reason: 'duplicate' };
      const localPost = { ...remoteRow, headline: local.headline || local.title || remoteRow.headline };
      const localProblem = reelStoryTextProblem(localPost);
      if (localProblem) return { index: i, allow: false, reason: localProblem };
      const sameHeadline = norm(localPost.headline) === norm(remoteRow.headline || remoteRow.story_title);
      const key = String(remoteRow.post_id ?? remoteRow.id) + '|' + (sameHeadline ? '' : norm(localPost.headline));
      if (!cache.has(key)) {
        let row = remoteRow;
        if (!sameHeadline) {
          // The renderer would show a different headline: check that headline too.
          row = { ...localPost };
        }
        cache.set(key, (async () => {
          const v = await verifyReelRow(remoteRow, { ...opts, check: checker });
          if (!v.allow || sameHeadline) return v;
          // Original rejected headline/title links are preserved; only the displayed headline differs.
          try {
            const extra = await checker(reelPostForCheck(row));
            return extra && extra.verdict === 'pass' && extra.allow !== false
              ? { allow: true, reason: 'ai_pass_local_headline' }
              : { allow: false, reason: 'local_headline:' + (extra?.verdict || 'invalid') };
          } catch { return { allow: false, reason: 'ai_check_error' }; }
        })());
      }
      const v = await cache.get(key);
      return { index: i, allow: v.allow === true, reason: v.reason, post_id: remoteRow.post_id ?? remoteRow.id };
    } catch {
      return { index: i, allow: false, reason: 'ai_check_error' };
    }
  }
  const workers = Array.from({ length: Math.min(3, localRows.length) }, async () => {
    while (next < localRows.length) { const i = next++; results[i] = await one(i); }
  });
  await Promise.all(workers);
  return results;
}

if (process.argv[1] && import.meta.url === new URL('file://' + fs.realpathSync(process.argv[1])).href) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify({ results: await verifyBulletinSelection(input) }));
  } catch {
    process.stderr.write('reel selection verification failed\n');
    process.exitCode = 1;
  }
}
