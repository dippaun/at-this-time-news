// AT THIS TIME · Kalavad Admin — permanent client-side admin on GitHub Pages.
// Auth + data: Supabase (publishable key only; every permission is enforced by Postgres RLS on the server).
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://ieuvqiuzqyqfiiayafqo.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_hRulDCaEc1J9Xwly0dbDxg_Ji_aM8ZB'; // public by design
const SITE = 'https://dippaun.github.io/at-this-time-news';
const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'att-kalavad-admin' } });

// ---------- i18n ----------
const T = {
  gu: {
    brandSub: 'કાલાવડ એડમિન', signIn: 'સાઇન ઇન', email: 'ઈમેલ', password: 'પાસવર્ડ', signOut: 'સાઇન આઉટ', loginTitle: 'કાલાવડ ન્યૂઝરૂમ',
    loginLead: 'ડ્રાફ્ટ મંજૂર કરો, કૅપ્શન સુધારો, રીલ્સ અને મંડી ભાવ એક જ જગ્યાએ.', loginNote: 'ફક્ત એડમિન દ્વારા બનાવેલા એકાઉન્ટ જ સાઇન ઇન કરી શકે.',
    dashboard: 'ડેશબોર્ડ', drafts: 'ડ્રાફ્ટ કતાર', reels: 'રીલ્સ', keywords: 'ગામ અને કીવર્ડ', mandi: 'મંડી ભાવ', users: 'યુઝર્સ અને રોલ', settings: 'સેટિંગ્સ', activity: 'પ્રવૃત્તિ',
    draft: 'ડ્રાફ્ટ', approved: 'પોસ્ટ માટે તૈયાર', rejected: 'નામંજૂર', published: 'પ્રકાશિત', all: 'બધા',
    approve: 'મંજૂર · પોસ્ટ માટે તૈયાર', reject: 'નામંજૂર', toDraft: 'ડ્રાફ્ટમાં પાછું', save: 'સેવ કરો', markPublished: 'પ્રકાશિત તરીકે માર્ક',
    regenFrame: 'ફ્રેમ ફરી બનાવો', regenText: 'લખાણ ફરી બનાવો', igDemo: 'Instagram પર પોસ્ટ (ડેમો)', headline: 'હેડલાઇન', summary: 'સારાંશ', caption: 'કૅપ્શન', hashtags: 'હેશટૅગ',
    kalavadOnly: 'ફક્ત કાલાવડ', search: 'શોધો…', viewOnly: 'ફક્ત જોવાની પરવાનગી', pendingSync: 'આગામી સાયકલમાં પોર્ટલ પર જશે (≤ 5 મિનિટ)', synced: 'પોર્ટલ સાથે સિંક',
    waiting: 'મંજૂરીની રાહમાં', ready: 'પોસ્ટ માટે તૈયાર', kStories: 'કાલાવડ સમાચાર', lastSync: 'છેલ્લો સિંક', latestRates: 'તાજા મંડી ભાવ', recent: 'તાજેતરની પ્રવૃત્તિ',
    openPortal: 'પોર્ટલ ખોલો', villages: 'કાલાવડ તાલુકાનાં ગામ', addVillage: 'ગામ ઉમેરો', watchKw: 'વધારાના કીવર્ડ', addKw: 'કીવર્ડ ઉમેરો', en: 'અંગ્રેજી નામ', gu: 'ગુજરાતી નામ',
    role: 'રોલ', addUser: 'યુઝર ઉમેરો', resetPw: 'પાસવર્ડ બદલો', del: 'કાઢી નાખો', name: 'નામ', brand: 'બ્રાન્ડ', pipeline: 'પાઇપલાઇન', sources: 'સ્રોત', sync: 'સિંક ઇતિહાસ',
    commodity: 'જણસ', min: 'નીચો', max: 'ઊંચો', unit: 'એકમ', arrival: 'આવક', yard: 'યાર્ડ', date: 'તારીખ', noData: 'હજુ કંઈ નથી', hide: 'છુપાવો', show: 'બતાવો', refresh: 'રિફ્રેશ',
    editorNeeded: 'આ માટે એડિટર કે એડમિન રોલ જોઈએ', adminOnly: 'ફક્ત એડમિન', open: 'ખોલો', source: 'મૂળ અહેવાલ', publicPage: 'પોર્ટલ પેજ', queued: 'કતારમાં — 5 મિનિટમાં થશે',
  },
  en: {
    brandSub: 'Kalavad Admin', signIn: 'Sign in', email: 'Email', password: 'Password', signOut: 'Sign out', loginTitle: 'Kalavad Newsroom',
    loginLead: 'Approve drafts, polish captions, review reels and mandi rates in one place.', loginNote: 'Only accounts created by an admin can sign in.',
    dashboard: 'Dashboard', drafts: 'Drafts queue', reels: 'Reels', keywords: 'Villages & keywords', mandi: 'Mandi rates', users: 'Users & roles', settings: 'Settings', activity: 'Activity',
    draft: 'Draft', approved: 'Ready to post', rejected: 'Rejected', published: 'Published', all: 'All',
    approve: 'Approve · ready to post', reject: 'Reject', toDraft: 'Back to draft', save: 'Save', markPublished: 'Mark published',
    regenFrame: 'Regenerate frame', regenText: 'Regenerate text', igDemo: 'Post to Instagram (demo)', headline: 'Headline', summary: 'Summary', caption: 'Caption', hashtags: 'Hashtags',
    kalavadOnly: 'Kalavad only', search: 'Search…', viewOnly: 'View-only access', pendingSync: 'Goes to the portal on the next cycle (≤ 5 min)', synced: 'In sync with portal',
    waiting: 'Awaiting review', ready: 'Ready to post', kStories: 'Kalavad stories', lastSync: 'Last sync', latestRates: 'Latest mandi rates', recent: 'Recent activity',
    openPortal: 'Open portal', villages: 'Kalavad taluka villages', addVillage: 'Add village', watchKw: 'Extra watch keywords', addKw: 'Add keyword', en: 'English name', gu: 'Gujarati name',
    role: 'Role', addUser: 'Add user', resetPw: 'Reset password', del: 'Delete', name: 'Name', brand: 'Brand', pipeline: 'Pipeline', sources: 'Sources', sync: 'Sync history',
    commodity: 'Commodity', min: 'Min', max: 'Max', unit: 'Unit', arrival: 'Arrival', yard: 'Yard', date: 'Date', noData: 'Nothing yet', hide: 'Hide', show: 'Show', refresh: 'Refresh',
    editorNeeded: 'Needs the editor or admin role', adminOnly: 'Admins only', open: 'Open', source: 'Original report', publicPage: 'Portal page', queued: 'Queued — runs within 5 minutes',
  },
};
let lang = localStorage.getItem('att-lang') || 'gu';
const t = (k) => T[lang][k] ?? T.en[k] ?? k;

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = (d) => { if (!d) return '—'; const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); if (m < 1) return lang === 'gu' ? 'હમણાં' : 'just now'; if (m < 60) return `${m}m`; const h = Math.round(m / 60); return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`; };
const fmt = (d) => (d ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(d)) + ' IST' : '—');
const ICON = {
  dashboard: '<path d="M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z"/>',
  drafts: '<path d="M4 4h16v12H5.17L4 17.17zM8 8h8M8 12h5"/>',
  reels: '<path d="M4 4h16v16H4zM4 9h16M9 4l3 5M15 4l3 5M10 13v5l4-2.5z"/>',
  keywords: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  mandi: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  wand: '<path d="m15 4 5 5L9 20H4v-5zM13 6l5 5"/>', ig: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/>', pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/>',
};
const ic = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;
function toast(msg, kind = 'ok') {
  const el = document.createElement('div'); el.className = `toast ${kind}`; el.textContent = msg; $('#toasts').appendChild(el);
  setTimeout(() => el.classList.add('out'), 3200); setTimeout(() => el.remove(), 3700);
}
const statusChip = (s) => `<span class="chip st-${esc(s)}">${esc(t(s))}</span>`;
const imgFallback = "this.onerror=null; if(this.dataset.alt){this.src=this.dataset.alt; this.dataset.alt='';} else {this.replaceWith(Object.assign(document.createElement('div'),{className:'noimg',textContent:'No photo · ફોટો નથી'}))}";

// ---------- state ----------
const S = { session: null, me: null, route: 'dashboard', drafts: { status: 'draft', kalavad: true, q: '' } };
const can = { edit: () => ['admin', 'editor'].includes(S.me?.role), admin: () => S.me?.role === 'admin' };

// ---------- auth ----------
async function boot() {
  document.documentElement.lang = lang;
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  sb.auth.onAuthStateChange((_e, s) => { const had = !!S.session; S.session = s; if (!s && had) render(); });
  if (S.session) await loadMe();
  window.addEventListener('hashchange', () => { S.route = (location.hash.slice(2) || 'dashboard').split('?')[0]; render(); });
  S.route = (location.hash.slice(2) || 'dashboard').split('?')[0];
  render();
}
async function loadMe() {
  const { data, error } = await sb.from('profiles').select('*').eq('id', S.session.user.id).maybeSingle();
  if (error || !data) { await sb.auth.signOut(); S.session = null; S.me = null; toast(lang === 'gu' ? 'આ એકાઉન્ટ માટે રોલ નથી' : 'No role for this account', 'err'); return; }
  S.me = data;
}
function loginView() {
  document.body.innerHTML = `<div id="toasts"></div>
  <div class="login">
    <section class="login-art">
      <div class="logo"><span class="mark">AT</span><div><b>AT THIS TIME</b><small>${esc(t('brandSub'))}</small></div></div>
      <div class="login-copy"><div class="eyebrow">KALAVAD · કાલાવડ</div><h1 class="gu">${esc(t('loginTitle'))}</h1><p>${esc(t('loginLead'))}</p>
        <ul><li>${ic('check')} ${esc(t('drafts'))}</li><li>${ic('check')} ${esc(t('reels'))}</li><li>${ic('check')} ${esc(t('mandi'))}</li></ul></div>
      <div class="login-foot">dippaun.github.io/at-this-time-news/kalavad</div>
    </section>
    <section class="login-form">
      <form id="lf" autocomplete="on">
        <div class="lang-switch">${langSwitch()}</div>
        <h2>${esc(t('signIn'))}</h2><p class="muted">${esc(t('loginNote'))}</p>
        <label>${esc(t('email'))}<input name="email" type="email" required autocomplete="username" placeholder="name@example.com"></label>
        <label>${esc(t('password'))}<input name="password" type="password" required autocomplete="current-password" placeholder="••••••••"></label>
        <button class="btn primary lg" type="submit">${ic('lock')} ${esc(t('signIn'))}</button>
        <p class="err" id="lerr" role="alert"></p>
      </form>
    </section>
  </div>`;
  bindLang();
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = new FormData(e.target); const b = e.target.querySelector('button'); b.disabled = true; $('#lerr').textContent = '';
    const { data, error } = await sb.auth.signInWithPassword({ email: String(f.get('email')).trim(), password: String(f.get('password')) });
    b.disabled = false;
    if (error) { $('#lerr').textContent = error.message; return; }
    S.session = data.session; await loadMe(); render();
  });
}
const langSwitch = () => `<button type="button" data-lang="gu" class="${lang === 'gu' ? 'on' : ''}">ગુજ</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button>`;
function bindLang() { $$('[data-lang]').forEach((b) => b.addEventListener('click', () => { lang = b.dataset.lang; localStorage.setItem('att-lang', lang); document.documentElement.lang = lang; render(); })); }

// ---------- shell ----------
const NAV = ['dashboard', 'drafts', 'reels', 'keywords', 'mandi', 'activity', 'users', 'settings'];
function shell() {
  const nav = NAV.filter((k) => (k === 'users' ? can.admin() : k === 'activity' ? can.edit() : true))
    .map((k) => `<a href="#/${k}" class="${S.route === k ? 'on' : ''}">${ic(k)}<span>${esc(t(k))}</span>${k === 'drafts' ? '<em id="nav-count"></em>' : ''}</a>`).join('');
  document.body.innerHTML = `<div id="toasts"></div><div id="modal"></div>
  <div class="app">
    <aside class="side">
      <div class="logo"><span class="mark">AT</span><div><b>AT THIS TIME</b><small>${esc(t('brandSub'))}</small></div></div>
      <nav>${nav}</nav>
      <div class="side-foot">
        <div class="lang-switch dark">${langSwitch()}</div>
        <div class="me"><div class="avatar">${esc((S.me.display_name || S.me.email)[0].toUpperCase())}</div><div><b>${esc(S.me.display_name || S.me.email)}</b><small>${esc(S.me.email)}</small></div><span class="role r-${esc(S.me.role)}">${esc(S.me.role)}</span></div>
        <button class="btn ghost-dark" id="out">${ic('logout')} ${esc(t('signOut'))}</button>
      </div>
    </aside>
    <main><header class="top"><div><div class="crumb">KALAVAD · કાલાવડ</div><h1 id="title">${esc(t(S.route))}</h1></div>
      <div class="top-actions">${!can.edit() ? `<span class="chip st-viewer">${ic('lock')} ${esc(t('viewOnly'))}</span>` : ''}<a class="btn" href="${SITE}/kalavad/" target="_blank" rel="noopener">${ic('ext')} ${esc(t('openPortal'))}</a></div></header>
      <section id="view" class="view"><div class="skeleton-grid">${'<div class="sk"></div>'.repeat(6)}</div></section></main>
  </div>`;
  bindLang();
  $('#out').addEventListener('click', async () => { await sb.auth.signOut(); S.session = null; S.me = null; render(); });
  sb.from('posts').select('id, stories!inner(kalavad)', { count: 'exact', head: true }).eq('status', 'draft').eq('active', true).eq('stories.kalavad', true).then(({ count }) => { const n = $('#nav-count'); if (n && count) n.textContent = count; });
}

async function render() {
  if (!S.session || !S.me) return loginView();
  if (!NAV.includes(S.route)) S.route = 'dashboard';
  if ((S.route === 'users' && !can.admin()) || (S.route === 'activity' && !can.edit())) S.route = 'dashboard';
  shell();
  try { await VIEWS[S.route]($('#view')); } catch (e) { $('#view').innerHTML = `<div class="empty err">${esc(e.message || e)}</div>`; }
}

// ---------- views ----------
const VIEWS = {
  async dashboard(v) {
    const c = (q) => q.then((r) => r.count ?? 0);
    const head = () => sb.from('posts').select('id, stories!inner(kalavad)', { count: 'exact', head: true }).eq('active', true).eq('stories.kalavad', true);
    const [draft, ready, rej, pub, kst, reels, sync, rates, audit, latest] = await Promise.all([
      c(head().eq('status', 'draft')), c(head().eq('status', 'approved')), c(head().eq('status', 'rejected')), c(head().eq('status', 'published')),
      c(sb.from('stories').select('id', { count: 'exact', head: true }).eq('kalavad', true)), c(sb.from('reels').select('tag', { count: 'exact', head: true })),
      sb.from('sync_runs').select('*').order('at', { ascending: false }).limit(1).then((r) => r.data?.[0]),
      sb.from('mandi_rates').select('*').eq('yard', 'કાલાવડ').order('date', { ascending: false }).limit(8).then((r) => r.data || []),
      can.edit() ? sb.from('audit_log').select('*').order('at', { ascending: false }).limit(8).then((r) => r.data || []) : Promise.resolve([]),
      sb.from('posts').select('*, story:stories!inner(*)').eq('active', true).eq('story.kalavad', true).eq('status', 'draft').order('created_at', { ascending: false }).limit(4).then((r) => r.data || []),
    ]);
    const kpi = (label, n, tone, href, sub = '') => `<a class="kpi ${tone}" href="${href}"><span>${esc(label)}</span><b>${esc(n)}</b><small>${esc(sub)}</small></a>`;
    v.innerHTML = `
      <div class="kpis">
        ${kpi(t('waiting'), draft, 'amber', '#/drafts', t('kalavadOnly'))}${kpi(t('ready'), ready, 'green', '#/drafts', t('approved'))}
        ${kpi(t('published'), pub, 'blue', '#/drafts', '')}${kpi(t('rejected'), rej, 'red', '#/drafts', '')}
        ${kpi(t('kStories'), kst, 'navy', '#/drafts', '')}${kpi(t('reels'), reels, 'violet', '#/reels', '')}
      </div>
      <div class="grid2">
        <div class="card"><div class="card-h"><h3>${esc(t('waiting'))}</h3><a href="#/drafts" class="link">${esc(t('open'))} →</a></div>
          <div class="mini-posts">${latest.map(miniPost).join('') || `<div class="empty">${esc(t('noData'))}</div>`}</div></div>
        <div class="stack">
          <div class="card sync"><div class="pulse"></div><div><span class="muted">${esc(t('lastSync'))}</span><b>${sync ? `${ago(sync.at)} · ${fmt(sync.at)}` : '—'}</b>
            <small class="muted">${sync ? `${sync.counts.posts} drafts · ${sync.counts.stories} stories · ${sync.counts.mandi} mandi` : ''}</small></div></div>
          <div class="card"><div class="card-h"><h3>${esc(t('latestRates'))} · કાલાવડ</h3><a href="#/mandi" class="link">${esc(t('open'))} →</a></div>
            ${rates.length ? `<table class="tbl"><tbody>${rates.map((r) => `<tr><td class="gu">${esc(r.commodity)}</td><td class="num">₹${esc(r.min_price)}–${esc(r.max_price)}</td><td class="muted">${esc(r.date)}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">${esc(t('noData'))}</div>`}</div>
          ${can.edit() ? `<div class="card"><div class="card-h"><h3>${esc(t('recent'))}</h3><a href="#/activity" class="link">${esc(t('open'))} →</a></div>${auditList(audit)}</div>` : ''}
        </div>
      </div>`;
    $$('.mini-post', v).forEach((el) => el.addEventListener('click', () => openPost(Number(el.dataset.id))));
  },

  async drafts(v) {
    const f = S.drafts;
    const tabs = ['draft', 'approved', 'published', 'rejected', 'all'];
    v.innerHTML = `<div class="toolbar">
        <div class="tabs">${tabs.map((s) => `<button data-st="${s}" class="${f.status === s ? 'on' : ''}">${esc(t(s))}<em data-n="${s}"></em></button>`).join('')}</div>
        <div class="tool-r"><label class="switch"><input type="checkbox" id="konly" ${f.kalavad ? 'checked' : ''}><span></span>${esc(t('kalavadOnly'))}</label>
        <input id="q" class="search" placeholder="${esc(t('search'))}" value="${esc(f.q)}"></div></div>
      <div id="plist" class="posts"><div class="skeleton-grid">${'<div class="sk tall"></div>'.repeat(8)}</div></div>`;
    $$('[data-st]', v).forEach((b) => b.addEventListener('click', () => { f.status = b.dataset.st; VIEWS.drafts(v); }));
    $('#konly', v).addEventListener('change', (e) => { f.kalavad = e.target.checked; VIEWS.drafts(v); });
    let tm; $('#q', v).addEventListener('input', (e) => { clearTimeout(tm); tm = setTimeout(() => { f.q = e.target.value; loadList(); }, 300); });
    const base = () => { let q = sb.from('posts').select(`*, story:stories${f.kalavad ? '!inner' : ''}(*)`, { count: 'exact' }).eq('active', true); if (f.kalavad) q = q.eq('story.kalavad', true); return q; };
    for (const s of tabs) {
      let q = sb.from('posts').select(`id, stories${f.kalavad ? '!inner' : ''}(kalavad)`, { count: 'exact', head: true }).eq('active', true);
      if (f.kalavad) q = q.eq('stories.kalavad', true); if (s !== 'all') q = q.eq('status', s);
      q.then(({ count }) => { const el = $(`[data-n="${s}"]`, v); if (el) el.textContent = count ?? ''; });
    }
    async function loadList() {
      let q = base(); if (f.status !== 'all') q = q.eq('status', f.status);
      if (f.q) q = q.or(`headline.ilike.%${f.q.replace(/[,()%]/g, ' ')}%,caption.ilike.%${f.q.replace(/[,()%]/g, ' ')}%`);
      const { data, error } = await q.order('created_at', { ascending: false }).limit(120);
      if (error) throw error;
      $('#plist', v).innerHTML = data.length ? data.map(postCard).join('') : `<div class="empty big">${esc(t('noData'))}</div>`;
      $$('.pcard', v).forEach((el) => el.addEventListener('click', (e) => { if (e.target.closest('[data-quick]')) return; openPost(Number(el.dataset.id)); }));
      $$('[data-quick]', v).forEach((b) => b.addEventListener('click', async () => { await setStatus(Number(b.dataset.id), b.dataset.quick); VIEWS.drafts(v); }));
    }
    await loadList();
  },

  async reels(v) {
    const { data } = await sb.from('reels').select('*').order('created_at', { ascending: false });
    v.innerHTML = `<div class="reels">${(data || []).map((r) => `<div class="card reel ${r.hidden ? 'dim' : ''}">
        <video src="${esc(r.url)}" poster="${esc(r.poster || '')}" controls playsinline preload="none"></video>
        <div class="reel-b"><b class="gu">${esc(r.title || r.tag)}</b><small class="muted">${fmt(r.created_at)} · ${(r.story_ids || []).length} stories</small>
        <div class="row"><a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener">${ic('ext')} MP4</a>${can.edit() ? `<button class="btn sm" data-hide="${esc(r.tag)}" data-v="${r.hidden ? '0' : '1'}">${esc(r.hidden ? t('show') : t('hide'))}</button>` : ''}</div></div></div>`).join('') || `<div class="empty big">${esc(t('noData'))}</div>`}</div>`;
    $$('[data-hide]', v).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('reels').update({ hidden: b.dataset.v === '1' }).eq('tag', b.dataset.hide); if (error) return toast(error.message, 'err'); VIEWS.reels(v); }));
  },

  async keywords(v) {
    const { data } = await sb.from('keywords').select('*').order('origin', { ascending: false }).order('en');
    const vil = (data || []).filter((k) => k.kind === 'village'), w = (data || []).filter((k) => k.kind === 'watch');
    const adm = can.admin();
    const form = (kind, label) => adm ? `<form class="addform" data-kind="${kind}"><input name="en" required placeholder="${esc(t('en'))} (e.g. Moti Vavdi)"><input name="gu" placeholder="${esc(t('gu'))} (e.g. મોટી વાવડી)"><button class="btn primary">${esc(label)}</button></form>` : `<p class="muted">${ic('lock')} ${esc(t('adminOnly'))}</p>`;
    const chip = (k) => `<span class="kw ${k.enabled ? '' : 'off'} ${k.origin === 'admin' ? 'new' : ''}"><b class="gu">${esc(k.gu || k.en)}</b><small>${esc(k.en)}</small>${adm ? `<button title="on/off" data-tog="${k.id}" data-v="${k.enabled ? 0 : 1}">${k.enabled ? '✓' : '○'}</button>${k.origin === 'admin' ? `<button title="delete" data-del="${k.id}">✕</button>` : ''}` : ''}</span>`;
    v.innerHTML = `<div class="card"><div class="card-h"><h3>${esc(t('villages'))} <em class="count">${vil.filter((x) => x.enabled).length}</em></h3></div>
        <p class="muted">${lang === 'gu' ? 'નવું ગામ ઉમેરતાં જ આગામી સાયકલથી તેના સમાચાર શોધાય અને કાલાવડ પોર્ટલ પર જાય.' : 'A new village is searched from the next cycle and its news lands on the Kalavad portal.'}</p>
        ${form('village', t('addVillage'))}<div class="kws">${vil.map(chip).join('')}</div></div>
      <div class="card"><div class="card-h"><h3>${esc(t('watchKw'))}</h3></div>
        <p class="muted">${lang === 'gu' ? 'બીજા કોઈ શહેર/ગામ માટે અલગ પેજ (/tag/...) બનશે.' : 'Any other town/village gets its own /tag/... page.'}</p>
        ${form('watch', t('addKw'))}<div class="kws">${w.map(chip).join('') || `<span class="muted">${esc(t('noData'))}</span>`}</div></div>`;
    $$('.addform', v).forEach((fm) => fm.addEventListener('submit', async (e) => {
      e.preventDefault(); const fd = new FormData(fm);
      const { error } = await sb.from('keywords').insert({ kind: fm.dataset.kind, parent: 'kalavad', en: String(fd.get('en')).trim(), gu: String(fd.get('gu') || '').trim() });
      if (error) return toast(error.message, 'err'); toast('✓ ' + t('queued')); VIEWS.keywords(v);
    }));
    $$('[data-tog]', v).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('keywords').update({ enabled: b.dataset.v === '1' }).eq('id', b.dataset.tog); if (error) toast(error.message, 'err'); VIEWS.keywords(v); }));
    $$('[data-del]', v).forEach((b) => b.addEventListener('click', async () => { if (!confirm('Delete?')) return; const { error } = await sb.from('keywords').delete().eq('id', b.dataset.del); if (error) toast(error.message, 'err'); VIEWS.keywords(v); }));
  },

  async mandi(v) {
    const { data } = await sb.from('mandi_rates').select('*').order('date', { ascending: false }).order('yard').limit(1000);
    const rows = data || [];
    const yards = [...new Set(rows.map((r) => r.yard))].sort((a, b) => (a === 'કાલાવડ' ? -1 : b === 'કાલાવડ' ? 1 : a.localeCompare(b)));
    const y0 = v.dataset.yard && yards.includes(v.dataset.yard) ? v.dataset.yard : yards[0];
    const dates = [...new Set(rows.filter((r) => r.yard === y0).map((r) => r.date))];
    const d0 = v.dataset.date && dates.includes(v.dataset.date) ? v.dataset.date : dates[0];
    const list = rows.filter((r) => r.yard === y0 && r.date === d0);
    const src = (list[0]?.source || '').split('|');
    v.innerHTML = `<div class="toolbar"><div class="tabs">${yards.map((y) => `<button data-y="${esc(y)}" class="gu ${y === y0 ? 'on' : ''}">${esc(y)}</button>`).join('')}</div>
      <div class="tool-r"><select id="md">${dates.map((d) => `<option ${d === d0 ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div></div>
      <div class="card">${list.length ? `<table class="tbl big"><thead><tr><th>${esc(t('commodity'))}</th><th class="num">${esc(t('min'))}</th><th class="num">${esc(t('max'))}</th><th>${esc(t('unit'))}</th><th>${esc(t('arrival'))}</th></tr></thead>
        <tbody>${list.map((r) => `<tr><td class="gu"><b>${esc(r.commodity)}</b></td><td class="num">₹${esc(r.min_price)}</td><td class="num"><b>₹${esc(r.max_price)}</b></td><td class="gu muted">${esc(r.unit)}</td><td class="muted">${esc(r.arrival || '—')}</td></tr>`).join('')}</tbody></table>
        <p class="muted small">${esc(src[0] || '')} ${src[1] ? `· <a class="link" href="${esc(src[1])}" target="_blank" rel="noopener">source</a>` : ''}</p>` : `<div class="empty">${esc(t('noData'))}</div>`}</div>`;
    $$('[data-y]', v).forEach((b) => b.addEventListener('click', () => { v.dataset.yard = b.dataset.y; v.dataset.date = ''; VIEWS.mandi(v); }));
    $('#md', v)?.addEventListener('change', (e) => { v.dataset.date = e.target.value; VIEWS.mandi(v); });
  },

  async activity(v) {
    const { data } = await sb.from('audit_log').select('*').order('at', { ascending: false }).limit(150);
    v.innerHTML = `<div class="card">${auditList(data || [])}</div>`;
  },

  async users(v) {
    const { data, error } = await sb.from('profiles').select('*').order('created_at');
    if (error) throw error;
    v.innerHTML = `<div class="card"><div class="card-h"><h3>${esc(t('users'))}</h3></div>
      <table class="tbl big"><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('email'))}</th><th>${esc(t('role'))}</th><th></th></tr></thead><tbody>
      ${data.map((u) => `<tr><td><b>${esc(u.display_name || '')}</b></td><td>${esc(u.email)}</td>
        <td><select data-role="${u.id}" ${u.id === S.me.id ? 'disabled' : ''}>${['admin', 'editor', 'viewer'].map((r) => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
        <td class="row-end">${u.id === S.me.id ? `<span class="muted small">you</span>` : `<button class="btn sm" data-pw="${u.id}">${esc(t('resetPw'))}</button><button class="btn sm danger" data-deluser="${u.id}">${esc(t('del'))}</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="card"><div class="card-h"><h3>${esc(t('addUser'))}</h3></div>
        <form id="nu" class="addform wide"><input name="display_name" placeholder="${esc(t('name'))}"><input name="email" type="email" required placeholder="${esc(t('email'))}">
        <input name="password" type="text" minlength="8" required placeholder="${esc(t('password'))} (min 8)"><select name="role"><option>viewer</option><option>editor</option><option>admin</option></select>
        <button class="btn primary">${esc(t('addUser'))}</button></form>
        <p class="muted small">${lang === 'gu' ? 'જાહેર સાઇન-અપ બંધ છે. ફક્ત એડમિન અહીંથી એકાઉન્ટ બનાવી શકે.' : 'Public sign-up is disabled. Only admins can create accounts here.'}</p></div>
      <div class="card"><div class="card-h"><h3>${lang === 'gu' ? 'રોલ પ્રમાણે પરવાનગી' : 'What each role can do'}</h3></div>
        <table class="tbl"><tbody>
        <tr><td><span class="role r-viewer">viewer</span></td><td>${lang === 'gu' ? 'બધું જોઈ શકે, ફેરફાર નહીં' : 'Sees everything, cannot change anything'}</td></tr>
        <tr><td><span class="role r-editor">editor</span></td><td>${lang === 'gu' ? 'ડ્રાફ્ટ મંજૂર/નામંજૂર, હેડલાઇન-કૅપ્શન સુધારે, ફ્રેમ ફરી બનાવે, રીલ છુપાવે' : 'Approves/rejects drafts, edits headline & caption, regenerates frames, hides reels'}</td></tr>
        <tr><td><span class="role r-admin">admin</span></td><td>${lang === 'gu' ? 'બધું + યુઝર્સ, ગામ/કીવર્ડ, સ્રોત અને સેટિંગ્સ' : 'Everything + users, villages/keywords, sources and settings'}</td></tr></tbody></table></div>`;
    $$('[data-role]', v).forEach((s) => s.addEventListener('change', async () => { const { error } = await sb.from('profiles').update({ role: s.value }).eq('id', s.dataset.role); if (error) { toast(error.message, 'err'); VIEWS.users(v); } else toast('✓ ' + s.value); }));
    const fn = async (body) => { const { data, error } = await sb.functions.invoke('admin-users', { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); } return data; };
    $('#nu', v).addEventListener('submit', async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); try { await fn({ action: 'create', ...fd }); toast('✓ ' + fd.email); VIEWS.users(v); } catch (err) { toast(err.message, 'err'); } });
    $$('[data-pw]', v).forEach((b) => b.addEventListener('click', async () => { const pw = prompt(lang === 'gu' ? 'નવો પાસવર્ડ (8+ અક્ષર)' : 'New password (8+ chars)'); if (!pw) return; try { await fn({ action: 'reset_password', user_id: b.dataset.pw, password: pw }); toast('✓'); } catch (err) { toast(err.message, 'err'); } }));
    $$('[data-deluser]', v).forEach((b) => b.addEventListener('click', async () => { if (!confirm('Delete user?')) return; try { await fn({ action: 'delete', user_id: b.dataset.deluser }); toast('✓'); VIEWS.users(v); } catch (err) { toast(err.message, 'err'); } }));
  },

  async settings(v) {
    const [{ data: st }, { data: src }, { data: runs }] = await Promise.all([sb.from('app_settings').select('*'), sb.from('sources').select('*').order('id'), sb.from('sync_runs').select('*').order('at', { ascending: false }).limit(12)]);
    const S_ = Object.fromEntries((st || []).map((x) => [x.key, x.value]));
    const adm = can.admin(), dis = adm ? '' : 'disabled';
    const b = S_.brand || {}, p = S_.pipeline || {};
    v.innerHTML = `<div class="grid2"><div class="stack">
      <form class="card form" data-key="brand"><div class="card-h"><h3>${esc(t('brand'))}</h3>${adm ? '' : `<span class="muted small">${ic('lock')} ${esc(t('adminOnly'))}</span>`}</div>
        <label>Brand<input name="brandName" value="${esc(b.brandName || '')}" ${dis}></label><label>Instagram handle<input name="handle" value="${esc(b.handle || '')}" ${dis}></label>
        <label>WhatsApp<input name="whatsapp" value="${esc(b.whatsapp || '')}" ${dis}></label>${adm ? `<button class="btn primary">${esc(t('save'))}</button>` : ''}</form>
      <form class="card form" data-key="pipeline"><div class="card-h"><h3>${esc(t('pipeline'))}</h3></div>
        <label>${lang === 'gu' ? 'દરેક રનમાં વધુમાં વધુ પોસ્ટ' : 'Max posts per run'}<input name="maxPerRun" type="number" min="1" max="30" value="${esc(p.maxPerRun ?? 6)}" ${dis}></label>
        <label>${lang === 'gu' ? 'ઓટો-મંજૂરી સ્કોર (0 = બંધ, કાલાવડ માટે હંમેશાં મેન્યુઅલ)' : 'Auto-approve score (0 = off; Kalavad always manual)'}<input name="autoApproveScore" type="number" min="0" max="100" value="${esc(p.autoApproveScore ?? 0)}" ${dis}></label>
        ${adm ? `<button class="btn primary">${esc(t('save'))}</button>` : ''}</form>
      <div class="card"><div class="card-h"><h3>Instagram</h3><span class="chip st-draft">DEMO</span></div><p class="muted">${lang === 'gu' ? 'સીધું પબ્લિશિંગ હજુ ડેમો છે. “પોસ્ટ માટે તૈયાર” એટલે ફ્રેમ + કૅપ્શન તૈયાર — ડાઉનલોડ કરી પોસ્ટ કરો.' : 'Direct publishing is stubbed (demo). “Ready to post” means frame + caption are final — download and post.'}</p></div>
    </div><div class="stack">
      <div class="card"><div class="card-h"><h3>${esc(t('sources'))}</h3></div><div class="srcs">${(src || []).map((s) => `<label class="src"><input type="checkbox" data-src="${s.id}" ${s.enabled ? 'checked' : ''} ${dis}><span><b>${esc(s.name)}</b><small class="muted">${esc(s.last_status || '')} · ${esc(s.last_count ?? 0)} · ${ago(s.last_fetched_at)}</small></span></label>`).join('')}</div></div>
      <div class="card"><div class="card-h"><h3>${esc(t('sync'))}</h3></div><table class="tbl"><tbody>${(runs || []).map((r) => `<tr><td>${fmt(r.at)}</td><td class="muted">${esc(r.counts.posts)} drafts · ${esc(r.counts.stories)} stories · ${esc(r.counts.mandi)} mandi</td></tr>`).join('')}</tbody></table>
      <p class="muted small">${lang === 'gu' ? 'GitHub Actions દર 5 મિનિટે સિંક કરે છે; એ જ પ્રવૃત્તિથી ફ્રી Supabase પ્રોજેક્ટ ચાલુ રહે છે.' : 'GitHub Actions syncs every 5 minutes; that same activity keeps the free Supabase project awake.'}</p></div>
    </div></div>`;
    $$('form[data-key]', v).forEach((fm) => fm.addEventListener('submit', async (e) => {
      e.preventDefault(); const fd = Object.fromEntries(new FormData(fm));
      const key = fm.dataset.key; const value = { ...(S_[key] || {}), ...Object.fromEntries(Object.entries(fd).map(([k, x]) => [k, key === 'pipeline' ? Number(x) : x])) };
      const { error } = await sb.from('app_settings').update({ value }).eq('key', key); if (error) return toast(error.message, 'err'); toast('✓ ' + t('queued'));
    }));
    $$('[data-src]', v).forEach((c) => c.addEventListener('change', async () => { const { error } = await sb.from('sources').update({ enabled: c.checked }).eq('id', c.dataset.src); if (error) { toast(error.message, 'err'); c.checked = !c.checked; } else toast('✓ ' + t('queued')); }));
  },
};

// ---------- post pieces ----------
const frameImg = (p, cls = '') => `<img class="${cls}" src="${esc(p.frame_url || p.story?.image_url || '')}" data-alt="${esc(p.story?.image_url || '')}" alt="" loading="lazy" onerror="${imgFallback}">`;
function miniPost(p) {
  return `<div class="mini-post" data-id="${p.id}">${frameImg(p)}<div><b class="gu">${esc(p.headline)}</b><small class="muted">${esc(p.location || 'કાલાવડ')} · ${ago(p.story?.published_at || p.created_at)}</small></div></div>`;
}
function postCard(p) {
  const pending = p.admin_version > p.admin_synced_version;
  return `<article class="pcard" data-id="${p.id}">
    <div class="pimg">${frameImg(p)}${statusChip(p.status)}${(p.slides || []).length ? `<span class="slides">1/${(p.slides || []).length + 1}</span>` : ''}${pending ? `<span class="sync-dot" title="${esc(t('pendingSync'))}"></span>` : ''}</div>
    <div class="pbody"><h4 class="gu">${esc(p.headline)}</h4>
      <div class="meta">${ic('pin')}<span class="gu">${esc(p.location || p.story?.place || 'કાલાવડ')}</span><span>·</span><span>${ago(p.story?.published_at || p.created_at)}</span><span class="pub">${esc(p.story?.publisher || '')}</span></div>
      ${can.edit() && p.status !== 'published' ? `<div class="quick">${p.status !== 'approved' ? `<button class="btn sm ok" data-quick="approved" data-id="${p.id}">${ic('check')} ${esc(t('approved'))}</button>` : ''}${p.status !== 'rejected' ? `<button class="btn sm danger" data-quick="rejected" data-id="${p.id}">${ic('x')}</button>` : `<button class="btn sm" data-quick="draft" data-id="${p.id}">${esc(t('toDraft'))}</button>`}</div>` : ''}
    </div></article>`;
}
function auditList(rows) {
  if (!rows.length) return `<div class="empty">${esc(t('noData'))}</div>`;
  const label = (a) => ({ 'post.approved': '✓ approved', 'post.rejected': '✕ rejected', 'post.draft': '↺ back to draft', 'post.published': '★ published', 'post.edit': '✎ edited' }[a] || a);
  return `<ul class="audit">${rows.map((r) => `<li><span class="dot a-${esc(String(r.action).split('.').pop())}"></span><div><b>${esc(label(r.action))}</b> <span class="muted">${esc(r.entity)} #${esc(r.entity_id)}${r.details?.headline ? ` · <span class="gu">${esc(String(r.details.headline).slice(0, 60))}</span>` : ''}${r.details?.en ? ` · ${esc(r.details.en)}` : ''}</span><small class="muted">${esc(r.actor_email || 'pipeline')} · ${fmt(r.at)}</small></div></li>`).join('')}</ul>`;
}
async function setStatus(id, status) {
  const { data, error } = await sb.from('posts').update({ status }).eq('id', id).select('id');
  if (error) { toast(error.message, 'err'); return false; }
  if (!data?.length) { toast(t('editorNeeded'), 'err'); return false; }
  toast(`✓ ${t(status)} — ${t('pendingSync')}`); return true;
}

async function openPost(id) {
  const { data: p, error } = await sb.from('posts').select('*, story:stories(*)').eq('id', id).single();
  if (error) return toast(error.message, 'err');
  const { data: jobs } = await sb.from('jobs').select('*').eq('post_id', id).order('created_at', { ascending: false }).limit(3);
  const ed = can.edit(), ro = ed ? '' : 'readonly';
  const frames = [p.frame_url, ...(p.slides || [])].filter(Boolean);
  const pending = p.admin_version > p.admin_synced_version;
  $('#modal').innerHTML = `<div class="ov" data-close></div><div class="sheet" role="dialog" aria-modal="true">
    <button class="x" data-close aria-label="close">${ic('x')}</button>
    <div class="sheet-l">
      <div class="phone"><div class="ph-top"><span class="mark sm">AT</span><b>at_this_time</b><small>${esc(p.location || 'કાલાવડ')}</small></div>
        <div class="carousel" id="car">${frames.map((u, i) => `<img src="${esc(u)}" data-alt="${i === 0 ? esc(p.story?.image_url || '') : ''}" class="${i === 0 ? 'on' : ''}" alt="" onerror="${imgFallback}">`).join('') || frameImg(p, 'on')}
          ${frames.length > 1 ? `<button class="nav l" data-car="-1">${ic('left')}</button><button class="nav r" data-car="1">${ic('right')}</button><div class="dots">${frames.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>
        <div class="ph-cap gu"><b>at_this_time</b> ${esc(p.caption).replace(/\n/g, '<br>')}</div></div>
      <div class="row center">${p.reel_frame_url ? `<a class="btn sm" href="${esc(p.reel_frame_url)}" target="_blank" rel="noopener">${ic('reels')} 9:16</a>` : ''}${p.story?.public_url ? `<a class="btn sm" href="${esc(p.story.public_url)}" target="_blank" rel="noopener">${ic('ext')} ${esc(t('publicPage'))}</a>` : ''}${p.story?.link ? `<a class="btn sm" href="${esc(p.story.link)}" target="_blank" rel="noopener">${ic('ext')} ${esc(t('source'))}</a>` : ''}</div>
    </div>
    <form class="sheet-r" id="pf">
      <div class="row">${statusChip(p.status)}<span class="chip">#${p.id} · rev ${esc(p.rev)}</span>${p.keyword ? `<span class="chip">${esc(p.keyword)}</span>` : ''}<span class="chip ${pending ? 'st-draft' : 'st-approved'}">${esc(pending ? t('pendingSync') : t('synced'))}</span></div>
      <label>${esc(t('headline'))}<textarea name="headline" rows="2" class="gu big" ${ro}>${esc(p.headline)}</textarea></label>
      <label>${esc(t('summary'))}<textarea name="summary" rows="4" class="gu" ${ro}>${esc(p.summary)}</textarea></label>
      <label>${esc(t('caption'))}<textarea name="caption" rows="7" class="gu" ${ro}>${esc(p.caption)}</textarea></label>
      <label>${esc(t('hashtags'))}<input name="hashtags" value="${esc((p.hashtags || []).join(' '))}" ${ro}></label>
      <div class="meta-grid"><div><small>Publisher</small><b>${esc(p.story?.publisher || '—')}</b></div><div><small>Published</small><b>${fmt(p.story?.published_at)}</b></div>
        <div><small>Kalavad score</small><b>${esc(p.story?.kscore ?? '—')}</b></div><div><small>Edited</small><b>${p.edited_at ? fmt(p.edited_at) : '—'}</b></div></div>
      ${(jobs || []).length ? `<div class="jobs">${jobs.map((j) => `<span class="chip st-${j.status === 'done' ? 'approved' : j.status === 'failed' ? 'rejected' : 'draft'}">${esc(j.kind)} · ${esc(j.status)}${j.result ? ` · ${esc(j.result)}` : ''}</span>`).join('')}</div>` : ''}
      ${ed ? `<div class="actions">
        <button type="submit" class="btn">${esc(t('save'))}</button>
        ${p.status !== 'approved' ? `<button type="button" class="btn ok" data-st="approved">${ic('check')} ${esc(t('approve'))}</button>` : ''}
        ${p.status !== 'rejected' ? `<button type="button" class="btn danger" data-st="rejected">${ic('x')} ${esc(t('reject'))}</button>` : ''}
        ${p.status !== 'draft' ? `<button type="button" class="btn" data-st="draft">${esc(t('toDraft'))}</button>` : ''}
        ${can.admin() && p.status === 'approved' ? `<button type="button" class="btn" data-st="published">${esc(t('markPublished'))}</button>` : ''}
        <button type="button" class="btn" data-job="regenerate_frame">${ic('refresh')} ${esc(t('regenFrame'))}</button>
        <button type="button" class="btn" data-job="regenerate_text">${ic('wand')} ${esc(t('regenText'))}</button>
        <button type="button" class="btn ig" data-ig>${ic('ig')} ${esc(t('igDemo'))}</button></div>`
      : `<div class="ro-note">${ic('lock')} ${esc(t('viewOnly'))}</div>`}
    </form></div>`;
  document.body.classList.add('noscroll');
  const close = () => { $('#modal').innerHTML = ''; document.body.classList.remove('noscroll'); };
  $$('[data-close]').forEach((x) => x.addEventListener('click', close));
  document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
  let ci = 0; $$('[data-car]').forEach((b) => b.addEventListener('click', () => { const imgs = $$('#car img'); ci = (ci + Number(b.dataset.car) + imgs.length) % imgs.length; imgs.forEach((im, i) => im.classList.toggle('on', i === ci)); $$('#car .dots i').forEach((d, i) => d.classList.toggle('on', i === ci)); }));
  if (!ed) return;
  const refreshAfter = () => { close(); render(); };
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target));
    const upd = { headline: fd.headline.trim(), summary: fd.summary.trim(), caption: fd.caption, hashtags: fd.hashtags.split(/\s+/).filter(Boolean).map((h) => (h.startsWith('#') ? h : '#' + h)) };
    const { data, error } = await sb.from('posts').update(upd).eq('id', id).select('id');
    if (error) return toast(error.message, 'err'); if (!data?.length) return toast(t('editorNeeded'), 'err');
    toast('✓ ' + t('pendingSync')); refreshAfter();
  });
  $$('[data-st]', $('#pf')).forEach((b) => b.addEventListener('click', async () => { if (await setStatus(id, b.dataset.st)) refreshAfter(); }));
  $$('[data-job]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await sb.from('jobs').insert({ kind: b.dataset.job, post_id: id }); if (error) return toast(error.message, 'err'); toast('✓ ' + t('queued')); openPost(id);
  }));
  $('[data-ig]')?.addEventListener('click', () => toast(lang === 'gu' ? 'ડેમો: Instagram પબ્લિશિંગ હજુ જોડાયેલું નથી. ફ્રેમ ડાઉનલોડ કરી પોસ્ટ કરો.' : 'Demo: Instagram publishing is not connected yet. Download the frame and post it.', 'info'));
}

boot();
