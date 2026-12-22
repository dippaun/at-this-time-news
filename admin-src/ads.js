// Ads (જાહેરાત) — advertiser campaigns shown as a footer band on posts (1080x1350) and reels (1080x1920).
// The footer bands are painted HERE (canvas) and uploaded to the public 'ads' bucket; the pipeline pastes exactly these PNGs,
// so the preview is pixel-identical to what goes out. Counting is done only by the pipeline (ads-sync, idempotent).
// Keep AD_BAND in sync with lib/ads.ts, lib/render-v3.tsx (AD_POST) and scripts/ad-reel.mjs (BAND_Y).
// Dec 2026 (AT THIS TIME MEDIA templates): the promotion band is the promotion IMAGE itself, full width, like the built-in Atur band.
import { AD_CROP, openBannerCropper } from './ad-crop.js';
export const AD_BAND = { post: { w: 1080, h: 270, y: 1080 }, reel: { w: 1080, h: 270, y: 1600 } };
const RED = '#E31E24', DEEP = '#B8111A';
const PF_URL = new URL('poster-frame.js?v=pf7', import.meta.url).href;

const TX = {
  gu: { ads: 'જાહેરાત', newAd: 'નવી જાહેરાત', editAd: 'જાહેરાત એડિટ', advertiser: 'કંપની / જાહેરાતદાર', line: 'લાઇન (ફોન / ઓફર) — વૈકલ્પિક', poster: 'બેનર છબી · 1080×270 (4:1)', changeImg: 'છબી બદલો',
    nPosts: 'કેટલી પોસ્ટ પર', nReels: 'કેટલી રીલ પર', start: 'શરૂઆત (વૈકલ્પિક)', end: 'અંત (વૈકલ્પિક)', active: 'ચાલુ', paused: 'થોભાવેલ', demo: 'ડેમો જાહેરાત', save: 'સેવ', cancel: 'રદ',
    posts: 'પોસ્ટ', reels: 'રીલ્સ', done: 'થયું', target: 'લક્ષ્ય', remaining: 'બાકી', pending: 'બની રહી છે', released: 'પાછી આપેલ', placed: 'મૂકાઈ', records: 'રેકોર્ડ', pause: 'થોભાવો', resume: 'ફરી ચાલુ', del: 'કાઢી નાખો',
    complete: 'પૂર્ણ', campaigns: 'ચાલુ જાહેરાતો', slotsLeft: 'બાકી સ્લોટ', postsDone: 'પોસ્ટ પર મૂકાઈ', reelsDone: 'રીલ પર મૂકાઈ', none: 'હજુ કોઈ જાહેરાત નથી', noneSub: 'પહેલી જાહેરાત બનાવો — 1080×270 બેનર ક્રોપ કરો અને કેટલી પોસ્ટ/રીલ પર બતાવવી તે નક્કી કરો.',
    pvPost: 'સ્લાઇડ 1 · ફોટો પોસ્ટર · 1080×1350', pvReel: 'સ્લાઇડ 2 · વિગતવાર · 1080×1350', pvReelBand: 'રીલ પ્રીવ્યૂ · 1080×1920', exact: 'બેનર પૂરી પહોળાઈમાં, Atur જેવી જ રીતે મૂકાશે', placements: 'પ્લેસમેન્ટ', when: 'ક્યારે', item: 'પોસ્ટ / રીલ', status: 'સ્થિતિ', creative: 'છબી',
    futureOnly: 'નવી છબી ફક્ત હવે પછીની પોસ્ટ/રીલ પર લાગશે; જૂની પોસ્ટ જેમ છે તેમ રહેશે.', painting: 'ફૂટર બની રહ્યું છે…', uploading: 'અપલોડ…', saving: 'સેવ…', saved: 'જાહેરાત સેવ થઈ — આગામી સાયકલમાં (≤ 10 મિનિટ) પોસ્ટ પર દેખાશે',
    needImg: 'બેનર પસંદ કરી 1080×270 ફ્રેમમાં ક્રોપ કરો', needTarget: 'ઓછામાં ઓછી 1 પોસ્ટ કે રીલ', badDates: 'અંત તારીખ શરૂઆત પછી હોવી જોઈએ', confirmDel: 'આ જાહેરાત અને તેના રેકોર્ડ કાઢી નાખવા છે?', viewOnly: 'ફક્ત જોવાની પરવાનગી',
    spec: 'બેનર માપ', specTxt: 'Atur જીરુ જેવું જ પૂરું બેનર: 1080 × 270 px, ગુણોત્તર 4:1. છબી પસંદ કરો, પછી ફ્રેમમાં ખેંચી/ઝૂમ કરીને સેવ કરો.', cropNeed: 'પહેલા બેનરને 1080×270 ફ્રેમમાં ક્રોપ કરો', builtinLock: 'બિલ્ટ-ઇન Atur બેનર બદલી શકાતું નથી',
    how: 'કેવી રીતે ગણાય છે', howTxt: 'દરેક કાલાવડ પોસ્ટ અને રીલ પર ડિફોલ્ટ પ્રમોશન (બિલ્ટ-ઇન: Atur) આવે છે. કોઈ પોસ્ટ પર બીજું પ્રમોશન બતાવવા પોસ્ટ ખોલી પ્રમોશનમાં પસંદ કરો (અથવા પ્રમોશન નહીં); બધી પોસ્ટ માટે બદલવા ડિફોલ્ટ બનાવો દબાવો. રીલ પ્રકાશિત થાય ત્યારે જ ગણાય છે.',
    dates: 'સમય', always: 'હંમેશાં', back: 'બધી જાહેરાતો', ofTarget: 'માંથી', noPlacements: 'હજુ કોઈ પોસ્ટ/રીલ પર મૂકાઈ નથી — આગામી સાયકલની રાહ.', tooBig: 'ફાઇલ બહુ મોટી છે (મહત્તમ 15 MB)', sample: 'નમૂનો', isDefault: 'ડિફોલ્ટ', builtin: 'બિલ્ટ-ઇન', makeDefault: 'ડિફોલ્ટ બનાવો', defaultSet: 'ડિફોલ્ટ પ્રમોશન બદલાયું — બધા કાલાવડ પોસ્ટર આગામી સાયકલમાં ફરી બનશે' },
  en: { ads: 'Ads', newAd: 'New ad', editAd: 'Edit ad', advertiser: 'Company / advertiser', line: 'Line (phone / offer) — optional', poster: 'Banner image · 1080×270 (4:1)', changeImg: 'Change image',
    nPosts: 'Show on posts', nReels: 'Show on reels', start: 'Start (optional)', end: 'End (optional)', active: 'Active', paused: 'Paused', demo: 'Demo ad', save: 'Save', cancel: 'Cancel',
    posts: 'Posts', reels: 'Reels', done: 'done', target: 'target', remaining: 'remaining', pending: 'rendering', released: 'released', placed: 'placed', records: 'Records', pause: 'Pause', resume: 'Resume', del: 'Delete',
    complete: 'Complete', campaigns: 'Active ads', slotsLeft: 'Slots left', postsDone: 'Placed on posts', reelsDone: 'Placed on reels', none: 'No ads yet', noneSub: 'Create the first ad — crop a 1080×270 banner and choose how many posts and reels it runs on.',
    pvPost: 'Slide 1 · photo poster · 1080×1350', pvReel: 'Slide 2 · detail card · 1080×1350', pvReelBand: 'Reel preview · 1080×1920', exact: 'The banner is placed full-width, the same way as Atur', placements: 'Placements', when: 'When', item: 'Post / reel', status: 'Status', creative: 'Image',
    futureOnly: 'A new image applies to future posts/reels only; posts already made keep theirs.', painting: 'Painting footer…', uploading: 'Uploading…', saving: 'Saving…', saved: 'Ad saved — appears on posts in the next cycle (≤ 10 min)',
    needImg: 'Choose a banner and crop it to the 1080×270 frame', needTarget: 'At least 1 post or reel', badDates: 'End date must be after the start', confirmDel: 'Delete this ad and its records?', viewOnly: 'View-only access',
    spec: 'Banner size', specTxt: 'Same full banner as Atur જીરુ: 1080 × 270 px, aspect ratio 4:1. Choose an image, then drag and zoom inside the frame before saving.', cropNeed: 'Crop the banner to the 1080×270 frame first', builtinLock: 'The built-in Atur banner cannot be changed',
    how: 'How counting works', howTxt: 'Every Kalavad post and reel carries the DEFAULT promotion (built-in: Atur). To show another promotion on a post, open the post and pick it under Promotion (or pick No promotion); use Make default to change it for all posts. A reel counts only once it is published.',
    dates: 'Runs', always: 'Always', back: 'All ads', ofTarget: 'of', noPlacements: 'Not placed yet — waiting for the next cycle.', tooBig: 'File too large (max 15 MB)', sample: 'Sample', isDefault: 'Default', builtin: 'Built-in', makeDefault: 'Make default', defaultSet: 'Default promotion changed — all Kalavad posters re-render on the next cycle' },
};

export function adsModule(ctx) {
  const { sb, $, $$, esc, toast, ic, can, L, fmt, ago, renderView } = ctx;
  const t = (k) => TX[L()]?.[k] ?? TX.en[k] ?? k;
  const sample = { post: null, reel: null };

  // ---------------------------------------------------------------- band painter (canvas)
  let fontsReady = null;
  const ensureFonts = () => (fontsReady ||= Promise.all([
    document.fonts.load('800 50px "Baloo Bhai 2"', 'કાલાવડ Kalavad 0123'), document.fonts.load('700 30px "Hind Vadodara"', 'જાહેરાત 98250'), document.fonts.load('600 30px "Hind Vadodara"', 'કાલાવડ 0'),
  ]).catch(() => null));
  const rr = (x, X, Y, W, H, R) => { x.beginPath(); x.roundRect(X, Y, W, H, R); };
  function fit(x, text, weight, family, max, min, width) {
    for (let s = max; s >= min; s -= 2) { x.font = weight + ' ' + s + 'px "' + family + '"'; if (x.measureText(text).width <= width) return { s, text }; }
    x.font = weight + ' ' + min + 'px "' + family + '"'; let s2 = text; while (s2.length > 1 && x.measureText(s2 + '…').width > width) s2 = s2.slice(0, -1); return { s: min, text: s2 + '…' };
  }
  /** Paint the promotion band (post / reel: 1080x270). An uploaded banner is drawn full-bleed, edge to edge, like Atur જીરુ.
   *  No split card and no advertiser title/phone overlay. Text-only legacy ads (no image) still get a simple name + line fallback. */
  function paintBand(kind, img, o) {
    const G = AD_BAND[kind];
    const c = document.createElement('canvas'); c.width = G.w; c.height = G.h; const x = c.getContext('2d');
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    if (img) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const cover = Math.max(G.w / Math.max(1, iw), G.h / Math.max(1, ih));
      x.fillStyle = '#000'; x.fillRect(0, 0, G.w, G.h);
      x.drawImage(img, (G.w - iw * cover) / 2, (G.h - ih * cover) / 2, iw * cover, ih * cover);
    } else {
      x.fillStyle = '#14261B'; x.fillRect(0, 0, G.w, G.h);
      const name = String(o?.advertiser || '').trim() || (L() === 'gu' ? 'કંપનીનું નામ' : 'Company name'), line = String(o?.line || '').trim();
      const nm = fit(x, name, '800', 'Baloo Bhai 2', 66, 30, G.w - 80), ln = line ? fit(x, line, '700', 'Hind Vadodara', 42, 22, G.w - 80) : null;
      const blockH = nm.s * 1.1 + (ln ? 10 + ln.s * 1.25 : 0), top = (G.h - blockH) / 2;
      x.textBaseline = 'alphabetic'; x.textAlign = 'center';
      x.font = '800 ' + nm.s + 'px "Baloo Bhai 2"'; x.fillStyle = '#FFFFFF'; x.fillText(nm.text, G.w / 2, top + nm.s * 0.88);
      if (ln) { x.font = '700 ' + ln.s + 'px "Hind Vadodara"'; x.fillStyle = '#FFD60A'; x.fillText(ln.text, G.w / 2, top + nm.s * 1.1 + 10 + ln.s * 0.95); }
      x.textAlign = 'left';
    }
    return c;
  }
  const loadImg = (src, cors = true) => new Promise((res, rej) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('image failed to load')); i.src = src; });
  const toBlob = (c, type = 'image/png', q) => new Promise((res) => c.toBlob(res, type, q));

  // ---------------------------------------------------------------- preview (DOM, % geometry of the real 1080-wide frames)
  const pct = (n, of) => (n / of * 100).toFixed(4) + '%';
  function previewHtml(postBand, reelBand, slide1, slide2, reelSrc) {
    const P = AD_BAND.post, R = AD_BAND.reel, cut = P.y;   // AT THIS TIME MEDIA template: the band fills the bottom 270px
    const rs = reelSrc !== undefined ? reelSrc : sample.reel;
    const slide = (src, label) => '<figure><figcaption class="lbl">' + esc(label) + '</figcaption><div class="pv post">'
      + (src ? '<img class="pv-src full" src="' + esc(src) + '" alt="">'
        : '<div class="pv-top" style="height:' + pct(cut, 1350) + '"><div class="pv-ph"></div></div>'
          + '<img class="pv-band" src="' + esc(postBand) + '" alt="" style="top:' + pct(P.y, 1350) + ';height:' + pct(P.h, 1350) + '">')
      + '</div></figure>';
    const reelImg = rs ? '<img class="pv-src full" src="' + esc(rs) + '" alt="">' : '<div class="pv-ph"></div>';
    return '<div class="pvs">' + slide(slide1, t('pvPost')) + slide(slide2, t('pvReel')) + '</div>'
      + '<figure class="ad-reelpv"><figcaption class="lbl">' + esc(t('pvReelBand')) + '</figcaption><div class="pv reel">' + reelImg
      + '<img class="pv-band" src="' + esc(reelBand) + '" alt="" style="top:' + pct(R.y, 1920) + ';height:' + pct(R.h, 1920) + '"></div></figure>'
      + '<p class="muted small pv-note">' + ic('check') + ' ' + esc(t('exact')) + '</p>';
  }
  async function composeSlidePreviews(bandUrl, photoSrc) {
    try {
      const m = await import(/* @vite-ignore */ PF_URL);
      let photo = null;
      if (photoSrc) photo = await loadImg(photoSrc, false).catch(() => null);
      const when = Date.now();
      const [s1, s2] = await Promise.all([
        m.composeAtm({ photo, headline: L() === 'gu' ? 'કાલાવડ સમાચાર' : 'Kalavad news', location: 'કાલાવડ', publishedAt: when, bandUrl, handle: '@at_this_time_kalavad' }),
        m.composeAtmDetail({ headline: L() === 'gu' ? 'કાલાવડ સમાચાર' : 'Kalavad news', summary: L() === 'gu' ? 'વિગતવાર સમાચાર અહીં દેખાશે.' : 'The detail card shows here.', location: 'કાલાવડ', publishedAt: when, bandUrl, handle: '@at_this_time_kalavad' }),
      ]);
      return { s1: URL.createObjectURL(s1), s2: URL.createObjectURL(s2) };
    } catch { return null; }
  }
  async function loadSamples() {
    if (sample.post !== null && sample.reel !== null) return;
    const [{ data: p }, { data: r }] = await Promise.all([
      sb.from('posts').select('frame_url, story:stories!inner(kalavad, image_url)').eq('active', true).eq('story.kalavad', true).neq('status', 'rejected').not('frame_url', 'is', null).order('created_at', { ascending: false }).limit(14),
      sb.from('reels').select('poster').eq('hidden', false).not('poster', 'is', null).order('created_at', { ascending: false }).limit(3),
    ]);
    // first frame / poster that actually loads (a just-pushed frame can be a cycle away from the site)
    const firstOk = async (urls) => { for (const u of urls.filter(Boolean)) { if (await loadImg(u, false).then(() => true, () => false)) return u; } return ''; };
    [sample.post, sample.reel] = await Promise.all([firstOk((p || []).flatMap((x) => [x.frame_url, x.story?.image_url])), firstOk((r || []).map((x) => x.poster))]);
  }


  // ---------------------------------------------------------------- resilient images (ads records)
  // A static frame URL carries the post's rev + updated_at, so right after a re-render (e.g. an ad footer was added) the URL in
  // Supabase can point at a frame the site has not exported yet (404). Every frame that loads is remembered per post (Cache API);
  // if the current URL 404s, the last remembered poster / reel frame of that post is shown instead. Last resort: the story photo.
  const FRAME_CACHE = 'att-ads-frames-v1';
  const cacheKey = (k) => location.origin + '/__att_ads_cache__/' + k;
  async function fetchImageBlob(u) {
    try { const r = await fetch(u, { mode: 'cors', cache: 'no-cache' }); if (!r.ok) return null; const b = await r.blob();
      if (b.size < 1500 || !/^image\//.test(b.type || 'image/')) return null;
      const dim = await createImageBitmap(b).then((m) => { const w = m.width; m.close(); return w; }, () => 0);
      return dim >= 600 ? b : null; // deferred exports can serve a small "being prepared" placeholder: treat as missing
    } catch { return null; }
  }
  async function remember(k, blob) { try { const c = await caches.open(FRAME_CACHE); await c.put(cacheKey(k), new Response(blob, { headers: { 'content-type': blob.type || 'image/jpeg' } })); } catch { /* no Cache API */ } }
  async function recall(k) { try { const c = await caches.open(FRAME_CACHE); const r = await c.match(cacheKey(k)); return r ? await r.blob() : null; } catch { return null; } }
  /** First usable image among urls, then remembered copies by key, then the story photo. Returns an object URL / URL or ''. */
  async function resolveImage(urls, keys, photo) {
    for (const u of urls.filter(Boolean)) { const b = await fetchImageBlob(u); if (b) { for (const k of keys) remember(k, b); return { src: URL.createObjectURL(b), poster: true }; } }
    // the current URL is not on the site (not exported yet, or an old path): use the render this deploy does contain for the same post
    for (const k of keys) { const d = await deployedFrame(k); if (!d) continue; const b = await fetchImageBlob(d); if (b) { remember(k, b); return { src: URL.createObjectURL(b), poster: true }; } }
    for (const k of keys) { const b = await recall(k); if (b) return { src: URL.createObjectURL(b), poster: true }; }
    if (photo) { const b = await fetchImageBlob(photo); if (b) return { src: URL.createObjectURL(b), poster: false }; }
    return { src: '', poster: false };
  }
  // frames/index.json (written by the static export): { kalavad: { <post id>: { p: '<poster file>', r: '<reel frame file>' } }, jasdan: {...} }
  let frameIndex = null;
  async function deployedFrame(k) {
    const m = /^(post|rframe)-(\d+)$/.exec(k); if (!m) return '';
    if (!frameIndex) frameIndex = fetch(new URL('../../frames/index.json', location.href).href, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {}), () => ({}));
    const idx = await frameIndex; const e = idx?.kalavad?.[m[2]] || idx?.jasdan?.[m[2]]; const f = e && (m[1] === 'post' ? e.p : e.r);
    return f ? new URL('../../frames/kalavad/' + f, location.href).href : '';
  }
  // no reel frame of any placed post is reachable: build a 9:16 reel frame from the placed post poster (headline area + photo), the reel band is overlaid by the preview
  async function posterAsReel(res) {
    try {
      if (!res?.src) return '';
      const img = await loadImg(res.src, false); const c = document.createElement('canvas'); c.width = 1080; c.height = 1920; const g = c.getContext('2d');
      g.fillStyle = '#a50e15'; g.fillRect(0, 0, 1080, 1920);
      if (res.poster) { g.drawImage(img, 0, 0, 1080, 1164, 0, 285, 1080, 1164); } else { const k = Math.max(1080 / img.width, 1920 / img.height); g.drawImage(img, (1080 - img.width * k) / 2, (1920 - img.height * k) / 2, img.width * k, img.height * k); }
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9)); return b ? URL.createObjectURL(b) : '';
    } catch { return ''; }
  }
  const reelFrameOf = (u) => (u && /\/frames\/(?:(?:kalavad|jasdan)\/)?\\d+-\\d+-[a-z0-9]+-v\\d+\\.jpg$/.test(u) ? u.replace(/\\.jpg$/, '-reel.jpg') : '');

  // ---------------------------------------------------------------- data
  async function fetchAll() {
    const [{ data: cs, error }, { data: st }] = await Promise.all([
      sb.from('ad_campaigns').select('*').order('created_at', { ascending: false }), sb.from('ad_campaign_stats').select('*')]);
    if (error) throw error;
    const sm = Object.fromEntries((st || []).map((s) => [s.campaign_id, s]));
    return (cs || []).map((c) => ({ ...c, st: sm[c.id] || { posts_done: 0, posts_pending: 0, reels_done: 0, reels_pending: 0, released: 0 } }));
  }
  const nums = (c, k) => { const done = Number(c.st[k + '_done'] || 0), pend = Number(c.st[k + '_pending'] || 0), target = Number(c['target_' + k] || 0); return { done, pend, target, left: Math.max(0, target - done - pend) }; };
  const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  function stateOf(c) {
    const p = nums(c, 'posts'), r = nums(c, 'reels');
    if (p.left === 0 && r.left === 0 && p.pend === 0 && r.pend === 0) return 'complete';
    if (c.status === 'paused') return 'paused';
    if (c.ends_on && c.ends_on < istToday()) return 'ended';
    if (c.starts_on && c.starts_on > istToday()) return 'scheduled';
    return 'active';
  }
  const stChip = (s) => '<span class="chip ad-st ad-' + s + '">' + esc(s === 'complete' ? t('complete') : s === 'paused' ? t('paused') : s === 'active' ? t('active') : s === 'ended' ? (L() === 'gu' ? 'સમય પૂરો' : 'Ended') : (L() === 'gu' ? 'આવનારી' : 'Scheduled')) + '</span>';
  const dateRange = (c) => (!c.starts_on && !c.ends_on ? t('always') : (c.starts_on || '…') + ' → ' + (c.ends_on || '…'));
  function bar(c, k, big) {
    const n = nums(c, k); if (!n.target) return '<div class="adbar off"><div class="adbar-h"><span>' + esc(t(k)) + '</span><b>—</b></div></div>';
    const w = (x) => Math.min(100, (x / n.target) * 100).toFixed(1) + '%';
    return '<div class="adbar ' + (big ? 'big' : '') + '"><div class="adbar-h"><span>' + ic(k === 'posts' ? 'drafts' : 'reels') + esc(t(k)) + '</span><b><em data-count="' + n.done + '">' + n.done + '</em><small> / ' + n.target + '</small></b></div>'
      + '<div class="adbar-t"><i style="width:' + w(n.done) + '"></i><s style="left:' + w(n.done) + ';width:' + w(n.pend) + '"></s></div>'
      + '<div class="adbar-f"><span>' + esc(t('remaining')) + ' <b>' + n.left + '</b></span>' + (n.pend ? '<span class="pend">' + n.pend + ' ' + esc(t('pending')) + '</span>' : '') + '</div></div>';
  }

  // ---------------------------------------------------------------- views
  async function view(v, live) {
    const id = Number(new URLSearchParams(location.hash.split('?')[1] || '').get('c') || 0);
    return id ? records(v, live, id) : list(v, live);
  }

  async function list(v, live) {
    const cs = await fetchAll(); if (!live()) return;
    const act = cs.filter((c) => stateOf(c) === 'active').length;
    const sum = (k, f) => cs.reduce((a, c) => a + nums(c, k)[f], 0);
    const kpi = (label, n, sub, color) => '<div class="kpi" style="--kc:' + color + '"><span class="lbl"><i></i>' + esc(label) + '</span><b data-count="' + n + '">0</b><span class="sub">' + sub + '</span></div>';
    v.innerHTML = '<div class="ads">'
      + '<div class="kpis">' + kpi(t('campaigns'), act, esc(cs.length + ' ' + (L() === 'gu' ? 'કુલ' : 'total')), 'var(--red)') + kpi(t('postsDone'), sum('posts', 'done'), esc(t('target') + ' ' + sum('posts', 'target')), 'var(--green)')
      + kpi(t('reelsDone'), sum('reels', 'done'), esc(t('target') + ' ' + sum('reels', 'target')), 'var(--violet)') + kpi(t('slotsLeft'), sum('posts', 'left') + sum('reels', 'left'), esc(sum('posts', 'left') + ' ' + t('posts') + ' · ' + sum('reels', 'left') + ' ' + t('reels')), 'var(--amber)') + '</div>'
      + '<div class="toolbar ad-tools"><div class="ad-how">' + ic('bolt') + '<span><b>' + esc(t('how')) + '.</b> ' + esc(t('howTxt')) + '</span></div>'
      + (can.edit() ? '<button class="btn primary" id="ad-new">' + ic('ads') + ' ' + esc(t('newAd')) + '</button>' : '<span class="muted small">' + ic('lock') + ' ' + esc(t('viewOnly')) + '</span>') + '</div>'
      + (cs.length ? '<div class="adgrid">' + cs.map(card).join('') + '</div>' : '<div class="empty big ad-empty">' + esc(t('none')) + '<small>' + esc(t('noneSub')) + '</small></div>') + '</div>';
    $('#ad-new', v)?.addEventListener('click', () => openForm(null));
    $$('[data-adc]', v).forEach((el) => el.addEventListener('click', (e) => { if (e.target.closest('button')) return; location.hash = '#/ads?c=' + el.dataset.adc; }));
    bindRowActions(v, cs);
  }
  function card(c) {
    const s = stateOf(c);
    return '<article class="panel adcard ' + (s !== 'active' ? 'dim' : '') + '" data-adc="' + c.id + '" tabindex="0">'
      + '<div class="adcard-band"><img src="' + esc(c.band_post_url) + '" alt="" loading="lazy"></div>'
      + '<div class="adcard-h"><div><h4>' + esc(c.advertiser) + '</h4><small class="muted">' + esc(c.line || '') + '</small></div><div class="adcard-chips">' + (c.is_default ? '<span class="chip ad-default">' + esc(t('isDefault')) + '</span>' : '') + (c.is_builtin ? '<span class="chip">' + esc(t('builtin')) + '</span>' : '') + (c.is_demo ? '<span class="chip ad-demo">DEMO</span>' : '') + stChip(s) + '</div></div>'
      + '<div class="adcard-bars">' + bar(c, 'posts') + bar(c, 'reels') + '</div>'
      + '<div class="adcard-f"><span class="muted small mono">' + esc(t('dates')) + ': ' + esc(dateRange(c)) + '</span><span class="row">'
      + (can.edit() && s === 'active' && !c.is_default ? '<button class="btn sm" data-default="' + c.id + '">' + esc(t('makeDefault')) + '</button>' : '')
      + (can.edit() && s !== 'complete' ? '<button class="btn sm" data-toggle="' + c.id + '">' + esc(c.status === 'paused' ? t('resume') : t('pause')) + '</button>' : '')
      + '<a class="btn sm" href="#/ads?c=' + c.id + '">' + esc(t('records')) + ' →</a></span></div></article>';
  }
  function bindRowActions(root, cs) {
    $$('[data-default]', root).forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation(); b.disabled = true;
      const { error } = await sb.rpc('set_default_promotion', { p_campaign: Number(b.dataset.default) });
      if (error) { b.disabled = false; return toast(error.message, 'err'); } toast('✓ ' + t('defaultSet')); renderView();
    }));
    $$('[data-toggle]', root).forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation(); const c = cs.find((x) => x.id === Number(b.dataset.toggle)); if (!c) return; b.disabled = true;
      const { error } = await sb.from('ad_campaigns').update({ status: c.status === 'paused' ? 'active' : 'paused' }).eq('id', c.id).select('id');
      if (error) { b.disabled = false; return toast(error.message, 'err'); } toast('✓ ' + (c.status === 'paused' ? t('active') : t('paused'))); renderView();
    }));
  }

  async function records(v, live, id) {
    const [cs, { data: pl }] = await Promise.all([fetchAll(), sb.from('ad_placements').select('*').eq('campaign_id', id).order('placed_at', { ascending: false }).limit(300)]);
    const c = cs.find((x) => x.id === id); if (!live()) return;
    if (!c) { v.innerHTML = '<div class="panel empty">' + esc(L() === 'gu' ? 'જાહેરાત મળી નથી' : 'Ad not found') + ' · <a class="link" href="#/ads">' + esc(t('back')) + '</a></div>'; return; }
    const postIds = (pl || []).filter((p) => p.kind === 'post').map((p) => p.post_id || Number(p.target));
    const tags = (pl || []).filter((p) => p.kind === 'reel').map((p) => p.target);
    const [{ data: posts }, { data: reels }] = await Promise.all([
      postIds.length ? sb.from('posts').select('id, headline, frame_url, reel_frame_url, status, story:stories(image_url)').in('id', postIds) : Promise.resolve({ data: [] }),
      tags.length ? sb.from('reels').select('tag, poster, url, title').in('tag', tags) : Promise.resolve({ data: [] }), loadSamples()]);
    if (!live()) return;
    const pm = Object.fromEntries((posts || []).map((p) => [String(p.id), p])), rm = Object.fromEntries((reels || []).map((r) => [r.tag, r]));
    const s = stateOf(c), ed = can.edit();
    const row = (p) => {
      const post = p.kind === 'post' ? pm[String(p.post_id || p.target)] : null, reel = p.kind === 'reel' ? rm[p.target] : null;
      const label = p.kind === 'post' ? (post ? '#' + post.id + ' · ' + post.headline : '#' + p.target) : (reel?.title || p.target);
      const href = p.kind === 'reel' && reel?.url ? reel.url : '';
      const pid = p.kind === 'post' ? String(p.post_id || p.target) : '';
      return '<tr class="st-row ' + esc(p.status) + '"><td><div class="adthumb ' + p.kind + '" data-thumb="' + esc(p.id) + '"><i class="nothumb"></i></div></td>'
        + '<td><span class="chip ad-kind">' + esc(p.kind === 'post' ? t('posts') : t('reels')) + '</span></td><td class="gu adlbl">' + (href ? '<a class="link" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(label) + '</a>' : '<span data-post="' + esc(pid) + '">' + esc(label) + '</span>') + '</td>'
        + '<td><span class="chip ad-ps ad-' + esc(p.status) + '">' + esc(t(p.status)) + '</span>' + (p.note ? '<small class="muted"> ' + esc(p.note) + '</small>' : '') + '</td>'
        + '<td class="mono small">v' + esc(p.creative_rev) + '</td><td class="mono small">' + esc(fmt(p.placed_at)) + '</td></tr>';
    };
    // "How it looks": this campaign's own placed posts (editor-promoted first), not an unrelated sample.
    const placedPosts = (pl || []).filter((p) => p.kind === 'post' && p.status !== 'released').map((p) => ({ p, post: pm[String(p.post_id || p.target)] })).filter((x) => x.post);
    placedPosts.sort((a, b) => (/promotion included/.test(b.p.note || '') ? 1 : 0) - (/promotion included/.test(a.p.note || '') ? 1 : 0));
    const placedReels = (pl || []).filter((p) => p.kind === 'reel' && p.status !== 'released');
    await loadSamples();
    const [pvPostRes, pvReelRes] = await Promise.all([
      resolveImage(placedPosts.map((x) => x.post.frame_url), placedPosts.map((x) => 'post-' + x.post.id), placedPosts[0]?.post.story?.image_url),
      resolveImage([...placedReels.map((p) => rm[p.target]?.poster || p.thumb_url), ...placedPosts.map((x) => x.post.reel_frame_url || reelFrameOf(x.post.frame_url))],
        [...placedReels.map((p) => 'reel-' + p.target), ...placedPosts.map((x) => 'rframe-' + x.post.id)], ''),
    ]);
    const pvPost = pvPostRes.src || sample.post || '';
    const pvReel = pvReelRes.src || (placedPosts.length ? await posterAsReel(pvPostRes) : '') || sample.reel || '';
    const slides = await composeSlidePreviews(c.band_post_url, pvPostRes.poster ? '' : pvPost);
    if (!live()) return;
    v.innerHTML = '<div class="ads"><a class="link ad-back" href="#/ads">← ' + esc(t('back')) + '</a>'
      + '<section class="panel brk adhero"><div class="adhero-poster"><img src="' + esc(c.poster_url) + '" alt=""></div><div class="adhero-b">'
      + '<div class="adcard-chips">' + (c.is_default ? '<span class="chip ad-default">' + esc(t('isDefault')) + '</span>' : '') + (c.is_builtin ? '<span class="chip">' + esc(t('builtin')) + '</span>' : '') + (c.is_demo ? '<span class="chip ad-demo">DEMO</span>' : '') + stChip(s) + '<span class="chip">' + esc(t('dates')) + ': ' + esc(dateRange(c)) + '</span><span class="chip">' + esc(t('creative')) + ' v' + c.creative_rev + '</span></div>'
      + '<h2 class="gu">' + esc(c.advertiser) + '</h2>' + (c.line ? '<p class="gu adline">' + esc(c.line) + '</p>' : '')
      + '<div class="adhero-bars">' + bar(c, 'posts', true) + bar(c, 'reels', true) + '</div>'
      + (ed ? '<div class="row adact">' + (c.is_builtin ? '' : '<button class="btn" id="ad-img">' + ic('wand') + ' ' + esc(t('changeImg')) + '</button>') + '<button class="btn" id="ad-edit">' + esc(t('editAd')) + '</button>'
        + (s !== 'complete' ? '<button class="btn" data-toggle="' + c.id + '">' + esc(c.status === 'paused' ? t('resume') : t('pause')) + '</button>' : '') + (s === 'active' && !c.is_default ? '<button class="btn" data-default="' + c.id + '">' + esc(t('makeDefault')) + '</button>' : '') + (c.is_builtin ? '' : '<button class="btn danger" id="ad-del">' + ic('x') + ' ' + esc(t('del')) + '</button>') + '</div>'
        : '<p class="muted small">' + ic('lock') + ' ' + esc(t('viewOnly')) + '</p>')
      + '<p class="muted small">' + esc(t('futureOnly')) + '</p></div></section>'
      + '<div class="grid2 adrec"><section class="panel"><div class="ph"><h3><small>01</small>' + esc(t('placements')) + ' <em class="mono muted">' + (pl || []).length + '</em></h3></div>'
      + ((pl || []).length ? '<div class="tblwrap"><table class="tbl adtbl"><thead><tr><th></th><th></th><th>' + esc(t('item')) + '</th><th>' + esc(t('status')) + '</th><th>' + esc(t('creative')) + '</th><th>' + esc(t('when')) + '</th></tr></thead><tbody>' + pl.map(row).join('') + '</tbody></table></div>' : '<div class="empty">' + esc(t('noPlacements')) + '</div>')
      + '</section><section class="panel"><div class="ph"><h3><small>02</small>' + esc(L() === 'gu' ? 'આ રીતે દેખાશે' : 'How it looks') + '</h3></div>' + previewHtml(c.band_post_url, c.band_reel_url, slides?.s1 || '', slides?.s2 || '', pvReel) + '</section></div></div>';
    // thumbnails: current frame -> remembered copy -> story photo (posts) / stored reel poster (reels)
    (pl || []).forEach(async (p) => {
      const box = $('[data-thumb="' + p.id + '"]', v); if (!box) return;
      let src = '';
      if (p.kind === 'post') { const post = pm[String(p.post_id || p.target)]; const pid = String(p.post_id || p.target);
        src = (await resolveImage([post?.frame_url, p.thumb_url], ['post-' + pid], post?.story?.image_url)).src;
      } else { const reel = rm[p.target]; src = (await resolveImage([reel?.poster, p.thumb_url], ['reel-' + p.target], '')).src; }
      if (!box.isConnected) return;
      box.innerHTML = src ? '<img src="' + esc(src) + '" alt="">' : '<i class="nothumb"></i>';
    });
    bindRowActions(v, cs);
    $('#ad-edit', v)?.addEventListener('click', () => openForm(c));
    $('#ad-img', v)?.addEventListener('click', () => openForm(c, true));
    $('#ad-del', v)?.addEventListener('click', async () => {
      if (!confirm(t('confirmDel'))) return; const { error } = await sb.from('ad_campaigns').delete().eq('id', c.id); if (error) return toast(error.message, 'err');
      toast('✓ ' + t('del')); location.hash = '#/ads';
    });
    $$('[data-post]', v).forEach((el) => { const pid = Number(el.dataset.post); if (pid && ctx.openPost) { el.classList.add('link'); el.style.cursor = 'pointer'; el.addEventListener('click', () => ctx.openPost(pid)); } });
  }

  // ---------------------------------------------------------------- create / edit sheet
  async function openForm(c, focusImg) {
    if (!can.edit()) return toast(t('viewOnly'), 'err');
    await Promise.all([ensureFonts(), loadSamples()]);
    const builtin = !!c?.is_builtin;
    const st = { img: null, file: null, blob: null, cropped: false, url: c?.poster_url || '' };
    if (st.url) st.img = await loadImg(st.url).catch(() => null);
    const m = $('#modal'); document.body.classList.add('noscroll');
    const v0 = (k, d = '') => esc(c?.[k] ?? d);
    m.innerHTML = '<div class="ov" data-close></div><div class="sheet adsheet" role="dialog" aria-modal="true"><button class="x" data-close aria-label="close">' + ic('x') + '</button>'
      + '<form class="sheet-l form adform" id="adf" novalidate><div class="ph"><h3><small>' + (c ? '#' + c.id : 'NEW') + '</small>' + esc(c ? t('editAd') : t('newAd')) + '</h3></div>'
      + '<label><span class="lt">' + esc(t('advertiser')) + ' *</span><input name="advertiser" required maxlength="120" value="' + v0('advertiser') + '" placeholder="' + (L() === 'gu' ? 'દા.ત. શ્રી ગણેશ ટ્રેક્ટર્સ' : 'e.g. Shree Ganesh Tractors') + '"></label>'
      + '<label><span class="lt">' + esc(t('line')) + '</span><input name="line" maxlength="160" value="' + v0('line') + '" placeholder="' + (L() === 'gu' ? 'દા.ત. 📞 98250 00000 · કાલાવડ' : 'e.g. 98250 00000 · Kalavad') + '"></label>'
      + '<p class="ad-spec"><b>' + esc(t('spec')) + ' · 1080 × 270 px · 4:1</b>' + esc(t('specTxt')) + '</p>'
      + (builtin ? '<p class="muted small">' + esc(t('builtinLock')) + '</p>'
        : '<label class="adfile ' + (focusImg ? 'hl' : '') + '"><span class="lt">' + esc(c ? t('changeImg') : t('poster') + ' *') + '</span><input type="file" name="poster" accept="image/png,image/jpeg,image/webp"><span class="adfile-b">' + ic('wand') + '<span id="adfn">' + esc(st.url ? (L() === 'gu' ? 'હાલની છબી · બદલવા ક્લિક કરો' : 'Current image · click to change') : (L() === 'gu' ? 'બેનર પસંદ કરો (PNG/JPG/WebP)' : 'Choose banner (PNG/JPG/WebP)')) + '</span></span></label>')
      + (c ? '<p class="muted small">' + esc(t('futureOnly')) + '</p>' : '')
      + '<div class="adf2"><label><span class="lt">' + esc(t('nPosts')) + '</span><input name="target_posts" type="number" min="0" max="10000" inputmode="numeric" value="' + v0('target_posts', 3) + '"></label>'
      + '<label><span class="lt">' + esc(t('nReels')) + '</span><input name="target_reels" type="number" min="0" max="10000" inputmode="numeric" value="' + v0('target_reels', 1) + '"></label></div>'
      + '<div class="adf2"><label><span class="lt">' + esc(t('start')) + '</span><input name="starts_on" type="date" value="' + v0('starts_on') + '"></label><label><span class="lt">' + esc(t('end')) + '</span><input name="ends_on" type="date" value="' + v0('ends_on') + '"></label></div>'
      + '<div class="row adsw"><label class="switch"><input type="checkbox" name="active" ' + (!c || c.status === 'active' ? 'checked' : '') + '><span></span>' + esc(t('active')) + '</label>'
      + '<label class="switch"><input type="checkbox" name="is_demo" ' + (c?.is_demo ? 'checked' : '') + '><span></span>' + esc(t('demo')) + '</label></div>'
      + '<p class="err" id="aderr" role="alert"></p><div class="row adbtns"><button type="button" class="btn" data-close>' + esc(t('cancel')) + '</button><button class="btn primary" id="adsave">' + esc(t('save')) + '</button></div></form>'
      + '<div class="sheet-r adpv-wrap" id="adpv"></div></div>';
    const f = $('#adf', m), pv = $('#adpv', m);
    const close = () => { m.innerHTML = ''; document.body.classList.remove('noscroll'); };
    $$('[data-close]', m).forEach((b) => b.addEventListener('click', close));
    const vals = () => { const d = Object.fromEntries(new FormData(f)); return { advertiser: String(d.advertiser || '').trim(), line: String(d.line || '').trim(), demo: !!f.is_demo.checked }; };
    let bands = null, paintSeq = 0;
    const paint = async () => {
      const seq = ++paintSeq, o = vals();
      if (!st.cropped && c?.band_post_url && c?.band_reel_url) {
        bands = { postUrl: c.band_post_url, reelUrl: c.band_reel_url };
      } else {
        bands = { post: paintBand('post', st.img, o), reel: paintBand('reel', st.img, o) };
        bands.postUrl = bands.post.toDataURL('image/png'); bands.reelUrl = bands.reel.toDataURL('image/png');
      }
      const slides = await composeSlidePreviews(bands.postUrl, sample.post);
      if (seq !== paintSeq) return;
      pv.innerHTML = previewHtml(bands.postUrl, bands.reelUrl, slides?.s1 || '', slides?.s2 || '', sample.reel);
    };
    let tm = 0; f.addEventListener('input', (e) => { if (e.target.name === 'poster') return; clearTimeout(tm); tm = setTimeout(paint, 120); });
    f.poster?.addEventListener('change', async () => {
      const file = f.poster.files?.[0]; if (!file) return;
      if (file.size > 15 * 1024 * 1024) { $('#aderr', m).textContent = t('tooBig'); return; }
      const u = URL.createObjectURL(file);
      try {
        const raw = await loadImg(u, false);
        const cropped = await openBannerCropper(raw, { $, esc, ic, L });
        if (!cropped) { f.poster.value = ''; return; }
        st.img = cropped.img; st.file = file; st.blob = cropped.blob; st.cropped = true;
        $('#adfn', m).textContent = file.name + ' · ' + AD_CROP.w + '×' + AD_CROP.h;
        paint();
      } catch (e) { $('#aderr', m).textContent = e.message; }
    });
    paint(); if (focusImg && f.poster) setTimeout(() => f.poster.click(), 60);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = $('#aderr', m); err.textContent = '';
      const d = Object.fromEntries(new FormData(f)); const o = vals();
      const tp = Math.max(0, Math.min(10000, parseInt(d.target_posts || '0', 10) || 0)), tr = Math.max(0, Math.min(10000, parseInt(d.target_reels || '0', 10) || 0));
      if (!o.advertiser) { err.textContent = t('advertiser'); f.advertiser.focus(); return; }
      if (!st.img && !c) { err.textContent = t('needImg'); return; }
      if (!c && !st.cropped) { err.textContent = t('cropNeed'); return; }
      if (st.file && !st.cropped) { err.textContent = t('cropNeed'); return; }
      if (tp + tr < 1) { err.textContent = t('needTarget'); return; }
      if (d.starts_on && d.ends_on && d.ends_on < d.starts_on) { err.textContent = t('badDates'); return; }
      const btn = $('#adsave', m); btn.disabled = true;
      try {
        btn.textContent = t('painting'); await ensureFonts(); await paint();
        const dir = 'c/' + (c?.poster_path?.split('/')[1] || crypto.randomUUID()), stamp = Date.now().toString(36), up = async (name, blob, type) => {
          const { error } = await sb.storage.from('ads').upload(dir + '/' + name, blob, { contentType: type, upsert: false, cacheControl: '31536000' }); if (error) throw error;
          return sb.storage.from('ads').getPublicUrl(dir + '/' + name).data.publicUrl;
        };
        btn.textContent = t('uploading');
        const row = { advertiser: o.advertiser, line: o.line, target_posts: tp, target_reels: tr, starts_on: d.starts_on || null, ends_on: d.ends_on || null, status: f.active.checked ? 'active' : 'paused', is_demo: o.demo };
        if (st.cropped && st.blob && !builtin) {   // cropped banner at the exact Atur band size
          row.poster_path = dir + '/poster-' + stamp + '.png'; row.poster_url = await up('poster-' + stamp + '.png', st.blob, 'image/png');
          row.poster_w = AD_CROP.w; row.poster_h = AD_CROP.h;
        }
        if ((st.cropped || !c) && !builtin) {
          if (!bands.post) { bands.post = paintBand('post', st.img, o); bands.reel = paintBand('reel', st.img, o); }
          row.band_post_url = await up('band-post-' + stamp + '.png', await toBlob(bands.post), 'image/png');
          row.band_reel_url = await up('band-reel-' + stamp + '.png', await toBlob(bands.reel), 'image/png');
        }
        btn.textContent = t('saving');
        const q = c ? sb.from('ad_campaigns').update(row).eq('id', c.id).select('id').single() : sb.from('ad_campaigns').insert(row).select('id').single();
        const { data, error } = await q; if (error) throw error;
        close(); toast('✓ ' + t('saved'));
        if (location.hash === '#/ads?c=' + data.id) renderView(); else location.hash = '#/ads?c=' + data.id;
      } catch (ex) { err.textContent = ex.message || String(ex); btn.disabled = false; btn.textContent = t('save'); }
    });
  }

  return { view, openForm, paintBand, ensureFonts };
}

// Ads thumbnails: a poster frame can still be queued for export (404). Fall back to the story's own photo, then to a neutral placeholder - never a broken image.
if (typeof document !== 'undefined' && !window.__adThumbFb) {
  window.__adThumbFb = 1;
  document.addEventListener('error', (e) => {
    const im = e.target; if (!im || im.tagName !== 'IMG' || !im.closest || !im.closest('.adthumb')) return;
    if (im.dataset.fb && !im.dataset.fbDone) { im.dataset.fbDone = '1'; im.src = im.dataset.fb; return; }
    const box = im.parentNode; im.remove(); if (box && !box.querySelector('.nothumb')) box.insertAdjacentHTML('beforeend', '<i class="nothumb"></i>');
  }, true);
}
