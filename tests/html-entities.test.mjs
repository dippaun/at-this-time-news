import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { decodeHtmlEntities, decodeNewsText, htmlToNewsText, decodeNewsRecord } from '../lib/html-entities.mjs';
import { sanitizeHeadline, sanitizePosterText, stripNewsBoilerplate } from '../lib/gujarati-text.mjs';
import { parseNewsSitemap, parseDivyaListing, extractPageTitle, extractArticleParagraphs } from '../lib/kalavad-sources.mjs';
import { cleanPublisherName } from '../lib/news-engine.mjs';
import { resolveSlide2, packSlide2, formatSourceLine } from '../lib/slide2.mjs';
import { renderPosterTemplate, renderPosterDetail } from '../lib/poster-template.mjs';
import { buildCarouselPayload, publishReelVideo } from '../lib/ig-autopublish.mjs';
import { buildSpokenReelScript } from '../lib/reel-script.mjs';
import { buildCleanCaption } from '../scripts/kalavad-auto-pipeline.mjs';
import { createNewsEntityFetch } from '../admin-src/news-entities.js';
import ts from 'typescript';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
function loadTs(path, imports = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', js)((name) => imports[name] || req(name), mod, mod.exports);
  return mod.exports;
}
const { cleanTag, composeCaption } = loadTs('../lib/caption-core.ts', { './html-entities.mjs': await import('../lib/html-entities.mjs') });

const TITLE = '2030 સુધી ગુજરાતને વૈશ્વિક કૃષિ હબ બનાવવાનું લક્ષ્ય, નિકાસ વધારવા સરકારની ખાસ રણનીતિ &#8211; જુઓ';
const EXPECTED = '2030 સુધી ગુજરાતને વૈશ્વિક કૃષિ હબ બનાવવાનું લક્ષ્ય, નિકાસ વધારવા સરકારની ખાસ રણનીતિ – જુઓ';
const BODY = 'કાલાવડ તાલુકાના ખેડૂતો માટે સરકારે નવી યોજના શરૂ કરી &#8211; ગામના લોકોને મદદ મળશે.';
const BODY_CLEAN = BODY.replace('&#8211;', '–');

test('decodes the reported TV9 Gujarati title', () => {
  assert.equal(decodeNewsText(TITLE), EXPECTED);
  assert.equal(sanitizeHeadline(TITLE), EXPECTED);
});

test('decodes numeric, named and repeatedly encoded entities and normalizes whitespace', () => {
  assert.equal(decodeNewsText('&#8211; &#x2013; &#X2014; &#039; &#x1F469;'), '– – — \' 👩');
  assert.equal(
    decodeHtmlEntities('&amp; &quot; &#039; &apos; &nbsp; &ndash; &mdash; &hellip; &rsquo; &lsquo; &ldquo; &rdquo; &lt; &gt; &copy; &euro; &bull; &eacute;'),
    '& " \' \' \u00a0 – — … ’ ‘ “ ” < > © € • é',
  );
  assert.equal(decodeNewsText('એ &amp;#8211; બી &amp;amp;ndash; ત્રણ &amp;quot;ચાર&amp;quot;'), 'એ – બી – ત્રણ "ચાર"');
  assert.equal(decodeNewsText('  પહેલું&nbsp;&nbsp;વાક્ય \r\n\r\n\r\n બીજું&nbsp;વાક્ય  '), 'પહેલું વાક્ય\n\nબીજું વાક્ય');
  assert.equal(decodeNewsText('એ&#10;બી', { collapse: true }), 'એ બી');
  assert.equal(decodeNewsText('Tom & Jerry &unknown; https://example.com/?a=1&b=2'), 'Tom & Jerry &unknown; https://example.com/?a=1&b=2');
  assert.equal(decodeNewsText('&#0; &#xD800; &#1114112; &constructor;'), '&constructor;');
  assert.equal(decodeNewsText(null), '');
  assert.equal(htmlToNewsText('<p>કાલાવડ</p> &lt;b&gt;સમાચાર&lt;/b&gt; &amp;ndash; આજે'), 'કાલાવડ સમાચાર – આજે');
});

test('ingestion parsers decode titles, publisher names and article paragraphs', () => {
  const source = { publisher: 'TV9 &amp; Gujarati', priority: 1 };
  const xml = '<urlset><url><loc>https://example.com/news</loc><news:title>' + TITLE + '</news:title><news:publication_date>2026-12-29T12:43:08Z</news:publication_date></url></urlset>';
  const [item] = parseNewsSitemap(xml, source);
  assert.equal(item.title, EXPECTED);
  assert.equal(item.publisher, 'TV9 & Gujarati');
  assert.equal(extractPageTitle('<h1>' + TITLE.replace('&#8211;', '&amp;#8211;') + '</h1>'), EXPECTED);
  const listing = '{"shortUrl":"/a.html","publishTime":"2026-12-29","header":{"title":"' + TITLE + '"}}';
  assert.equal(parseDivyaListing(listing, source)[0].title, EXPECTED);
  assert.deepEqual(extractArticleParagraphs('<p>' + BODY + '</p>'), [BODY_CLEAN]);
  assert.equal(cleanPublisherName('Gujarat &amp; Samachar'), 'Gujarat & Samachar');
});

test('Slide 2 bullets and source credits are decoded', () => {
  const s = resolveSlide2({ headline: TITLE, summary: BODY, source: 'TV9&nbsp;Gujarati' });
  assert.equal(s.headline, EXPECTED);
  assert.ok(s.points.some((p) => p.includes('–')), JSON.stringify(s.points));
  assert.equal(s.footer, 'સ્રોત: TV9 Gujarati');
  const custom = resolveSlide2({ slide2: { headline: TITLE, points: [BODY], kicker: 'વિગત &amp; સમાચાર' } });
  assert.equal(custom.points[0], BODY_CLEAN);
  const packed = packSlide2({ headline: TITLE, points: [BODY], source: 'TV9 &amp; Gujarati' });
  assert.equal(packed.points[0], BODY_CLEAN);
  assert.equal(formatSourceLine('TV9 &amp; Gujarati'), 'સ્રોત: TV9 & Gujarati');
});

test('both rendered slides are identical to slides rendered from decoded text', async () => {
  const common = { location: 'કાલાવડ', date: '29 ડિસેમ્બર 2026', band: null };
  const a = await renderPosterTemplate({ ...common, headline: TITLE });
  const b = await renderPosterTemplate({ ...common, headline: EXPECTED });
  assert.ok(a.png.equals(b.png));
  const c = await renderPosterDetail({ ...common, headline: TITLE, points: [BODY], source: 'TV9&nbsp;Gujarati' });
  const d = await renderPosterDetail({ ...common, headline: EXPECTED, points: [BODY_CLEAN], source: 'TV9 Gujarati' });
  assert.ok(c.png.equals(d.png));
});

test('captions, hashtags and Instagram payloads decode stored text', async () => {
  const caption = buildCleanCaption(TITLE, BODY, 'કાલાવડ', 'TV9 &amp; Gujarati');
  assert.ok(caption.startsWith(EXPECTED));
  assert.ok(caption.includes('સ્રોત: TV9 & Gujarati'));
  assert.doesNotMatch(caption, /&#|&amp;/);
  const post = {
    headline: TITLE, caption: TITLE + '\n\n#Kalavad',
    frame_url: 'https://example.com/s1.jpg?a=1&b=2', slides: ['https://example.com/s2.jpg'],
  };
  const built = buildCarouselPayload(post);
  assert.equal(built.payload.caption, EXPECTED + '\n\n#Kalavad');
  assert.equal(built.payload.children[0].image_url, post.frame_url);
  assert.equal(post.caption, TITLE + '\n\n#Kalavad');
  const reel = await publishReelVideo({ videoUrl: 'https://example.com/reel.mp4', caption: TITLE }, { live: false });
  assert.equal(reel.payload.caption, EXPECTED);
  assert.equal(cleanTag('#Agriculture&amp;Farmers'), '#AgricultureFarmers');
  assert.equal(cleanTag('#કાલાવડ&#33;'), '#કાલાવડ');
  const composed = composeCaption({ hook: TITLE, body: [BODY], points: [], cta: '', hashtags: ['#કાલાવડ'] }, {});
  assert.doesNotMatch(composed, /&#8211;/);
  assert.ok(composed.includes(EXPECTED));
});

test('Node and Python reel scripts decode stored news', () => {
  const a = buildSpokenReelScript({ headline: 'કાલાવડ &#8211; ખેડૂતો માટે નવી યોજના શરૂ', summary: BODY });
  const b = buildSpokenReelScript({ headline: 'કાલાવડ – ખેડૂતો માટે નવી યોજના શરૂ', summary: BODY_CLEAN });
  assert.deepEqual(a, b);
  assert.doesNotMatch(a.script, /8211/);
  const code = [
    'import sys, json',
    "sys.path.insert(0, 'tools/anchor-reel')",
    'from gujarati_text import decode_news_text, sanitize_headline',
    'import reel_script',
    's = json.loads(sys.stdin.read())',
    "print(json.dumps([sanitize_headline(s), decode_news_text(\"a&amp;amp;nbsp;b &#x2013; &hellip;\"), reel_script.strip_publishers(s)], ensure_ascii=False))",
  ].join('\n');
  const out = JSON.parse(execFileSync('python3', ['-c', code], { input: JSON.stringify(TITLE), encoding: 'utf8' }));
  assert.deepEqual(out, [EXPECTED, 'a b – …', EXPECTED]);
});

test('Admin decodes news on read and save while leaving URLs and approval status alone', async () => {
  const calls = [];
  const stored = {
    id: 1, headline: TITLE, caption: 'એ &amp; બી', status: 'draft',
    frame_url: 'https://example.com/a.jpg?x=1&amp;y=2',
    slide2: { points: [BODY] }, story: { title: TITLE, publisher: 'TV9&nbsp;Gujarati' },
  };
  const fetchFn = createNewsEntityFetch(async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify([stored]), { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-0/1' } });
  });
  const res = await fetchFn('https://example.supabase.co/rest/v1/posts?select=*', { method: 'GET' });
  const [row] = await res.json();
  assert.equal(row.headline, EXPECTED);
  assert.equal(row.slide2.points[0], BODY_CLEAN);
  assert.equal(row.story.publisher, 'TV9 Gujarati');
  assert.equal(row.status, 'draft');
  assert.equal(row.frame_url, stored.frame_url);
  assert.equal(res.headers.get('content-range'), '0-0/1');
  await fetchFn('https://example.supabase.co/rest/v1/posts?id=eq.1', {
    method: 'PATCH', body: JSON.stringify({ headline: TITLE, hashtags: ['#A&amp;B'], status: 'draft' }),
  });
  assert.deepEqual(JSON.parse(calls[1].init.body), { headline: EXPECTED, hashtags: ['#A&B'], status: 'draft' });
  await fetchFn('https://example.supabase.co/auth/v1/token', { method: 'POST', body: JSON.stringify({ password: '&amp;' }) });
  assert.equal(JSON.parse(calls[2].init.body).password, '&amp;');
  const clean = { id: 2, headline: 'સાદું શીર્ષક  ' };
  assert.equal(decodeNewsRecord(clean), clean);
});

test('boilerplate and scraped English prefixes are still removed after decoding', () => {
  assert.equal(sanitizePosterText('Summarized by AI; it may make mistakes. કાલાવડમાં વરસાદ &#8211; વિગત.'), 'કાલાવડમાં વરસાદ – વિગત.');
  assert.equal(stripNewsBoilerplate('Breaking News&#58; કાલાવડમાં ભારે વરસાદ.'), 'કાલાવડમાં ભારે વરસાદ.');
});

test('Edge Function copies use the same decoder', () => {
  assert.equal(
    fs.readFileSync(new URL('../lib/html-entities.mjs', import.meta.url), 'utf8'),
    fs.readFileSync(new URL('../supabase/functions/_shared/html-entities.ts', import.meta.url), 'utf8'),
  );
});
