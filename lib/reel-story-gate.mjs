// Verification of stories before they are chosen for an automatic Kalavad reel.
import { matchKalavadTaluka } from './news-engine.mjs';
import { detectRoundup, evaluatePrePostGate, contentRevision } from './prepost-ai-gate.mjs';
import { otherTalukaForEvent } from './other-taluka.mjs';

export function reelPostForCheck(row = {}) {
  let mo = row.media_override || null;
  if (typeof mo === 'string') { try { mo = JSON.parse(mo); } catch { mo = null; } }
  let slides = row.slides || [];
  if (typeof slides === 'string') { try { slides = JSON.parse(slides); } catch { slides = []; } }
  return {
    ...row,
    id: row.post_id ?? row.id,
    media_override: mo,
    slides,
    headline: row.headline || row.title || row.story_title || '',
    summary: row.summary || row.excerpt || row.story_excerpt || '',
    story_title: row.story_title || row.title || '',
    story_body: row.story_body || row.body || '',
    story_link: row.story_link || row.link || '',
    story_publisher: row.story_publisher || row.publisher || '',
    story_image_url: row.story_image_url || row.image_url || '',
    story_place: row.story_place || row.place || '',
  };
}

export function storedReelVerdict(row = {}) {
  let v = row.validation;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return { present: true, value: null }; }
  }
  if (v && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, 'ai_prepost') && v.ai_prepost != null) {
    return { present: true, value: v.ai_prepost };
  }
  if (row.ai_prepost != null) return { present: true, value: row.ai_prepost };
  return { present: false, value: null };
}

export function reelVerdictPasses(v) {
  return !!v && typeof v === 'object' && v.verdict === 'pass' && v.allow !== false;
}

/** Deterministic text checks. Returns '' when the story may proceed to its AI verdict. */
export function reelStoryTextProblem(row = {}) {
  const p = reelPostForCheck(row);
  const text = [p.summary, p.story_body, row.excerpt || ''].filter(Boolean).join('\n');
  const roundup = detectRoundup({ title: p.story_title, headline: p.headline, link: p.story_link });
  if (roundup.roundup) return 'roundup';
  const taluka = matchKalavadTaluka(p.headline, text);
  if (!taluka.ok) return 'taluka:' + (taluka.why || 'no_kalavad_match');
  const other = otherTalukaForEvent(p.headline, text, p.story_link);
  if (other) return 'other_taluka:' + other;
  return '';
}

/** A stored pass from before the stock-photo rule, or for an older edit, must be checked again. */
export function reelVerdictStale(row = {}) {
  const { present, value } = storedReelVerdict(row);
  if (!present || !reelVerdictPasses(value)) return false;
  if (value.gate_version != null && Number(value.gate_version) < 2) return true;
  if (row.rev != null && value.post_rev != null && Number(row.rev) !== Number(value.post_rev)) return true;
  if (row.full_gate_post && value.content_rev) {
    if (contentRevision(reelPostForCheck(row)) !== value.content_rev) return true;
  }
  return false;
}

/** Run the existing pre-post check only when needed. Read-only: never renders, repairs or publishes. */
export async function verifyReelRow(row, opts = {}) {
  const problem = reelStoryTextProblem(row);
  if (problem) return { allow: false, reason: problem };
  if (String(row.status || '') === 'rejected' || row.active === false) return { allow: false, reason: 'inactive_or_rejected' };
  const { present, value } = storedReelVerdict(row);
  const stale = reelVerdictStale(row);
  if (present && !stale) {
    return reelVerdictPasses(value) ? { allow: true, reason: 'stored_pass', verdict: value } : { allow: false, reason: 'ai_verdict:' + (value?.verdict || 'invalid'), verdict: value };
  }
  try {
    const check = opts.check || ((p) => evaluatePrePostGate(p, { fetchFn: opts.fetchFn, apiKey: opts.apiKey, timeoutMs: opts.timeoutMs }));
    const v = await check(reelPostForCheck(row));
    if (reelVerdictPasses(v)) return { allow: true, reason: 'ai_pass', verdict: v, fresh: true };
    return { allow: false, reason: 'ai_verdict:' + (v?.verdict || 'invalid'), verdict: v, fresh: true };
  } catch (e) {
    return { allow: false, reason: 'ai_check_error' };
  }
}

export async function prepareVerifiedReelRows(rows = [], opts = {}) {
  const out = new Array((rows || []).length).fill(null);
  let next = 0;
  const workers = Array.from({ length: Math.min(opts.concurrency || 3, (rows || []).length) }, async () => {
    while (next < rows.length) {
      const i = next++;
      const row = rows[i];
      const result = await verifyReelRow(row, opts);
      if (result.allow) {
        let validation = row.validation;
        if (typeof validation === 'string') { try { validation = JSON.parse(validation); } catch { validation = {}; } }
        out[i] = { ...row, validation: { ...(validation || {}), ai_prepost: result.verdict } };
      }
      if (opts.onResult) opts.onResult(row, result);
    }
  });
  await Promise.all(workers);
  return out.filter(Boolean);
}
