/** Static (GitHub Pages) vs server mode helpers. Safe for client + server components. */
export const STATIC = process.env.NEXT_PUBLIC_STATIC === '1';
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || '';

/** Image URL for <img>: local media is served from /api/media on the server and /media on the static site. */
export const imgSrc = (u?: string | null) => (!u ? u : u.startsWith('/api/media/') ? (STATIC ? `${BASE}/media/${u.slice('/api/media/'.length)}` : u) : u);
export const epaperUrl = () => (STATIC ? `${BASE}/epaper.jpg` : '/api/epaper');
/** Frame design version: bumps file names so Pages/CDN caches never serve an older template. */
export const DESIGN_V = process.env.NEXT_PUBLIC_FRAME_DESIGN === 'v2' ? 'v2' : 'v3'; // design v3 is the default; v2 stays selectable (lib/design.ts)
export type FrameBrand = 'kalavad' | 'jasdan';
/** Frame folders: /frames/kalavad/ = Kalavad portal + admin (KALAVAD badge); /frames/jasdan/ = main portal (original Jasdan badge). */
export const frameUrl = (id: number, rev: number | null | undefined, kind: 'post' | 'reel' | 'download' | 's1' | 's2' | 's3' | 's4' = 'post', ts?: number | null, brand: FrameBrand = 'kalavad') =>
  STATIC ? `${BASE}/frames/${brand}/${id}-${rev || 1}-${Number(ts || 0).toString(36)}-${DESIGN_V}${kind === 'reel' ? '-reel' : /^s\d$/.test(kind) ? `-${kind}` : ''}.jpg`
    : kind === 'reel' ? `/api/frame/${id}?format=reel${brand === 'jasdan' ? '&brand=jasdan' : ''}` : /^s\d$/.test(kind) ? `/api/frame/${id}?slide=${kind[1]}${brand === 'jasdan' ? '&brand=jasdan' : ''}&v=${rev || 1}-${DESIGN_V}` : `/api/frame/${id}?v=${rev || 1}-${DESIGN_V}${brand === 'jasdan' ? '&brand=jasdan' : ''}${kind === 'download' ? '&download=1' : ''}`;
/** Keyword (village) page link. */
export const tagHref = (key: string) => (key === 'kalavad' ? '/kalavad/' : `/tag/${encodeURIComponent(key)}/`);
/** Feed filter link (for next/link, which adds the basePath). Static site has one page per section / city. */
export const feedHref = (focus?: string, city?: string) => {
  if (STATIC) return `${city ? `/city/${city}/` : focus && focus !== 'all' ? `/section/${focus}/` : '/'}#feed`;
  const p = new URLSearchParams(); if (focus && focus !== 'all') p.set('focus', focus); if (city) p.set('city', city);
  const s = p.toString(); return `/${s ? `?${s}` : ''}#feed`;
};
