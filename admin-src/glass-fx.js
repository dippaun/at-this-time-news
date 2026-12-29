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
  // Cursor-following light that sits behind the glass panels (desktop pointers only).
  if (!document.getElementById('k-cursor-light') && window.matchMedia('(pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const light = document.createElement('div');
    light.id = 'k-cursor-light';
    light.setAttribute('aria-hidden', 'true');
    document.body.appendChild(light);
    let lx = 0, ly = 0, lraf = 0;
    window.addEventListener('pointermove', (e) => {
      lx = e.clientX; ly = e.clientY;
      if (lraf) return;
      lraf = requestAnimationFrame(() => {
        lraf = 0;
        light.style.transform = 'translate3d(' + lx + 'px,' + ly + 'px,0)';
        document.documentElement.classList.add('sg-cursor');
      });
    }, { passive: true });
    document.addEventListener('pointerleave', () => document.documentElement.classList.remove('sg-cursor'));
  }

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
