// AT THIS TIME KALAVAD ADMIN — 2027 Animated Liquid Glass & Tech HUD FX (zero-dependency, non-blocking)

export const ATM_LOGO_SRC = (() => {
  try {
    // Works from both /at-this-time-news/kalavad/admin/ and /at-this-time-news/admin/ and local server
    const p = location.pathname;
    if (p.includes('/kalavad/admin')) return new URL('../../brand/atm-logo.png', location.href).href;
    return new URL('../brand/atm-logo.png', location.href).href;
  } catch {
    return '/at-this-time-news/brand/atm-logo.png';
  }
})();

export const logoMarkHTML = (sub = 'કાલાવડ કંટ્રોલ રૂમ') => `
  <div class="k-logo-wrap">
    <div class="k-logo-pill">
      <img src="${ATM_LOGO_SRC}" alt="AT THIS TIME MEDIA" loading="eager" decoding="async" />
    </div>
    <div class="k-logo-meta">
      <span class="k-logo-tag">KALAVAD</span>
      <span class="k-logo-sub">${sub}</span>
    </div>
  </div>`;

export const eqHTML = () => `<span class="k-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;

export const radarHudHTML = () => `
  <div class="k-radar" title="AT THIS TIME KALAVAD Live Broadcast Feed">
    <span class="k-c c1"></span><span class="k-c c2"></span><span class="k-c c3"></span><span class="k-c c4"></span>
    <div class="k-radar-disc"><span class="k-radar-dot"></span></div>
    <div class="k-radar-txt">
      <b>KALAVAD SAT-FEED ${eqHTML()}</b>
      <span>22.21°N · 70.38°E · LIVE</span>
    </div>
  </div>`;

let fxMounted = false;

export function ensureGlassBackdrop() {
  if (!document.getElementById('k-adm-bg')) {
    const bg = document.createElement('div');
    bg.id = 'k-adm-bg';
    bg.className = 'k-adm-bg';
    bg.setAttribute('aria-hidden', 'true');
    bg.innerHTML = `
      <div class="k-adm-grid"></div>
      <div class="k-adm-scan"></div>
      <div class="k-adm-orbs">
        <div class="k-orb k-orb-v"></div>
        <div class="k-orb k-orb-c"></div>
        <div class="k-orb k-orb-m"></div>
        <div class="k-orb k-orb-i"></div>
      </div>
      <div class="k-adm-orbit"><div class="ring-a"></div><div class="ring-b"></div></div>`;
    document.body.prepend(bg);
  }
  if (!document.getElementById('k-backtop')) {
    const btn = document.createElement('button');
    btn.id = 'k-backtop';
    btn.type = 'button';
    btn.className = 'k-backtop';
    btn.setAttribute('aria-label', 'Back to top');
    btn.innerHTML = '↑ ઉપર જાઓ';
    btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    document.body.appendChild(btn);
  }
}

export function setGlassRoute(route) {
  document.body.dataset.tab = route || 'dashboard';
  if (introMO && (route || 'dashboard') !== introRoute) {
    introRouteChanged(route || 'dashboard');
    introSchedule();
  }
}

export function initGlassFX() {
  ensureGlassBackdrop();
  // Progressive refraction for Chromium desktops; other devices use standard frosted glass.
  const chromium = navigator.userAgentData?.brands?.some((b) => /Chromium/i.test(b.brand));
  if (chromium && window.matchMedia('(min-width: 901px) and (pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !document.getElementById('k-liquid-refraction')) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('style', 'position:absolute;width:0;height:0;pointer-events:none;overflow:hidden');
    svg.innerHTML = '<defs><filter id="k-liquid-refraction" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.008 0.012" numOctaves="2" seed="7" result="noise"/><feDisplacementMap in="SourceGraphic" in2="noise" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter></defs>';
    document.body.appendChild(svg);
    document.documentElement.classList.add('lg-refract');
  }
  if (fxMounted) return;
  fxMounted = true;
  initIntroLines();

  // Scroll listener for floating Back-to-Top glass pill
  window.addEventListener('scroll', () => {
    const b = document.getElementById('k-backtop');
    if (b) b.classList.toggle('show', window.scrollY > 360);
  }, { passive: true });

  // Desktop 60fps pointer parallax + card specular glow tracking
  if (!window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let raf = 0;
    window.addEventListener('mousemove', (e) => {
      const card = e.target?.closest?.('.kpi, .panel, .pcard, .rcard');
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${(e.clientX - r.left).toFixed(0)}px`);
        card.style.setProperty('--my', `${(e.clientY - r.top).toFixed(0)}px`);
      }
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const nx = (e.clientX / window.innerWidth - 0.5) * -20;
        const ny = (e.clientY / window.innerHeight - 0.5) * -16;
        document.documentElement.style.setProperty('--px', `${nx.toFixed(1)}px`);
        document.documentElement.style.setProperty('--py', `${ny.toFixed(1)}px`);
      });
    }, { passive: true });
  }
}

/** Attach mobile drag-down-to-dismiss gesture on a modal .sheet handle without interfering with form inputs. */
export function attachSheetDismiss(sheetEl, onClose) {
  if (!sheetEl || sheetEl.dataset.dismissBound) return;
  sheetEl.dataset.dismissBound = '1';
  const handle = document.createElement('div');
  handle.className = 'k-sheet-handle';
  handle.innerHTML = '<span></span>';
  sheetEl.prepend(handle);

  let startY = 0;
  let dy = 0;
  handle.addEventListener('touchstart', (e) => {
    startY = e.touches[0].clientY;
    dy = 0;
    sheetEl.style.transition = 'none';
  }, { passive: true });
  handle.addEventListener('touchmove', (e) => {
    dy = Math.max(0, e.touches[0].clientY - startY);
    sheetEl.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  handle.addEventListener('touchend', () => {
    sheetEl.style.transition = 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)';
    if (dy > 90) {
      sheetEl.style.transform = 'translateY(100%)';
      setTimeout(onClose, 180);
    } else {
      sheetEl.style.transform = '';
    }
  });
}

/* One-time intro line: each box gets a single thin light line the first time it appears. */
const introSeen = new Set();
const introObserved = new Map(); // element -> key
const introElements = new Map(); // key -> element (latest)
const introActive = new Map();
let introRoute = null;
let introIO = null;
let introMO = null;
let introScanRaf = 0;
let introFrame = 0;
const introReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const INTRO_SHELL = '.app .side, .app .top, .app .ticker, .app .livebar, .tabbar';
const INTRO_BOX = '.kpi, .panel, .pcard, .rcard, .adcard, .ms, .tabs, .login-form form, .login-art, .sheet, .igm, .pal-box, .rsheet, .adcrop-dlg, #rbar';
const INTRO_ALL = INTRO_SHELL + ', ' + INTRO_BOX;
const INTRO_TYPES = ['side','top','ticker','livebar','tabbar','kpi','ms','panel','pcard','rcard','adcard','tabs','login-art','sheet','igm','pal-box','rsheet','adcrop-dlg'];

function introStop(key) {
  const a = introActive.get(key);
  if (!a) return;
  a.clip.remove();
  introActive.delete(key);
}

function introRouteChanged(route) {
  route = route || 'dashboard';
  if (introRoute === route) return;
  introRoute = route;
  for (const k of [...introSeen]) if (k.startsWith(route + '|')) introSeen.delete(k);
  for (const k of [...introActive.keys()]) if (!k.startsWith('shell|')) introStop(k);
  for (const [el, k] of [...introObserved]) {
    if (!k.startsWith('shell|')) { introIO?.unobserve(el); introObserved.delete(el); }
  }
  for (const k of [...introElements.keys()]) if (!k.startsWith('shell|')) introElements.delete(k);
}

function introType(el) {
  if (el.matches('.login-form form')) return 'login-form';
  if (el.id === 'rbar') return 'rbar';
  for (const t of INTRO_TYPES) if (el.classList.contains(t)) return t;
  return 'box';
}

function introPosition(a) {
  let el = a.el;
  if (!el.isConnected) {
    el = introElements.get(a.key);
    if (!el || !el.isConnected) return false;
    a.el = el;
  }
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  a.clip.style.transform = 'translate3d(' + r.left + 'px,' + r.top + 'px,0)';
  a.clip.style.width = r.width + 'px';
  a.clip.style.height = r.height + 'px';
  const p = Math.min(1, Math.max(0, (performance.now() - a.start) / a.duration));
  const e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const x = -12 + (r.width + 24) * e;
  a.line.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)';
  a.line.style.opacity = p < .08 ? String(p / .08) : p > .88 ? String(Math.max(0, (1 - p) / .12)) : '1';
  return p < 1;
}

function introTick() {
  introFrame = 0;
  for (const [key, a] of introActive) {
    if (introReduced.matches || !introPosition(a)) introStop(key);
  }
  if (introActive.size) introFrame = requestAnimationFrame(introTick);
}

function introPlay(key, el) {
  if (introSeen.has(key) || !el.isConnected || introReduced.matches) return;
  introSeen.add(key);
  const clip = document.createElement('div');
  clip.className = 'k-intro-clip';
  clip.setAttribute('aria-hidden', 'true');
  clip.style.borderRadius = getComputedStyle(el).borderRadius;
  const layer = el.closest('.ov, .pal, .igm-ov, .adcrop, .scrim') || ['sheet','igm','pal-box','rsheet','adcrop-dlg'].some(c => el.classList.contains(c));
  if (layer) clip.style.zIndex = '85';
  const line = document.createElement('i');
  clip.appendChild(line);
  document.body.appendChild(clip);
  const a = { key, el, clip, line, start: performance.now(), duration: 1500 };
  introActive.set(key, a);
  introPosition(a);
  if (!introFrame) introFrame = requestAnimationFrame(introTick);
}

function introScan() {
  introScanRaf = 0;
  const route = document.body.dataset.tab || (location.hash.slice(2).split('?')[0]) || 'dashboard';
  if (route !== introRoute) introRouteChanged(route);
  if (introReduced.matches) return;
  const counts = {};
  const present = new Set();
  for (const el of document.querySelectorAll(INTRO_ALL)) {
    if (el.classList.contains('sk') || el.closest('.sk, [data-skeleton]')) continue;
    const type = introType(el);
    const shell = el.matches(INTRO_SHELL);
    const modal = el.matches('.sheet, .igm, .pal-box, .rsheet, .adcrop-dlg');
    const scope = shell ? 'shell' : modal ? (route + '') + '|modal' : (el.closest('.login') ? 'login' : route);
    const base = shell ? 'shell|' + type : scope + '|' + type;
    const n = counts[base] || 0;
    counts[base] = n + 1;
    const key = base + '|' + n;
    present.add(el);
    introElements.set(key, el);
    const old = introObserved.get(el);
    if (old && old !== key) { introIO.unobserve(el); introObserved.delete(el); }
    if (!introSeen.has(key) && !introObserved.has(el)) {
      introObserved.set(el, key);
      introIO.observe(el);
    }
  }
  for (const el of [...introObserved.keys()]) {
    if (!present.has(el)) { introIO.unobserve(el); introObserved.delete(el); }
  }
}

function introSchedule() {
  if (!introScanRaf) introScanRaf = requestAnimationFrame(introScan);
}

function initIntroLines() {
  if (!('IntersectionObserver' in window) || !('MutationObserver' in window)) return;
  introIO = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const el = en.target;
      const key = introObserved.get(el);
      if (!key) continue;
      introIO.unobserve(el);
      introObserved.delete(el);
      introPlay(key, el);
    }
  }, { threshold: 0.01 });
  introMO = new MutationObserver((records) => {
    for (const rec of records) {
      if (rec.type === 'attributes') { introSchedule(); return; }
      for (const n of [...rec.addedNodes, ...rec.removedNodes]) {
        if (n.nodeType === 1 && !n.classList.contains('k-intro-clip')) { introSchedule(); return; }
      }
    }
  });
  introMO.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tab'] });
  window.addEventListener('hashchange', introSchedule);
  introScan();
}
