/** Node renderer for the mandi share creatives (satori -> SVG paths -> resvg PNG) + SQLite loader. */
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';
import path from 'path';
import { FONT_FILES, shareTree, FMT, prepareShare } from './mandi-layout.mjs';

const FONT_DIR = path.join(process.cwd(), 'public', 'fonts');
let _fonts = null;
export function fonts() {
  if (!_fonts) _fonts = FONT_FILES.map((f) => ({ name: f.name, data: fs.readFileSync(path.join(FONT_DIR, f.file)), weight: f.weight, style: 'normal' }));
  return _fonts;
}
export async function svgFor(kind, sh, brand = {}) {
  const F = FMT[kind];
  return satori(shareTree(kind, sh, brand), { width: F.w, height: F.h, fonts: fonts() });
}
export async function pngFor(kind, sh, brand = {}) {
  const svg = await svgFor(kind, sh, brand);
  return new Resvg(svg, { fitTo: { mode: 'width', value: FMT[kind].w }, font: { loadSystemFonts: false } }).render().asPng();
}
export { prepareShare };
