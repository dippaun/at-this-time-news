// Render code-template poster samples (POSTER_MODE=template) from real Kalavad stories.
// Usage: node scripts/poster-samples.mjs <items.json> <outdir>
// items.json: [{ post_id, title, headline, summary, body, category, source, link, image_url, image_src, image_orig, published_at, local_image?, keywords? }]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const jiti = require('jiti')(path.join(process.cwd(), 'scripts', 'x.cjs'), { interopDefault: true });
const { posterCopy } = jiti(path.join(process.cwd(), 'lib', 'poster-copy.ts'));
const { resolvePosterPhoto } = jiti(path.join(process.cwd(), 'lib', 'poster-photo.ts'));
const { renderPosterTemplate } = await import(path.join(process.cwd(), 'lib', 'poster-template.mjs'));

const [itemsFile, outDir = '/workspace/samples'] = process.argv.slice(2);
const items = JSON.parse(fs.readFileSync(itemsFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const report = [];
let n = 0;
for (const it of items) {
  n++;
  const copy = await posterCopy({ title: it.title, headline: it.headline, summary: it.summary, body: it.body, category: it.category, source: it.source });
  const log = [];
  const local = (u) => (u && u.startsWith('/api/media/') ? (it.media_dir ? path.join(it.media_dir, u.split('/').pop()) : u) : u);
  const cands = it.image_src === 'publisher' ? [local(it.image_url), it.image_orig] : [it.image_orig];
  const photo = await resolvePosterPhoto({ article: { candidates: cands, referer: it.link, imageSrc: it.image_src }, link: it.link, keywords: copy.image_keywords || it.keywords || '' }, log);
  const r = await renderPosterTemplate({ photo: photo?.bytes || null, category: copy.category, headline: copy.headline, summary: copy.summary, date: it.published_at, band: it.band || null });
  const file = path.join(outDir, `poster-template-${n}.png`);
  fs.writeFileSync(file, r.png);
  const meta = { file, post_id: it.post_id, item_id: it.item_id, copy, photo: photo ? { via: photo.via, detail: photo.detail, credit: photo.credit || null } : { via: 'branded-background' }, photoLog: log, render: r.meta };
  fs.writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify(meta, null, 1));
  report.push(meta);
  console.log(JSON.stringify({ file, post_id: it.post_id, copyBy: copy.by, category: copy.category, photo: meta.photo, log, render: r.meta }));
}
fs.writeFileSync(path.join(outDir, 'poster-template-report.json'), JSON.stringify(report, null, 1));
