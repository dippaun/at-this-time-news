import { captionHtml } from './caption-html.js';
import { decodeHtmlEntities, decodeNewsText } from '../lib/html-entities.mjs';
// AT THIS TIME · Kalavad Control Room — permanent client-side admin on GitHub Pages.
// Auth + data: Supabase (publishable key only; every permission is enforced by Postgres RLS on the server).
import { createClient } from '@supabase/supabase-js';
import { createNewsEntityFetch } from './news-entities.js';
import { reelMaker } from './reelmaker.js';
import { adsModule } from './ads.js';
import { promoModule } from './promo.js';
import { liveModule } from './live.js';
import { radarModule } from './radar.js';
import { socialModule } from './social.js';
import { validationModule, isNC, tabFilter, freshSinceIso } from './validation.js';
import { createPostModule } from './create-post.js';
import { instagramPublish } from './instagram-publish.js';
import { packSlide2, resolveSlide2, SLIDE2_FOOTER, SLIDE2_KICKER } from '../lib/slide2.mjs';
import { fetchLastScan, paintScrapePill, scrapePillHTML } from './scrape-countdown.js';
import { initGlassFX, setGlassRoute, logoMarkHTML, radarHudHTML, eqHTML, attachSheetDismiss } from './glass-fx.js';
import {
  ackRequest, dropRequest, isBusyStatus, isFailStatus, newsFound, noticeHtml, parseNewsNote,
  readStore, trackRequest, visibleRequests,
} from './deep-notice.js';

const SUPABASE_URL = 'https://ieuvqiuzqyqfiiayafqo.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_hRulDCaEc1J9Xwly0dbDxg_Ji_aM8ZB'; // public by design
const SITE = 'https://dippaun.github.io/at-this-time-news';
const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { global: { fetch: createNewsEntityFetch() }, auth: { persistSession: true, autoRefreshToken: true, storageKey: 'att-kalavad-admin' } });
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- i18n ----------
const T = {
  gu: {
    brandSub: 'કાલાવડ કંટ્રોલ રૂમ', signIn: 'સાઇન ઇન', email: 'ઈમેલ', password: 'પાસવર્ડ', signOut: 'સાઇન આઉટ', loginSig: 'કાલાવડ <em>ન્યૂઝરૂમ</em>', standby: 'STANDBY · સિગ્નલની રાહ',
    loginLead: 'ડ્રાફ્ટ મંજૂર કરો, કૅપ્શન સુધારો, રીલ્સ અને મંડી ભાવ — એક જ કંટ્રોલ રૂમમાં.', loginNote: 'ફક્ત એડમિન દ્વારા બનાવેલા એકાઉન્ટ જ સાઇન ઇન કરી શકે.',
    dashboard: 'ડેશબોર્ડ', drafts: 'ડ્રાફ્ટ કતાર', create: 'નવી પોસ્ટ બનાવો', reels: 'રીલ્સ', ads: 'જાહેરાત', keywords: 'ગામ અને કીવર્ડ', mandi: 'મંડી ભાવ', users: 'યુઝર્સ', settings: 'સેટિંગ્સ', activity: 'પ્રવૃત્તિ', watcher: 'વૉચર હેલ્થ', radar: 'Google Location Traffic', social: 'સોશિયલ મીડિયા', livePv: 'લાઇવ પ્રિવ્યૂ',
    gNews: 'ન્યૂઝરૂમ', gData: 'ડેટા', gAdmin: 'એડમિન', menu: 'મેનુ', home: 'હોમ',
    nocontent: 'ન્યૂઝ કન્ટેન્ટ નથી (No basic news content but detected)', draft: 'ડ્રાફ્ટ', approved: 'તૈયાર', rejected: 'નામંજૂર', published: 'પોસ્ટ થયેલ (Posted)', all: 'બધા',
    approve: 'મંજૂર · પોસ્ટ માટે તૈયાર', reject: 'નામંજૂર', toDraft: 'ડ્રાફ્ટમાં પાછું', save: 'સેવ', edit: 'એડિટ', markPublished: 'પ્રકાશિત માર્ક',
    aiTitle: 'AI લખો', aiGen: '✨ વિગતવાર પોસ્ટ બનાવો', aiTyping: 'AI લખી રહ્યું છે…', aiSkip: 'ક્લિક કરો: તરત પૂરું',
    mTitle: 'ફોટો / વીડિયો', mUpload: 'ફોટો/વીડિયો બદલો', mRemake: 'AI થી ફોટો ફરી બનાવો', mOrig: 'મૂળ ફોટો પાછો', mUse: 'આ ફોટો વાપરો', mKeep: 'જૂનો રાખો', mAgain: 'બીજો બનાવો',
    mStep1: 'સમાચારની વિગતો વાંચી રહ્યું છે…', mStep2: 'ગ્રામીણ ગુજરાતનું દ્રશ્ય નક્કી કરી રહ્યું છે…', mStep3: 'વાસ્તવિક ભારતીય ફોટો બનાવી રહ્યું છે…', mStep4: 'લગભગ તૈયાર…',
    mPending: 'નવો ફોટો લાગુ થઈ રહ્યો છે · ફ્રેમ ~5–10 મિનિટમાં', mApplied: 'તમારો પસંદ કરેલો ફોટો આ પોસ્ટ પર છે', mBad: 'ફોટો ઓછામાં ઓછો 400×240 હોવો જોઈએ (બહુ લાંબી પટ્ટી નહીં)', mBig: 'ફાઇલ ખૂબ મોટી (મહત્તમ 50MB)', mType: 'માત્ર JPG/PNG/WebP ફોટો અથવા MP4/MOV/WebM વીડિયો',
    mUploading: 'અપલોડ થઈ રહ્યું છે…', mReverted: 'મૂળ ફોટો પાછો લાવ્યો', mSaved: 'સેવ થયું · પાઇપલાઇન ફ્રેમ અને રીલ ફરી બનાવશે', mPreview: 'AI ફોટો પ્રિવ્યૂ', mHint: 'પોસ્ટ સ્લાઇડ 1, રીલ અને ભવિષ્યની રીલમાં વપરાશે. ફોટા ગ્રામીણ ગુજરાત / ભારતના રહે.',
    layTitle: 'પોસ્ટ લેઆઉટ', layHint: 'સ્લાઇડ 1 પર 1, 2, 3 કે 4 ફોટા. દરેક ફોટો અલગ બદલો, Deepથી ફરી બનાવો, ક્રમ બદલો.',
    lay1: '1 ફોટો', lay2: '2 ફોટા', lay3: '3 ફોટા', lay4: '4 ફોટા',
    slotN: 'ફોટો', slotChange: 'ફોટો બદલો', slotRemake: 'Deep ફોટો બનાવી દે?', slotSwap: 'ક્રમ બદલો', slotFocusX: 'આડું', slotFocusY: 'ઊભું', slotZoom: 'ઝૂમ', slotEmpty: 'હજુ ફોટો નથી',
    slidesLegend: '① ફોટો પોસ્ટર · ② વિગતવાર સમાચાર', aiExpand: 'વધુ વિસ્તૃત', aiShort: 'ટૂંકું', aiFormal: 'ન્યૂઝ ટોન', aiTags: 'હેશટેગ ફરી', aiEn: 'હેડિંગ → English', aiUndo: 'પાછું લાવો', aiWorking: 'AI લખી રહ્યું છે…', aiDone: 'કૅપ્શન તૈયાર — જોઈને સેવ કરો', aiHint: 'ફક્ત સ્રોતના તથ્યો પરથી લખાય છે. સેવ કરતાં પહેલાં વાંચી લો.', aiThin: 'સ્રોત ટૂંકો છે એટલે કૅપ્શન ટૂંકું રાખ્યું', aiLimit: 'ઘણી વિનંતીઓ — થોડી વાર પછી ફરી પ્રયાસ કરો', aiCredits: 'Gemini ક્રેડિટ પૂરા થઈ ગયા છે — ટોપ-અપ પછી ફરી પ્રયાસ કરો', aiDown: 'AI હાલ ઉપલબ્ધ નથી', aiCopy: 'કૉપિ', aiNoView: 'AI ફક્ત એડિટર/એડમિન માટે',
    regenFrame: 'ફ્રેમ ફરી બનાવો', regenText: 'લખાણ ફરી બનાવો', igDemo: 'Instagram પર અપલોડ', headline: 'હેડલાઇન', summary: 'સારાંશ', caption: 'કૅપ્શન', hashtags: 'હેશટૅગ',
    s2Title: 'સ્લાઇડ 2 · વિગતવાર સમાચાર', s2Hint: 'અહીં લખો — જમણી બાજુ સ્લાઇડ 2 તરત બદલાશે.', s2Kicker: 'સ્લાઇડ 2 શીર્ષક', s2Head: 'સ્લાઇડ 2 હેડલાઇન', s2Points: 'મુદ્દા', s2Add: 'મુદ્દો ઉમેરો', s2Chips: 'કીવર્ડ ટૅગ', s2ChipsPh: 'કાલાવડ, ખેડૂત, ...', s2Footer: 'નીચેની લાઇન', s2Reset: 'મૂળ વિગત પાછી',
    deepPhoto: 'Deep ફોટો બનાવી દે?', deepCopy: 'Deep લખાણ બનાવી દે?', deepReel: 'Deep ઓડિયો + રીલ બનાવી દે?', deepUpdate: 'Deep અપડેટ કરી દે?',
    deepSent: 'વિનંતી Deep ને મોકલી દેવામાં આવી છે — Deep પોસ્ટ તૈયાર કરી રહ્યા છે, થોડી જ વારમાં અપડેટ થઈ જશે...',
    deepDone: 'Deep એ પોસ્ટ અપડેટ કરી દીધી.', deepFail: 'Deep વિનંતી પૂરી ન થઈ.', deepNews: 'Deep તાજા સમાચાર લાવી રહ્યા છે...',
    kalavadOnly: 'ફક્ત કાલાવડ', search: 'શોધો…', viewOnly: 'ફક્ત જોવાની પરવાનગી', pendingSync: 'આગામી સાયકલમાં પોર્ટલ પર (≤ 10 મિનિટ)', synced: 'પોર્ટલ સાથે સિંક',
    draftsWaiting: 'AI ચકાસણી', approvedToday: 'આજે મંજૂર', reelsKpi: 'રીલ્સ', lastSync: 'છેલ્લો સિંક', latestRates: 'મંડી ભાવ', recent: 'તાજેતરની પ્રવૃત્તિ', onDeck: 'હવે પછી', published2: 'પ્રકાશિત', rejected2: 'નામંજૂર', stories: 'સમાચાર', srcOk: 'સ્રોત ઠીક',
    openPortal: 'પોર્ટલ', villages: 'કાલાવડ તાલુકાનાં ગામ', addVillage: 'ગામ ઉમેરો', watchKw: 'વધારાના કીવર્ડ', addKw: 'કીવર્ડ ઉમેરો', en: 'અંગ્રેજી નામ', gu: 'ગુજરાતી નામ',
    role: 'રોલ', addUser: 'યુઝર ઉમેરો', resetPw: 'પાસવર્ડ બદલો', del: 'કાઢી નાખો', name: 'નામ', brand: 'બ્રાન્ડ', pipeline: 'પાઇપલાઇન', sources: 'સ્રોત', sync: 'સિંક ઇતિહાસ',
    commodity: 'જણસ', min: 'નીચો', max: 'ઊંચો', unit: 'એકમ', arrival: 'આવક', noData: 'હજુ કંઈ નથી', hide: 'છુપાવો', show: 'બતાવો',
    editorNeeded: 'આ માટે એડિટર કે એડમિન રોલ જોઈએ', adminOnly: 'ફક્ત એડમિન', open: 'ખોલો', source: 'મૂળ અહેવાલ', publicPage: 'પોર્ટલ પેજ', queued: 'કતારમાં — આગામી સાયકલમાં થશે',
    swipe: 'સ્વાઇપ', undo: 'પાછું', cmdHint: 'કમાન્ડ શોધો…', cmdPlace: 'પેજ, ડ્રાફ્ટ કે એક્શન શોધો…', cmdNav: 'જાઓ', cmdAct: 'એક્શન', cmdDrafts: 'ડ્રાફ્ટ', toggleLang: 'ભાષા બદલો (ગુજ ↔ EN)', refresh: 'રિફ્રેશ',
    yourAccess: 'તમારી પરવાનગી', aRead: 'બધું જોઈ શકો', aApprove: 'ડ્રાફ્ટ મંજૂર/નામંજૂર અને એડિટ', aManage: 'યુઝર્સ, ગામ, સેટિંગ્સ', healthy: 'ઠીક', stale: 'જૂનું', error: 'ભૂલ', off: 'બંધ',
    onAirOk: 'વૉચર ચાલુ છે', onAirStale: 'વૉચર ધીમું છે', syncGap: 'સિંક વચ્ચેનો ગાળો (મિનિટ)', watching: 'વૉચ લિસ્ટ', liveNote: 'ફ્રેમની છબી આગામી સાયકલમાં નવી હેડલાઇન સાથે બનશે.', previewOnly: 'પ્રીવ્યૂ',
    kShort: 'J/K પસંદ · A મંજૂર · R નામંજૂર · E એડિટ', sel: 'પસંદ', ago: 'પહેલાં', now: 'હમણાં', mins: 'મિનિટ', spread: 'નીચો–ઊંચો', trend: 'ટ્રેન્ડ', accessNote: 'રોલ: ',
  },
  en: {
    brandSub: 'Kalavad Control Room', signIn: 'Sign in', email: 'Email', password: 'Password', signOut: 'Sign out', loginSig: 'Kalavad <em>Newsroom</em>', standby: 'STANDBY · AWAITING SIGNAL',
    loginLead: 'Approve drafts, polish captions, run reels and mandi rates — from one control room.', loginNote: 'Only accounts created by an admin can sign in.',
    dashboard: 'Dashboard', drafts: 'Draft queue', create: 'Create Post', reels: 'Reels', ads: 'Ads', keywords: 'Villages & keywords', mandi: 'Mandi rates', users: 'Users', settings: 'Settings', activity: 'Activity', watcher: 'Watcher health', radar: 'Google Location Traffic', social: 'Social Media', livePv: 'Live preview',
    gNews: 'Newsroom', gData: 'Data', gAdmin: 'Admin', menu: 'Menu', home: 'Home',
    nocontent: 'No news content (detected)', draft: 'Draft', approved: 'Ready', rejected: 'Rejected', published: 'Posted', all: 'All',
    approve: 'Approve · ready to post', reject: 'Reject', toDraft: 'Back to draft', save: 'Save', edit: 'Edit', markPublished: 'Mark published',
    aiTitle: 'AI write', aiGen: '✨ Make detailed post', aiTyping: 'AI is typing…', aiSkip: 'click to finish instantly',
    mTitle: 'Photo / video', mUpload: 'Replace photo/video', mRemake: 'Remake photo with AI', mOrig: 'Restore original', mUse: 'Use this photo', mKeep: 'Keep current', mAgain: 'Try another',
    mStep1: 'Reading the story facts…', mStep2: 'Planning a rural Gujarat scene…', mStep3: 'Rendering a realistic Indian photo…', mStep4: 'Almost there…',
    mPending: 'Applying new media · frame updates in ~5–10 min', mApplied: 'Your chosen media is on this post', mBad: 'Image must be at least 400×240 (not a thin strip)', mBig: 'File too large (max 50 MB)', mType: 'Only JPG/PNG/WebP photos or MP4/MOV/WebM videos',
    mUploading: 'Uploading…', mReverted: 'Original photo restored', mSaved: 'Saved · the pipeline re-renders the frames and reel', mPreview: 'AI photo preview', mHint: 'Used for post slide 1, the reel frame and future reels. Photos stay rural Gujarat / India.',
    layTitle: 'Post layout', layHint: 'Put 1, 2, 3 or 4 photos on slide 1. Change, remake with Deep, swap, and crop each slot.',
    lay1: '1 Photo', lay2: '2 Photos', lay3: '3 Photos', lay4: '4 Photos',
    slotN: 'Photo', slotChange: 'Change photo', slotRemake: 'Deep, make this photo?', slotSwap: 'Swap order', slotFocusX: 'Horizontal', slotFocusY: 'Vertical', slotZoom: 'Zoom', slotEmpty: 'No photo yet',
    slidesLegend: '① photo poster · ② detailed story', aiExpand: 'Expand', aiShort: 'Shorter', aiFormal: 'News tone', aiTags: 'Redo hashtags', aiEn: 'Heading → English', aiUndo: 'Undo', aiWorking: 'AI is writing…', aiDone: 'Caption ready — review, then save', aiHint: 'Written only from the story facts. Read it before saving.', aiThin: 'Source is thin, so the caption is kept short', aiLimit: 'Too many requests — try again shortly', aiCredits: 'Gemini prepaid credits are depleted — try again after topping up', aiDown: 'AI is unavailable right now', aiCopy: 'Copy', aiNoView: 'AI is for editors/admins only',
    regenFrame: 'Regenerate frame', regenText: 'Regenerate text', igDemo: 'Upload to Instagram', headline: 'Headline', summary: 'Summary', caption: 'Caption', hashtags: 'Hashtags',
    s2Title: 'Slide 2 · detailed story', s2Hint: 'Edit here — the Slide 2 preview updates at once.', s2Kicker: 'Slide 2 title', s2Head: 'Slide 2 headline', s2Points: 'Points', s2Add: 'Add point', s2Chips: 'Keyword tags', s2ChipsPh: 'Kalavad, farmer, ...', s2Footer: 'Footer line', s2Reset: 'Restore derived copy',
    deepPhoto: 'Deep ફોટો બનાવી દે?', deepCopy: 'Deep લખાણ બનાવી દે?', deepReel: 'Deep ઓડિયો + રીલ બનાવી દે?', deepUpdate: 'Deep અપડેટ કરી દે?',
    deepSent: 'Request sent to Deep — Deep is preparing the post and it will update shortly...',
    deepDone: 'Deep updated the post.', deepFail: 'The Deep request did not finish.', deepNews: 'Deep is fetching the latest news...',
    kalavadOnly: 'Kalavad only', search: 'Search…', viewOnly: 'View-only access', pendingSync: 'Goes to the portal on the next cycle (≤ 10 min)', synced: 'In sync with portal',
    draftsWaiting: 'Drafts waiting', approvedToday: 'Approved today', reelsKpi: 'Reels', lastSync: 'Last sync', latestRates: 'Mandi rates', recent: 'Recent activity', onDeck: 'On deck', published2: 'Published', rejected2: 'Rejected', stories: 'Stories', srcOk: 'Sources healthy',
    openPortal: 'Portal', villages: 'Kalavad taluka villages', addVillage: 'Add village', watchKw: 'Extra watch keywords', addKw: 'Add keyword', en: 'English name', gu: 'Gujarati name',
    role: 'Role', addUser: 'Add user', resetPw: 'Reset password', del: 'Delete', name: 'Name', brand: 'Brand', pipeline: 'Pipeline', sources: 'Sources', sync: 'Sync history',
    commodity: 'Commodity', min: 'Min', max: 'Max', unit: 'Unit', arrival: 'Arrival', noData: 'Nothing yet', hide: 'Hide', show: 'Show',
    editorNeeded: 'Needs the editor or admin role', adminOnly: 'Admins only', open: 'Open', source: 'Original report', publicPage: 'Portal page', queued: 'Queued — runs on the next cycle',
    swipe: 'swipe', undo: 'Undo', cmdHint: 'Search commands…', cmdPlace: 'Search pages, drafts or actions…', cmdNav: 'Go to', cmdAct: 'Actions', cmdDrafts: 'Drafts', toggleLang: 'Switch language (GU ↔ EN)', refresh: 'Refresh',
    yourAccess: 'Your access', aRead: 'See everything', aApprove: 'Approve / reject / edit drafts', aManage: 'Users, villages, settings', healthy: 'Healthy', stale: 'Stale', error: 'Error', off: 'Off',
    onAirOk: 'Watcher is live', onAirStale: 'Watcher is slow', syncGap: 'Gap between syncs (min)', watching: 'Watch list', liveNote: 'The frame image re-renders with the new headline on the next cycle.', previewOnly: 'Preview',
    kShort: 'J/K select · A approve · R reject · E edit', sel: 'selected', ago: 'ago', now: 'just now', mins: 'min', spread: 'Min–max', trend: 'Trend', accessNote: 'Role: ',
  },
};
let lang = localStorage.getItem('att-lang') || 'gu';
const t = (k) => T[lang][k] ?? T.en[k] ?? k;

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => decodeHtmlEntities(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mins = (d) => (d ? Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000)) : null);
const ago = (d) => { const m = mins(d); if (m === null) return '—'; if (m < 1) return t('now'); if (m < 60) return `${m}m`; const h = Math.round(m / 60); return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`; };
const fmt = (d) => (d ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(d)) + ' IST' : '—');
const istMidnight = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value])); return new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - 5.5 * 3600e3).toISOString(); };
const tick = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
const P = {
  dashboard: '<path d="M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z"/>', drafts: '<path d="M4 4h16v12H5.17L4 17.17zM8 8h8M8 12h5"/>',
  create: '<path d="M12 5v14M5 12h14"/>', image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m21 16-5-5-4 4-2-2-5 5"/>',
  reels: '<path d="M4 4h16v16H4zM4 9h16M9 4l3 5M15 4l3 5M10 13v5l4-2.5z"/>', keywords: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  mandi: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>', social: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/>', radar: '<path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="10" r="2.5"/>', watcher: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', ads: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  wand: '<path d="m15 4 5 5L9 20H4v-5zM13 6l5 5"/>', ig: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/>', pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>', menu: '<path d="M4 7h16M4 12h16M4 17h10"/>', swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>', heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.2A8 8 0 1 1 21 12z"/>', send: '<path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>', bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>', bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
};
const ic = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;
function toast(msg, kind = 'ok', act) {
  const el = document.createElement('div'); el.className = `toast ${kind}`; el.innerHTML = `<span>${esc(msg)}</span>${act ? `<button>${esc(act.label)}</button>` : ''}`;
  if (act) el.querySelector('button').addEventListener('click', () => { act.fn(); el.remove(); });
  $('#toasts')?.appendChild(el); setTimeout(() => el.classList.add('out'), act ? 6000 : 3200); setTimeout(() => el.remove(), act ? 6500 : 3700);
}
const isIgPublished = (p) => !!p && (p.status === 'published' || !!p.ig_media_id || !!p.ig_published_at);
const statusChip = (s) => `<span class="chip st-${esc(s)}">${esc(t(s))}</span>`;
// broken images: swap to the story photo once, then show the "NO PHOTO" slate
document.addEventListener('error', (e) => { const im = e.target; if (im?.tagName !== 'IMG' || !im.closest('.trk,.dm')) return; if (im.closest('.trk') && /\/frames\//.test(im.getAttribute('src') || '')) { void recoverSlide(im); return; } if (!im.dataset.pend) { im.dataset.pend = '1'; im.src = PENDING_FRAME; } else im.classList.add('broken'); }, true);   // never the raw story photo: branded placeholder
// ripple micro-interaction on every button
document.addEventListener('pointerdown', (e) => { const b = e.target.closest?.('.btn'); if (!b || b.disabled) return; const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) / 2; const d = document.createElement('span'); d.className = 'ripple'; d.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`; b.appendChild(d); setTimeout(() => d.remove(), 650); });
function countUp(el) {
  const to = Number(el.dataset.count || 0); if (REDUCED || to === 0) { el.textContent = to; return; }
  const t0 = performance.now(), dur = 900 + Math.min(to, 300) * 2; const step = (n) => { const k = Math.min(1, (n - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 4))); if (k < 1 && el.isConnected) requestAnimationFrame(step); }; requestAnimationFrame(step);
}

// ---------- state ----------
const S = { session: null, me: null, route: 'dashboard', drafts: { status: 'draft', kalavad: true, q: '' }, list: [], sel: null, cache: {}, timers: [], lastScan: null };
const can = { edit: () => ['admin', 'editor'].includes(S.me?.role), admin: () => S.me?.role === 'admin' };
// "Share mandi rates" panel: its own lazy bundle (satori + fonts are ~2 MB, loaded only on the Mandi page)
const MS_URL = new URL('mandi-share.js?v=ms4', import.meta.url).href;
async function mandiShare(el, o) { if (!el) return; try { const m = await import(/* @vite-ignore */ MS_URL); m.mountMandiShare(el, { sb, esc, toast, can, lang: () => lang, brand: { handle: '@at_this_time_kalavad' }, ...o }); } catch (e) { console.error('mandi share', e); el.innerHTML = ''; } }
let RM = null; const rm = () => (RM ||= reelMaker({ sb, $, $$, esc, toast, ic, can, L: () => lang, fmt, ago, callAI, callAturBridge, aturWatch, startAturWatch, trackDeepRequest, ackDeepRequest, dropDeepRequest, paintDeepNotices, openIgReel: (id, cap, extra) => ig().openReel(id, cap, extra) }));   // select posts -> reel request
let VAL = null; const val = () => (VAL ||= validationModule({ sb, esc, ic, toast, L: () => lang }));   // news validation analyzer (no-content tab)
let AD = null; let PROMO = null; const promo = () => (PROMO ||= promoModule({ sb, $, $$, esc, toast, ic, can, L: () => lang }));   // Include promotion (per-post ad)
let SM = null; const social = () => (SM ||= socialModule({ sb, $, $$, esc, toast, ic, can, L: () => lang }));   // Social Media tab (tracked accounts + keywords)
let RD = null; const radar = () => (RD ||= radarModule({ sb, $, $$, esc, toast, ic, can, L: () => lang }));   // Google Location Traffic (local radar leads)
const ads = () => (AD ||= adsModule({ sb, $, $$, esc, toast, ic, can, L: () => lang, fmt, ago, renderView: () => renderView(), openPost: (id) => openPost(id) }));   // Ads (footer campaigns)
let LV = null; const lv = () => (LV ||= liveModule({ sb, $, $$, esc, ic, L: () => lang, timers: S.timers, onRefetch: () => refetchView() }));   // live-data bar: Refetch, last updated, no-news / scraper-down popup
let IG = null; const ig = () => (IG ||= instagramPublish({ sb, $, esc, toast, ic, can, L: () => lang, supabaseUrl: SUPABASE_URL, publishableKey: SUPABASE_PUBLISHABLE_KEY }));   // manual Instagram Graph publish (dry-run unless confirmed + secrets)
let CP = null; const cp = () => (CP ||= createPostModule({ sb, $, $$, esc, toast, ic, can, L: () => lang, loadPhotoSafe, openIg: (id, cap) => ig().openPost(id, cap) }));   // Create Post tab
const clearTimers = () => { S.timers.forEach(clearInterval); S.timers = []; aturWatch.timer = 0; };

// ---------- auth ----------
async function boot() {
  document.documentElement.lang = lang;
  const { data } = await sb.auth.getSession(); S.session = data.session;
  sb.auth.onAuthStateChange((_e, s) => { const had = !!S.session; S.session = s; if (!s && had) { S.me = null; mountShell(); } });
  if (S.session) await loadMe();
  S.route = routeFromHash();
  window.addEventListener('hashchange', () => { S.route = routeFromHash(); if (S.me) { closeDrawer(); renderView(); updateNavState(); } });
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', onDeepNoticeOk);
  mountShell();
}
const routeFromHash = () => { const r = (location.hash.slice(2) || 'dashboard').split('?')[0]; return NAV.some((n) => n.k === r) ? r : 'dashboard'; };
async function loadMe() {
  const { data, error } = await sb.from('profiles').select('*').eq('id', S.session.user.id).maybeSingle();
  if (error || !data) { await sb.auth.signOut(); S.session = null; S.me = null; setTimeout(() => toast(lang === 'gu' ? 'આ એકાઉન્ટ માટે રોલ નથી' : 'No role for this account', 'err'), 50); return; }
  S.me = data;
}
const langSwitch = (c = '') => `<div class="lang-switch ${c}"><button type="button" data-lang="gu" class="${lang === 'gu' ? 'on' : ''}">ગુજ</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button></div>`;
function bindLang(root = document) { $$('[data-lang]', root).forEach((b) => b.addEventListener('click', () => { lang = b.dataset.lang; localStorage.setItem('att-lang', lang); document.documentElement.lang = lang; S.cache = {}; mountShell(); })); }
function loginView() {
  document.body.innerHTML = `<div id="toasts"></div><div class="login"><div class="bars"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <section class="login-art"><div class="logo">${logoMarkHTML(esc(t('brandSub')))}</div>
      <div><span class="tally"><i class="dot-live"></i>${esc(t('standby'))}</span><h1 class="sig">${t('loginSig')}</h1><p>${esc(t('loginLead'))}</p></div>
      <div class="lbl">dippaun.github.io / at-this-time-news / kalavad</div></section>
    <section class="login-form"><form id="lf" autocomplete="on">${langSwitch()}
      <h2>${esc(t('signIn'))}</h2><p>${esc(t('loginNote'))}</p>
      <label><span class="lt">${esc(t('email'))}</span><input name="email" type="email" required autocomplete="username" placeholder="name@example.com"></label>
      <label><span class="lt">${esc(t('password'))}</span><input name="password" type="password" required autocomplete="current-password" placeholder="••••••••"></label>
      <button class="btn primary lg" type="submit">${ic('lock')} ${esc(t('signIn'))}</button><p class="err" id="lerr" role="alert"></p></form></section></div>`;
  initGlassFX();
  bindLang();
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = new FormData(e.target); const b = e.target.querySelector('button[type=submit]'); b.disabled = true; $('#lerr').textContent = '';
    const { data, error } = await sb.auth.signInWithPassword({ email: String(f.get('email')).trim(), password: String(f.get('password')) });
    b.disabled = false; if (error) { $('#lerr').textContent = error.message; return; }
    S.session = data.session; await loadMe(); mountShell();
  });
}

// ---------- shell ----------
const NAV = [
  { k: 'dashboard', g: 'gNews' }, { k: 'drafts', g: 'gNews' }, { k: 'create', g: 'gNews', need: 'edit' }, { k: 'reels', g: 'gNews' }, { k: 'ads', g: 'gNews' }, { k: 'watcher', g: 'gNews' }, { k: 'radar', g: 'gNews' }, { k: 'social', g: 'gNews' },
  { k: 'mandi', g: 'gData' }, { k: 'keywords', g: 'gData' },
  { k: 'activity', g: 'gAdmin', need: 'edit' }, { k: 'users', g: 'gAdmin', need: 'admin' }, { k: 'settings', g: 'gAdmin' },
];
const allowed = (n) => !n.need || can[n.need]();
function mountShell() {
  clearTimers(); document.body.classList.remove('noscroll');
  if (!S.session || !S.me) { document.body.innerHTML = ''; return loginView(); }
  if (!allowed(NAV.find((n) => n.k === S.route) || {})) S.route = 'dashboard';
  const items = NAV.filter(allowed);
  const grp = (g) => `<div class="grp"><div class="lbl">${esc(t(g))}</div>${items.filter((n) => n.g === g).map((n) => `<a href="#/${n.k}" data-nav="${n.k}">${ic(n.k)}<span>${esc(t(n.k))}</span>${n.k === 'drafts' ? '<em id="nav-count"></em>' : ''}</a>`).join('')}</div>`;
  const acc = [[true, 'aRead'], [can.edit(), 'aApprove'], [can.admin(), 'aManage']].map(([on, k]) => `<li class="${on ? '' : 'no'}"><i></i>${esc(t(k))}</li>`).join('');
  document.body.innerHTML = `<div id="toasts"></div><div id="modal"></div><div id="ig-modal"></div><div id="pal"></div><div class="scrim" id="scrim"></div>
  <div class="app"><aside class="side" id="side">
      <div class="logo">${logoMarkHTML(esc(t('brandSub')))}</div>
      <nav>${['gNews', 'gData', 'gAdmin'].map(grp).join('')}</nav>
      <div class="access"><div class="lbl">${esc(t('yourAccess'))}</div><ul>${acc}</ul></div>
      <div class="side-foot">${langSwitch()}
        <div class="me"><div class="avatar">${esc((S.me.display_name || S.me.email)[0].toUpperCase())}</div><div><b>${esc(S.me.display_name || S.me.email)}</b><small>${esc(S.me.email)}</small></div><span class="role r-${esc(S.me.role)}">${esc(S.me.role)}</span></div>
        <button class="btn" id="out">${ic('logout')} ${esc(t('signOut'))}</button></div></aside>
    <main><header class="top"><button class="iconbtn" id="burger" aria-label="menu">${ic('menu')}</button>
        <div class="ttl"><div class="crumb"><span class="k-mob-brand"><img src="/at-this-time-news/brand/atm-logo.png" alt="AT THIS TIME MEDIA"></span><span class="k-crumb-txt">KALAVAD · કાલાવડ</span></div><h1 id="title"></h1></div>
        <div class="top-r">${radarHudHTML()}<div class="tc"><small>IST</small><span id="clock">${tick()}</span></div>
          ${scrapePillHTML(lang)}
          <button class="cmdk" id="cmdk" aria-label="command palette">${ic('search')}<span>${esc(t('cmdHint'))}</span><span class="kbd">Ctrl K</span></button>
          ${can.edit() ? `<button class="btn atur-top" id="atur-fetch" type="button">${ic('wand')} <span>Deep તાજા સમાચાર લાવો</span></button>` : ''}</div></header>
      <div id="deep-notice-host"></div>
      ${lv().barHTML()}
      <div class="ticker" id="ticker"><div class="onair">${eqHTML()} ON AIR</div><div class="tk"><div class="tk-run" id="tkrun"></div></div></div>
      <section id="view" class="view"></section></main></div>
  <nav class="tabbar">${[['dashboard', 'home'], ...(can.edit() ? [['create', 'create']] : []), ['drafts', 'drafts'], ['reels', 'reels'], ['ads', 'ads'], ...(can.edit() ? [] : [['mandi', 'mandi']])].map(([k, l]) => `<a href="#/${k}" data-nav="${k}">${ic(k)}<span>${esc(t(l === 'drafts' ? 'draft' : l === 'home' ? 'home' : k))}</span>${k === 'drafts' ? '<em id="tab-count"></em>' : ''}</a>`).join('')}<button id="tabmenu">${ic('menu')}<span>${esc(t('menu'))}</span></button></nav>`;
  bindLang(); updateNavState();
  $('#out').addEventListener('click', async () => { await sb.auth.signOut(); S.session = null; S.me = null; mountShell(); });
  initGlassFX(); setGlassRoute(S.route);
  $('#burger').addEventListener('click', openDrawer); $('#tabmenu').addEventListener('click', openDrawer); $('#scrim').addEventListener('click', closeDrawer); $('#cmdk').addEventListener('click', openPalette);
  $('#atur-fetch')?.addEventListener('click', async () => {
    const btn = $('#atur-fetch'); if (!btn || btn.disabled) return;
    btn.disabled = true; const sp = $('span', btn); const orig = sp ? sp.textContent : '';
    if (sp) sp.textContent = lang === 'gu' ? 'Deep ને મોકલી રહ્યા છીએ…' : 'Sending to Deep…';
    const pendingId = 'pending-fetch-' + Date.now();
    trackDeepRequest({ id: pendingId, action: 'fetch_news', status: 'queued' });
    try {
      const j = await callAturBridge({ action: 'fetch_news' });
      dropDeepRequest(pendingId);
      if (j.request_id) trackDeepRequest({ id: j.request_id, action: 'fetch_news', status: 'queued' });
      startAturWatch();
      paintDeepNotices();
    } catch (e) {
      dropDeepRequest(pendingId);
      trackDeepRequest({ id: 'err-fetch-' + Date.now(), action: 'fetch_news', status: 'failed', result_note: e?.message || String(e) });
    } finally {
      if (sp) sp.textContent = orig; btn.disabled = false;
    }
  });
  S.timers.push(setInterval(() => { const c = $('#clock'); if (c) c.textContent = tick(); paintScrapePill(document, lang, S.lastScan); }, 1000));
  paintScrapePill(document, lang, S.lastScan);
  void refreshLastScan();
  S.timers.push(setInterval(refreshLastScan, 60000));
  S.timers.push(setInterval(refreshBadges, 60000));
  refreshBadges(); loadTicker(); renderView(); lv().mount(); startLiveSync();
  S.timers.push(setInterval(() => { if (['dashboard', 'watcher'].includes(S.route) && !$('#modal')?.innerHTML) refetchView(); }, 60000));   // read-only tabs also refresh themselves every 60s
  void hydrateAtur(document);
}
const openDrawer = () => { $('#side')?.classList.add('open'); $('#scrim')?.classList.add('on'); };
const closeDrawer = () => { $('#side')?.classList.remove('open'); $('#scrim')?.classList.remove('on'); };
function updateNavState() { setGlassRoute(S.route); $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === S.route)); const h = $('#title'); if (h) h.textContent = t(S.route); }
const kHead = (q) => q.eq('active', true);
async function refreshLastScan() {
  try { S.lastScan = await fetchLastScan(sb); } catch (e) { console.warn('last scan', e); }
  paintScrapePill(document, lang, S.lastScan);
}
async function refreshBadges() {
  const { count } = await sb.from('posts').select('id, stories!inner(kalavad)', { count: 'exact', head: true }).eq('status', 'draft').eq('active', true).eq('stories.kalavad', true).is('ig_media_id', null).is('ig_published_at', null).gte('stories.published_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString());
  S.cache.draftCount = count ?? 0; ['nav-count', 'tab-count'].forEach((id) => { const n = $('#' + id); if (n) n.textContent = count || ''; });
}
/** Newest-first by the date each card shows (story publish time, else the post's created_at). */
const postTs = (p) => new Date(p?.story?.published_at || p?.created_at || 0).getTime() || 0;
const byNewestPost = (a, b) => postTs(b) - postTs(a) || (new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()) || (b.id - a.id);
/** Fetch a pool ordered by the story's published_at (server side) plus one ordered by created_at (covers rows whose
 *  story has no published_at), merge, then sort client-side by postTs so the order is deterministic. */
async function fetchNewestPosts(build, pool, keep) {
  const [a, b] = await Promise.all([
    build().order('published_at', { referencedTable: 'story', ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(pool),
    build().order('created_at', { ascending: false }).limit(pool),
  ]);
  if (b.error && a.error) return { data: null, error: b.error };
  const seen = new Map();
  for (const r of [a, b]) if (!r.error) for (const row of r.data || []) seen.set(row.id, row);
  return { data: [...seen.values()].sort(byNewestPost).slice(0, keep), error: null };
}
async function loadTicker() {
  const { data } = await fetchNewestPosts(() => sb.from('posts').select('id, headline, created_at, story:stories!inner(kalavad, published_at)').eq('active', true).eq('story.kalavad', true).neq('status', 'rejected'), 60, 14);
  const run = $('#tkrun'); if (!run) return;
  const items = (data || []).map((p) => `<span class="tk-i" data-open="${p.id}"><small>${esc(ago(p.story?.published_at || p.created_at))}</small>${esc(p.headline)}</span>`).join('');
  run.innerHTML = items ? items + items : `<span class="tk-i">STANDBY · ${esc(t('noData'))}</span>`;
  $$('[data-open]', run).forEach((el) => el.addEventListener('click', () => openPost(Number(el.dataset.open))));
  run.style.animationDuration = Math.max(40, (data?.length || 4) * 9) + 's';
}

// ---------- view router ----------
/** Refetch: re-pull the current tab + badges + ticker from Supabase in place (no page reload, scroll position kept). */
async function refetchView(o = {}) {
  const y = window.scrollY; S.cache = {}; S.silentList = !!o.live;
  await Promise.allSettled([refreshBadges(), loadTicker(), renderView({ silent: true })]);
  S.silentList = false;
  window.scrollTo(0, y);
}

// ---------- live DB sync ----------
// Supabase Realtime streams changes on posts / reels / reel_requests (all three are in the supabase_realtime publication),
// so the dashboard, drafts tabs, counts and reels update as soon as the pipeline, the Instagram publisher or another editor
// writes to the DB. A 45s poll is the fallback when the socket is down or the tab was in the background.
const LIVE = { ch: null, deb: null, pending: false, state: 'off', last: 0 };
const modalOpen = () => !!($('#modal')?.innerHTML.trim() || $('#ig-modal')?.innerHTML.trim() || $('#pal')?.innerHTML.trim());
function viewBusy() {
  if (modalOpen()) return true;                       // never disturb an open editor sheet / dialog
  if (S.route === 'create') return true;              // never wipe a Create Post form in progress
  const a = document.activeElement;
  if (a && $('#view')?.contains(a) && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return true;
  if ($('#view .atur-note') && $$('#view .atur-note').some((n) => n.value.trim())) return true;   // typed Deep note on a card
  if ($('#view .knob.dragging') || $('#view .pcard.fly-r, #view .pcard.fly-l')) return true;
  return false;
}
async function liveRefresh(force = false) {
  if (!S.me || !S.session) return;
  if (document.visibilityState === 'hidden') { LIVE.pending = true; return; }
  if (!force && viewBusy()) { LIVE.pending = true; await refreshBadges().catch(() => {}); return; }
  LIVE.pending = false; LIVE.last = Date.now();
  const q = $('#q'), hadFocus = q && document.activeElement === q, pos = hadFocus ? q.selectionStart : null;
  await refetchView({ live: true });
  if (hadFocus) { const nq = $('#q'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch {} } }
}
function scheduleLive() { clearTimeout(LIVE.deb); LIVE.deb = setTimeout(() => liveRefresh(), 700); }
function startLiveSync() {
  if (LIVE.ch || !S.me) return;
  try {
    LIVE.ch = sb.channel('kalavad-admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, scheduleLive)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reels' }, scheduleLive)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reel_requests' }, scheduleLive)
      .subscribe((st) => { LIVE.state = st; if (st === 'SUBSCRIBED' && LIVE.last) scheduleLive(); });
  } catch (e) { console.warn('realtime', e); LIVE.ch = null; LIVE.state = 'error'; }
  setInterval(() => { if (LIVE.pending || LIVE.state !== 'SUBSCRIBED' || Date.now() - LIVE.last > 44000) liveRefresh(); }, 45000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') liveRefresh(); });
}
// A deferred refresh runs as soon as the editor closes the sheet.
const _closeModalLive = () => { if (LIVE.pending) setTimeout(() => liveRefresh(), 50); };
async function renderView(o = {}) {
  const v = $('#view'); if (!v) return;
  if (!allowed(NAV.find((n) => n.k === S.route) || {})) S.route = 'dashboard';
  updateNavState(); if (!o.silent) { v.className = 'view'; v.innerHTML = skeleton(S.route); } S.list = [];
  const my = ++S.rv;
  try { await VIEWS[S.route](v, () => my === S.rv); } catch (e) { if (my === S.rv) v.innerHTML = `<div class="panel empty">${esc(e.message || e)}</div>`; }
  if (my === S.rv) { if (!o.silent) { void v.offsetWidth; v.classList.add('enter'); } $$('[data-count]', v).forEach(countUp); if (!o.silent) window.scrollTo(0, 0); }
}
S.rv = 0;
function skeleton(r) {
  if (r === 'dashboard') return `<div class="skk">${'<div class="sk kpi"></div>'.repeat(4)}</div><div class="sk" style="min-height:300px"></div>`;
  if (r === 'drafts' || r === 'reels') return `<div class="sk" style="min-height:48px"></div><div class="skgrid">${'<div class="sk tall"></div>'.repeat(6)}</div>`;
  return `<div class="sk" style="min-height:360px"></div>`;
}

// ---------- shared pieces ----------
/** The Instagram post is exactly 2 slides: 1 = photo poster (frame_url, or the admin's replacement media until the pipeline re-renders), 2 = detail card (-s4). */
const POSTS = new Map();   // id -> latest post row, so a slide that fails to load can be re-framed with the post's current photo
const detailSlide = (p) => (p.slides || []).find((u) => /-s4\.jpg/.test(u)) || (p.frame_url ? p.frame_url.replace(/(-v\d+)\.jpg$/, '$1-s4.jpg') : null);
/** The photo the poster should carry when the pipeline has not re-rendered it yet (a replaced photo), else null. */
const overridePhoto = (p) => { const mo = p.media_override; if (!mo || !mo.url) return null; return mo.kind === 'video' ? mo.poster || null : mo.url; };
/** Drafts may only show an editor-chosen override or a generated ai-ref / post-media photo. Never a raw third-party story.image_url. */
const ownDraftPhoto = (u) => !!u && /\/storage\/v1\/object\/public\/post-media\//.test(u) && !/\/storage\/v1\/object\/public\/social-media\//.test(u);
const draftPhoto = (p) => overridePhoto(p) || (ownDraftPhoto(p?.story?.image_url) ? p.story.image_url : null);
const posterLayoutOf = (p) => {
  const fallback = draftPhoto(p) || '';
  const raw = p?.poster_layout;
  const count = [1, 2, 3, 4].includes(Number(raw?.count)) ? Number(raw.count) : 1;
  const slots = [];
  for (let i = 0; i < count; i++) {
    const s = raw?.slots?.[i] || {};
    slots.push({ url: s.url || (i === 0 ? fallback : ''), fx: Number(s.fx ?? 50), fy: Number(s.fy ?? 38), zoom: Number(s.zoom ?? 1) });
  }
  return { count, slots };
};
const layoutKey = (lay) => JSON.stringify({ count: lay.count, slots: lay.slots.map((s) => [s.url, s.fx, s.fy, s.zoom]) });
function postVideoHtml(p) {
  const url = p?.video_url || (p?.media_override?.kind === 'video' ? p.media_override.url : '');
  if (!url) return '';
  const yt = String(url).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  const poster = p.video_poster || p.media_override?.poster || '';
  const label = lang === 'gu' ? 'વિડિયો પ્રિવ્યૂ' : 'Video preview';
  if (yt) return `<div class="pv-video"><div class="lbl">${label}</div><iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}" title="video" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
  return `<div class="pv-video"><div class="lbl">${label}</div><video controls playsinline preload="metadata" poster="${esc(poster)}" src="${esc(url)}"></video></div>`;
}
const mediaPending = (p) => { const mo = p.media_override; return !!(mo && mo.url && p.media_applied !== mo.at); };
/** Slide 1 = the AT THIS TIME KALAVAD photo poster, slide 2 = the detail card: always exactly these 2 slides, never a raw photo.
 *  While a replaced photo is not in a deployed poster yet, slide 1 starts as the branded placeholder and is re-framed client-side
 *  (admin-src/poster-frame.js: the new photo inside the same poster frame) by hydrateReframes. */
const frameList = (p) => { POSTS.set(p.id, p); return [mediaPending(p) ? PENDING_FRAME : p.frame_url || PENDING_FRAME, detailSlide(p) || PENDING_FRAME]; };
/** DYNAMIC slides: every Kalavad news post (all tabs, dashboard, editor) is drawn LIVE in the browser from its DB row (headline, summary, photo /
 *  replaced media) + the promotion band the DB gives it right now (public.post_bands: per-post pick > none > default). Same layout as the server
 *  (lib/atm-layout.mjs via poster-frame.js), so a promotion change, a deleted campaign or a new draft shows on every card at once: no static JPG,
 *  no export wait, no 404 for a revision the deploy has not published yet. Mandi cards (own creative) and non-Kalavad posts keep their files. */
const isDyn = (p) => !!p && !/^mandi/.test(p.template || '') && p.story?.kalavad !== false;
const DYN_BLANK = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#D9D9D9"/><rect y="610" width="1080" height="740" fill="#DF0909"/><rect x="46" y="84" width="988" height="1000" rx="40" fill="#fff"/><rect x="105" y="190" width="890" height="420" rx="18" fill="#ECECEC"/></svg>');
const dynCache = new Map(); let dynChain = Promise.resolve();
const dynQueue = (fn) => { const r = dynChain.then(fn); dynChain = r.catch(() => {}); return r; };
const dynPhoto = (p, img) => (img?.dataset.photo !== undefined ? img.dataset.photo || null : draftPhoto(p));
const dynLayout = (p, img) => { if (img?.dataset.layout) { try { return JSON.parse(img.dataset.layout); } catch { /* stored row */ } } return posterLayoutOf(p); };
function drawDyn(p, n, band, photoUrl, layout) {
  const when = p.story?.published_at || p.created_at, loc = p.location || p.story?.place || 'કાલાવડ';
  const lay = layout || posterLayoutOf(p);
  const k = [p.id, n, p.headline, n === 2 ? JSON.stringify([p.story?.publisher || '', p.summary || '', p.story?.body || '', p._s2 !== undefined ? p._s2 : p.slide2 || null, p.caption_parts || null, p.keywords || [], p.keyword || '']) : (n === 1 ? layoutKey(lay) : photoUrl), band || '-', loc, when].join('|');
  if (dynCache.has(k)) return dynCache.get(k);
  const job = dynQueue(async () => {
    const m = await import(/* @vite-ignore */ PF_URL);
    let blob;
    if (n === 1) {
      const photos = await Promise.all(lay.slots.map((s) => (s.url ? loadPhotoSafe(s.url) : Promise.resolve(null))));
      if (lay.count === 1 && !photos[0] && photoUrl) photos[0] = await loadPhotoSafe(photoUrl);
      blob = await m.composeAtm({ photo: photos[0], photos, photoCount: lay.count, slots: lay.slots, headline: p.headline, location: loc, publishedAt: when, bandUrl: band, handle: KALAVAD_BRAND.handle });
    } else blob = await m.composeAtmDetail({ headline: p.headline, summary: p.summary, body: p.story?.body, keywords: p.keywords, tag: p.keyword, location: loc, publishedAt: when, bandUrl: band, handle: KALAVAD_BRAND.handle, slide2: p._s2 !== undefined ? p._s2 : p.slide2, caption_parts: p.caption_parts, source: p.story?.publisher || '' });
    return URL.createObjectURL(blob);
  });
  dynCache.set(k, job); job.catch(() => dynCache.delete(k)); return job;
}
async function paintDyn(img) {
  const p = POSTS.get(Number(img.dataset.post)); if (!p || !img.isConnected) return;
  let band = img.dataset.band;
  if (band === undefined) { if (promo().bandFor(p.id) === undefined) await promo().loadBands([p.id]).catch(() => {}); band = promo().bandFor(p.id) || ''; img.dataset.band = band; }
  const n = Number(img.dataset.dyn), lay = n === 1 ? dynLayout(p, img) : null, ph = n === 1 ? (lay.slots[0]?.url || dynPhoto(p, img)) : dynPhoto(p, img), tag = band + '|' + (img.dataset.photo ?? '') + '|' + (img.dataset.hl || '') + '|' + (lay ? layoutKey(lay) : '') + '|' + (n === 2 ? JSON.stringify(p._s2 !== undefined ? p._s2 : p.slide2 || null) : '');
  if (img.dataset.painted === tag) return; img.dataset.painting = tag;
  try {
    // Slide 1 with no photo URL in the DB (e.g. a stock photo baked into the server poster by Atur): show the saved poster itself
    // instead of redrawing the red branded slate. A saved browser-composed Slide 1 (slideBlobUrls) wins.
    if (n === 1 && lay.count === 1 && !ph && img.dataset.photo === undefined && !img.dataset.hl && !img.dataset.layout) {
      const saved = slideBlobUrls.get(p.id) || (p.frame_url && /^https?:/.test(p.frame_url) ? p.frame_url : null);
      if (saved && await loads(saved)) { if (img.isConnected && img.dataset.painting === tag) { img.src = saved; img.dataset.painted = tag; img.classList.remove('broken'); } return; }
    }
    const u = await drawDyn(img.dataset.hl ? { ...p, headline: img.dataset.hl } : p, n, band || null, ph, lay);
    if (img.isConnected && img.dataset.painting === tag) { img.src = u; img.dataset.painted = tag; img.classList.remove('broken'); }
  } catch (e) { console.warn('dynamic slide', p.id, n, e?.message || e); }
}
const dynIO = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { dynIO.unobserve(e.target); void paintDyn(e.target); } }), { rootMargin: '600px 600px' }) : null;
function hydrateDyn(scope) {
  const imgs = $$('img[data-dyn]', scope || document); if (!imgs.length) return;
  const need = [...new Set(imgs.map((i) => Number(i.dataset.post)).filter((id) => promo().bandFor(id) === undefined))];
  (need.length ? promo().loadBands(need).catch(() => {}) : Promise.resolve()).then(() => imgs.forEach((i) => { if (i.dataset.painted) return; if (dynIO && !i.closest('#modal')) dynIO.observe(i); else void paintDyn(i); }));
}
/** Repaint one dynamic slide with a new band / photo / headline (editor). */
function repaint(img, o = {}) { if (!img?.dataset.dyn) return; if ('band' in o) img.dataset.band = o.band || ''; if ('photo' in o) img.dataset.photo = o.photo || ''; if ('hl' in o) img.dataset.hl = o.hl || ''; if ('layout' in o) img.dataset.layout = o.layout ? JSON.stringify(o.layout) : ''; delete img.dataset.painted; return paintDyn(img); }
new MutationObserver((ms) => { if (ms.some((m) => m.addedNodes.length)) hydrateDyn(document); }).observe(document.documentElement, { childList: true, subtree: true });
const trk = (p) => { if (isDyn(p)) { POSTS.set(p.id, p); return '<div class="trk">' + [1, 2].map((n) => '<img src="' + DYN_BLANK + '" data-dyn="' + n + '" data-post="' + p.id + '" alt="" draggable="false">').join('') + '</div>'; }
  const f = frameList(p), ph = mediaPending(p) ? overridePhoto(p) : null;
  return '<div class="trk">' + f.map((u, i) => '<img src="' + esc(u) + '" ' + (i === 0 && ph ? 'data-reframe="' + esc(ph) + '" ' : '') + 'data-post="' + p.id + '"' + (i > 0 && u === detailSlide(p) ? ' data-detail="1"' : '') + ' alt="" loading="lazy" draggable="false">').join('') + '</div>'; };
/** Slide not exported yet (the admin sync can point at a newer rev/updated_at than the live deploy, e.g. a post
 *  created or re-rendered after the last export): keep the slide and show the last deployed render of that post
 *  (frames/index.json), else the branded "being prepared" placeholder, so the preview always has poster + detail card. */
let frameIndexP = null;
const frameIndex = () => (frameIndexP ||= fetch(new URL('../../frames/index.json', location.href).href, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {}), () => ({})));
const PENDING_FRAME = new URL('../../admin/frame-pending.jpg', location.href).href;
const loads = (u) => new Promise((res) => { const t = new Image(); t.onload = () => res(t.naturalWidth > 0); t.onerror = () => res(false); t.src = u; });
async function recoverSlide(img) {
  if (img.dataset.recovering) return; img.dataset.recovering = '1';
  const src = img.getAttribute('src') || '';
  const m = src.match(/\/frames\/(kalavad|jasdan)\/(\d+)-\d+-[a-z0-9]+-v\d+(-s4)?\.jpg/);
  if (m) {
    try {
      const prev = (await frameIndex())?.[m[1]]?.[m[2]]?.p;
      if (prev && prev !== src.split('/').pop()) {
        const u = src.replace(/\/frames\/(?:kalavad|jasdan)\/[^/?#]+/, '/frames/' + m[1] + '/' + (m[3] ? prev.replace(/\.jpg$/, '-s4.jpg') : prev));
        if (await loads(u)) {
          const post = POSTS.get(Number(m[2])), ph = !m[3] && post ? overridePhoto(post) : null;   // the old poster carries the OLD photo: put the replaced one into the frame instead
          if (ph) { const fu = await reframe(post, ph, u); img.classList.remove('broken'); if (fu) { img.src = fu; img.dataset.recovered = 'reframed'; } else { img.src = PENDING_FRAME; img.dataset.recovered = 'pending'; } return; }
          img.classList.remove('broken'); img.src = u; img.dataset.recovered = 'prev'; return;
        }
      }
    } catch { /* fall through to the placeholder */ }
    img.classList.remove('broken'); img.src = PENDING_FRAME; img.dataset.recovered = 'pending'; return;
  }
  img.src = PENDING_FRAME; img.dataset.recovered = 'pending';   // never fall back to the raw photo
}
/** The new photo inside the post's own poster frame (client-side, see poster-frame.js). Returns a blob: URL, or null (caller keeps the placeholder). */
const PF_URL = new URL('poster-frame.js?v=pf11', import.meta.url).href
const KALAVAD_BRAND = { brandName: 'AT THIS TIME', brandTag: 'KALAVAD', handle: '@at_this_time_kalavad' };
const GU_DAYS = ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'];
/** The poster's date line (lib/render.tsx dateLine): dd/mm/yyyy + Gujarati weekday, IST, of the story's publish time. */
function posterDate(p) {
  const d = new Date(p.story?.published_at || p.created_at); if (isNaN(d)) return '';
  const x = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'short' }).formatToParts(d).map((q) => [q.type, q.value]));
  return x.day + '/' + x.month + '/' + x.year + ' ' + GU_DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(x.weekday)];
}
const loadImg = (u, cors) => new Promise((res) => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.onload = () => res(im.naturalWidth > 0 ? im : null); im.onerror = () => res(null); im.src = u; setTimeout(() => res(null), 20000); });
/** CORS-safe photo loader for <canvas> compositing: fetch the bytes (Supabase Storage / post-media send ACAO *) and decode a same-origin
 *  blob: URL, so the canvas is never tainted. Falls back to <img crossorigin>, then (no CORS at all) to a plain <img> that is only usable if not drawn. */
const photoBlobUrls = new Map();
async function loadPhotoSafe(u) {
  if (!u) return null;
  if (/^(blob:|data:)/.test(u)) return loadImg(u, false);
  if (photoBlobUrls.has(u)) { const im = await loadImg(photoBlobUrls.get(u), false); if (im) return im; photoBlobUrls.delete(u); }
  try {
    const r = await fetch(u, { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
    if (r.ok) { const b = await r.blob(); if (b.size > 500) { const bu = URL.createObjectURL(b); const im = await loadImg(bu, false); if (im) { photoBlobUrls.set(u, bu); return im; } URL.revokeObjectURL(bu); } }
  } catch { /* CORS or network: try crossorigin <img> */ }
  return loadImg(u, true);
}
const slideBlobUrls = new Map();   // post id -> object URL of the Slide 1 this browser just composed + saved (shown until reload)
const reframed = new Map();
async function baseFor(p, hint) {
  if (hint) return loadImg(hint);
  if (p.frame_url) { const im = await loadImg(p.frame_url); if (im) return im; }
  const prev = (await frameIndex())?.kalavad?.[p.id]?.p;
  return prev ? loadImg(new URL('../../frames/kalavad/' + prev, location.href).href) : null;
}
function reframe(p, photoUrl, baseHint) {
  const key = p.id + '|' + photoUrl; if (reframed.has(key)) return reframed.get(key);
  const job = (async () => {
    try {
      const [base, photo] = await Promise.all([baseFor(p, baseHint), loadPhotoSafe(photoUrl)]); if (!photo) return null;
      const m = await import(/* @vite-ignore */ PF_URL);
      if (m.composeAtm && p.story?.kalavad !== false) {   // Kalavad: rebuild the AT THIS TIME MEDIA poster with the new photo + the post's promotion band
        const band = await promo().state(p.id).then((s) => promo().bandOf(s)).catch(() => null);
        try { const lay = posterLayoutOf({ ...p, poster_layout: p.poster_layout }); if (photoUrl && lay.slots[0]) lay.slots[0].url = photoUrl; const photos = await Promise.all(lay.slots.map((s, i) => (i === 0 ? photo : (s.url ? loadPhotoSafe(s.url) : null)))); return URL.createObjectURL(await m.composeAtm({ photo, photos, photoCount: lay.count, slots: lay.slots, headline: p.headline, location: p.location, publishedAt: p.story?.published_at || p.created_at, bandUrl: band, handle: KALAVAD_BRAND.handle })); } catch (e) { console.warn('poster reframe (atm)', e.message); }
      }
      if (base) { try { return URL.createObjectURL(await m.framePoster({ base, photo, brand: { ...KALAVAD_BRAND, date: posterDate(p) } })); } catch (e) { console.warn('poster reframe (from the last poster)', e.message); } }   // no photo window in the last poster (it was the no-photo card): build the poster from the headline
      return URL.createObjectURL(await m.composePoster({ photo, headline: p.headline, location: p.location, brand: { ...KALAVAD_BRAND, date: posterDate(p) }, seedKey: p.headline + '|' + p.id }));
    } catch (e) { console.warn('poster reframe', e); return null; }
  })();
  reframed.set(key, job); void job.then((r) => { if (!r) reframed.delete(key); }); return job;
}
/** Draft editor: slide 1 is redrawn in the browser with the SAME layout as the server poster (lib/atm-layout.mjs), so the promotion
 *  picked under "Promotion" and headline edits show at once. The deployed poster follows on the next pipeline run. Mandi / Jasdan posts keep their own poster. */
function livePreview(p, carApi) {
  const car = $('#car'), imgs = car ? $$('.trk img[data-dyn]', car) : [];
  if (!imgs.length) return { band() {} };
  let timer = 0;
  const chip = () => { if (!$('.live-chip', car)) car.insertAdjacentHTML('beforeend', '<span class="live-chip">' + esc(t('livePv')) + '</span>'); };
  const bump = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 280); };
  const syncPost = () => {
    const cur = POSTS.get(p.id) || p;
    cur.headline = $('textarea[name=headline]')?.value ?? cur.headline;
    cur.summary = $('textarea[name=summary]')?.value ?? cur.summary;
    if ($('#s2box')) cur._s2 = readSlide2Form();
    POSTS.set(p.id, cur); if (S.curPost?.id === p.id) Object.assign(S.curPost, cur);
    return cur;
  };
  $('textarea[name=headline]')?.addEventListener('input', () => bump(() => { syncPost(); imgs.forEach((im) => repaint(im, { hl: $('textarea[name=headline]').value })); }));
  $('textarea[name=summary]')?.addEventListener('input', () => bump(() => { const cur = syncPost(); if (!cur.slide2 && cur._s2 === undefined) { carApi?.go?.(1); imgs.filter((im) => im.dataset.dyn === '2').forEach((im) => repaint(im)); } }));
  $('#s2box')?.addEventListener('input', () => bump(() => { syncPost(); carApi?.go?.(1); imgs.filter((im) => im.dataset.dyn === '2').forEach((im) => { delete im.dataset.hl; repaint(im); }); }));
  $('#s2box')?.addEventListener('focusin', () => carApi?.go?.(1));
  chip();
  // the promotion picked under "Promotion": both slides repaint at once with that band; the grid cards get it too (promo().setBand)
  return { band(b) { imgs.forEach((im) => repaint(im, { band: b || '' })); } };
}
function hydrateReframes(scope) {
  $$('img[data-reframe]', scope).forEach((img) => {
    const p = POSTS.get(Number(img.dataset.post)), url = img.dataset.reframe; if (!p || img.dataset.rfBusy === url) return; img.dataset.rfBusy = url;
    img.src = PENDING_FRAME; img.dataset.recovered = 'pending';
    void reframe(p, url).then((u) => { if (u && img.isConnected && img.dataset.reframe === url) { img.src = u; img.dataset.recovered = 'reframed'; } });
  });
}
function dropMissingSlides(scope) {
  hydrateReframes(scope);
  $$('.trk img', scope).forEach((img) => {
    if (img.dataset.watched) return; img.dataset.watched = '1';
    const fix = () => { if (img.naturalWidth === 0) void recoverSlide(img); };
    if (img.complete) fix(); else img.addEventListener('error', fix, { once: true });
  });
}
/** Swipeable carousel: arrows, dots, pointer drag. `root` holds .trk; calls onTap if the gesture was a tap. */
function bindCarousel(root, onTap) {
  const tr = $('.trk', root); let n = tr?.children.length || 0; let i = 0; const dots = $$('.dots i', root);
  const go = (k) => { n = tr?.children.length || 0; i = Math.max(0, Math.min(n - 1, k)); tr.style.transform = `translateX(${-i * 100}%)`; dots.forEach((d, j) => d.classList.toggle('on', j === i)); const c = $('.cnt', root); if (c) c.textContent = `${i + 1}/${n}`; };
  $$('[data-car]', root).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); go(i + Number(b.dataset.car)); }));
  let x0 = null, dx = 0, moved = false;
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a')) return; x0 = e.clientX; dx = 0; moved = false; tr.classList.add('drag'); });
  root.addEventListener('pointermove', (e) => { if (x0 === null) return; dx = e.clientX - x0; if (Math.abs(dx) > 6) { moved = true; try { root.setPointerCapture(e.pointerId); } catch {} } if (moved && n > 1) tr.style.transform = `translateX(calc(${-i * 100}% + ${dx}px))`; });
  const end = () => { if (x0 === null) return; tr.classList.remove('drag'); const w = root.clientWidth || 300; if (moved && Math.abs(dx) > w * .15) go(i + (dx < 0 ? 1 : -1)); else go(i); const was = moved; x0 = null; if (!was && onTap) onTap(); };
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', () => { x0 = null; tr.classList.remove('drag'); go(i); });
  go(0);
  return { go };
}
const cnav = () => `<button class="cnav l" data-car="-1" aria-label="prev">${ic('left')}</button><button class="cnav r" data-car="1" aria-label="next">${ic('right')}</button>`;
function miniPost(p) { if (isDyn(p)) { POSTS.set(p.id, p); return `<div class="dm" data-id="${p.id}"><img src="${DYN_BLANK}" data-dyn="1" data-post="${p.id}" alt=""><div class="cap gu">${esc(p.headline)}</div></div>`; }
  const f = frameList(p)[0] || ''; return `<div class="dm" data-id="${p.id}"><img src="${esc(f)}" alt="" loading="lazy"><div class="cap gu">${esc(p.headline)}</div></div>`; }
function auditList(rows) {
  if (!rows.length) return `<div class="empty">${esc(t('noData'))}</div>`;
  const label = (a) => ({ 'post.approved': '✓ approved', 'post.rejected': '✕ rejected', 'post.draft': '↺ back to draft', 'post.published': '★ published', 'post.edit': '✎ edited' }[a] || a);
  return `<ul class="audit">${rows.map((r) => `<li><span class="dot a-${esc(String(r.action).split('.').pop())}"></span><div><b>${esc(label(r.action))}</b> <span class="muted">${esc(r.entity)} #${esc(r.entity_id)}${r.details?.headline ? ` · ${esc(String(r.details.headline).slice(0, 60))}` : ''}${r.details?.en ? ` · ${esc(r.details.en)}` : ''}</span><small class="muted">${esc(r.actor_email || 'pipeline')} · ${fmt(r.at)}</small></div></li>`).join('')}</ul>`;
}
const spark = (vals) => {
  if (vals.length < 2) return `<svg class="spark" viewBox="0 0 92 34"><path d="M2 17H90" stroke-dasharray="3 5" opacity=".5"/><circle cx="90" cy="17" r="3"/></svg>`;
  const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1; const pts = vals.map((v, i) => [2 + (i * 88) / (vals.length - 1), 30 - ((v - lo) / r) * 26]);
  return `<svg class="spark" viewBox="0 0 92 34"><path d="M${pts.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1].toFixed(1)}" r="3"/></svg>`;
};
async function setStatus(id, status, quiet) {
  const { data, error } = await sb.from('posts').update({ status }).eq('id', id).select('id');
  if (error) { toast(error.message, 'err'); return false; }
  if (!data?.length) { toast(t('editorNeeded'), 'err'); return false; }
  if (!quiet) toast(`✓ ${t(status)}`); refreshBadges(); return true;
}

// ---------- views ----------
const srcHealth = (s) => (!s.enabled ? 'o' : !String(s.last_status || '').toLowerCase().startsWith('ok') ? 'r' : (mins(s.last_fetched_at) ?? 9e9) > 720 ? 'a' : 'g');
const VIEWS = {
  async radar(v) { return radar().render(v); },
  async social(v) { return social().render(v); },
  async create(v) { return cp().render(v); },
  async dashboard(v, live) {
    const c = (q) => q.then((r) => r.count ?? 0);
    const head = () => sb.from('posts').select('id, stories!inner(kalavad)', { count: 'exact', head: true }).eq('active', true).eq('stories.kalavad', true);
    const igQueryNow = Date.now();
    const igSince = new Date(igQueryNow - 24 * 3600 * 1000).toISOString();
    const igUntil = new Date(igQueryNow + 5 * 60 * 1000).toISOString();
    const igErrors = [];
    const igBase = () => sb.from('posts').select('*, story:stories!inner(*)').eq('active', true).eq('story.kalavad', true).is('ig_media_id', null).is('ig_published_at', null).neq('id', 7);
    const igData = async (q) => {
      try {
        const r = await q;
        if (r.error) throw new Error(r.error.message || String(r.error));
        if (!Array.isArray(r.data)) throw new Error('Invalid response');
        return r.data;
      } catch (e) { igErrors.push(e?.message || String(e)); return []; }
    };
    const igApproved = async () => {
      const rows = [], size = 500;
      for (let from = 0; ; from += size) {
        const page = await igData(igBase().eq('status', 'approved').gte('story.published_at', igSince).lte('story.published_at', igUntil).order('id', { ascending: true }).range(from, from + size - 1));
        rows.push(...page);
        if (page.length < size) return rows;
      }
    };
    const [draft, today, pub, rej, kst, reels, sync, rates, audit, igApprovedRows, igDraftRows, igStaleRows, igFutureRows, igUndatedRows, igPosted, srcs] = await Promise.all([
      c(head().eq('status', 'draft').is('ig_media_id', null).is('ig_published_at', null).gte('stories.published_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())), c(head().eq('status', 'approved').gte('approved_at', istMidnight())), c(head().or('status.eq.published,ig_media_id.not.is.null,ig_published_at.not.is.null')), c(head().eq('status', 'rejected')),
      c(sb.from('stories').select('id', { count: 'exact', head: true }).eq('kalavad', true)), c(sb.from('reels').select('tag', { count: 'exact', head: true })),
      sb.from('sync_runs').select('*').order('at', { ascending: false }).limit(1).then((r) => r.data?.[0]),
      sb.from('mandi_rates').select('*').eq('yard', 'કાલાવડ').order('date', { ascending: false }).limit(40).then((r) => r.data || []),
      can.edit() ? sb.from('audit_log').select('*').order('at', { ascending: false }).limit(7).then((r) => r.data || []) : Promise.resolve([]),
      igApproved(),
      igData(igBase().eq('status', 'draft').gte('story.published_at', igSince).lte('story.published_at', igUntil).order('id', { ascending: false }).limit(80)),
      igData(igBase().in('status', ['approved', 'draft']).lt('story.published_at', igSince).order('id', { ascending: false }).limit(80)),
      igData(igBase().in('status', ['approved', 'draft']).gt('story.published_at', igUntil).order('id', { ascending: false }).limit(80)),
      igData(igBase().in('status', ['approved', 'draft']).is('story.published_at', null).order('id', { ascending: false }).limit(80)),
      igData(sb.from('posts').select('*, story:stories!inner(*)').eq('story.kalavad', true).or('ig_media_id.not.is.null,ig_published_at.not.is.null').order('ig_published_at', { ascending: false }).limit(12)),
      sb.from('sources').select('enabled,last_status,last_fetched_at').then((r) => r.data || []),
    ]);
    if (!live()) return;
    const ok = srcs.filter((s) => srcHealth(s) === 'g').length, en = srcs.filter((s) => s.enabled).length;
    const sm = mins(sync?.at); const fresh = sm !== null && sm <= 25;
    const rd = rates[0]?.date; const rr = rates.filter((r) => r.date === rd).slice(0, 6);
    const kpi = (cls, label, n, color, sub, href) => `<a class="kpi ${cls}" style="--kc:${color}" href="${href}"><span class="lbl"><i></i>${esc(label)}</span><b data-count="${n}">0</b><span class="sub">${sub}</span></a>`;

    // Real Instagram auto-publisher ordering & hold conditions (mirrors scripts/ig-autopublish.mjs & lib/ig-autopublish.mjs)
    const nowMs = igQueryNow, sinceMs = nowMs - 24 * 3600 * 1000, untilMs = nowMs + 5 * 60 * 1000;
    const igReady = [], igWaiting = [], igHeld = [];
    for (const p of [...igApprovedRows, ...igDraftRows, ...igStaleRows, ...igFutureRows, ...igUndatedRows]) {
      const pubMs = p.story?.published_at ? Date.parse(p.story.published_at) : NaN;
      const in24h = Number.isFinite(pubMs) && pubMs >= sinceMs && pubMs <= untilMs;
      if (p.status === 'draft' && in24h) { igWaiting.push(p); continue; }
      const s1 = String(p.frame_url || '').trim();
      const s2 = Array.isArray(p.slides) ? String(p.slides[0] || '').trim() : '';
      const cap = String(p.caption || p.headline || '').trim();
      const payloadOk = /^https:\/\//i.test(s1) && /^https:\/\//i.test(s2) && Boolean(cap);
      if (in24h && payloadOk) igReady.push(p);
      else igHeld.push({ p, reason: !in24h ? (lang === 'gu' ? '24h+ જૂની' : '>24h window') : (lang === 'gu' ? 'સ્લાઇડ/કૅપ્શન અધૂરું' : 'Missing slide/caption') });
    }
    igReady.sort((a, b) => Number(a.id) - Number(b.id));
    igHeld.sort((a, b) => Number(b.p.id) - Number(a.p.id));
    igWaiting.sort((a, b) => (Date.parse(b.story?.published_at || b.created_at || 0) || 0) - (Date.parse(a.story?.published_at || a.created_at || 0) || 0) || (b.id - a.id));

    const thumbHtml = (p) => {
      POSTS.set(p.id, p);
      const candidates = [...new Set([posterLayoutOf(p).slots[0]?.url, draftPhoto(p), p.story?.image_url, p.frame_url]
        .map((u) => String(u || '').trim())
        .filter((u) => u && !/(?:^|\/)brand\/|atm-logo|frame-pending/i.test(u)))];
      if (!candidates.length) return '<span class="igq-thumb igq-thumb-empty" aria-hidden="true"></span>';
      return '<img class="igq-thumb" src="' + esc(candidates[0]) + '" data-igq-fallbacks="' + esc(JSON.stringify(candidates.slice(1))) + '" alt="" loading="eager" referrerpolicy="no-referrer">';
    };
    const igRow = (p, rankText, badgeCls, badgeText, metaRight = '') => `
      <div class="igq-item" data-id="${p.id}" role="button" tabindex="0">
        <span class="igq-rank ${badgeCls}">${esc(rankText)}</span>
        ${thumbHtml(p)}
        <div class="igq-body">
          <div class="igq-hl gu">${esc(p.headline || p.story?.title || ('#' + p.id))}</div>
          <div class="igq-meta">
            <span class="igq-badge ${badgeCls}">${esc(badgeText)}</span>
            ${p.location ? `<span class="igq-loc">${esc(p.location)}</span>` : ''}
            <span class="igq-time">${esc(fmt(p.ig_published_at || p.story?.published_at || p.created_at))}</span>
          </div>
        </div>
        ${metaRight}
      </div>`;

    const readyRows = igReady.slice(0, 8).map((p, i) => igRow(
      p, '#' + (i + 1), i === 0 ? 'next' : 'queued',
      i === 0 ? (lang === 'gu' ? 'આગળનું (Next)' : 'Next') : (lang === 'gu' ? 'કતારમાં' : 'Queued')
    )).join('');
    const waitRows = igWaiting.slice(0, 6).map((p) => igRow(
      p, '•', 'wait', lang === 'gu' ? 'AI ચકાસણી' : 'AI check'
    )).join('');
    const heldRows = igHeld.slice(0, 4).map(({ p, reason }) => igRow(
      p, '!', 'held', (lang === 'gu' ? 'રોકાયેલ · ' : 'Held · ') + reason
    )).join('');
    const postedRows = igPosted.slice(0, 6).map((p) => {
      return igRow(p, '✓', 'posted', lang === 'gu' ? 'પોસ્ટ થયેલ' : 'Posted');
    }).join('');

    const igQueuePills = `            <div class="igq-pills">
              <span class="igq-pill next">${igReady.length} ${esc(lang === 'gu' ? 'તૈયાર' : 'Ready')}</span>
              <span class="igq-pill wait">${igWaiting.length} ${esc(lang === 'gu' ? 'રાહમાં' : 'Waiting')}</span>
              ${igHeld.length ? `<span class="igq-pill held">${igHeld.length} ${esc(lang === 'gu' ? 'રોકાયેલ' : 'Held')}</span>` : ''}
              <span class="igq-pill posted">${igPosted.length} ${esc(lang === 'gu' ? 'પોસ્ટ થયેલ' : 'Posted')}</span>
            </div>`;
    const igQueueCols = `        <div class="igq-cols">
          <div class="igq-col">
            <div class="igq-sub">${esc(lang === 'gu' ? 'આગળ Instagram પર જનાર (ક્રમ પ્રમાણે)' : 'Going to Instagram Next (Publish Order)')}</div>
            <div class="igq-list">${readyRows || `<div class="igq-empty">${esc(lang === 'gu' ? 'હાલમાં 24h મંજૂર કતારમાં કોઈ પોસ્ટ નથી — AI ચકાસણી પછી સાચા સમાચાર આપમેળે પોસ્ટ થશે' : 'No approved posts in the 24h publish queue — genuine news is posted automatically after the AI check')}</div>`}</div>
            ${waitRows ? `<div class="igq-sub" style="margin-top:14px">${esc(lang === 'gu' ? 'AI ચકાસણી ચાલુ — સાચા સમાચાર હશે તો આપમેળે પોસ્ટ થશે' : 'AI check in progress — genuine news will be posted automatically')}</div><div class="igq-list">${waitRows}</div>` : ''}
            ${heldRows ? `<div class="igq-sub" style="margin-top:14px">${esc(lang === 'gu' ? 'રોકાયેલ / હોલ્ડ' : 'Stopped / Held')}</div><div class="igq-list">${heldRows}</div>` : ''}
          </div>
          <div class="igq-col igq-col-posted">
            <div class="igq-sub">${esc(lang === 'gu' ? 'Instagram પર પોસ્ટ થયેલ' : 'Already Posted on Instagram')}</div>
            <div class="igq-list">${postedRows || `<div class="igq-empty">${esc(lang === 'gu' ? 'હજુ કોઈ Instagram પોસ્ટ રેકોર્ડ નથી' : 'No Instagram posts recorded yet')}</div>`}</div>
          </div>
        </div>`;
    const igQueueError = `<div class="igq-empty" role="alert" style="color:#fda4af;border-color:rgba(251,113,133,0.45);margin-top:12px">${esc(lang === 'gu' ? 'Instagram કતાર લોડ થઈ શકી નથી. કૃપા કરીને ફરી રિફ્રેશ કરો.' : 'Could not load the Instagram queue. Please refresh and try again.')} ${esc(igErrors[0])}</div>`;
    v.innerHTML = `
      <div class="kpis">
        ${kpi('', t('draftsWaiting'), draft, 'var(--amber)', `${ic('drafts')} ${esc(t('kalavadOnly'))}`, '#/drafts')}
        ${kpi('', t('approvedToday'), today, 'var(--green)', `${ic('check')} ${esc(lang === 'gu' ? 'IST આજે' : 'since 00:00 IST')}`, '#/drafts')}
        ${kpi('', t('reelsKpi'), reels, 'var(--violet)', `${ic('reels')} 9:16`, '#/reels')}
        <a class="kpi sync" style="--kc:${fresh ? 'var(--green)' : 'var(--amber)'}" href="#/watcher"><span class="lbl"><i></i>${esc(t('lastSync'))}</span>
          <b id="k-sync" data-at="${esc(sync?.at || '')}">${sm === null ? '—' : sm >= 120 ? Math.round(sm / 60) : sm}<small>${sm === null ? '' : sm >= 120 ? 'h' : 'm'}</small></b>
          <span class="sub"><i class="dot-live ${fresh ? 'g' : 'a'}"></i><span id="k-sync-t">${sync ? esc(fmt(sync.at)) : ''}</span></span></a>
      </div>
      <div class="mini-stats"><div class="ms"><span class="lbl">${esc(t('published2'))}</span><b>${pub}</b></div><div class="ms"><span class="lbl">${esc(t('rejected2'))}</span><b>${rej}</b></div><div class="ms"><span class="lbl">${esc(t('stories'))}</span><b>${kst}</b></div><a class="ms" href="#/watcher"><span class="lbl">${esc(t('srcOk'))}</span><b>${ok}<small class="muted" style="font-size:16px">/${en}</small></b></a></div>

      <div class="panel brk igq-panel">
        <div class="ph igq-ph">
          <div>
            <h3>${esc(lang === 'gu' ? 'Instagram કતાર · હવે પછી' : 'Instagram Queue · On Deck')}</h3>
            ${igErrors.length ? '' : igQueuePills}
          </div>
          <a href="#/drafts" class="link">${esc(t('open'))} →</a>
        </div>
        ${igErrors.length ? igQueueError : igQueueCols}
      </div>

      <div class="grid2"><div class="stack">
        ${can.edit() ? `<div class="panel"><div class="ph"><h3>${esc(t('recent'))}</h3><a href="#/activity" class="link">${esc(t('open'))} →</a></div>${auditList(audit)}</div>` : ''}
      </div><div class="stack">
        <div class="panel"><div class="ph"><h3>${esc(t('latestRates'))} · કાલાવડ</h3><a href="#/mandi" class="link">${esc(t('open'))} →</a></div>
          ${rr.length ? rr.map((r) => { const hi = Number(r.max_price), lo = Number(r.min_price); const w = Math.max(6, (lo / hi) * 100); return `<div class="mr"><div><div class="nm">${esc(r.commodity)}</div><div class="rng" title="${esc(t('spread'))}"><i style="left:${(w).toFixed(0)}%;right:0"></i></div></div><div></div><div class="pr">₹${hi.toLocaleString('en-IN')}<small>₹${lo.toLocaleString('en-IN')} min</small></div></div>`; }).join('') + `<p class="muted small" style="margin:12px 0 0">${esc(rd)} · ${esc(rr[0]?.unit || '')}</p>` : `<div class="empty">${esc(t('noData'))}</div>`}</div>
      </div></div>`;
    $$('.igq-panel img.igq-thumb', v).forEach((img) => img.addEventListener('error', () => {
      let rest = [];
      try { rest = JSON.parse(img.dataset.igqFallbacks || '[]'); } catch { /* no remaining image */ }
      if (rest.length) { const next = rest.shift(); img.dataset.igqFallbacks = JSON.stringify(rest); img.src = next; }
      else { const empty = document.createElement('span'); empty.className = 'igq-thumb igq-thumb-empty'; empty.setAttribute('aria-hidden', 'true'); img.replaceWith(empty); }
    }));
    $$('.dm, .igq-item', v).forEach((el) => el.addEventListener('click', () => openPost(Number(el.dataset.id))));
    const upd = () => { const el = $('#k-sync'); if (!el || !el.dataset.at) return; const m = mins(el.dataset.at); el.innerHTML = `${m >= 120 ? Math.round(m / 60) : m}<small>${m >= 120 ? 'h' : 'm'}</small>`; };
    S.timers.push(setInterval(upd, 20000));
  },

  async drafts(v, live) {
    const f = S.drafts; const tabs = ['draft', 'nocontent', 'approved', 'published', 'rejected', 'all'];
    v.innerHTML = `<div class="toolbar"><div class="tabs">${tabs.map((s) => `<button data-tab="${s}" class="${f.status === s ? 'on' : ''}">${esc(t(s))}<em data-n="${s}"></em></button>`).join('')}</div>
        <div class="tool-r"><label class="switch"><input type="checkbox" id="konly" ${f.kalavad ? 'checked' : ''}><span></span>${esc(t('kalavadOnly'))}</label><input id="q" class="search" placeholder="${esc(t('search'))}" value="${esc(f.q)}"></div></div>
      ${can.edit() ? `<div class="hintbar"><span class="kbd">J</span><span class="kbd">K</span> <span>${esc(lang === 'gu' ? 'પસંદ' : 'select')}</span> <span class="kbd">A</span> <span>${esc(t('approved'))}</span> <span class="kbd">R</span> <span>${esc(t('reject'))}</span> <span class="kbd">E</span> <span>${esc(t('edit'))}</span> <span>${ic('swap')} ${esc(lang === 'gu' ? 'અથવા કાર્ડ સ્લાઇડર સ્વાઇપ કરો' : 'or swipe the slider on a card')}</span></div>` : ''}
      <div id="plist" class="deck"></div>`;
    $$('[data-tab]', v).forEach((b) => b.addEventListener('click', () => { f.status = b.dataset.tab; VIEWS.drafts(v, live); }));
    $('#konly', v).addEventListener('change', (e) => { f.kalavad = e.target.checked; VIEWS.drafts(v, live); });
    let tm; $('#q', v).addEventListener('input', (e) => { clearTimeout(tm); tm = setTimeout(() => { f.q = e.target.value; loadList(); }, 300); });
    const loadCounts = () => tabs.forEach(async (s) => {
      const buildCount = () => {
        let q = sb.from('posts').select('id, story:stories!inner(kalavad, published_at)', { count: 'exact', head: s !== 'all' }).eq('active', true);
        if (f.kalavad) q = q.eq('story.kalavad', true);
        return q;
      };
      let count = null;
      if (s === 'all') {
        // PostgREST cannot combine embedded-story and post columns in one OR filter.
        const since = freshSinceIso(), ids = new Set();
        try {
          const pages = await Promise.all(['all-recent', 'published'].map(async (part) => {
            const found = [];
            for (let from = 0; ; from += 1000) {
              const { data, error } = await tabFilter(buildCount(), part, since).order('id').range(from, from + 999);
              if (error) throw error;
              found.push(...(data || []).map((row) => row.id));
              if (!data || data.length < 1000) break;
            }
            return found;
          }));
          pages.flat().forEach((id) => ids.add(id));
          count = ids.size;
        } catch (e) { toast(e.message || String(e), 'err'); }
      } else {
        ({ count } = await tabFilter(buildCount(), s));
      }
      const el = $(`[data-n="${s}"]` , v);
      if (el) el.textContent = count ?? '';
    });
    async function loadList() {
      if (!S.silentList || !$('#plist .pcard', v)) $('#plist', v).innerHTML = '<div class="sk tall"></div>'.repeat(3);
      const since = freshSinceIso();
      const build = (status = f.status) => {
        let q = sb.from('posts').select('*, story:stories!inner(*)').eq('active', true); if (f.kalavad) q = q.eq('story.kalavad', true);
        q = tabFilter(q, status, since);
        if (f.q) { const k = f.q.replace(/[,()%]/g, ' '); q = q.or('headline.ilike.%' + k + '%,caption.ilike.%' + k + '%'); }
        return q;
      };
      // Up to 120 newest-dated posts: pool of 500 by story published_at + 500 by created_at, merged and sorted by postTs.
      let data, error;
      if (f.status === 'all') {
        const parts = await Promise.all(['all-recent', 'published'].map((part) => fetchNewestPosts(() => build(part), 500, 120)));
        error = parts.find((part) => part.error)?.error || null;
        const merged = new Map();
        parts.forEach((part) => (part.data || []).forEach((row) => merged.set(row.id, row)));
        data = [...merged.values()].sort(byNewestPost).slice(0, 120);
      } else {
        ({ data, error } = await fetchNewestPosts(() => build(), 500, 120));
      }
      if (error) throw error; if (!live()) return;
      S.list = data.map((p) => p.id); await Promise.all([promo().loadBadges(S.list).catch(() => {}), promo().loadBands(S.list).catch(() => {})]); if (!S.list.includes(S.sel)) S.sel = S.list[0] ?? null;
      $('#plist', v).innerHTML = data.length ? data.map(postCard).join('') : `<div class="empty big">${esc(t('noData'))}</div>`;
      $$('.pcard', v).forEach(bindCard); rm().bind(v); selectCard(S.sel, false); hydrateDyn(v); void hydrateAtur(v);
      const om = location.hash.match(/[?&]open=(\d+)/); if (om) { history.replaceState(null, '', '#/drafts'); openPost(Number(om[1])); }   // 'Open in Drafts' from Social Media / Google Location Traffic
      if (can.edit() && !localStorage.getItem('att-railhint')) { $('.rail', v)?.classList.add('hint'); localStorage.setItem('att-railhint', '1'); }
    }
    S.reload = () => { loadList(); loadCounts(); }; S.counts = loadCounts;
    loadCounts(); await loadList();
  },

  async reels(v, live) {
    const R = rm();
    v.innerHTML = `<div id="rq"></div><div id="reel-gallery"></div>`;
    await R.panel($('#rq', v), live); if (!live()) return;
    await R.gallery($('#reel-gallery', v), live);
    void hydrateAtur(v);
  },

  ads: (v, live) => ads().view(v, live),

  async watcher(v, live) {
    const [{ data: src }, { data: runs }, { count: vc }, { count: wc }] = await Promise.all([sb.from('sources').select('*').order('id'), sb.from('sync_runs').select('*').order('at', { ascending: false }).limit(30),
      sb.from('keywords').select('id', { count: 'exact', head: true }).eq('kind', 'village').eq('enabled', true), sb.from('keywords').select('id', { count: 'exact', head: true }).eq('kind', 'watch').eq('enabled', true)]);
    if (!live()) return;
    const S_ = src || [], R = runs || []; const h = { g: 0, a: 0, r: 0, o: 0 }; S_.forEach((s) => h[srcHealth(s)]++);
    const act = S_.length - h.o, pct = act ? Math.round((h.g / act) * 100) : 0; const sm = mins(R[0]?.at); const fresh = sm !== null && sm <= 25;
    const chron = [...R].reverse(); const gaps = chron.slice(1).map((r, i) => Math.round((new Date(r.at) - new Date(chron[i].at)) / 60000));
    const adm = can.admin(); const maxc = Math.max(1, ...S_.map((s) => s.last_count || 0));
    v.innerHTML = `<div class="panel brk banner"><div class="hring" style="--v:${pct}"><b>${pct}%</b></div>
        <div style="flex:1;min-width:220px"><div class="lbl">${esc(t('watcher'))}</div><div class="disp" style="font-size:34px;font-weight:900;line-height:1.1;margin:4px 0">${esc(fresh ? t('onAirOk') : t('onAirStale'))}</div>
          <div class="muted" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><i class="dot-live ${fresh ? 'g' : 'a'}"></i>${esc(t('lastSync'))}: ${sm === null ? '—' : sm + ' ' + t('mins')} · ${R[0] ? esc(fmt(R[0].at)) : ''}</div></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><span class="chip"><i class="led" style="width:8px;height:8px"></i>${h.g} ${esc(t('healthy'))}</span><span class="chip"><i class="led a" style="width:8px;height:8px"></i>${h.a} ${esc(t('stale'))}</span><span class="chip"><i class="led r" style="width:8px;height:8px"></i>${h.r} ${esc(t('error'))}</span></div></div>
      <div class="grid2"><div class="panel"><div class="ph"><h3>${esc(t('sources'))}</h3></div><div class="srcs">${S_.map((s) => { const k = srcHealth(s); return `<label class="src" style="cursor:${adm ? 'pointer' : 'default'}"><i class="led ${k === 'g' ? '' : k}"></i><span><b>${esc(s.name)}</b><small>${esc(s.last_status || '—')} · ${esc(s.last_count ?? 0)} · ${esc(ago(s.last_fetched_at))}</small></span><span class="cbar"><i style="width:${Math.round(((s.last_count || 0) / maxc) * 100)}%"></i></span><span class="switch"><input type="checkbox" data-src="${s.id}" ${s.enabled ? 'checked' : ''} ${adm ? '' : 'disabled'}><span></span></span></label>`; }).join('')}</div></div>
      <div class="stack"><div class="panel"><div class="ph"><h3>${esc(t('sync'))}</h3></div><div class="lbl" style="margin-bottom:8px">${esc(t('syncGap'))}</div>
          <div class="hb">${gaps.map((g) => `<i class="${g <= 15 ? '' : g <= 30 ? 'a' : 'r'}" style="height:${Math.max(8, Math.min(100, (g / 40) * 100))}%" title="${g} min"></i>`).join('') || '<span class="muted">—</span>'}</div>
          <p class="muted small" style="margin:14px 0 0">${lang === 'gu' ? 'GitHub Actions લગભગ દર 5–10 મિનિટે સિંક કરે છે; એ જ પ્રવૃત્તિથી ફ્રી Supabase ચાલુ રહે છે.' : 'GitHub Actions syncs roughly every 5–10 minutes; that activity also keeps the free Supabase project awake.'}</p></div>
        <div class="panel"><div class="ph"><h3>${esc(t('watching'))}</h3><a href="#/keywords" class="link">${esc(t('open'))} →</a></div><div class="mini-stats" style="grid-template-columns:1fr 1fr"><div class="ms"><span class="lbl">${esc(t('villages'))}</span><b>${vc ?? 0}</b></div><div class="ms"><span class="lbl">${esc(t('watchKw'))}</span><b>${wc ?? 0}</b></div></div></div></div></div>`;
    lv().discoveryPanel(v, live);   // one row per discovery run + real cadence
    $$('[data-src]', v).forEach((c) => c.addEventListener('change', async () => { const { error } = await sb.from('sources').update({ enabled: c.checked }).eq('id', c.dataset.src); if (error) { toast(error.message, 'err'); c.checked = !c.checked; } else toast('✓ ' + t('queued')); }));
  },

  async keywords(v, live) {
    const { data } = await sb.from('keywords').select('*').order('origin', { ascending: false }).order('en'); if (!live()) return;
    const vil = (data || []).filter((k) => k.kind === 'village'), w = (data || []).filter((k) => k.kind === 'watch'); const adm = can.admin();
    const form = (kind, label) => adm ? `<form class="addform" data-kind="${kind}"><input name="en" required placeholder="${esc(t('en'))} (e.g. Moti Vavdi)"><input name="gu" placeholder="${esc(t('gu'))} (e.g. મોટી વાવડી)"><button class="btn primary">${esc(label)}</button></form>` : `<p class="muted">${ic('lock')} ${esc(t('adminOnly'))}</p>`;
    const chip = (k) => `<span class="kw ${k.enabled ? '' : 'off'} ${k.origin === 'admin' ? 'new' : ''}"><b>${esc(k.gu || k.en)}</b><small>${esc(k.en)}</small>${adm ? `<button title="on/off" data-tog="${k.id}" data-v="${k.enabled ? 0 : 1}">${k.enabled ? '✓' : '○'}</button>${k.origin === 'admin' ? `<button title="delete" data-del="${k.id}">✕</button>` : ''}` : ''}</span>`;
    v.innerHTML = `<div class="panel brk"><div class="ph"><h3>${esc(t('villages'))} <em class="count">${vil.filter((x) => x.enabled).length}</em></h3></div>
        <p class="muted">${lang === 'gu' ? 'નવું ગામ ઉમેરતાં જ આગામી સાયકલથી તેના સમાચાર શોધાય અને કાલાવડ પોર્ટલ પર જાય.' : 'A new village is searched from the next cycle and its news lands on the Kalavad portal.'}</p>${form('village', t('addVillage'))}<div class="kws">${vil.map(chip).join('')}</div></div>
      <div class="panel"><div class="ph"><h3>${esc(t('watchKw'))}</h3></div><p class="muted">${lang === 'gu' ? 'બીજા કોઈ શહેર/ગામ માટે અલગ પેજ (/tag/...) બનશે.' : 'Any other town/village gets its own /tag/... page.'}</p>${form('watch', t('addKw'))}<div class="kws">${w.map(chip).join('') || `<span class="muted">${esc(t('noData'))}</span>`}</div></div>`;
    $$('.addform', v).forEach((fm) => fm.addEventListener('submit', async (e) => { e.preventDefault(); const fd = new FormData(fm);
      const { error } = await sb.from('keywords').insert({ kind: fm.dataset.kind, parent: 'kalavad', en: String(fd.get('en')).trim(), gu: String(fd.get('gu') || '').trim() }); if (error) return toast(error.message, 'err'); toast('✓ ' + t('queued')); renderView(); }));
    $$('[data-tog]', v).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('keywords').update({ enabled: b.dataset.v === '1' }).eq('id', b.dataset.tog); if (error) toast(error.message, 'err'); renderView(); }));
    $$('[data-del]', v).forEach((b) => b.addEventListener('click', async () => { if (!confirm('Delete?')) return; const { error } = await sb.from('keywords').delete().eq('id', b.dataset.del); if (error) toast(error.message, 'err'); renderView(); }));
  },

  async mandi(v, live) {
    const { data } = await sb.from('mandi_rates').select('*').order('date', { ascending: false }).order('yard').limit(1500); if (!live()) return;
    const rows = data || []; const yards = [...new Set(rows.map((r) => r.yard))].sort((a, b) => (a === 'કાલાવડ' ? -1 : b === 'કાલાવડ' ? 1 : a.localeCompare(b)));
    const y0 = S.yard && yards.includes(S.yard) ? S.yard : yards[0]; const yr = rows.filter((r) => r.yard === y0); const dates = [...new Set(yr.map((r) => r.date))];
    const d0 = S.mdate && dates.includes(S.mdate) ? S.mdate : dates[0]; const list = yr.filter((r) => r.date === d0); const src = (list[0]?.source || '').split('|');
    const ser = (c) => yr.filter((r) => r.commodity === c).sort((a, b) => a.date.localeCompare(b.date)).map((r) => Number(r.max_price));
    v.innerHTML = `<div id="mshare"></div><div class="toolbar"><div class="tabs">${yards.map((y) => `<button data-y="${esc(y)}" class="${y === y0 ? 'on' : ''}">${esc(y)}</button>`).join('')}</div><div class="tool-r"><select id="md" style="width:auto">${dates.map((d) => `<option ${d === d0 ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div></div>
      <div class="panel brk">${list.length ? list.map((r) => { const s = ser(r.commodity); const prev = s.length > 1 ? s.at(-2) : null; const cur = Number(r.max_price); const dl = prev ? ((cur - prev) / prev) * 100 : null;
        return `<div class="mr"><div><div class="nm">${esc(r.commodity)}</div><small class="muted mono">${esc(r.unit || '')} · ${esc(t('arrival'))}: ${esc(r.arrival || '—')}</small></div>${spark(s)}<div class="pr">₹${cur.toLocaleString('en-IN')}<small>₹${Number(r.min_price).toLocaleString('en-IN')} min${dl !== null ? ` · <span class="${dl >= 0 ? 'up' : 'dn'}">${dl >= 0 ? '▲' : '▼'}${Math.abs(dl).toFixed(1)}%</span>` : ''}</small></div></div>`; }).join('')
        + `<p class="muted small" style="margin:14px 0 0">${esc(src[0] || '')} ${src[1] ? `· <a class="link" href="${esc(src[1])}" target="_blank" rel="noopener">source</a>` : ''}</p>` : `<div class="empty">${esc(t('noData'))}</div>`}</div>`;
    mandiShare($('#mshare', v), { rows, yard: y0 });
    $$('[data-y]', v).forEach((b) => b.addEventListener('click', () => { S.yard = b.dataset.y; S.mdate = ''; renderView(); })); $('#md', v)?.addEventListener('change', (e) => { S.mdate = e.target.value; renderView(); });
  },

  async activity(v, live) { const { data } = await sb.from('audit_log').select('*').order('at', { ascending: false }).limit(150); if (live()) v.innerHTML = `<div class="panel brk">${auditList(data || [])}</div>`; },

  async users(v, live) {
    const { data, error } = await sb.from('profiles').select('*').order('created_at'); if (error) throw error; if (!live()) return;
    v.innerHTML = `<div class="panel brk"><div class="ph"><h3>${esc(t('users'))}</h3></div><div class="tblwrap"><table class="tbl big"><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('email'))}</th><th>${esc(t('role'))}</th><th></th></tr></thead><tbody>
      ${data.map((u) => `<tr><td><b>${esc(u.display_name || '')}</b></td><td>${esc(u.email)}</td><td><select data-role="${u.id}" style="min-width:110px" ${u.id === S.me.id ? 'disabled' : ''}>${['admin', 'editor', 'viewer'].map((r) => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
        <td class="row-end">${u.id === S.me.id ? `<span class="muted small">you</span>` : `<button class="btn sm" data-pw="${u.id}">${esc(t('resetPw'))}</button><button class="btn sm danger" data-deluser="${u.id}">${esc(t('del'))}</button>`}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="panel"><div class="ph"><h3>${esc(t('addUser'))}</h3></div><form id="nu" class="addform"><input name="display_name" placeholder="${esc(t('name'))}"><input name="email" type="email" required placeholder="${esc(t('email'))}"><input name="password" type="text" minlength="8" required placeholder="${esc(t('password'))} (min 8)"><select name="role"><option>viewer</option><option>editor</option><option>admin</option></select><button class="btn primary">${esc(t('addUser'))}</button></form>
        <p class="muted small">${lang === 'gu' ? 'જાહેર સાઇન-અપ બંધ છે. ફક્ત એડમિન અહીંથી એકાઉન્ટ બનાવી શકે.' : 'Public sign-up is disabled. Only admins can create accounts here.'}</p></div>
      <div class="panel"><div class="ph"><h3>${lang === 'gu' ? 'રોલ પ્રમાણે પરવાનગી' : 'What each role can do'}</h3></div><table class="tbl"><tbody>
        <tr><td><span class="role r-viewer" style="margin:0">viewer</span></td><td>${lang === 'gu' ? 'બધું જોઈ શકે, ફેરફાર નહીં' : 'Sees everything, cannot change anything'}</td></tr>
        <tr><td><span class="role r-editor" style="margin:0">editor</span></td><td>${lang === 'gu' ? 'ડ્રાફ્ટ મંજૂર/નામંજૂર, હેડલાઇન-કૅપ્શન સુધારે, ફ્રેમ ફરી બનાવે, રીલ છુપાવે' : 'Approves/rejects drafts, edits headline & caption, regenerates frames, hides reels'}</td></tr>
        <tr><td><span class="role r-admin" style="margin:0">admin</span></td><td>${lang === 'gu' ? 'બધું + યુઝર્સ, ગામ/કીવર્ડ, સ્રોત અને સેટિંગ્સ' : 'Everything + users, villages/keywords, sources and settings'}</td></tr></tbody></table></div>`;
    $$('[data-role]', v).forEach((s) => s.addEventListener('change', async () => { const { error } = await sb.from('profiles').update({ role: s.value }).eq('id', s.dataset.role); if (error) { toast(error.message, 'err'); renderView(); } else toast('✓ ' + s.value); }));
    const fn = async (body) => { const { data, error } = await sb.functions.invoke('admin-users', { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); } return data; };
    $('#nu', v).addEventListener('submit', async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); try { await fn({ action: 'create', ...fd }); toast('✓ ' + fd.email); renderView(); } catch (err) { toast(err.message, 'err'); } });
    $$('[data-pw]', v).forEach((b) => b.addEventListener('click', async () => { const pw = prompt(lang === 'gu' ? 'નવો પાસવર્ડ (8+ અક્ષર)' : 'New password (8+ chars)'); if (!pw) return; try { await fn({ action: 'reset_password', user_id: b.dataset.pw, password: pw }); toast('✓'); } catch (err) { toast(err.message, 'err'); } }));
    $$('[data-deluser]', v).forEach((b) => b.addEventListener('click', async () => { if (!confirm('Delete user?')) return; try { await fn({ action: 'delete', user_id: b.dataset.deluser }); toast('✓'); renderView(); } catch (err) { toast(err.message, 'err'); } }));
  },

  async settings(v, live) {
    const { data: st } = await sb.from('app_settings').select('*'); if (!live()) return;
    const S_ = Object.fromEntries((st || []).map((x) => [x.key, x.value])); const adm = can.admin(), dis = adm ? '' : 'disabled'; const b = S_.brand || {}, p = S_.pipeline || {};
    v.innerHTML = `<div class="grid2"><div class="stack">
      <form class="panel brk form" data-key="brand"><div class="ph"><h3>${esc(t('brand'))}</h3>${adm ? '' : `<span class="muted small">${ic('lock')} ${esc(t('adminOnly'))}</span>`}</div>
        <label><span class="lt">Brand</span><input name="brandName" value="${esc(b.brandName || '')}" ${dis}></label><label><span class="lt">Instagram handle</span><input name="handle" value="${esc(b.handle || '')}" ${dis}></label><label><span class="lt">WhatsApp</span><input name="whatsapp" value="${esc(b.whatsapp || '')}" ${dis}></label>${adm ? `<button class="btn primary">${esc(t('save'))}</button>` : ''}</form>
      <form class="panel form" data-key="pipeline"><div class="ph"><h3>${esc(t('pipeline'))}</h3></div>
        <label><span class="lt">${lang === 'gu' ? 'દરેક રનમાં વધુમાં વધુ પોસ્ટ' : 'Max posts per run'}</span><input name="maxPerRun" type="number" min="1" max="30" value="${esc(p.maxPerRun ?? 6)}" ${dis}></label>
        <label><span class="lt">${lang === 'gu' ? 'ઓટો-મંજૂરી સ્કોર (0 = બંધ, કાલાવડ માટે હંમેશાં મેન્યુઅલ)' : 'Auto-approve score (0 = off; Kalavad always manual)'}</span><input name="autoApproveScore" type="number" min="0" max="100" value="${esc(p.autoApproveScore ?? 0)}" ${dis}></label>${lv().thresholdField(p.noNewsMinutes, dis)}${adm ? `<button class="btn primary">${esc(t('save'))}</button>` : ''}</form></div>
      <div class="stack"><div class="panel"><div class="ph"><h3>Instagram</h3><span class="chip st-draft" id="ig-set-badge">Locked / Dry-Run</span></div><p class="muted">${lang === 'gu' ? 'અપલોડ ફક્ત પુષ્ટિ મોડલ પછી થાય છે. પુષ્ટિ કરેલી વિનંતી GitHub Instagram અપલોડર પ્રકાશિત કરે છે.' : 'Uploads happen only after the confirmation modal. Confirmed requests are published by the GitHub Instagram uploader.'}</p><p class="muted small" id="ig-set-miss"></p></div>
      <div class="panel"><div class="ph"><h3>${esc(t('sources'))}</h3><a href="#/watcher" class="link">${esc(t('watcher'))} →</a></div><p class="muted">${lang === 'gu' ? 'સ્રોત ચાલુ/બંધ હવે “વૉચર હેલ્થ” પેજ પર છે.' : 'Source on/off switches now live on the Watcher health page.'}</p></div></div></div>`;
    $$('form[data-key]', v).forEach((fm) => fm.addEventListener('submit', async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(fm)); const key = fm.dataset.key;
      const value = { ...(S_[key] || {}), ...Object.fromEntries(Object.entries(fd).map(([k, x]) => [k, key === 'pipeline' ? Number(x) : x])) };
      const { error } = await sb.from('app_settings').update({ value }).eq('key', key); if (error) return toast(error.message, 'err'); delete S.cache.handle; toast('✓ ' + t('queued')); window.dispatchEvent(new Event('att-live-recheck')); }));
    ig().call({ action: 'status' }).then((st) => {
      const badge = $('#ig-set-badge'); const miss = $('#ig-set-miss'); const gu = lang === 'gu';
      const acct = st.username ? '@' + String(st.username).replace(/^@/, '') : '';
      if (badge) {
        if (st.connected && st.blocked) { badge.textContent = gu ? 'Meta બ્લૉક' : 'Meta blocked'; badge.className = 'chip st-rejected'; }
        else if (st.connected) { badge.textContent = (gu ? 'લાઇવ' : 'Live') + (acct ? ' (' + acct + ')' : ''); badge.className = 'chip st-approved'; }
        else { badge.textContent = gu ? 'કનેક્ટ નથી' : 'Not connected'; badge.className = 'chip st-draft'; }
      }
      if (miss) {
        const when = st.last_checked ? new Date(st.last_checked).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' }) + ' IST' : (gu ? 'હજુ તપાસ થઈ નથી' : 'not checked yet');
        let txt = (st.connected ? (gu ? 'GitHub Instagram અપલોડર કનેક્ટેડ છે' : 'GitHub Instagram uploader connected') : (gu ? 'GitHub Instagram અપલોડર કનેક્ટેડ નથી' : 'GitHub Instagram uploader not connected')) + ' · ' + (gu ? 'છેલ્લી તપાસ: ' : 'Last checked: ') + when;
        if (st.meta_ok === false && st.last_meta_error) txt += ' · ' + (gu ? 'Meta ભૂલ: ' : 'Meta error: ') + st.last_meta_error;
        miss.textContent = txt;
        if (st.meta_ok === false) miss.style.color = '#fda4af';
      }
    }).catch(() => {});
    // Live status of manual upload requests (queued / publishing / published / failed)
    sb.from('ig_publish_requests').select('id, kind, post_id, reel_tag, status, error, created_at, ig_media_id').order('created_at', { ascending: false }).limit(8).then(({ data }) => {
      const panel = $('#ig-set-miss')?.closest('.panel'); if (!panel || !data || !data.length || $('#ig-set-reqs')) return;
      const gu = lang === 'gu';
      const lab = { queued: gu ? 'કતારમાં' : 'Queued', publishing: gu ? 'પ્રકાશિત થઈ રહ્યું છે' : 'Publishing', published: gu ? 'પ્રકાશિત' : 'Published', failed: gu ? 'નિષ્ફળ' : 'Failed', cancelled: gu ? 'રદ' : 'Cancelled' };
      const el = document.createElement('div'); el.id = 'ig-set-reqs'; el.className = 'small';
      el.innerHTML = '<p class="muted" style="margin-top:8px"><b>' + (gu ? 'મેન્યુઅલ અપલોડ વિનંતીઓ' : 'Manual upload requests') + '</b></p><ul class="igm-miss">' + data.map((r) => '<li data-state="' + esc(r.status) + '">#' + esc(r.id) + ' · ' + esc(r.kind === 'reel' ? r.reel_tag : 'post ' + r.post_id) + ' · ' + esc(lab[r.status] || r.status) + (r.status === 'failed' && r.error ? ' — ' + esc(r.error) : '') + '</li>').join('') + '</ul>';
      panel.appendChild(el);
    });
  },
};

// ---------- queue cards ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Pre-post AI check result (posts.validation.ai_prepost), written right before any Instagram publish attempt.
function aiGateNote(p) {
  const g = p && p.validation && p.validation.ai_prepost;
  if (!g || g.allow === true || !g.plain_reason) return '';
  const label = g.verdict === 'retry' ? (lang === 'gu' ? 'AI ચકાસણી બાકી' : 'AI check pending') : (lang === 'gu' ? 'AI ચકાસણીમાં રોકાયું' : 'Blocked by AI check');
  return `<p class="ai-gate-note" data-ai-gate="${esc(g.verdict || '')}" style="margin:6px 0 0;font-size:12px;color:#f0b35a"><b>${esc(label)}:</b> ${esc(g.plain_reason)}</p>`;
}
function postCard(p) {
  const fr = frameList(p), pending = p.admin_version > p.admin_synced_version, igPub = isIgPublished(p), ed = can.edit() && !igPub;
  return `<article class="pcard" data-id="${p.id}" data-story-id="${p.story_id || ''}" data-status="${esc(p.status)}" tabindex="0">
    <div class="pimg">${trk(p)}${statusChip(igPub ? 'published' : p.status)}${promo().badge(p)}${fr.length > 1 ? `<span class="cnt">1/${fr.length}</span><div class="dots">${fr.map(() => '<i></i>').join('')}</div>${cnav()}` : ''}${pending ? `<span class="sync-dot" title="${esc(t('pendingSync'))}"></span>` : ''}</div>
    <div class="pbody"><h4 data-edit class="gu">${esc(p.headline)}</h4>${val().box(p, '', can.edit())}${aiGateNote(p)}
      <div class="meta">${rm().box(p)}${ic('pin')}<span>${esc(p.location || p.story?.place || 'કાલાવડ')}</span><span>·</span><span>${ago(p.story?.published_at || p.created_at)}</span>${igPub && p.ig_published_at ? `<span class="pub-at" title="Instagram">${ic('check')} ${esc(lang === 'gu' ? 'પ્રકાશિત' : 'Published')} ${esc(fmt(p.ig_published_at))}</span>` : ''}${can.edit() ? `<button class="btn sm sp" data-edit>${ic('wand')} ${esc(t('edit'))}</button>` : `<button class="btn sm sp" data-edit>${esc(t('open'))}</button>`}</div>
      ${can.edit() ? `<div class="atur-studio" data-atur-box>
        <div class="atur-hdr"><span>⚡ Deep Live Studio</span><em class="atur-st" data-atur-st></em></div>
        <input type="text" class="atur-note" data-atur-note placeholder="${lang === 'gu' ? 'નોંધ (દા.ત. tractor photo / 30s reel)…' : 'Optional note (e.g. tractor photo / 30s reel)…'}" aria-label="Deep note">
        <div class="atur-btns">
          <button type="button" class="btn xs" data-atur="update_photo">${esc(t('deepPhoto'))}</button>
          <button type="button" class="btn xs" data-atur="update_copy">${esc(t('deepCopy'))}</button>
          <button type="button" class="btn xs" data-atur="make_audio_video">${esc(t('deepReel'))}</button>
          <button type="button" class="btn xs" data-atur="custom">${esc(t('deepUpdate'))}</button>
        </div>
      </div>` : ''}</div>
    ${ed && !isNC(p) ? `<div class="rail" style="--p:0"><button class="rl" data-act="rejected" aria-label="${esc(t('reject'))}">${ic('x')} ${esc(t('reject'))}</button><button class="rr" data-act="approved" aria-label="${esc(t('approved'))}">${esc(t('approved'))} ${ic('check')}</button><div class="knob" role="slider" aria-label="swipe">${ic('swap')}</div></div>`
      : (ed && isNC(p) ? ''
      : igPub ? `<div class="vonly pub">${ic('check')} ${esc(t('published'))}${p.ig_published_at ? ' · ' + esc(fmt(p.ig_published_at)) : ''}</div>`
      : `<div class="vonly">${ic('lock')} ${esc(t('viewOnly'))}</div>`)}</article>`;
}
function bindCard(card) {
  const id = Number(card.dataset.id);
  bindCarousel($('.pimg', card), () => { selectCard(id, false); openPost(id); });
  dropMissingSlides(card);
  $$('[data-edit]', card).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); selectCard(id, false); openPost(id); }));
  card.addEventListener('pointerdown', () => selectCard(id, false));
  const aturBox = $('[data-atur-box]', card);
  if (aturBox) {
    aturBox.addEventListener('click', (e) => e.stopPropagation());
    aturBox.addEventListener('pointerdown', (e) => e.stopPropagation());
    const noteEl = $('[data-atur-note]', aturBox);
    const stEl = $('[data-atur-st]', aturBox);
    $$('[data-atur]', aturBox).forEach((btn) => btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const action = btn.dataset.atur;
      const note = (noteEl?.value || '').trim();
      const storyId = card.dataset.storyId || null;
      const allBtns = $$('[data-atur]', aturBox);
      allBtns.forEach((b) => (b.disabled = true));
      if (stEl) { stEl.textContent = lang === 'gu' ? 'મોકલી રહ્યા છીએ…' : 'Sending…'; stEl.className = 'atur-st busy'; }
      const pendingId = 'pending-' + id + '-' + Date.now();
      trackDeepRequest({ id: pendingId, action, post_id: String(id), status: 'queued' });
      try {
        const j = await callAturBridge({ action, post_id: id, story_id: storyId, note: note || undefined });
        if (noteEl) noteEl.value = '';
        if (stEl) { stEl.textContent = lang === 'gu' ? 'કતારમાં' : 'Queued'; stEl.className = 'atur-st busy'; }
        dropDeepRequest(pendingId);
        if (j.request_id) trackDeepRequest({ id: j.request_id, action, post_id: String(id), status: 'queued' });
        startAturWatch();
        paintDeepNotices();
      } catch (err) {
        if (stEl) { stEl.textContent = lang === 'gu' ? 'નિષ્ફળ' : 'Failed'; stEl.className = 'atur-st err'; }
        dropDeepRequest(pendingId);
        trackDeepRequest({ id: 'err-' + id + '-' + Date.now(), action, post_id: String(id), status: 'failed', result_note: err?.message || String(err) });
        allBtns.forEach((b) => (b.disabled = false));
      }
    }));
  }
  $$('[data-anyway]', card).forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); b.disabled = true; const { data: row } = await sb.from('posts').select('id, validation').eq('id', id).single(); if (await val().approveAnyway(id, row || {})) { card.classList.add('gone'); S.list = S.list.filter((x) => x !== id); refreshBadges(); S.counts?.(); } else b.disabled = false; }));
  const rail = $('.rail', card); if (!rail) return; const knob = $('.knob', rail);
  $$('[data-act]', rail).forEach((b) => b.addEventListener('click', () => commit(card, b.dataset.act, b.dataset.act === 'approved' ? 1 : -1)));
  let x0 = null, max = 1;
  knob.addEventListener('pointerdown', (e) => { x0 = e.clientX; max = (rail.clientWidth - knob.clientWidth) / 2; knob.classList.add('dragging'); rail.classList.remove('hint'); try { knob.setPointerCapture(e.pointerId); } catch {} });
  knob.addEventListener('pointermove', (e) => { if (x0 === null) return; const dx = Math.max(-max, Math.min(max, e.clientX - x0)); knob.style.transform = `translateX(${dx}px)`; rail.style.setProperty('--p', (dx / max).toFixed(2)); });
  const end = () => { if (x0 === null) return; x0 = null; knob.classList.remove('dragging'); const p = parseFloat(rail.style.getPropertyValue('--p') || 0); if (Math.abs(p) > .8) commit(card, p > 0 ? 'approved' : 'rejected', p); else resetKnob(card); };
  knob.addEventListener('pointerup', end); knob.addEventListener('pointercancel', end);
}
function resetKnob(card) { const r = $('.rail', card); if (!r) return; const k = $('.knob', r); k.style.transform = ''; r.style.setProperty('--p', 0); }
function selectCard(id, scroll = true) {
  S.sel = id; $$('.pcard').forEach((c) => c.classList.toggle('sel', Number(c.dataset.id) === id));
  if (scroll) $(`.pcard[data-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: REDUCED ? 'auto' : 'smooth' });
}
async function commit(card, status, dir) {
  const id = Number(card.dataset.id), prev = card.dataset.status;
  if (prev === status || card.dataset.busy) { resetKnob(card); return; } card.dataset.busy = '1';
  if (navigator.vibrate) navigator.vibrate(18);
  card.classList.add(dir > 0 ? 'fly-r' : 'fly-l'); await sleep(REDUCED ? 0 : 340);
  const ok = await setStatus(id, status, true);
  if (!ok) { card.classList.remove('fly-r', 'fly-l'); resetKnob(card); delete card.dataset.busy; return; }
  if (S.drafts.status !== 'all') { card.classList.add('gone'); const i = S.list.indexOf(id); S.list = S.list.filter((x) => x !== id); if (S.sel === id) { S.sel = S.list[Math.min(i, S.list.length - 1)] ?? null; selectCard(S.sel, !!S.sel); } }
  else { card.dataset.status = status; $('.pimg .chip', card).outerHTML = statusChip(status); card.classList.remove('fly-r', 'fly-l'); resetKnob(card); delete card.dataset.busy; }
  S.counts?.();
  toast(`✓ ${t(status)}`, 'ok', { label: t('undo'), fn: async () => { if (await setStatus(id, prev, true)) { toast('↺ ' + t(prev), 'info'); S.reload?.(); } } });
}

function slide2View(p) {
  return resolveSlide2({ headline: p.headline, summary: p.summary, body: p.story?.body, keywords: p.keywords, keyword: p.keyword, tag: p.keyword, slide2: p._s2 !== undefined ? p._s2 : p.slide2, caption_parts: p.caption_parts, source: p.story?.publisher || '' });
}
function slide2EditorHtml(p, ro) {
  const s = slide2View(p);
  const pts = (s.points.length ? s.points : ['']).slice(0, 5);
  return `<section class="s2box" id="s2box">
    <div class="s2-h"><b>${esc(t('s2Title'))}</b><small>${esc(t('s2Hint'))}</small></div>
    <label><span class="lt">${esc(t('s2Kicker'))}</span><input name="s2kicker" class="gu" value="${esc(s.kicker || SLIDE2_KICKER)}" ${ro}></label>
    <label><span class="lt">${esc(t('s2Head'))}</span><textarea name="s2headline" rows="2" class="gu" ${ro}>${esc(s.headline || p.headline || '')}</textarea></label>
    <div class="s2-pts"><span class="lt">${esc(t('s2Points'))}</span><div id="s2-pts">${pts.map((x, i) => s2PointRow(i, x, ro)).join('')}</div>
      ${ro ? '' : `<button type="button" class="btn sm" id="s2-add">${esc(t('s2Add'))}</button>`}</div>
    <label><span class="lt">${esc(t('s2Chips'))}</span><input name="s2chips" class="gu" value="${esc((s.chips || []).join(', '))}" placeholder="${esc(t('s2ChipsPh'))}" ${ro}></label>
    <label><span class="lt">${esc(t('s2Footer'))}</span><input name="s2footer" class="gu" value="${esc(s.footer || SLIDE2_FOOTER)}" ${ro}></label>
    ${ro ? '' : `<button type="button" class="btn sm" id="s2-reset">${esc(t('s2Reset'))}</button>`}
  </section>`;
}
const s2PointRow = (i, x, ro) => `<div class="s2-pt"><span>${i + 1}</span><textarea name="s2p${i}" rows="2" class="gu" ${ro}>${esc(x)}</textarea>${ro ? '' : `<button type="button" class="btn sm" data-s2del="${i}" aria-label="remove">×</button>`}</div>`;
function readSlide2Form() {
  const box = $('#s2box'); if (!box) return null;
  if (box.dataset.cleared === '1') return null;
  return packSlide2({
    kicker: $('input[name=s2kicker]', box)?.value,
    headline: $('textarea[name=s2headline]', box)?.value,
    points: $$('#s2-pts textarea', box).map((el) => el.value),
    chips: String($('input[name=s2chips]', box)?.value || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean),
    footer: $('input[name=s2footer]', box)?.value,
  });
}
function bindSlide2Editor(p, carApi) {
  const box = $('#s2box'); if (!box || !can.edit()) return;
  const bindDel = () => $$('[data-s2del]', box).forEach((b) => { b.onclick = () => { b.closest('.s2-pt')?.remove(); renumber(); box.dispatchEvent(new Event('input', { bubbles: true })); }; });
  const renumber = () => {
    const vals = $$('#s2-pts textarea', box).map((el) => el.value);
    $('#s2-pts', box).innerHTML = (vals.length ? vals : ['']).map((x, i) => s2PointRow(i, x, '')).join('');
    bindDel();
  };
  if (!box.dataset.bound) {
    box.dataset.bound = '1';
    $('#s2-add', box)?.addEventListener('click', () => {
      const n = $$('#s2-pts .s2-pt', box).length; if (n >= 5) return;
      $('#s2-pts', box).insertAdjacentHTML('beforeend', s2PointRow(n, '', ''));
      bindDel(); carApi?.go?.(1);
    });
    $('#s2-reset', box)?.addEventListener('click', () => {
      box.dataset.cleared = '1';
      const fresh = resolveSlide2({ headline: $('textarea[name=headline]')?.value || p.headline, summary: $('textarea[name=summary]')?.value || p.summary, body: p.story?.body, keywords: p.keywords, keyword: p.keyword, caption_parts: p.caption_parts, slide2: null, source: p.story?.publisher || '' });
      $('input[name=s2kicker]', box).value = fresh.kicker; $('textarea[name=s2headline]', box).value = fresh.headline;
      $('input[name=s2chips]', box).value = (fresh.chips || []).join(', '); $('input[name=s2footer]', box).value = fresh.footer;
      $('#s2-pts', box).innerHTML = (fresh.points.length ? fresh.points : ['']).map((x, i) => s2PointRow(i, x, '')).join('');
      bindDel();
      const cur = POSTS.get(p.id) || p; cur._s2 = null; cur.slide2 = null; POSTS.set(p.id, cur);
      carApi?.go?.(1); $$('#car .trk img[data-dyn="2"]').forEach((im) => repaint(im));
    });
    box.addEventListener('input', () => { delete box.dataset.cleared; });
  }
  bindDel();
}

// ---------- Deep request notices (stay visible until OK; survive refresh via localStorage) ----------
const aturWatch = { timer: 0, seen: new Map() };
const ATUR_SELECT = 'id, action, post_id, reel_tag, status, note, result_note, created_at, updated_at';
function aturBannerHtml(req) { return noticeHtml(req, { lang, esc }); }
function paintAturBanner(host, req) {
  if (!host) return;
  $$('[data-atur-load]', host).forEach((el) => el.remove());
  if (req) host.insertAdjacentHTML('afterbegin', aturBannerHtml(req));
}
function trackedDeep() { return visibleRequests(readStore()); }
function trackDeepRequest(req) {
  if (!req?.id) return;
  trackRequest(req);
  aturWatch.seen.set(String(req.id), req);
  paintDeepNotices();
  if (isBusyStatus(req.status)) startAturWatch();
}
function ackDeepRequest(id) {
  if (!id) return;
  ackRequest(id);
  aturWatch.seen.delete(String(id));
  paintDeepNotices();
}
function dropDeepRequest(id) {
  if (!id) return;
  dropRequest(id);
  aturWatch.seen.delete(String(id));
  paintDeepNotices();
}
function onDeepNoticeOk(e) {
  const btn = e.target?.closest?.('[data-deep-ok]');
  if (!btn) return;
  e.preventDefault();
  ackDeepRequest(btn.dataset.deepOk);
}
function paintDeepNotices(scope) {
  const rows = trackedDeep();
  const host = $('#deep-notice-host');
  if (host) host.innerHTML = rows.map((r) => aturBannerHtml(r)).join('');
  const byPost = new Map();
  const byReel = new Map();
  for (const r of rows) {
    if (r.post_id && !byPost.has(String(r.post_id))) byPost.set(String(r.post_id), r);
    if (r.reel_tag && !byReel.has(String(r.reel_tag))) byReel.set(String(r.reel_tag), r);
  }
  $$('[data-atur-box]', scope || document).forEach((box) => {
    const id = box.closest('.pcard')?.dataset.id || box.dataset.post;
    const reel = box.dataset.reelTag || box.closest('[data-reelcard]')?.dataset.reelcard || box.closest('[data-rqcard]')?.dataset.rqcard;
    const req = (reel && byReel.get(String(reel))) || (id ? byPost.get(String(id)) : null);
    paintAturBanner(box, req || null);
    const busy = !!(req && isBusyStatus(req.status));
    $$('[data-atur]', box).forEach((b) => { b.disabled = busy; });
    const stEl = $('[data-atur-st]', box);
    if (stEl && req) {
      stEl.textContent = busy ? (lang === 'gu' ? 'કતારમાં' : 'Queued') : isFailStatus(req.status) ? (lang === 'gu' ? 'નિષ્ફળ' : 'Failed') : (lang === 'gu' ? 'તૈયાર' : 'Done');
      stEl.className = 'atur-st ' + (busy ? 'busy' : isFailStatus(req.status) ? 'err' : 'ok');
    }
  });
  if (rows.some((r) => isBusyStatus(r.status))) startAturWatch();
}
async function fetchAturActive() {
  const { data, error } = await sb.from('atur_requests').select(ATUR_SELECT).in('status', ['queued', 'pending', 'running', 'in_progress']).order('created_at', { ascending: false }).limit(40);
  if (error) { console.warn('atur_requests', error.message); return []; }
  return data || [];
}
async function fetchAturByIds(ids) {
  const clean = [...new Set(ids.map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!clean.length) return [];
  const { data, error } = await sb.from('atur_requests').select(ATUR_SELECT).in('id', clean);
  if (error) { console.warn('atur_requests', error.message); return []; }
  return data || [];
}
async function enrichNewsResult(row) {
  if (!row || row.action !== 'fetch_news' || row.status !== 'done') return row;
  const parsed = parseNewsNote(row.result_note);
  const next = { ...row, newsCount: parsed.count };
  if (parsed.ids.length) {
    const { data } = await sb.from('posts').select('id, headline').in('id', parsed.ids);
    next.headlines = (data || []).map((p) => p.headline).filter(Boolean).slice(0, 3);
    if (next.newsCount == null) next.newsCount = parsed.ids.length;
  }
  return next;
}
async function refreshPostPreview(id) {
  const { data: p } = await sb.from('posts').select('*, story:stories(*)').eq('id', id).maybeSingle();
  if (!p) return;
  POSTS.set(p.id, p); if (S.curPost?.id === p.id) S.curPost = p;
  $$(`.pcard[data-id="${id}"] img[data-dyn], #modal img[data-dyn][data-post="${id}"]`).forEach((im) => { delete im.dataset.painted; void paintDyn(im); });
  const h = $(`.pcard[data-id="${id}"] h4`); if (h) h.textContent = p.headline || '';
}
async function applyFinishedDeep(row, prev) {
  const finished = await enrichNewsResult(row);
  trackRequest(finished);
  aturWatch.seen.delete(String(finished.id));
  if (finished.status === 'done') {
    if (finished.post_id) await refreshPostPreview(Number(finished.post_id));
    if (finished.action === 'fetch_news' || finished.post_id || finished.reel_tag) {
      if (['drafts', 'dashboard', 'reels'].includes(S.route) && !$('#modal')?.innerHTML) refetchView();
      else refreshBadges();
    }
  }
  paintDeepNotices();
  if (newsFound(finished)) {
    const host = $('#deep-notice-host');
    host?.querySelector(`[data-deep-notice="${CSS.escape(String(finished.id))}"]`)?.classList.add('found');
    $('#tab-count')?.classList.add('deep-news-ping');
    $('#nav-count')?.classList.add('deep-news-ping');
  }
  return finished || prev;
}
async function hydrateAtur(scope) {
  const active = await fetchAturActive();
  for (const r of active) trackRequest(r);
  const pendingIds = trackedDeep().filter((r) => isBusyStatus(r.status) || !r.status).map((r) => r.id);
  const latest = await fetchAturByIds(pendingIds);
  for (const row of latest) {
    const prev = trackedDeep().find((r) => String(r.id) === String(row.id));
    if (isBusyStatus(row.status)) trackRequest({ ...(prev || {}), ...row });
    else if (prev && isBusyStatus(prev.status)) await applyFinishedDeep(row, prev);
    else trackRequest({ ...(prev || {}), ...row });
  }
  for (const r of trackedDeep()) {
    if (r.action === 'fetch_news' && r.status === 'done' && (r.newsCount == null || (r.newsCount > 0 && !(r.headlines || []).length))) {
      trackRequest(await enrichNewsResult(r));
    }
  }
  paintDeepNotices(scope);
}
function startAturWatch() {
  if (aturWatch.timer) return;
  aturWatch.timer = setInterval(() => { void tickAtur(); }, 3000);
  S.timers.push(aturWatch.timer);
}
async function tickAtur() {
  if (aturWatch.ticking) return;
  aturWatch.ticking = true;
  try {
    await tickAturBody();
  } finally {
    aturWatch.ticking = false;
  }
}
async function tickAturBody() {
  const tracked = trackedDeep();
  const busyIds = tracked.filter((r) => isBusyStatus(r.status)).map((r) => r.id);
  const active = await fetchAturActive();
  for (const r of active) {
    trackRequest({ ...(tracked.find((x) => String(x.id) === String(r.id)) || {}), ...r });
    aturWatch.seen.set(String(r.id), r);
  }
  const watchIds = [...new Set([...busyIds, ...aturWatch.seen.keys(), ...active.map((r) => r.id)])];
  const latest = await fetchAturByIds(watchIds);
  const liveBusy = new Set(active.map((r) => String(r.id)));
  for (const row of latest) {
    const prev = trackedDeep().find((r) => String(r.id) === String(row.id)) || aturWatch.seen.get(String(row.id));
    if (!prev) continue;
    if (isBusyStatus(row.status)) {
      trackRequest({ ...prev, ...row });
    } else if (isBusyStatus(prev.status) || liveBusy.has(String(row.id)) === false) {
      if (isBusyStatus(prev.status)) await applyFinishedDeep(row, prev);
      else trackRequest({ ...prev, ...row });
    }
  }
  paintDeepNotices();
  if (!trackedDeep().some((r) => isBusyStatus(r.status))) { clearInterval(aturWatch.timer); aturWatch.timer = 0; }
}

// ---------- editor sheet with 4:5 Instagram mockup ----------
const hashHtml = (s) => captionHtml(s, esc);
async function openPost(id) {
  const { data: p, error } = await sb.from('posts').select('*, story:stories(*)').eq('id', id).single(); if (error) return toast(error.message, 'err');
  delete p._s2;
  const [{ data: jobs }, handle] = await Promise.all([sb.from('jobs').select('*').eq('post_id', id).order('created_at', { ascending: false }).limit(3),
    S.cache.handle ? S.cache.handle : sb.from('app_settings').select('value').eq('key', 'brand').maybeSingle().then((r) => (S.cache.handle = r.data?.value?.handle || '@at_this_time'))]);
  const ed = can.edit(), ro = ed ? '' : 'readonly', pending = p.admin_version > p.admin_synced_version, fr = frameList(p);
  S.sel = id; S.curPost = p;
  $('#modal').innerHTML = `<div class="ov" data-close></div><div class="sheet" role="dialog" aria-modal="true">
    <button class="x" data-close aria-label="close">${ic('x')}</button>
    <div class="sheet-l"><div class="row" style="justify-content:space-between"><span class="lbl">Instagram · 4:5 ${esc(t('previewOnly'))}</span><span class="lbl">${S.list.includes(id) ? `${S.list.indexOf(id) + 1}/${S.list.length}` : ''}</span></div>
      <div class="phone"><div class="ig-h"><span class="ring"><span class="mark sm">AT</span></span><b>${esc(String(handle).replace(/^@/, ''))}</b><small>${esc(p.location || 'કાલાવડ')}</small></div>
        <div class="carousel" id="car">${trk(p)}${fr.length > 1 ? `<span class="cnt" style="position:absolute;right:10px;top:10px;z-index:3;font-family:var(--mono);font-size:11px;background:rgba(6,7,11,.7);border-radius:999px;padding:3px 9px">1/${fr.length}</span><div class="dots">${fr.map(() => '<i></i>').join('')}</div>${cnav()}` : ''}</div>
        <div class="ig-a">${ic('heart')}${ic('chat')}${ic('send')}<span class="r">${ic('bookmark')}</span></div><div class="ig-cap gu" id="mcap"><b>${esc(String(handle).replace(/^@/, ''))}</b>${hashHtml(p.caption)}</div></div>
      ${fr.length > 1 ? `<div class="slides-legend">${esc(t('slidesLegend'))}</div>` : ''}
      ${postVideoHtml(p)}
      ${ed && !/^mandi/.test(p.template || '') ? mediaPanel(p) : ''}
      ${promo().panel(p)}
      <div class="row center">${p.reel_frame_url ? `<a class="btn sm" href="${esc(p.reel_frame_url)}" target="_blank" rel="noopener">${ic('reels')} 9:16</a>` : ''}${p.story?.link ? `<a class="btn sm" href="${esc(p.story.link)}" target="_blank" rel="noopener">${ic('ext')} ${esc(t('source'))}</a>` : ''}</div></div>
    <form class="sheet-r" id="pf">
      <div class="row">${statusChip(isIgPublished(p) ? 'published' : p.status)}${isIgPublished(p) && p.ig_published_at ? `<span class="chip st-published">${esc(lang === 'gu' ? 'Instagram પર પ્રકાશિત' : 'Published on Instagram')} · ${esc(fmt(p.ig_published_at))}</span>` : ''}<span class="chip mono">#${p.id} · rev ${esc(p.rev)}</span>${p.keyword ? `<span class="chip">${esc(p.keyword)}</span>` : ''}<span class="chip ${pending ? 'st-draft' : 'st-approved'}">${esc(pending ? t('pendingSync') : t('synced'))}</span></div>
      ${val().note(p)}${val().box(p, 'in-sheet', ed)}
      <label><span class="lt">${esc(t('headline'))}</span><textarea name="headline" rows="2" class="gu big" ${ro}>${esc(p.headline)}</textarea></label>
      <label><span class="lt">${esc(t('summary'))}</span><textarea name="summary" rows="4" class="gu" ${ro}>${esc(p.summary)}</textarea></label>
      ${/^mandi/.test(p.template || '') ? '' : slide2EditorHtml(p, ro)}
      ${ed ? `<div class="aibox" id="ai"><div class="ai-h"><span class="ai-t">${ic('wand')} ${esc(t('aiTitle'))}</span><small>${esc(t('aiHint'))}</small></div>
        <div class="ai-b"><button type="button" class="btn sm primary" data-ai="generate">${esc(t('aiGen'))}</button><button type="button" class="btn sm" data-ai="expand">${esc(t('aiExpand'))}</button><button type="button" class="btn sm" data-ai="shorter">${esc(t('aiShort'))}</button><button type="button" class="btn sm" data-ai="formal">${esc(t('aiFormal'))}</button><button type="button" class="btn sm" data-ai="hashtags">${esc(t('aiTags'))}</button><button type="button" class="btn sm" data-ai="translate">${esc(t('aiEn'))}</button></div>
        <div class="ai-s" id="ai-s" hidden></div></div>` : ''}
      <label><span class="lt">${esc(t('caption'))} <em class="ccount mono" id="ccount"></em></span><div class="capwrap"><textarea name="caption" id="capbox" rows="12" class="gu" ${ro}>${esc(p.caption)}</textarea></div></label>
      <label><span class="lt">${esc(t('hashtags'))}</span><input name="hashtags" value="${esc((p.hashtags || []).join(' '))}" ${ro}></label>
      ${ed ? `<p class="fnote">${esc(t('liveNote'))}</p>` : ''}
      <div class="meta-grid"><div><small>Published</small><b>${fmt(p.story?.published_at)}</b></div><div><small>Kalavad score</small><b>${esc(p.story?.kscore ?? '—')}</b></div><div><small>Edited</small><b>${p.edited_at ? fmt(p.edited_at) : '—'}</b></div></div>
      ${(jobs || []).length ? `<div class="jobs">${jobs.map((j) => `<span class="chip st-${j.status === 'done' ? 'approved' : j.status === 'failed' ? 'rejected' : 'draft'}">${esc(j.kind)} · ${esc(j.status)}${j.result ? ` · ${esc(j.result)}` : ''}</span>`).join('')}</div>` : ''}
      ${ed ? `<div class="actions"><button type="submit" class="btn primary">${esc(t('save'))} <span class="kbd">Ctrl ⏎</span></button>
        ${isIgPublished(p) ? '' : `${p.status !== 'approved' ? `<button type="button" class="btn ok" data-st="approved">${ic('check')} ${esc(t('approve'))} <span class="kbd">A</span></button>` : ''}
        ${p.status !== 'rejected' ? `<button type="button" class="btn danger" data-st="rejected">${ic('x')} ${esc(t('reject'))} <span class="kbd">R</span></button>` : ''}
        ${p.status !== 'draft' ? `<button type="button" class="btn" data-st="draft">${esc(t('toDraft'))}</button>` : ''}
        ${can.admin() && p.status === 'approved' ? `<button type="button" class="btn" data-st="published">${esc(t('markPublished'))}</button>` : ''}`}
        <button type="button" class="btn" data-job="regenerate_frame">${ic('refresh')} ${esc(t('regenFrame'))}</button><button type="button" class="btn" data-job="regenerate_text">${ic('wand')} ${esc(t('regenText'))}</button>
        <button type="button" class="btn ig" data-ig>${ic('ig')} ${esc(t('igDemo'))}</button></div>` : `<div class="ro-note">${ic('lock')} ${esc(t('viewOnly'))}</div>`}</form></div>`;
  document.body.classList.add('noscroll');
  $$('[data-close]').forEach((x) => x.addEventListener('click', closeModal));
  const carApi = bindCarousel($('#car')); dropMissingSlides($('#car'));
  const cap = $('textarea[name=caption]'); const paintCap = () => { $('#mcap').innerHTML = `<b>${esc(String(handle).replace(/^@/, ''))}</b>${hashHtml(cap.value)}`; const n = [...cap.value].length, c = $('#ccount'); if (c) { c.textContent = `${n}/2200`; c.classList.toggle('over', n > 2200); } };
  cap?.addEventListener('input', paintCap); paintCap();
  const live = livePreview(p, carApi);
  bindSlide2Editor(p, carApi);
  promo().mount(p, (band, _s, noPanel) => { if (noPanel) return; live.band(band); $$('.pcard[data-id="' + p.id + '"] img[data-dyn], .dm[data-id="' + p.id + '"] img[data-dyn]').forEach((im) => repaint(im, { band: band || '' })); });
  if (!ed) return;
  bindAI(id, p, paintCap);
  bindMedia(id, p);
  bindLayout(id, p);
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target));
    const upd = { headline: decodeNewsText(fd.headline, { collapse: true }), summary: decodeNewsText(fd.summary), caption: decodeHtmlEntities(fd.caption) === fd.caption ? fd.caption : decodeNewsText(fd.caption), hashtags: decodeNewsText(fd.hashtags).split(/\s+/).filter(Boolean).map((h) => (h.startsWith('#') ? h : '#' + h)) };
    if ($('#s2box')) upd.slide2 = readSlide2Form();
    const { data, error } = await sb.from('posts').update(upd).eq('id', id).select('id'); if (error) return toast(error.message, 'err'); if (!data?.length) return toast(t('editorNeeded'), 'err');
    try {
      const pend = previewPhotos.get(id)?.();
      if (pend) { await sb.from('posts').update({ media_override: { url: pend, kind: 'image', source: 'ai-ref' } }).eq('id', id); if (S.curPost?.story) S.curPost.media_override = { url: pend, kind: 'image', source: 'ai-ref' }; }
      Object.assign(S.curPost, upd);
      await saveSlide1(id, pend || currentSlidePhoto(id), upd.headline);
    } catch (e) { console.warn('slide 1 save on save', e); }
    toast('✓ ' + t('pendingSync')); closeModal(); afterChange();
  });
  $$('[data-anyway]', $('#pf')).forEach((b) => b.addEventListener('click', async () => { if (await val().approveAnyway(id, p)) { closeModal(); afterChange(); } }));
  attachSheetDismiss($('#modal .sheet'), closeModal);
  $$('[data-st]', $('#pf')).forEach((b) => b.addEventListener('click', () => modalStatus(b.dataset.st)));
  $$('[data-job]').forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('jobs').insert({ kind: b.dataset.job, post_id: id }); if (error) return toast(error.message, 'err');
    if (b.dataset.job === 'regenerate_frame') {
      try {
        const pend = previewPhotos.get(id)?.();
        const hl = $('textarea[name=headline]')?.value.trim() || undefined;
        if (pend) { await sb.from('posts').update({ media_override: { url: pend, kind: 'image', source: 'ai-ref' } }).eq('id', id); S.curPost.media_override = { url: pend, kind: 'image', source: 'ai-ref' }; }
        const saved = await saveSlide1(id, pend || currentSlidePhoto(id), hl);
        toast('✓ સ્લાઇડ 1 ફરી બની અને સેવ થઈ');
      } catch (e) { toast('✓ ' + t('queued')); }
      openPost(id); return;
    }
    toast('✓ ' + t('queued')); openPost(id); }));
  $('[data-ig]')?.addEventListener('click', () => ig().openPost(id, $('textarea[name=caption]')?.value || p.caption));
}

// ---------- AI લખો: Supabase Edge Function `caption-ai` (JWT + editor/admin role + rate limit; the Gemini key never reaches the browser) ----------
async function callAI(body) {
  const { data: { session } } = await sb.auth.getSession(); if (!session) throw Object.assign(new Error('signin'), { code: 401 });
  const r = await fetch(`${SUPABASE_URL}/functions/v1/caption-ai`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_PUBLISHABLE_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { code: r.status, retry: j.retry_after });
  return j;
}
function bindAI(id, p, paintCap) {
  const box = $('#ai'); if (!box) return; const cap = $('#capbox'), tags = $('input[name=hashtags]'), st = $('#ai-s'), head = $('textarea[name=headline]'); let busy = false, prev = null; const hist = {}; const clicks = {}; // per-mode history of AI outputs (sent back as 'do not repeat') + click counter (fresh variant each click)
  const say = (html, cls = '') => { st.hidden = !html; st.className = `ai-s ${cls}`; st.innerHTML = html; };
  const undo = () => { if (!prev) return; cap.value = prev.cap; tags.value = prev.tags; paintCap(); prev = null; say(''); };
  $$('[data-ai]', box).forEach((b) => b.addEventListener('click', async () => {
    if (busy) return; busy = true; const mode = b.dataset.ai; $$('[data-ai]', box).forEach((x) => (x.disabled = true)); b.classList.add('busy'); cap.classList.add('shimmer');
    say(`<span class="ai-spin"></span> ${esc(t('aiWorking'))}`);
    try {
      const j = await callAI({ post_id: id, mode, caption: cap.value, heading: head.value, variant: (clicks[mode] = (clicks[mode] || 0) + 1) - 1, avoid: (hist[mode] || []).slice(-3) });
      (hist[mode] ||= []).push(mode === 'translate' ? String(j.english || '') : mode === 'hashtags' ? (j.hashtags || []).join(' ') : String(j.caption || '')); hist[mode] = hist[mode].slice(-3);
      if (mode === 'translate') {
        say(`<b class="en" id="ai-en"></b><i class="caret"></i>`, 'ok'); const en = $('#ai-en');
        for (const w of String(j.english).match(/\S+\s*/g) || []) { en.textContent += w; await new Promise((r) => setTimeout(r, 70)); }
        say(`<b class="en">${esc(j.english)}</b> <button type="button" class="btn sm" data-copy>${esc(t('aiCopy'))}</button>`, 'ok');
        $('[data-copy]', st)?.addEventListener('click', () => { navigator.clipboard?.writeText(j.english); toast('✓ ' + j.english, 'info'); });
      } else {
        prev = { cap: cap.value, tags: tags.value }; cap.classList.remove('shimmer');
        say(`<span class="ai-dot"></span> ${esc(t('aiTyping'))} <small class="mut">· ${esc(t('aiSkip'))}</small>`);
        await typeInto(cap, j.caption, (_txt, live) => { paintCap(); const m = $('#mcap'); if (m && live) { m.insertAdjacentHTML('beforeend', '<i class="caret"></i>'); m.scrollTop = m.scrollHeight; } });
        if (j.hashtags?.length) await typeInto(tags, j.hashtags.join(' '), null, { minMs: 500, maxMs: 1200 });
        paintCap(); cap.dispatchEvent(new Event('input', { bubbles: true })); $('#mcap')?.classList.remove('flash'); void $('#mcap')?.offsetWidth; $('#mcap')?.classList.add('flash');
        say(`<span>✓ ${esc(t('aiDone'))} · ${j.chars}/2200${j.model ? ` · ${esc(j.model)}` : ''}</span> <button type="button" class="btn sm" data-undo>${esc(t('aiUndo'))}</button>`, 'ok');
        $('[data-undo]', st)?.addEventListener('click', undo);
      }
    } catch (e) {
      say(esc(e.code === 429 ? `${t('aiLimit')}${e.retry ? ` (${e.retry}s)` : ''}` : e.code === 403 ? t('aiNoView') : e.code === 401 ? t('signIn') : `${t('aiDown')}${e.message ? ' · ' + e.message : ''}`), 'err');
    } finally { busy = false; $$('[data-ai]', box).forEach((x) => (x.disabled = false)); b.classList.remove('busy'); cap.classList.remove('shimmer'); }
  }));
}
/** Live typing: the AI text (already through the server-side fact/script/source guards) is revealed word by word with a caret,
 *  a glowing frame and a shimmer on the freshest words, so the caption visibly "writes itself". Click the text to finish instantly. */
function typeInto(el, text, onTick, { minMs = 2400, maxMs = 6500 } = {}) {
  return new Promise((resolve) => {
    if (!el) return resolve();
    const toks = String(text).match(/\s+|\S+/gu) || []; const words = toks.filter((x) => /\S/.test(x)).length || 1;
    const per = Math.max(minMs, Math.min(maxMs, words * 30)) / words;
    const wrap = el.closest('.capwrap'); let ov = null;
    if (wrap) {
      ov = document.createElement('div'); ov.className = `typer ${el.className}`; ov.title = t('aiSkip');
      const cs = getComputedStyle(el); for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontSize', 'fontFamily', 'fontWeight', 'lineHeight', 'letterSpacing', 'borderRadius']) ov.style[k] = cs[k];
      wrap.appendChild(ov); wrap.classList.add('typing');
    } else el.classList.add('typing-in');
    el.readOnly = true; el.value = '';
    let i = 0, shown = 0, out = '', done = false; const t0 = performance.now();
    const finish = () => { if (done) return; done = true; el.value = text; el.readOnly = false; ov?.remove(); wrap?.classList.remove('typing'); el.classList.remove('typing-in'); onTick?.(text, false); resolve(); };
    ov?.addEventListener('click', finish);
    const step = (now) => {
      if (done) return;
      const target = Math.min(words, Math.floor((now - t0) / per) + 1); let fresh = '';
      while (shown < target && i < toks.length) { const k = toks[i++]; out += k; if (/\S/.test(k)) { shown++; fresh = k; } }
      el.value = out;
      if (ov) { const cut = fresh ? out.lastIndexOf(fresh) : out.length; ov.innerHTML = `${esc(out.slice(0, cut))}<span class="fresh">${esc(out.slice(cut))}</span><i class="caret"></i>`; ov.scrollTop = ov.scrollHeight; }
      onTick?.(out, true);
      if (i >= toks.length) { setTimeout(finish, 380); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ---------- Replace media / Remake photo with AI (Storage bucket post-media: public read, editor/admin write via RLS) ----------
function slotCard(i, slot, count) {
  const n = i + 1;
  return `<div class="slot" data-slot="${i}">
    <div class="slot-h"><b>${esc(t('slotN'))} ${n}</b>${count > 1 && i < count - 1 ? `<button type="button" class="btn xs" data-swap="${i}">${ic('swap')} ${esc(t('slotSwap'))}</button>` : ''}</div>
    <div class="slot-ph">${slot.url ? `<img src="${esc(slot.url)}" alt="">` : `<span>${esc(t('slotEmpty'))}</span>`}</div>
    <div class="ai-b">
      <label class="btn sm">${ic('upload')} ${esc(t('slotChange'))}<input type="file" data-slot-file="${i}" accept="image/jpeg,image/png,image/webp" hidden></label>
      <button type="button" class="btn sm primary ai-grad" data-slot-ai="${i}">${ic('wand')} ${esc(lang === 'gu' ? `Deep ફોટો ${n} બનાવી દે?` : `Deep, make photo ${n}?`)}</button>
    </div>
    <div class="slot-adj">
      <label>${esc(t('slotFocusX'))}<input type="range" min="0" max="100" value="${slot.fx}" data-fx="${i}"></label>
      <label>${esc(t('slotFocusY'))}<input type="range" min="0" max="100" value="${slot.fy}" data-fy="${i}"></label>
      <label>${esc(t('slotZoom'))}<input type="range" min="100" max="180" value="${Math.round((slot.zoom || 1) * 100)}" data-zoom="${i}"></label>
    </div>
    <div class="m-prev" data-slot-prev="${i}" hidden></div>
  </div>`;
}
function layoutPanel(p) {
  const lay = posterLayoutOf(p);
  return `<div class="lbox" id="lbox"><div class="ai-h"><span class="ai-t">${ic('image')} ${esc(t('layTitle'))}</span><small>${esc(t('layHint'))}</small></div>
    <div class="lay-sw">${[1, 2, 3, 4].map((n) => `<button type="button" class="btn sm ${lay.count === n ? 'primary' : ''}" data-lay="${n}">${esc(t('lay' + n))}</button>`).join('')}</div>
    <div class="slots" id="slots">${lay.count > 1 ? lay.slots.map((s, i) => slotCard(i, s, lay.count)).join('') : ''}</div></div>`;
}
function mediaPanel(p) {
  const mo = p.media_override;
  return `${layoutPanel(p)}<div class="mbox" id="mbox"><div class="ai-h"><span class="ai-t">${ic('image')} ${esc(t('mTitle'))}</span><small>${esc(t('mHint'))}</small></div>
    <div class="ai-b"><label class="btn sm" id="m-up">${ic('upload')} ${esc(t('mUpload'))}<input type="file" id="m-file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" hidden></label>
      <button type="button" class="btn sm primary ai-grad" id="m-ai">${ic('wand')} ${esc(t('mRemake'))}</button>
      ${mo ? `<button type="button" class="btn sm" id="m-orig">${ic('refresh')} ${esc(t('mOrig'))}</button>` : ''}</div>
    <div class="m-prev" id="m-prev" hidden></div>
    <div class="ai-s" id="m-s" ${mo ? '' : 'hidden'}>${mo ? mediaState(p) : ''}</div></div>`;
}
const mediaState = (p) => { const mo = p.media_override; if (!mo) return ''; const pend = p.media_applied !== mo.at;
  return `<span class="chip ${pend ? 'st-draft' : 'st-approved'}">${pend ? '⏳' : '✓'} ${esc(pend ? t('mPending') : t('mApplied'))}</span><span class="mut">${esc(mo.source === 'ai' || mo.source === 'ai-ref' ? 'AI' : mo.kind === 'video' ? 'video' : 'upload')}</span>`; };
async function callAturBridge(body) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.access_token) throw new Error('Not signed in');
  const r = await fetch(`${SUPABASE_URL}/functions/v1/atur-bridge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify(body),
  });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function callMediaAI(body) {
  const { data: { session } } = await sb.auth.getSession(); if (!session) throw Object.assign(new Error('signin'), { code: 401 });
  const r = await fetch(`${SUPABASE_URL}/functions/v1/media-ai`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_PUBLISHABLE_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { code: r.status, retry: j.retry_after });
  return j;
}
const imgDims = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res(null); im.src = src; });
const okDims = (d) => !!d && d.w >= 400 && d.h >= 240 && d.w / d.h >= 0.55 && d.w / d.h <= 2.4;
/** A poster frame (JPEG, 1 s in) for an uploaded video, grabbed in the browser. */
const videoPoster = (file) => new Promise((res) => {
  const u = URL.createObjectURL(file), v = document.createElement('video'); let done = false; const end = (x) => { if (!done) { done = true; URL.revokeObjectURL(u); res(x); } };
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
  v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 3) / 3); };
  v.onseeked = () => { const sc = Math.min(1, 1280 / v.videoWidth), c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob((b) => end(b ? { blob: b, w: v.videoWidth, h: v.videoHeight, dur: v.duration } : null), 'image/jpeg', 0.88); };
  v.onerror = () => end(null); setTimeout(() => end(null), 20000);
});
async function putMedia(path, blob, type) {
  const { error } = await sb.storage.from('post-media').upload(path, blob, { contentType: type, upsert: false }); if (error) throw error;
  return sb.storage.from('post-media').getPublicUrl(path).data.publicUrl;
}
/** Compose Slide 1 in the browser with the given photo and save it as the post's stored poster (posts.frame_url via RPC admin_save_slide1,
 *  because editors cannot UPDATE frame_url directly). The composed JPEG is shown at once in the editor + cards. */
async function composeSlide1Blob(id, photoUrl, headline) {
  const p = { ...(POSTS.get(id) || {}), ...(S.curPost?.id === id ? S.curPost : {}) };
  const m = await import(/* @vite-ignore */ PF_URL);
  const lay = posterLayoutOf(p);
  if (photoUrl && lay.slots[0]) lay.slots[0].url = photoUrl;
  const photos = await Promise.all(lay.slots.map((s) => (s.url ? loadPhotoSafe(s.url) : Promise.resolve(null))));
  if (lay.slots[0]?.url && !photos[0]) throw new Error('photo could not be loaded');
  const band = await promo().state(id).then((s) => promo().bandOf(s)).catch(() => null);
  return m.composeAtm({ photo: photos[0], photos, photoCount: lay.count, slots: lay.slots, headline: headline || p.headline, location: p.location || p.story?.place || 'કાલાવડ', publishedAt: p.story?.published_at || p.created_at, bandUrl: band, handle: KALAVAD_BRAND.handle });
}
async function saveSlide1(id, photoUrl, headline) {
  const known = POSTS.get(id) || (S.curPost?.id === id ? S.curPost : null);
  if (!photoUrl && posterLayoutOf(known || {}).count === 1 && known?.frame_url) return known.frame_url;   // photo only baked into the saved poster: never overwrite it with the red slate
  const blob = await composeSlide1Blob(id, photoUrl, headline);
  const url = await putMedia(`slides/${id}-s1-${Date.now().toString(36)}.jpg`, blob, 'image/jpeg');
  const { error } = await sb.rpc('admin_save_slide1', { p_post_id: id, p_frame_url: url });
  if (error) throw error;
  const bu = URL.createObjectURL(blob); slideBlobUrls.set(id, bu);
  const cur = POSTS.get(id); if (cur) cur.frame_url = url; if (S.curPost?.id === id) S.curPost.frame_url = url;
  return url;
}
const currentSlidePhoto = (id) => { const p = { ...(POSTS.get(id) || {}), ...(S.curPost?.id === id ? S.curPost : {}) }; return draftPhoto(p); };
function showSlide1(id, src) {
  $$(`#modal .trk img[data-dyn="1"][data-post="${id}"], .pcard[data-id="${id}"] img[data-dyn="1"], .dm[data-id="${id}"] img[data-dyn="1"]`).forEach((im) => { im.src = src; im.dataset.painted = 'saved'; });
}
const previewPhotos = new Map();   // post id -> getter of the AI photo currently previewed (not yet 'used')
function bindMedia(id, p) {
  const box = $('#mbox'); if (!box) return; const st = $('#m-s'), pv = $('#m-prev'); let busy = false, variant = 0, timer = null;
  previewPhotos.set(id, () => previewUrl); let previewUrl = null;
  const say = (html, cls = '') => { st.hidden = !html; st.className = `ai-s ${cls}`; st.innerHTML = html; };
  const lock = (on) => { busy = on; $$('button, input', box).forEach((x) => (x.disabled = on)); box.classList.toggle('busy', on); };
  const slide1 = async (url) => { const c = $('#car'); const img = $('.trk img', c);
    $$('.pcard[data-id="' + id + '"] img[data-dyn="1"], .dm[data-id="' + id + '"] img[data-dyn="1"]').forEach((im) => { const pp = POSTS.get(id); if (pp && S.curPost?.id === id) Object.assign(pp, S.curPost); void repaint(im, { photo: url || '' }); });
    if (img?.dataset.dyn) { POSTS.set(id, { ...p, ...S.curPost }); await repaint(img, { photo: url || (draftPhoto(p) || '') }); const tr0 = $('.trk', c); if (tr0) tr0.style.transform = 'translateX(0)'; return; }   // url = the new photo, framed into the poster; null = back to the current poster
    if (img && url) { POSTS.set(id, { ...p, ...S.curPost }); img.loading = 'eager'; img.dataset.reframe = url; img.dataset.post = String(id); delete img.dataset.rfBusy; img.classList.remove('broken'); hydrateReframes(c); }
    else if (img) { img.removeAttribute('data-reframe'); delete img.dataset.recovered; delete img.dataset.rfBusy; img.src = p.frame_url || PENDING_FRAME; img.classList.remove('broken'); } const tr = $('.trk', c); if (tr) tr.style.transform = 'translateX(0)'; $$('.dots i', c).forEach((d, j) => d.classList.toggle('on', j === 0)); c?.classList.remove('replaced'); void c?.offsetWidth; c?.classList.add('replaced'); };
  const save = async (mo, msg) => {
    const before = S.curPost.media_override || null;
    const { data, error } = await sb.from('posts').update({ media_override: mo }).eq('id', id).select('id, media_override, media_applied, admin_version, admin_synced_version');
    if (error) throw error; if (!data?.length) throw new Error(t('editorNeeded'));
    Object.assign(S.curPost, data[0]);
    const ph = mo ? (mo.kind === 'video' ? mo.poster || null : mo.url) : null;
    const lay = posterLayoutOf(S.curPost); if (lay.slots[0]) lay.slots[0].url = ph || draftPhoto(S.curPost) || '';
    S.curPost.poster_layout = { count: lay.count, slots: lay.slots };
    try { await sb.from('posts').update({ poster_layout: S.curPost.poster_layout }).eq('id', id); } catch { /* layout column may lag the first deploy */ }
    slideBlobUrls.delete(id);
    await slide1(ph);
    try { const saved = await saveSlide1(id, ph || draftPhoto(S.curPost)); showSlide1(id, slideBlobUrls.get(id)); say(`${mediaState(S.curPost) || ''}<span>${esc(msg)} · સ્લાઇડ 1 સેવ થઈ</span>`, 'ok'); }
    catch (e) { console.warn('slide 1 save', e); }
    say(`${mediaState(S.curPost) || `<span class="chip st-draft">⏳ ${esc(t('pendingSync'))}</span>`}<span>${esc(msg)}</span>`, 'ok');
    toast('✓ ' + msg, 'ok', { label: t('undo'), fn: async () => { const r = await sb.from('posts').update({ media_override: before }).eq('id', id).select('id'); if (!r.error) { toast('↺', 'info'); openPost(id); } } });
    if (!$('#m-orig') && mo) $('.ai-b', box).insertAdjacentHTML('beforeend', `<button type="button" class="btn sm" id="m-orig">${ic('refresh')} ${esc(t('mOrig'))}</button>`), bindOrig();
    afterChangeQuiet();
  };
  const fail = (e) => say(esc(e.code === 402 ? t('aiCredits') : e.code === 429 ? `${t('aiLimit')}${e.retry ? ` (${e.retry}s)` : ''}` : e.code === 403 ? t('aiNoView') : e.code === 401 ? t('signIn') : `${t('aiDown')}${e.message ? ' · ' + e.message : ''}`), 'err');
  const bindOrig = () => $('#m-orig')?.addEventListener('click', async () => { if (busy) return; lock(true); try { await save(null, t('mReverted')); } catch (e) { fail(e); } finally { lock(false); } });
  bindOrig();
  $('#m-file').addEventListener('change', async (ev) => {
    const f = ev.target.files?.[0]; ev.target.value = ''; if (!f || busy) return;
    const isVid = /^video\//.test(f.type), isImg = /^image\/(jpeg|png|webp)$/.test(f.type);
    if (!isVid && !isImg) return say(esc(t('mType')), 'err');
    if (f.size > 50 * 1024 * 1024) return say(esc(t('mBig')), 'err');
    lock(true); say(`<span class="ai-spin"></span> ${esc(t('mUploading'))} <span class="mut">${esc(f.name)} · ${(f.size / 1048576).toFixed(1)} MB</span>`);
    try {
      const stamp = `${id}-${Date.now().toString(36)}`;
      if (isImg) {
        const u = URL.createObjectURL(f); const d = await imgDims(u); URL.revokeObjectURL(u); if (!okDims(d)) throw new Error(t('mBad'));
        const url = await putMedia(`up/${stamp}.${f.type.split('/')[1].replace('jpeg', 'jpg')}`, f, f.type);
        await save({ url, kind: 'image', source: 'upload' }, t('mSaved'));
      } else {
        const ps = await videoPoster(f); if (ps && !okDims(ps)) throw new Error(t('mBad'));
        const url = await putMedia(`up/${stamp}.${(f.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4'}`, f, f.type);
        const poster = ps?.blob ? await putMedia(`up/${stamp}-poster.jpg`, ps.blob, 'image/jpeg') : null;
        await save({ url, kind: 'video', poster, source: 'upload' }, t('mSaved'));
      }
    } catch (e) { fail(e); } finally { lock(false); }
  });
  const remake = async () => {
    if (busy) return; lock(true); say('');
    const steps = [t('mStep1'), t('mStep2'), t('mStep3'), t('mStep4')]; let k = 0;
    pv.hidden = false; pv.innerHTML = `<div class="m-skel"><div class="m-glow"></div><div class="m-step"><span class="ai-spin"></span> <b id="m-step">${esc(steps[0])}</b></div><div class="m-bar"><i></i></div></div>`;
    clearInterval(timer); timer = setInterval(() => { k = Math.min(steps.length - 1, k + 1); const e = $('#m-step'); if (e) e.textContent = steps[k]; }, 5000);
    try {
      const j = await callMediaAI({ post_id: id, variant: variant++ });
      await new Promise((res) => { const im = new Image(); im.onload = im.onerror = res; im.src = j.url; });
      clearInterval(timer);
      pv.innerHTML = `<div class="m-pv"><img src="${esc(j.url)}" alt=""><span class="m-badge">${ic('wand')} ${esc(t('mPreview'))} · ${esc(j.via)}</span></div>
        <p class="m-prompt mut">${esc(j.prompt || '')}</p>
        <div class="ai-b"><button type="button" class="btn sm ok" data-m="use">${ic('check')} ${esc(t('mUse'))}</button><button type="button" class="btn sm" data-m="again">${ic('refresh')} ${esc(t('mAgain'))}</button><button type="button" class="btn sm" data-m="keep">${ic('x')} ${esc(t('mKeep'))}</button></div>`;
      lock(false);
      previewUrl = j.url;
      try { await slide1(j.url); } catch (e) { console.warn('slide 1 preview', e); }
      $('[data-m=use]', pv).addEventListener('click', async () => { lock(true); try { previewUrl = null; await save({ url: j.url, kind: 'image', source: j.source || 'ai-ref', prompt: String(j.prompt || '').slice(0, 300) }, t('mSaved')); pv.hidden = true; pv.innerHTML = ''; } catch (e) { fail(e); } finally { lock(false); } });
      $('[data-m=again]', pv).addEventListener('click', remake);
      $('[data-m=keep]', pv).addEventListener('click', () => { pv.hidden = true; pv.innerHTML = ''; previewUrl = null; const back = draftPhoto(S.curPost); if (back) slide1(back); else { const im = $('#car .trk img'); if (im) { delete im.dataset.photo; delete im.dataset.painted; void paintDyn(im); } } });
    } catch (e) { clearInterval(timer); pv.hidden = true; pv.innerHTML = ''; fail(e); lock(false); }
  };
  $('#m-ai').addEventListener('click', remake);
}
async function paintLayout(id, lay) {
  S.curPost.poster_layout = { count: lay.count, slots: lay.slots };
  const cur = POSTS.get(id); if (cur) cur.poster_layout = S.curPost.poster_layout;
  POSTS.set(id, { ...(cur || {}), ...S.curPost });
  $$('#modal .trk img[data-dyn="1"], .pcard[data-id="' + id + '"] img[data-dyn="1"], .dm[data-id="' + id + '"] img[data-dyn="1"]').forEach((im) => { void repaint(im, { layout: lay, photo: lay.slots[0]?.url || '' }); });
  const tr = $('#car .trk'); if (tr) tr.style.transform = 'translateX(0)';
}
async function persistLayout(id, lay, msg) {
  const payload = { count: lay.count, slots: lay.slots.map((s) => ({ url: s.url || '', fx: s.fx, fy: s.fy, zoom: s.zoom })) };
  const { data, error } = await sb.from('posts').update({ poster_layout: payload }).eq('id', id).select('id, poster_layout, admin_version, admin_synced_version');
  if (error) throw error; if (!data?.length) throw new Error(t('editorNeeded'));
  Object.assign(S.curPost, data[0]);
  await paintLayout(id, posterLayoutOf(S.curPost));
  slideBlobUrls.delete(id);
  try { await saveSlide1(id, lay.slots[0]?.url || currentSlidePhoto(id)); showSlide1(id, slideBlobUrls.get(id)); } catch (e) { console.warn('slide 1 layout save', e); }
  if (msg) toast('✓ ' + msg, 'ok');
  afterChangeQuiet();
}
function refreshSlots(p) {
  const lay = posterLayoutOf(p), box = $('#slots'); if (!box) return;
  box.innerHTML = lay.count > 1 ? lay.slots.map((s, i) => slotCard(i, s, lay.count)).join('') : '';
  $$('[data-lay]').forEach((b) => b.classList.toggle('primary', Number(b.dataset.lay) === lay.count));
}
function bindLayout(id, p) {
  const box = $('#lbox'); if (!box) return;
  let busy = false, variant = 10;
  const lock = (on) => { busy = on; $$('button, input', box).forEach((x) => (x.disabled = on)); box.classList.toggle('busy', on); };
  const current = () => posterLayoutOf(S.curPost);
  const fail = (e) => toast(e.code === 402 ? t('aiCredits') : e.code === 429 ? t('aiLimit') : (e.message || t('aiDown')), 'err');
  $$('[data-lay]', box).forEach((b) => b.addEventListener('click', async () => {
    if (busy) return; const n = Number(b.dataset.lay); const lay = current(); if (n === lay.count) return;
    const next = { count: n, slots: [] };
    for (let i = 0; i < n; i++) next.slots.push(lay.slots[i] || { url: i === 0 ? (draftPhoto(S.curPost) || '') : '', fx: 50, fy: 38, zoom: 1 });
    lock(true);
    try { S.curPost.poster_layout = next; await persistLayout(id, next, t('layTitle')); refreshSlots(S.curPost); bindSlotControls(); }
    catch (e) { fail(e); } finally { lock(false); }
  }));
  const bindSlotControls = () => {
    $$('[data-swap]', box).forEach((b) => b.addEventListener('click', async () => {
      if (busy) return; const i = Number(b.dataset.swap), lay = current(); if (!lay.slots[i + 1]) return;
      [lay.slots[i], lay.slots[i + 1]] = [lay.slots[i + 1], lay.slots[i]];
      lock(true); try { await persistLayout(id, lay, t('slotSwap')); refreshSlots(S.curPost); bindSlotControls(); } catch (e) { fail(e); } finally { lock(false); }
    }));
    $$('[data-slot-file]', box).forEach((inp) => inp.addEventListener('change', async (ev) => {
      const f = ev.target.files?.[0]; ev.target.value = ''; if (!f || busy) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return toast(t('mType'), 'err');
      if (f.size > 50 * 1024 * 1024) return toast(t('mBig'), 'err');
      const i = Number(inp.dataset.slotFile); lock(true);
      try {
        const u = URL.createObjectURL(f); const d = await imgDims(u); URL.revokeObjectURL(u); if (!okDims(d)) throw new Error(t('mBad'));
        const url = await putMedia(`up/${id}-s${i + 1}-${Date.now().toString(36)}.${f.type.split('/')[1].replace('jpeg', 'jpg')}`, f, f.type);
        const lay = current(); lay.slots[i] = { ...(lay.slots[i] || {}), url, fx: 50, fy: 38, zoom: 1 };
        if (i === 0) {
          const { error } = await sb.from('posts').update({ media_override: { url, kind: 'image', source: 'upload' } }).eq('id', id);
          if (error) throw error; S.curPost.media_override = { url, kind: 'image', source: 'upload' };
        }
        await persistLayout(id, lay, t('mSaved')); refreshSlots(S.curPost); bindSlotControls();
      } catch (e) { fail(e); } finally { lock(false); }
    }));
    $$('[data-slot-ai]', box).forEach((b) => b.addEventListener('click', async () => {
      if (busy) return; const i = Number(b.dataset.slotAi), pv = $(`[data-slot-prev="${i}"]`, box); if (!pv) return;
      lock(true);
      const steps = [t('mStep1'), t('mStep2'), t('mStep3'), t('mStep4')]; let k = 0, timer = null;
      pv.hidden = false; pv.innerHTML = `<div class="m-skel"><div class="m-glow"></div><div class="m-step"><span class="ai-spin"></span> <b data-slot-step>${esc(steps[0])}</b></div><div class="m-bar"><i></i></div></div>`;
      timer = setInterval(() => { k = Math.min(steps.length - 1, k + 1); const e = $('[data-slot-step]', pv); if (e) e.textContent = steps[k]; }, 5000);
      try {
        const j = await callMediaAI({ post_id: id, variant: variant++ + i * 7 });
        await new Promise((res) => { const im = new Image(); im.onload = im.onerror = res; im.src = j.url; });
        clearInterval(timer);
        pv.innerHTML = `<div class="m-pv"><img src="${esc(j.url)}" alt=""><span class="m-badge">${ic('wand')} ${esc(t('mPreview'))}</span></div>
          <div class="ai-b"><button type="button" class="btn sm ok" data-slot-use="${i}">${ic('check')} ${esc(t('mUse'))}</button><button type="button" class="btn sm" data-slot-again="${i}">${ic('refresh')} ${esc(t('mAgain'))}</button><button type="button" class="btn sm" data-slot-keep="${i}">${ic('x')} ${esc(t('mKeep'))}</button></div>`;
        lock(false);
        const previewLay = current(); previewLay.slots[i] = { ...(previewLay.slots[i] || {}), url: j.url }; await paintLayout(id, previewLay);
        $('[data-slot-use]', pv)?.addEventListener('click', async () => {
          lock(true);
          try {
            const lay = current(); lay.slots[i] = { ...(lay.slots[i] || {}), url: j.url, fx: 50, fy: 38, zoom: 1 };
            if (i === 0) { await sb.from('posts').update({ media_override: { url: j.url, kind: 'image', source: j.source || 'ai-ref', prompt: String(j.prompt || '').slice(0, 300) } }).eq('id', id); S.curPost.media_override = { url: j.url, kind: 'image', source: j.source || 'ai-ref' }; }
            await persistLayout(id, lay, t('mSaved')); pv.hidden = true; pv.innerHTML = ''; refreshSlots(S.curPost); bindSlotControls();
          } catch (e) { fail(e); } finally { lock(false); }
        });
        $('[data-slot-again]', pv)?.addEventListener('click', () => b.click());
        $('[data-slot-keep]', pv)?.addEventListener('click', async () => { pv.hidden = true; pv.innerHTML = ''; await paintLayout(id, posterLayoutOf(S.curPost)); });
      } catch (e) { clearInterval(timer); pv.hidden = true; pv.innerHTML = ''; fail(e); lock(false); }
    }));
    const adj = async (i, key, val) => { const lay = current(); if (!lay.slots[i]) return; lay.slots[i][key] = val; S.curPost.poster_layout = lay; await paintLayout(id, lay); };
    $$('[data-fx]', box).forEach((el) => el.addEventListener('input', () => adj(Number(el.dataset.fx), 'fx', Number(el.value))));
    $$('[data-fy]', box).forEach((el) => el.addEventListener('input', () => adj(Number(el.dataset.fy), 'fy', Number(el.value))));
    $$('[data-zoom]', box).forEach((el) => el.addEventListener('input', () => adj(Number(el.dataset.zoom), 'zoom', Number(el.value) / 100)));
    $$('[data-fx], [data-fy], [data-zoom]', box).forEach((el) => el.addEventListener('change', async () => { try { await persistLayout(id, current()); } catch (e) { fail(e); } }));
  };
  bindSlotControls();
}
const afterChangeQuiet = () => { S.cache.pd = null; };
function closeModal() { const m = $('#modal'); if (m) m.innerHTML = ''; document.body.classList.remove('noscroll'); _closeModalLive(); }
const afterChange = () => { if (S.route === 'drafts' && S.reload) S.reload(); else renderView(); refreshBadges(); };
async function modalStatus(status) {
  const id = S.curPost?.id; if (!id) return;
  if (isIgPublished(S.curPost)) return;   // already on Instagram: status is owned by the DB publish state
  const prev = S.curPost.status; if (!(await setStatus(id, status, true))) return;
  toast(`✓ ${t(status)}`, 'ok', { label: t('undo'), fn: async () => { if (await setStatus(id, prev, true)) afterChange(); } });
  const i = S.list.indexOf(id); closeModal(); afterChange();
  return i;
}

// ---------- command palette (Ctrl/Cmd+K) ----------
async function openPalette() {
  const root = $('#pal'); if (!root) return; if ($('.pal', root)) return closePalette();
  root.innerHTML = `<div class="pal" id="palbg"><div class="pal-box"><div class="pal-in">${ic('search')}<input id="pq" placeholder="${esc(t('cmdPlace'))}" autocomplete="off" spellcheck="false"><span class="kbd">Esc</span></div><div class="pal-list" id="pl"></div><div class="pal-f"><span><span class="kbd">↑↓</span> ${esc(lang === 'gu' ? 'પસંદ' : 'move')}</span><span><span class="kbd">⏎</span> ${esc(t('open'))}</span><span><span class="kbd">Esc</span></span></div></div></div>`;
  const nav = NAV.filter(allowed).map((n) => ({ g: 'cmdNav', label: t(n.k), kw: n.k, ic: n.k, run: () => { location.hash = `#/${n.k}`; } }));
  const acts = [{ g: 'cmdAct', label: t('toggleLang'), ic: 'swap', run: () => { lang = lang === 'gu' ? 'en' : 'gu'; localStorage.setItem('att-lang', lang); document.documentElement.lang = lang; S.cache = {}; mountShell(); } },
    { g: 'cmdAct', label: t('refresh'), ic: 'refresh', run: () => { loadTicker(); renderView(); } },
    { g: 'cmdAct', label: t('signOut'), ic: 'logout', run: async () => { await sb.auth.signOut(); } }];
  let drafts = S.cache.pd || []; let sel = 0, shown = [];
  const draw = () => { const q = $('#pq').value.trim().toLowerCase(); const base = [...nav, ...acts].filter((i) => !q || i.label.toLowerCase().includes(q) || (i.kw || '').includes(q));
    const ds = q ? drafts.filter((d) => d.headline.toLowerCase().includes(q)).slice(0, 8).map((d) => ({ g: 'cmdDrafts', label: d.headline, ic: 'drafts', hint: t(d.status), run: () => openPost(d.id) })) : [];
    shown = [...ds, ...base]; sel = Math.min(sel, Math.max(0, shown.length - 1)); let g = '';
    $('#pl').innerHTML = shown.map((i, n) => { const h = i.g !== g ? `<div class="pal-g">${esc(t(i.g))}</div>` : ''; g = i.g; return `${h}<div class="pal-i ${n === sel ? 'on' : ''}" data-i="${n}">${ic(i.ic)}<span>${esc(i.label)}</span>${i.hint ? `<small>${esc(i.hint)}</small>` : ''}</div>`; }).join('') || `<div class="empty">${esc(t('noData'))}</div>`;
    $$('.pal-i').forEach((el) => { el.addEventListener('click', () => run(Number(el.dataset.i))); el.addEventListener('mousemove', () => { sel = Number(el.dataset.i); $$('.pal-i').forEach((x) => x.classList.toggle('on', x === el)); }); }); $('.pal-i.on')?.scrollIntoView({ block: 'nearest' }); };
  const run = (n) => { const it = shown[n]; if (!it) return; closePalette(); it.run(); };
  $('#pq').addEventListener('input', () => { sel = 0; draw(); });
  $('#pq').addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); } else if (e.key === 'Enter') run(sel); else if (e.key === 'Escape') closePalette(); });
  $('#palbg').addEventListener('click', (e) => { if (e.target.id === 'palbg') closePalette(); });
  draw(); $('#pq').focus();
  if (!S.cache.pd) { const { data } = await sb.from('posts').select('id, headline, status').eq('active', true).order('created_at', { ascending: false }).limit(200); S.cache.pd = data || []; drafts = S.cache.pd; if ($('#pq')) draw(); }
}
const closePalette = () => { const r = $('#pal'); if (r) r.innerHTML = ''; };

// ---------- keyboard ----------
function onKey(e) {
  if (!S.me) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if ($('#pal .pal')) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (ig().isOpen()) { if (e.key === 'Escape') { ig().close(); return; } return; }
  if ($('#modal .sheet')) {
    if (e.key === 'Escape') { closeModal(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { $('#pf')?.requestSubmit(); e.preventDefault(); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase();
    if (can.edit() && k === 'a') modalStatus('approved'); else if (can.edit() && k === 'r') modalStatus('rejected');
    else if ((k === 'j' || k === 'k') && S.list.length) { const i = S.list.indexOf(S.curPost?.id); const n = S.list[i + (k === 'j' ? 1 : -1)]; if (n) openPost(n); }
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || S.route !== 'drafts') return;
  const k = e.key.toLowerCase(); const i = S.list.indexOf(S.sel);
  if (k === 'j' || e.key === 'ArrowDown') { const n = S.list[Math.min(S.list.length - 1, i + 1)]; if (n) selectCard(n); e.preventDefault(); }
  else if (k === 'k' || e.key === 'ArrowUp') { const n = S.list[Math.max(0, i - 1)]; if (n) selectCard(n); e.preventDefault(); }
  else if (k === 'e' || e.key === 'Enter') { if (S.sel) openPost(S.sel); e.preventDefault(); }
  else if ((k === 'a' || k === 'r') && can.edit() && S.sel) { const c = $(`.pcard[data-id="${S.sel}"]`); if (c && $('.rail', c)) commit(c, k === 'a' ? 'approved' : 'rejected', k === 'a' ? 1 : -1); }
  else if (e.key === '/') { $('#q')?.focus(); e.preventDefault(); }
}

boot();
