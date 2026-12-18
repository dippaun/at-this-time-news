// Render POSTER_MODE=template poster samples from real Kalavad stories in Deep's official AT THIS TIME MEDIA layout
// (lib/atm-layout.mjs: atmPostTree for Slide 1, atmDetailTree for Slide 2), fed by lib/poster-copy.ts + lib/poster-photo.ts.
// Usage: node scripts/poster-samples.mjs <items.json> <outdir>
// items.json: [{ post_id, title, headline, summary, body, category, source, link, image_url, image_src, image_orig, published_at,
//               media_dir?, keywords?, kw_list?, points?, slide2? }]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const jiti = require('jiti')(path.join(process.cwd(), 'scripts', 'x.cjs'), { interopDefault: true });
const { posterCopy } = jiti(path.join(process.cwd(), 'lib', 'poster-copy.ts'));
const { resolvePosterPhoto } = jiti(path.join(process.cwd(), 'lib', 'poster-photo.ts'));
const { renderPosterTemplate, renderPosterDetail } = await import(path.join(process.cwd(), 'lib', 'poster-template.mjs'));

const [itemsFile, outDir = '/workspace/samples'] = process.argv.slice(2);
const items = JSON.parse(fs.readFileSync(itemsFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const report = [];
let n = 0;
for (const it of items) {
  n++;
  const copy = await posterCopy({ title: it.title, headline: it.headline, summary: it.summary, body: it.body, category: it.category, source: it.source });
  // Slide 1 uses the stored Gujarati post headline (what the official frames show today); copy JSON is kept as metadata.
  const headline = String(it.headline || copy.headline || it.title).trim();
  const log = [];
  const local = (u) => (u && u.startsWith('/api/media/') ? (it.media_dir ? path.join(it.media_dir, u.split('/').pop()) : u) : u);
  const cands = it.image_src === 'publisher' ? [local(it.image_url), it.image_orig] : [it.image_orig];
  const photo = it.photo_file && fs.existsSync(it.photo_file) ? { bytes: fs.readFileSync(it.photo_file), via: it.photo_via || 'cached', detail: it.photo_detail || it.photo_file }
    : await resolvePosterPhoto({ article: { candidates: cands, referer: it.link, imageSrc: it.image_src }, link: it.link, keywords: copy.image_keywords || it.keywords || '', headline: it.headline || it.title, summary: it.summary }, log);
  const r = await renderPosterTemplate({ photo: photo?.bytes || null, headline, date: it.published_at, location: it.location });
  const file = path.join(outDir, `poster-template-${n}.png`);
  fs.writeFileSync(file, r.png);
  const meta = { file, post_id: it.post_id, item_id: it.item_id, headline, copy, photo: photo ? { via: photo.via, detail: photo.detail, credit: photo.credit || null } : { via: 'branded-frame-fallback' }, photoLog: log, render: r.meta };
  if (it.slide2) {
    const d = await renderPosterDetail({ headline, points: it.points || [], summary: it.summary || copy.summary, chips: it.kw_list || [], date: it.published_at, location: it.location });
    const f2 = path.join(outDir, `poster-template-${n}-slide2.png`);
    fs.writeFileSync(f2, d.png); meta.slide2 = { file: f2, render: d.meta };
  }
  fs.writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify(meta, null, 1));
  report.push(meta);
  console.log(JSON.stringify({ file, slide2: meta.slide2?.file, post_id: it.post_id, copyBy: copy.by, photo: meta.photo, log, render: r.meta }));
}
fs.writeFileSync(path.join(outDir, 'poster-template-report.json'), JSON.stringify(report, null, 1));
