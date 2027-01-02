// Allowlist of named local news pages on Facebook / Instagram (see config/kalavad-social-news-pages.json).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.resolve(__dirname, '../config/kalavad-social-news-pages.json');

let _pages = null;
export function loadSocialNewsPages() {
  if (!_pages) {
    try { _pages = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')).pages || []; } catch { _pages = []; }
  }
  return _pages;
}

const SOCIAL_HOSTS = {
  'instagram.com': 'instagram', 'm.instagram.com': 'instagram',
  'facebook.com': 'facebook', 'm.facebook.com': 'facebook', 'web.facebook.com': 'facebook', 'mbasic.facebook.com': 'facebook', 'fb.com': 'facebook',
};
const IG_RESERVED = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'share', 'direct']);
const FB_RESERVED = new Set(['groups', 'events', 'watch', 'share', 'sharer', 'permalink.php', 'story.php', 'photo.php', 'photo', 'profile.php', 'people', 'pages', 'reel', 'marketplace', 'hashtag', 'login', 'plugins']);

export function socialPlatformOf(url) {
  try {
    const host = new URL(String(url || '').trim()).hostname.replace(/^www\./i, '').toLowerCase();
    return SOCIAL_HOSTS[host] || '';
  } catch { return ''; }
}

export function isFacebookGroupUrl(url) {
  try { return /^\/groups(\/|$)/i.test(new URL(String(url || '')).pathname); } catch { return false; }
}

/** Page handle visible in the URL itself, or '' when the URL hides it (/p/<code>, /reel/<code>, groups). */
export function socialHandleFromUrl(url) {
  const platform = socialPlatformOf(url);
  if (!platform) return '';
  let u;
  try { u = new URL(String(url).trim()); } catch { return ''; }
  const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase());
  if (!parts.length) return '';
  const first = parts[0];
  if (platform === 'instagram') {
    if (IG_RESERVED.has(first)) return '';
    return /^[a-z0-9._]+$/.test(first) ? first : '';
  }
  if (FB_RESERVED.has(first)) return '';
  return /^[a-z0-9.\-]+$/.test(first) ? first : '';
}

export function findAllowlistedPage(platform, handle) {
  const h = String(handle || '').trim().toLowerCase().replace(/^@/, '');
  if (!platform || !h) return null;
  return loadSocialNewsPages().find((p) => p.platform === platform && (p.handles || []).map((x) => String(x).toLowerCase()).includes(h)) || null;
}

/**
 * Decide whether a social URL belongs to an allowlisted news page.
 * opts.handle: page handle resolved earlier (stored in the publisher field), used when the URL hides the handle.
 * opts.publisher: stored publisher; accepted as the resolved page only when it equals an allowlisted page name.
 */
export function allowlistedSocialSource(url, opts = {}) {
  const platform = socialPlatformOf(url);
  if (!platform) return { social: false, ok: false };
  if (isFacebookGroupUrl(url)) return { social: true, ok: false, reason: 'facebook_group_not_news_page' };
  const urlHandle = socialHandleFromUrl(url);
  if (urlHandle) {
    const page = findAllowlistedPage(platform, urlHandle);
    return page ? { social: true, ok: true, page, handle: urlHandle } : { social: true, ok: false, reason: 'social_media_not_verified_news_source', handle: urlHandle };
  }
  // URL hides the owner: trust only a handle that was resolved from the post itself.
  const resolved = String(opts.handle || '').trim().toLowerCase();
  if (resolved) {
    const page = findAllowlistedPage(platform, resolved);
    if (page) return { social: true, ok: true, page, handle: resolved };
  }
  const pub = String(opts.publisher || '').trim().toLowerCase();
  if (pub) {
    const page = loadSocialNewsPages().find((p) => p.platform === platform && String(p.name).toLowerCase() === pub);
    if (page) return { social: true, ok: true, page, handle: page.handles[0] };
  }
  return { social: true, ok: false, reason: 'social_media_not_verified_news_source' };
}

const cache = new Map();

/** Fetch the public post page and read the owner handle from og:url / twitter:title. Returns '' on failure. */
export async function resolveSocialHandle(url, fetchFn = fetch) {
  const platform = socialPlatformOf(url);
  if (!platform) return '';
  const direct = socialHandleFromUrl(url);
  if (direct) return direct;
  if (isFacebookGroupUrl(url)) return '';
  const key = String(url).split('?')[0];
  if (cache.has(key)) return cache.get(key);
  let handle = '';
  try {
    const res = await fetchFn(key, { headers: { 'user-agent': 'facebookexternalhit/1.1' }, signal: AbortSignal.timeout(12000), redirect: 'follow' });
    if (res.ok) {
      const html = (await res.text()).slice(0, 1500000);
      const og = html.match(/property=["']og:url["']\s+content=["']([^"']+)["']/i) || html.match(/content=["']([^"']+)["']\s+property=["']og:url["']/i);
      if (og) handle = socialHandleFromUrl(og[1].replace(/&amp;/g, '&'));
      if (!handle) {
        const tw = html.match(/name=["']twitter:title["']\s+content=["'][^"']*\(@([A-Za-z0-9._]+)\)/i);
        if (tw) handle = tw[1].toLowerCase();
      }
      if (!handle && platform === 'instagram') {
        const un = html.match(/class="UsernameText">([^<]+)</);
        if (un) handle = un[1].trim().toLowerCase();
      }
    }
  } catch { handle = ''; }
  if (handle) cache.set(key, handle);
  return handle;
}

/**
 * For a social item, resolve the posting page. When it is allowlisted, returns the page (its name becomes the publisher).
 * Non-social links return null.
 */
export async function resolveAllowlistedSocialPage(url, fetchFn = fetch) {
  const platform = socialPlatformOf(url);
  if (!platform || isFacebookGroupUrl(url)) return null;
  const handle = await resolveSocialHandle(url, fetchFn);
  const page = findAllowlistedPage(platform, handle);
  return page ? { ...page, handle } : null;
}
