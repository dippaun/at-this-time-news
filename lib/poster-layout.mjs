// Shared post photo-layout helpers: 1 / 2 / 3 / 4 image collages on Slide 1.
// Used by the ATM poster tree, the Kalavad admin live preview, and the pipeline.

export const PHOTO_COUNTS = [1, 2, 3, 4];
export const MEDIA_PREFIX = 'https://ieuvqiuzqyqfiiayafqo.supabase.co/storage/v1/object/public/post-media/';

const clamp = (n, a, b) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : a;
};

export const isPostMediaUrl = (u) => typeof u === 'string' && u.startsWith(MEDIA_PREFIX);

/** Normalise a stored poster_layout (or editor draft) into { count, slots[] }. */
export function normalizePosterLayout(raw, fallbackUrl = '') {
  const count = PHOTO_COUNTS.includes(Number(raw?.count)) ? Number(raw.count) : 1;
  const src = Array.isArray(raw?.slots) ? raw.slots : [];
  const slots = [];
  for (let i = 0; i < count; i++) {
    const s = src[i];
    const obj = s && typeof s === 'object' ? s : { url: typeof s === 'string' ? s : '' };
    const url = String(obj.url || (i === 0 ? fallbackUrl : '') || '');
    slots.push({
      url,
      fx: clamp(obj.fx ?? 50, 0, 100),
      fy: clamp(obj.fy ?? 38, 0, 100),
      zoom: clamp(obj.zoom ?? 1, 1, 1.8),
    });
  }
  return { count, slots };
}

export function layoutFromPost(p, fallbackUrl = '') {
  return normalizePosterLayout(p?.poster_layout, fallbackUrl);
}

export function slotPhotoUrl(slot) {
  if (!slot) return '';
  if (typeof slot === 'string') return slot;
  return String(slot.src || slot.url || '');
}

export function photoCountOf(o) {
  const n = Number(o?.photoCount || o?.imageCount || o?.count || 0);
  if (PHOTO_COUNTS.includes(n)) return n;
  if (Array.isArray(o?.photos) && o.photos.length > 1) return Math.max(1, Math.min(4, o.photos.length));
  return 1;
}

function tileSpec(slot) {
  const src = slotPhotoUrl(slot);
  const obj = slot && typeof slot === 'object' ? slot : {};
  return { src, fx: clamp(obj.fx ?? 50, 0, 100), fy: clamp(obj.fy ?? 38, 0, 100), zoom: clamp(obj.zoom ?? 1, 1, 1.8) };
}

/** One cropped photo cell. img/el are the satori helpers from atm-layout. */
export function photoTile(slot, w, h, img, el) {
  const { src, fx, fy, zoom } = tileSpec(slot);
  const box = { position: 'relative', width: w, height: h, overflow: 'hidden', background: '#E4E4E4', flexShrink: 0 };
  if (!src) return el(box);
  if (zoom <= 1.001) return el(box, [img(src, w, h, { objectFit: 'cover', objectPosition: fx + '% ' + fy + '%' })]);
  const zw = Math.round(w * zoom), zh = Math.round(h * zoom);
  const left = Math.round((w - zw) * (fx / 100)), top = Math.round((h - zh) * (fy / 100));
  return el(box, [img(src, zw, zh, { position: 'absolute', left, top, objectFit: 'cover', objectPosition: fx + '% ' + fy + '%' })]);
}

/** Collage that fills the Slide 1 photo window. Gap stays inside the frame so text below is never covered. */
export function photoGrid(o, iw, ih, img, el) {
  const count = photoCountOf(o);
  const slots = Array.isArray(o.photos) ? o.photos.slice(0, count) : [];
  while (slots.length < count) slots.push(null);
  if (!slots[0] && o.photo) slots[0] = o.photo;
  const g = 6;
  if (count <= 1) return photoTile(slots[0], iw, ih, img, el);
  if (count === 2) {
    const w = Math.floor((iw - g) / 2);
    return el({ width: iw, height: ih, gap: g }, [photoTile(slots[0], w, ih, img, el), photoTile(slots[1], iw - g - w, ih, img, el)]);
  }
  if (count === 3) {
    const left = Math.round(iw * 0.58), right = iw - g - left, h2 = Math.floor((ih - g) / 2);
    return el({ width: iw, height: ih, gap: g }, [
      photoTile(slots[0], left, ih, img, el),
      el({ flexDirection: 'column', width: right, height: ih, gap: g }, [
        photoTile(slots[1], right, h2, img, el),
        photoTile(slots[2], right, ih - g - h2, img, el),
      ]),
    ]);
  }
  const w = Math.floor((iw - g) / 2), h = Math.floor((ih - g) / 2);
  return el({ flexDirection: 'column', width: iw, height: ih, gap: g }, [
    el({ width: iw, height: h, gap: g }, [photoTile(slots[0], w, h, img, el), photoTile(slots[1], iw - g - w, h, img, el)]),
    el({ width: iw, height: ih - g - h, gap: g }, [photoTile(slots[2], w, ih - g - h, img, el), photoTile(slots[3], iw - g - w, ih - g - h, img, el)]),
  ]);
}
