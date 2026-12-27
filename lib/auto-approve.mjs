// Auto-approve gate for verified Kalavad pipeline stories (AT THIS TIME Kalavad).
// A newly created pipeline post is saved as 'approved' (so the Instagram publisher picks it up) ONLY when
// AUTO_APPROVE_VERIFIED_NEWS=true, or IG_AUTOPUBLISH_ENABLED=true and AUTO_APPROVE_VERIFIED_NEWS is not explicitly disabled,
// AND the story passes every verification gate below. Everything else stays 'draft' for manual Admin review.
// Existing drafts are never touched by this module.

import { evaluateNewsCandidate } from './news-engine.mjs';
import { isFreshNews } from './news-age.mjs';
import { resolveSlide2, slide2ContentCheck } from './slide2.mjs';

const FALSE_VALUES = new Set(['false', '0', 'off', 'no', 'disabled']);
const TRUE_VALUES = new Set(['true', '1', 'on', 'yes', 'enabled']);

export function isAutoApproveEnabled(env = process.env) {
  const explicit = String(env.AUTO_APPROVE_VERIFIED_NEWS ?? '').trim().toLowerCase();
  if (FALSE_VALUES.has(explicit)) return false;
  if (TRUE_VALUES.has(explicit)) return true;
  return String(env.IG_AUTOPUBLISH_ENABLED ?? '').trim().toLowerCase() === 'true';
}

// Scraped AI disclaimers, site chrome / nav text, and structured-data leaks that must never reach a post.
const BOILERPLATE_PATTERNS = [
  /summarized by ai/i,
  /it may make mistakes/i,
  /(?:generated|written) by ai/i,
  /ai[- ]generated summary/i,
  /check important info/i,
  /download (?:our |the )?mobile app/i,
  /add as (?:a )?(?:preferred |google )?source/i,
  /\be-?paper\b/i,
  /web stories/i,
  /live tv/i,
  /search for news, topics/i,
  /schema\.org/i,
  /"@context"/i,
  /"@type"/i,
  /breadcrumb/i,
  /change font size/i,
  /mins? read\b/i,
  /\bread more\b/i,
  /આ પણ વાંચો/,
  /વધુ વાંચો/,
];

export function findBoilerplate(text) {
  const s = String(text || '');
  return BOILERPLATE_PATTERNS.filter((re) => re.test(s)).map((re) => re.source);
}

function isPublicHttpsImage(url) {
  const u = String(url || '').trim();
  if (!/^https:\/\//i.test(u)) return false;
  if (/dry-run/i.test(u)) return false;
  return /\.(?:jpe?g|png)(?:\?.*)?$/i.test(u) || /\/storage\/v1\/object\/public\//i.test(u);
}

/**
 * Decide the status for a NEW pipeline-created post.
 * input: {
 *   decision,            // result of evaluateNewsCandidate
 *   title, summary, body, caption, publisher, link, publishedAt,
 *   photoMode,           // 'real' | 'ai-fallback' | 'branded-frame' | 'skipped'
 *   frameUrl, slide2Url, // uploaded Slide 1 / Slide 2 URLs
 *   slide1Bytes, slide2Bytes,
 *   renderFailed,        // true if rendering/upload threw or was incomplete
 *   status,              // any pre-assigned status (e.g. 'rejected')
 *   queue, flags,        // no-content queue markers
 *   dryRun,
 * }
 * Returns { status: 'approved'|'draft', approved: boolean, reasons: string[] }
 */
export function decideAutoApproveStatus(input = {}, env = process.env, now = Date.now()) {
  const reasons = [];
  if (!isAutoApproveEnabled(env)) {
    return { status: 'draft', approved: false, reasons: ['auto_approve_disabled'] };
  }
  if (input.dryRun) reasons.push('dry_run');

  const status = String(input.status || '').toLowerCase();
  if (status === 'rejected') reasons.push('rejected');
  const queue = String(input.queue || input.flags?.queue || '').toLowerCase();
  if (/no[_ -]?content/.test(queue) || input.noContent === true || input.flags?.validation?.ok === false) {
    reasons.push('no_content_queue');
  }

  // Re-run the deterministic engine on the story itself (classifier + verified source + 24h + Kalavad taluka + real body).
  const decision = input.decision || {};
  if (decision.isNews !== true) reasons.push('classifier_not_news:' + (decision.hardFailReason || 'below_score'));
  const recheck = evaluateNewsCandidate({
    title: input.title,
    summary: input.summary,
    body: input.body,
    publisher: input.publisher,
    link: input.link,
    publishedAt: input.publishedAt,
  }, { now });
  if (recheck.isNews !== true) reasons.push('recheck_failed:' + (recheck.hardFailReason || 'below_score'));

  if (input.publishedAt == null || !isFreshNews(input.publishedAt, now)) reasons.push('outside_24h_window');
  if (!String(decision.sourceName || recheck.sourceName || '').trim()) reasons.push('missing_verified_source');

  const boiler = [
    ...findBoilerplate(input.title),
    ...findBoilerplate(input.summary),
    ...findBoilerplate(input.body),
    ...findBoilerplate(input.caption),
  ];
  if (boiler.length) reasons.push('boilerplate:' + [...new Set(boiler)].slice(0, 3).join('|'));

  // Slide rendering + upload must have succeeded cleanly with a real or reference-grounded photo (never the branded placeholder).
  if (input.renderFailed) reasons.push('slide_render_failed');
  if (!isPublicHttpsImage(input.frameUrl)) reasons.push('slide1_not_uploaded');
  if (!isPublicHttpsImage(input.slide2Url)) reasons.push('slide2_not_uploaded');
  if (input.frameUrl && input.slide2Url && String(input.frameUrl) === String(input.slide2Url)) reasons.push('slides_identical');
  if (input.slide1Bytes != null && Number(input.slide1Bytes) < 20000) reasons.push('slide1_too_small');
  if (input.slide2Bytes != null && Number(input.slide2Bytes) < 20000) reasons.push('slide2_too_small');
  // Slide 2 (back side) must carry the full news content: several complete Gujarati bullets, enough text, never a stub.
  const slide2Points = Array.isArray(input.slide2Points) ? input.slide2Points : resolveSlide2({
    headline: input.title, summary: input.summary, body: input.body, slide2: input.slide2, points: input.points, source: input.publisher,
  }).points;
  const s2 = slide2ContentCheck(slide2Points);
  if (!s2.ok) reasons.push(...s2.reasons);

  const mode = String(input.photoMode || '');
  if (mode !== 'real' && mode !== 'ai-fallback') reasons.push('photo_not_clean:' + (mode || 'none'));

  const approved = reasons.length === 0;
  return { status: approved ? 'approved' : 'draft', approved, reasons };
}
