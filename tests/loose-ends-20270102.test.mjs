import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractArticleParagraphs, scopeToArticleContainer } from '../lib/kalavad-sources.mjs';
import { evaluateNewsCandidate } from '../lib/news-engine.mjs';
import { stripNewsBoilerplate, stripNewspaperDateline } from '../lib/gujarati-text.mjs';
import { dedupeRowCounts, stems, similar } from '../lib/pipeline.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('article body comes from the main article container, not sidebar or next-article headlines', () => {
  const html = fs.readFileSync(path.join(root, 'tests/fixtures/atu86/khabar-biz-carnival.html'), 'utf8');
  const body = extractArticleParagraphs(html).join('\n');
  assert.match(body, /જામનગરની ભાવન્સ/);
  assert.doesNotMatch(body, /આણંદપર/);
  assert.doesNotMatch(body, /મિડલ ઈસ્ટ/);
  const d = evaluateNewsCandidate({
    title: 'ભવન્સ એચ. જે.દોશી કોલેજ દ્વારા BIZ CARNIVAL-2.0',
    summary: body.slice(0, 400), body,
    publisher: 'Khabar Gujarat', link: 'https://khabargujarat.com/biz-carnival-2-0-by-bhavans-h-j-doshi-college/',
    publishedAt: Date.now() - 3600e3,
  });
  assert.equal(d.isNews, false);
  assert.equal(d.hardFailReason, 'outside_kalavad_taluka');
});

test('pages without an article container keep paragraph extraction', () => {
  const html = '<html><body><p>કાલાવડ તાલુકાના આણંદપર ગામે ખેડૂતોની બેઠક યોજાઈ હતી અને પાણીના પ્રશ્ને ચર્ચા થઈ હતી.</p></body></html>';
  assert.equal(scopeToArticleContainer(html).includes('આણંદપર'), true);
  assert.equal(extractArticleParagraphs(html).length, 1);
});

test('a rejected unpublished post from an unverified source does not block dedupe; verified ones still do', () => {
  assert.equal(dedupeRowCounts({ status: 'rejected', publisher: 'Instagram', link: 'https://www.instagram.com/reel/Dhp1Rk8vf4Z/' }), false);
  assert.equal(dedupeRowCounts({ status: 'rejected', publisher: 'Divya Bhaskar', link: 'https://www.divyabhaskar.co.in/local/gujarat/jamnagar/kalavad/news/x-1.html' }), true);
  assert.equal(dedupeRowCounts({ status: 'published', publisher: 'Instagram', link: 'https://www.instagram.com/reel/Dhp1Rk8vf4Z/' }), true);
  assert.equal(dedupeRowCounts({ status: 'draft', publisher: 'Instagram', link: 'https://www.instagram.com/reel/Dhp1Rk8vf4Z/' }), true);
  const a = stems('કાલાવડમાં સુરસાંગડા નદીના પુનર્જીવનનું કામ શરૂ: કેન્દ્રીય મંત્રી સી.આર. પાટીલના હસ્તે ખાતમુહૂર્ત');
  const b = stems('સુરસાંગડા નદી પુનર્જીવનનું ખાતમુહૂર્ત ૨ જાન્યુઆરીએ જસાપરમાં');
  assert.equal(similar(a, b), true);
});

test('newspaper datelines are stripped from article text', () => {
  const t = 'તા. ૨ જાન્યુઆરી ૨૦૨૭ વિક્રમ સંવત ૨૦૮૩ માગશર વદ – ૧૦ શનિવાર જામનગર, તા.૨: યુ.પી. જિલ્લાના ગોંડા જિલ્લાના લકક્ષપુર';
  const out = stripNewsBoilerplate(t);
  assert.doesNotMatch(out, /વિક્રમ સંવત/);
  assert.doesNotMatch(out, /જામનગર, તા/);
  assert.match(out, /^યુ\.પી\. જિલ્લાના/);
  assert.equal(stripNewspaperDateline('કાલાવડ તાલુકામાં તા. ૫ જાન્યુઆરીએ મેળો યોજાશે'), 'કાલાવડ તાલુકામાં તા. ૫ જાન્યુઆરીએ મેળો યોજાશે');
});

test('placeholder topic graphic is never an AI fallback and publish blocks a Slide 1 without a photo', () => {
  const pipe = fs.readFileSync(path.join(root, 'scripts/kalavad-auto-pipeline.mjs'), 'utf8');
  assert.doesNotMatch(pipe, /topicGraphic: true/);
  assert.doesNotMatch(pipe, /photoMode: 'ai-fallback',\n/);
  assert.match(pipe, /sensitive_hold_for_editor/);
  const band = fs.readFileSync(path.join(root, 'lib/ig-post-band.mjs'), 'utf8');
  assert.match(band, /placeholder Slide 1/);
  assert.match(band, /publish-time Kalavad taluka re-check/);
});
