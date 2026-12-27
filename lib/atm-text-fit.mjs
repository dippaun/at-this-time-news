// Deterministic Gujarati text measurement + auto-fit for the AT THIS TIME MEDIA slides (lib/atm-layout.mjs).
// Pure JS (no satori / canvas), so the Node pipeline renderer and the browser admin preview (admin-src/poster-frame.js)
// compute exactly the same font sizes. Widths come from the embedded cmap advances (lib/atm-font-widths.mjs).
import { balooAdvances, hindAdvances, UPEM } from './atm-font-widths.mjs';

export const HEAD_LH = 1.45;   // Baloo Bhai 2 headline line-height (generous for Gujarati matras)
export const BODY_LH = 1.48;   // Hind Vadodara bullet line-height
// Extra room under the last line so lower matras / descenders (ુ ૂ ૃ ્ …) are never cut by a tight line box.
export const headPadBottom = (size) => Math.ceil(size * 0.16);
export const bodyPadBottom = (size) => Math.ceil(size * 0.1);
export const BULLET_GAP = 14;      // margin above bullets 2..n
export const BULLET_GAP_FIRST = 8;
export const BULLET_GAP_TIGHT = 6; // compact spacing when the full content needs the room
export const BULLET_GAP_FIRST_TIGHT = 4;

const WIDTH_SAFETY = 0.965; // estimated widths run slightly wide; shrink the usable width a touch so wraps are never undercounted

function widthOf(text, size, table) {
  let w = 0;
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x200c || cp === 0x200d) continue; // ZWNJ / ZWJ
    const adv = table.get(cp);
    w += adv == null ? 600 : adv;
  }
  return (w / UPEM) * size;
}
export const balooWidth = (text, size) => widthOf(text, size, balooAdvances());
export const hindWidth = (text, size) => widthOf(text, size, hindAdvances());

/** Greedy word wrap line count (same breaking opportunities as satori: spaces). Over-long words break by character. */
export function countLines(text, size, maxWidth, widthFn) {
  const maxW = maxWidth * WIDTH_SAFETY;
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const space = widthFn(' ', size);
  let lines = 1, cur = 0;
  for (const word of words) {
    let ww = widthFn(word, size);
    if (ww > maxW) {
      if (cur > 0) { lines++; cur = 0; }
      let piece = 0;
      for (const ch of word) {
        const cw = widthFn(ch, size);
        if (piece > 0 && piece + cw > maxW) { lines++; piece = 0; }
        piece += cw;
      }
      cur = piece;
      ww = 0;
      continue;
    }
    if (cur === 0) cur = ww;
    else if (cur + space + ww <= maxW) cur += space + ww;
    else { lines++; cur = ww; }
  }
  return lines;
}
export const balooLines = (text, size, maxWidth) => countLines(text, size, maxWidth, balooWidth);
export const hindLines = (text, size, maxWidth) => countLines(text, size, maxWidth, hindWidth);

export const headlineBlockHeight = (lines, size) => Math.ceil(lines * size * HEAD_LH) + headPadBottom(size);

/** Slide 1 headline: largest size (≤ the length-based size) whose wrapped lines fit in maxHeight. */
export function fitSlide1Headline(text, width, maxHeight, startSize, minSize = 34) {
  for (let size = startSize; size >= minSize; size -= 1) {
    const lines = Math.max(1, balooLines(text, size, width));
    if (headlineBlockHeight(lines, size) <= maxHeight) return { size, lines };
  }
  const lines = Math.max(1, balooLines(text, minSize, width));
  return { size: minSize, lines };
}

/**
 * Slide 2: pick headline + bullet sizes so header + headline + divider + bullets + chips + source footer fit in `availH`.
 * Starts from the length-based sizes and steps down (bullets and headline alternately) until everything fits.
 */
export function fitSlide2({ headline, points, width, availH, fixedH, startHead, startBullet, minHead = 28, minBullet = 22, floorBullet = 17 }) {
  const bulletW = width - 56;
  const measure = (hs, ps, tight) => {
    const hLines = Math.max(1, balooLines(headline, hs, width));
    const headH = headlineBlockHeight(hLines, hs);
    let bulletsH = 0;
    points.forEach((p, i) => {
      const lines = Math.max(1, hindLines(p, ps, bulletW));
      const gap = tight ? (i ? BULLET_GAP_TIGHT : BULLET_GAP_FIRST_TIGHT) : (i ? BULLET_GAP : BULLET_GAP_FIRST);
      bulletsH += gap + Math.max(40, Math.ceil(lines * ps * BODY_LH) + bodyPadBottom(ps));
    });
    return { hLines, headH, bulletsH, total: fixedH + headH + bulletsH };
  };
  let hs = startHead, ps = startBullet, tight = false;
  let m = measure(hs, ps, tight);
  let guard = 0;
  while (m.total > availH && guard++ < 120) {
    const canB = ps > minBullet, canH = hs > minHead;
    if (!canB && !canH) {
      if (!tight) { tight = true; m = measure(hs, ps, tight); continue; }
      if (ps > floorBullet) { ps -= 1; m = measure(hs, ps, tight); continue; }
      break;
    }
    if (canB && (!canH || ps / startBullet >= hs / startHead - 0.08)) ps -= 1; else hs -= 1;
    m = measure(hs, ps, tight);
  }
  return { headSize: hs, bulletSize: ps, tight, gap: tight ? BULLET_GAP_TIGHT : BULLET_GAP, gapFirst: tight ? BULLET_GAP_FIRST_TIGHT : BULLET_GAP_FIRST, ...m, fits: m.total <= availH };
}
