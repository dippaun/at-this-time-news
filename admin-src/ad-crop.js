// Manual banner crop for Kalavad ads. Target matches the built-in Atur જીરુ band: 1080×270 (4:1).
export const AD_CROP = { w: 1080, h: 270, ar: 1080 / 270 };

export function coverScale(iw, ih, fw, fh) {
  return Math.max(fw / Math.max(1, iw), fh / Math.max(1, ih));
}

/** Keep the 4:1 frame fully covered while the user pans / zooms. */
export function clampCrop(st, iw, ih, fw, fh) {
  const min = coverScale(iw, ih, fw, fh);
  const scale = Math.max(min, Math.min(min * 8, Number(st.scale) || min));
  const dw = iw * scale, dh = ih * scale;
  const minX = fw - dw, minY = fh - dh;
  return {
    scale,
    x: Math.min(0, Math.max(minX, Number(st.x) || 0)),
    y: Math.min(0, Math.max(minY, Number(st.y) || 0)),
  };
}

export function defaultCrop(iw, ih, fw, fh) {
  const scale = coverScale(iw, ih, fw, fh);
  return clampCrop({ scale, x: (fw - iw * scale) / 2, y: (fh - ih * scale) / 2 }, iw, ih, fw, fh);
}

/** Source rectangle (image pixels) that fills the locked banner frame. */
export function cropSourceRect(st, fw, fh) {
  return { sx: -st.x / st.scale, sy: -st.y / st.scale, sw: fw / st.scale, sh: fh / st.scale };
}

/** Draw the current crop onto a canvas at the exact banner pixel size. */
export function paintCrop(canvas, img, st, fw, fh, outW = AD_CROP.w, outH = AD_CROP.h) {
  canvas.width = outW; canvas.height = outH;
  const x = canvas.getContext('2d');
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.fillStyle = '#000';
  x.fillRect(0, 0, outW, outH);
  const r = cropSourceRect(st, fw, fh);
  x.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, outW, outH);
  return canvas;
}

export function cropToBlob(img, st, fw, fh, type = 'image/png', q) {
  const c = paintCrop(document.createElement('canvas'), img, st, fw, fh);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('crop export failed'))), type, q));
}

/**
 * Interactive cropper locked to 1080×270. Resolves { img, blob, canvas } or null if cancelled.
 * ctx: { $, esc, ic, L }
 */
export function openBannerCropper(img, ctx) {
  const { $, esc, ic, L } = ctx;
  const gu = L() === 'gu';
  const T = gu
    ? { title: 'બેનર ક્રોપ', need: 'જરૂરી માપ', hint: 'ફ્રેમમાં ખેંચો અને ઝૂમ કરો. આ જ 1080×270 બેનર પોસ્ટર પર પૂરું દેખાશે.', zoom: 'ઝૂમ', fit: 'ફિટ', preview: 'બેનર પ્રીવ્યૂ · 1080×270', slide1: 'સ્લાઇડ 1 પર', slide2: 'સ્લાઇડ 2 પર', use: 'આ ક્રોપ વાપરો', cancel: 'રદ' }
    : { title: 'Banner crop', need: 'Required size', hint: 'Drag to position and zoom. This exact 1080×270 banner is shown full-width on the poster.', zoom: 'Zoom', fit: 'Fit', preview: 'Banner preview · 1080×270', slide1: 'On Slide 1', slide2: 'On Slide 2', use: 'Use this crop', cancel: 'Cancel' };

  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.className = 'adcrop';
    host.innerHTML = '<div class="adcrop-ov" data-crop-cancel></div>'
      + '<div class="adcrop-dlg" role="dialog" aria-modal="true" aria-label="' + esc(T.title) + '">'
      + '<div class="adcrop-h"><div><b>' + esc(T.title) + '</b><small>' + esc(T.need) + ': <span class="mono">1080 × 270 px · 4:1</span></small></div>'
      + '<button type="button" class="x" data-crop-cancel aria-label="close">' + ic('x') + '</button></div>'
      + '<p class="muted small adcrop-hint">' + esc(T.hint) + '</p>'
      + '<div class="adcrop-stage"><canvas class="adcrop-view" width="1080" height="270"></canvas><i class="adcrop-frame" aria-hidden="true"></i></div>'
      + '<div class="adcrop-zoom"><span>' + esc(T.zoom) + '</span><input type="range" min="100" max="800" value="100" data-crop-zoom><button type="button" class="btn sm" data-crop-fit>' + esc(T.fit) + '</button></div>'
      + '<div class="adcrop-pv"><span class="lbl">' + esc(T.preview) + '</span><canvas class="adcrop-out" width="1080" height="270"></canvas>'
      + '<div class="adcrop-slides"><figure><figcaption class="lbl">' + esc(T.slide1) + '</figcaption><div class="adcrop-mini"><canvas data-crop-s1 width="1080" height="1350"></canvas></div></figure>'
      + '<figure><figcaption class="lbl">' + esc(T.slide2) + '</figcaption><div class="adcrop-mini"><canvas data-crop-s2 width="1080" height="1350"></canvas></div></figure></div></div>'
      + '<div class="row adcrop-btns"><button type="button" class="btn" data-crop-cancel>' + esc(T.cancel) + '</button><button type="button" class="btn primary" data-crop-ok>' + esc(T.use) + '</button></div></div>';
    document.body.appendChild(host);
    document.body.classList.add('noscroll');

    const view = $('.adcrop-view', host), out = $('.adcrop-out', host), zoom = $('[data-crop-zoom]', host);
    const s1 = $('[data-crop-s1]', host), s2 = $('[data-crop-s2]', host);
    const iw = img.naturalWidth, ih = img.naturalHeight;
    let fw = 1080, fh = 270;
    let st = defaultCrop(iw, ih, fw, fh);
    const minScale = () => coverScale(iw, ih, fw, fh);

    const paintMini = (c, kind) => {
      const g = c.getContext('2d');
      g.fillStyle = '#DF0909'; g.fillRect(0, 0, 1080, 1350);
      g.fillStyle = '#D9D9D9'; g.fillRect(0, 0, 1080, 610);
      g.fillStyle = '#fff'; g.beginPath(); g.roundRect(46, 84, 988, 900, 40); g.fill();
      g.fillStyle = kind === 1 ? '#EDEDED' : '#F7F7F7';
      if (kind === 1) { g.beginPath(); g.roundRect(105, 236, 890, 420, 24); g.fill(); }
      else { g.fillStyle = '#B8111A'; g.font = '800 42px "Baloo Bhai 2", sans-serif'; g.fillText(gu ? 'વિગતવાર સમાચાર' : 'Detail card', 105, 280); }
      g.drawImage(out, 0, 1080, 1080, 270);
    };

    const draw = () => {
      const r = view.getBoundingClientRect();
      const nw = Math.max(1, Math.round(r.width)), nh = Math.max(1, Math.round(nw / 4));
      if (nw !== fw || nh !== fh) {
        const k = nw / Math.max(1, fw);
        st = clampCrop({ scale: st.scale * k, x: st.x * k, y: st.y * k }, iw, ih, nw, nh);
        fw = nw; fh = nh; view.width = fw; view.height = fh;
      }
      const g = view.getContext('2d');
      g.fillStyle = '#0a0c13'; g.fillRect(0, 0, fw, fh);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(img, st.x, st.y, iw * st.scale, ih * st.scale);
      paintCrop(out, img, st, fw, fh);
      paintMini(s1, 1); paintMini(s2, 2);
      const pct = Math.round((st.scale / minScale()) * 100);
      if (zoom && Number(zoom.value) !== pct) zoom.value = String(Math.max(100, Math.min(800, pct)));
    };

    const setZoom = (nextScale, cx, cy) => {
      const prev = st.scale;
      const ns = Math.max(minScale(), Math.min(minScale() * 8, nextScale));
      const px = (cx - st.x) / prev, py = (cy - st.y) / prev;
      st = clampCrop({ scale: ns, x: cx - px * ns, y: cy - py * ns }, iw, ih, fw, fh);
      draw();
    };

    let drag = null;
    view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, ox: st.x, oy: st.y }; });
    view.addEventListener('pointermove', (e) => {
      if (!drag) return;
      st = clampCrop({ scale: st.scale, x: drag.ox + (e.clientX - drag.x), y: drag.oy + (e.clientY - drag.y) }, iw, ih, fw, fh);
      draw();
    });
    const endDrag = () => { drag = null; };
    view.addEventListener('pointerup', endDrag); view.addEventListener('pointercancel', endDrag);
    view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = view.getBoundingClientRect();
      setZoom(st.scale * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    zoom.addEventListener('input', () => setZoom(minScale() * (Number(zoom.value) / 100), fw / 2, fh / 2));
    $('[data-crop-fit]', host).addEventListener('click', () => { st = defaultCrop(iw, ih, fw, fh); draw(); });

    const finish = (ok) => {
      host.remove();
      if (!document.querySelector('.sheet, .adcrop')) document.body.classList.remove('noscroll');
      if (!ok) return resolve(null);
      const canvas = paintCrop(document.createElement('canvas'), img, st, fw, fh);
      canvas.toBlob((blob) => {
        if (!blob) return resolve(null);
        const cropped = new Image();
        cropped.onload = () => resolve({ img: cropped, blob, canvas });
        cropped.onerror = () => resolve(null);
        cropped.src = canvas.toDataURL('image/png');
      }, 'image/png');
    };
    host.querySelectorAll('[data-crop-cancel]').forEach((b) => b.addEventListener('click', () => finish(false)));
    $('[data-crop-ok]', host).addEventListener('click', () => finish(true));
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish(false); window.removeEventListener('keydown', onKey); } };
    window.addEventListener('keydown', onKey);

    requestAnimationFrame(() => { st = defaultCrop(iw, ih, view.clientWidth || 1080, view.clientHeight || 270); draw(); });
  });
}
