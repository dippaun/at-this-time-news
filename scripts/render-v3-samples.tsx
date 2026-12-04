/**
 * Render design-v3 samples from real stories (runs the real pipeline: Gemini kicker/hook rewrite -> post -> reel).
 *   DATA_DIR=<dir with app.db + media/> node scripts/dev-run.cjs scripts/render-v3-samples.tsx <outDir> <itemId1> <itemId2> [reelItemId]
 * Writes post-v3-1.png, post-v3-2.png, reel-v3-frame.png, reel-v3.mp4 into <outDir>. Run on a COPY of the state DB.
 */
import fs from 'fs';
import path from 'path';
import { db, getWorkspace } from '../lib/db';
import { createPostForItem, postWithItem, renderPost, renderReelPng, settingsForPost } from '../lib/pipeline';
import { composeReelV3, storyMediaForPost } from '../lib/reel-v3';
import { frameDataForPost } from '../lib/pipeline';

(async () => {
  const [out = 'samples', a, b, reelItem] = process.argv.slice(3);
  fs.mkdirSync(out, { recursive: true });
  const ids = [Number(a), Number(b)];
  const postOf = (itemId: number) => (db().prepare('SELECT id FROM posts WHERE item_id=?').get(itemId) as any).id as number;
  for (let i = 0; i < ids.length; i++) {
    const postId = await createPostForItem(1, ids[i]).then(() => postOf(ids[i]));
    const f = await renderPost(postId); fs.copyFileSync(f, path.join(out, `post-v3-${i + 1}.png`));
    const p = postWithItem(postId); console.log(`post ${i + 1}: item ${ids[i]} -> post ${postId}; flags`, JSON.parse(p.flags || '{}').kicker, '|', JSON.parse(p.flags || '{}').hook);
  }
  const rp = postOf(Number(reelItem || ids[0])); const p = postWithItem(rp);
  fs.writeFileSync(path.join(out, 'reel-v3-frame.png'), await renderReelPng(rp));
  const sec = Number(process.env.REEL_SECONDS || 18);
  const r = await composeReelV3({ settings: settingsForPost(p, getWorkspace(p.ws_id)!.settings), data: await frameDataForPost(p), media: storyMediaForPost(p), seconds: sec, out: path.join(out, 'reel-v3.mp4') });
  console.log('reel', r);
})().catch((e) => { console.error(e); process.exit(1); });
