// Deno copy of lib/gujarati-text.mjs for Edge Functions. Keep the replacements identical.
const EMOJI = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{2934}\u{2935}\u{3030}\u{303D}\u{3297}\u{3299}]/gu;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const VARIATION = /[\uFE00-\uFE0F]/g;
const INVISIBLE = /[\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const ODD_SPACE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

export function sanitizePosterText(text: unknown, opt: { headline?: boolean } = {}): string {
  let s = String(text ?? '');
  if (!s) return '';
  try { s = s.normalize('NFC'); } catch { /* ignore */ }
  s = s
    .replace(CONTROL, '')
    .replace(/\uFFFD/g, '')
    .replace(VARIATION, '')
    .replace(INVISIBLE, '')
    .replace(ODD_SPACE, ' ')
    .replace(/\u2026/g, '...')
    .replace(/\u2025/g, '..')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u0964/g, '.')
    .replace(/\u0965/g, '.')
    .replace(EMOJI, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (opt.headline) s = s.replace(/(?:\.{3,}|…)+\s*$/g, '').trim();
  return s;
}

export const sanitizeHeadline = (text: unknown) => sanitizePosterText(text, { headline: true });
export const sanitizeSummary = (text: unknown) => sanitizePosterText(text);
