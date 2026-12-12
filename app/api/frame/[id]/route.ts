import { getWorkspace } from '@/lib/db';
import { normBrand } from '@/lib/brand';
import { renderPost, designOfPost, settingsForPost, framePath, postWithItem, frameDataForPost, renderReelPng, renderSlidePng, normTpl, ratesForPost } from '@/lib/pipeline';
import { renderFrame } from '@/lib/render';
import { normDesign } from '@/lib/design';
import fs from 'fs';
export const dynamic = 'force-dynamic';
type P = { params: Promise<{ id: string }> };

/**
 * Public PNG of a post's frame.
 *  ?tpl=news|story|mandi  live preview with another template (not saved)
 *  ?design=v2|v3          render with another design (default: workspace setting, env FRAME_DESIGN, else v3)
 *  ?format=reel           9:16 reel frame (1080x1920)
 *  ?slide=1|2|4         2-slide post: 1 photo poster with swipe hint, 2|4 detailed content card (3 legacy rates)
 *  ?download=1            force download
 *  ?brand=jasdan        main-portal version of the frame (original Jasdan badge); default = Kalavad badge
 */
export async function GET(req: Request, { params }: P) {
  const { id } = await params;
  const u = new URL(req.url);
  const p = postWithItem(Number(id));
  if (!p) return new Response('Not found', { status: 404 });
  const tpl = u.searchParams.get('tpl');
  const reel = u.searchParams.get('format') === 'reel';
  const slide = Number(u.searchParams.get('slide') || 0);
  const dz = normDesign(u.searchParams.get('design'));
  const design = designOfPost(p, dz);
  const brand = normBrand(u.searchParams.get('brand')); // jasdan = main portal frames (original badge), default = Kalavad
  let png: Buffer;
  try {
    if (reel) png = await renderReelPng(p.id, false, dz, brand);
    else if (slide >= 1 && slide <= 4) png = await renderSlidePng(p.id, slide, dz, brand);
    else if (tpl && normTpl(tpl) !== normTpl(p.template)) {
      const fd = await frameDataForPost(p);
      if (normTpl(tpl) === 'mandi') fd.rates = ratesForPost(p);
      png = await renderFrame(normTpl(tpl), settingsForPost(p, getWorkspace(p.ws_id)!.settings), fd);
    } else {
      let f = framePath(p.id, p.rev, 0, design, brand);
      if (!fs.existsSync(f)) f = await renderPost(p.id, dz, brand);
      png = fs.readFileSync(f);
    }
  } catch (e: any) {
    console.error('[frame] render failed', id, tpl, e);
    return new Response(`Render failed: ${e?.message || e}`, { status: 500 });
  }
  const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'public, max-age=60' };
  if (u.searchParams.get('download')) headers['content-disposition'] = `attachment; filename="atthistime-${reel ? 'reel' : normTpl(tpl || p.template)}-${id}.png"`;
  return new Response(new Uint8Array(png), { headers });
}
