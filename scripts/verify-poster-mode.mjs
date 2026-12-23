// Verification for the POSTER_MODE feature flag.
//  1. Default (POSTER_MODE unset) and POSTER_MODE=template: generateImage() makes ZERO requests to Gemini image models
//     (gemini-*-image / responseModalities IMAGE). All fetch calls are traced.
//  2. POSTER_MODE=legacy_gemini: the legacy path still calls gemini-3.1-flash-image (fetch mocked, nothing billed).
//  3. Static audit: every Gemini image-model call site in the repo is guarded by the flag.
// Run: node scripts/verify-poster-mode.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
const root = process.cwd();
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true });

const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url); const body = typeof init.body === 'string' ? init.body : '';
  calls.push({ url: u, image: /responseModalities"?\s*:\s*\[\s*"IMAGE"/.test(body) || /gemini-[\d.]+-[a-z-]*image/.test(u) });
  if (/generativelanguage\.googleapis\.com/.test(u)) return new Response(JSON.stringify({ candidates: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  return new Response('', { status: 404 });
};

async function runGenerate(mode) {
  calls.length = 0;
  if (mode === undefined) delete process.env.POSTER_MODE; else process.env.POSTER_MODE = mode;
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-key-not-used';
  // fresh module instances per mode (db path depends on DATA_DIR)
  const j = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true, cache: false, requireCache: false });
  const { generateImage } = j(path.join(root, 'lib', 'imagegen.ts'));
  const res = await generateImage(999000 + Math.floor(Math.random() * 999), 'rain over a farm field in Gujarat', 'verify ' + Math.random(), '|verify').catch((e) => ({ error: String(e.message) }));
  return { mode: mode ?? '(unset)', result: res, geminiImageCalls: calls.filter((c) => c.image).length, allCalls: calls.map((c) => c.url.replace(/key=[^&]+/, 'key=***').slice(0, 110)) };
}

let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };

const a = await runGenerate(undefined);
check(a.geminiImageCalls === 0, `POSTER_MODE unset (default template): Gemini image calls = ${a.geminiImageCalls}`);
const b = await runGenerate('template');
check(b.geminiImageCalls === 0, `POSTER_MODE=template: Gemini image calls = ${b.geminiImageCalls}`);
const c = await runGenerate('legacy_gemini');
check(c.geminiImageCalls >= 1, `POSTER_MODE=legacy_gemini: legacy Gemini image path reached (mocked calls = ${c.geminiImageCalls})`);
for (const x of [a, b, c]) console.log('  ', JSON.stringify(x));

// Static audit
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.git', '.next', 'out'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|tsx|mjs|js|py|yml|yaml)$/.test(e.name)) files.push(p); } };
walk(root);
const sites = [];
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((l, i) => { if (/gemini-[\d.]+-(flash|pro)-image|responseModalities:\s*\['IMAGE'\]/.test(l) && !/^\s*(\/\/|\*|#)/.test(l)) sites.push({ file: path.relative(root, f), line: i + 1, text: l.trim().slice(0, 120) }); });
}
console.log('Gemini image-model references (code lines):'); for (const s of sites) console.log(`   ${s.file}:${s.line}: ${s.text}`);
const ig = fs.readFileSync(path.join(root, 'lib', 'imagegen.ts'), 'utf8');
const ma = fs.readFileSync(path.join(root, 'supabase', 'functions', 'media-ai', 'index.ts'), 'utf8');
check(/async function geminiImage\(prompt: string\)[^{]*\{\s*(\/\/[^\n]*\n\s*)?if \(!legacyGeminiImages\(\)\) return null;/.test(ig), 'lib/imagegen.ts geminiImage() returns before any request unless POSTER_MODE=legacy_gemini');
check(/const legacyGeminiImages = \(\) => String\(Deno\.env\.get\('POSTER_MODE'\) \|\| 'template'\)/.test(ma) && /async function geminiImage\(key: string, prompt: string(?:, allowCooldownBypass = false)?\)[^\n]*\{\s*if \(!legacyGeminiImages\(\)\) return null;/.test(ma), 'supabase/functions/media-ai legacy geminiImage() stays gated by POSTER_MODE=legacy_gemini');
check(/async function geminiRefImage\(/.test(ma) && /geminiRefImage\(key, prompt, refs(?:, allowCooldownBypass)?\)/.test(ma) && /kalavad-photo-refs/.test(ma), 'media-ai reference-grounded Gemini path runs independently of POSTER_MODE=template');
check(!/stockPhoto\(queries/.test(ma.split('Deno.serve')[1] || ''), 'media-ai handler does not fall back to Unsplash/Pexels/Commons stock photos');
const allowed = new Set(['lib/imagegen.ts', 'supabase/functions/media-ai/index.ts', 'scripts/verify-poster-mode.mjs']);
check(sites.every((s) => allowed.has(s.file)), 'no other file references Gemini image models');
check(/gemini-3\.1-flash-image/.test(ig) && /gemini-3-pro-image/.test(ig) && /pollinations/.test(ig), 'legacy Gemini image code kept intact in lib/imagegen.ts');
check(/async function geminiImage\(key: string, prompt: string/.test(ma) && /pollinations\(/.test(ma) && /gemini-3\.1-flash-image/.test(ma), 'legacy Gemini image code kept intact in media-ai');
globalThis.fetch = realFetch;
console.log(fail ? `\n${fail} check(s) FAILED` : '\nAll checks passed');
process.exit(fail ? 1 : 0);
