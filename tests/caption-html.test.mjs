import test from 'node:test';
import assert from 'node:assert/strict';
import { captionHtml } from '../admin-src/caption-html.js';
import { decodeHtmlEntities } from '../lib/html-entities.mjs';

const esc = (s) => decodeHtmlEntities(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

test('caption punctuation remains escaped and is not highlighted as hashtags', () => {
  const input = 'ગાંધીનગરમાં \'નલ સે જલ\' "માં" & < > #કાલાવડ #ગુજરાતી_સમાચાર #AtThisTime2026';
  assert.equal(captionHtml(input, esc),
    'ગાંધીનગરમાં &#39;નલ સે જલ&#39; &quot;માં&quot; &amp; &lt; &gt; ' +
    '<span class="ht">#કાલાવડ</span> <span class="ht">#ગુજરાતી_સમાચાર</span> <span class="ht">#AtThisTime2026</span>');
});

test('encoded punctuation and HTML are rendered as plain text', () => {
  assert.equal(captionHtml('&amp;#39;નલ સે જલ&#39; &#x27; &lt;img src=x onerror=alert(1)&gt;', esc),
    '&#39;નલ સે જલ&#39; &#39; &lt;img src=x onerror=alert(1)&gt;');
  assert.equal(captionHtml('<script>alert("x")<\/script> #\'"<&> #news', esc),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; #&#39;&quot;&lt;&amp;&gt; <span class="ht">#news</span>');
  assert.equal(captionHtml(null, esc), '');
  assert.equal(captionHtml(undefined, esc), '');
  assert.equal(captionHtml(0, esc), '0');
});
