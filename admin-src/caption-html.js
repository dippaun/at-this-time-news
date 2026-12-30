import { decodeHtmlEntities } from '../lib/html-entities.mjs';

// Find hashtags before escaping so numeric entities never become highlighted tokens.
// Escape every segment afterwards to keep caption text from becoming HTML.
export function captionHtml(value, escape) {
  const text = decodeHtmlEntities(value ?? '');
  const re = /#[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*(?:[\u200C\u200D][\p{L}\p{M}\p{N}_]+)*/gu;
  let html = '', end = 0;
  for (const m of text.matchAll(re)) {
    html += escape(text.slice(end, m.index));
    html += '<span class="ht">' + escape(m[0]) + '</span>';
    end = m.index + m[0].length;
  }
  return html + escape(text.slice(end));
}
