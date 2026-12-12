// Ads footer on a bulletin reel (anchor-reel.yml). Never fails the job: on any error the reel ships without an ad and the slot is released.
//   node scripts/ad-reel.mjs claim <tag>          -> reserve a reel slot (ads-sync), paste the 1080x230 band at y=1600 onto out/reel.mp4 + out/poster.jpg
//   node scripts/ad-reel.mjs confirm <tag> ok|fail -> count it (after the release is published) or give the slot back
// The band PNG comes from the admin (Supabase 'ads' bucket); the reel frame ends at y=1560 and the AI reporter sits inside it, so the band
// (card y 1600-1810) never covers the reporter or the spoken captions. Env: KALAVAD_SYNC_SECRET (never printed), GITHUB_REPOSITORY.
import fs from 'fs';
import { execFileSync } from 'child_process';

const URL_ = process.env.SUPABASE_ADS_URL || 'https://ieuvqiuzqyqfiiayafqo.supabase.co/functions/v1/ads-sync';
const BAND_Y = 1600;
const [cmd, tag, okArg] = process.argv.slice(2);
const OUT = process.env.REEL_OUT || 'out';
const call = async (body) => {
  const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-secret': process.env.KALAVAD_SYNC_SECRET || '' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
  const t = await r.text(); if (!r.ok) throw new Error(`ads-sync ${body.action} HTTP ${r.status}: ${t.slice(0, 160)}`); return JSON.parse(t);
};
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });

async function claim() {
  const mp4 = `${OUT}/reel.mp4`;
  if (!fs.existsSync(mp4)) { console.log('ads: no reel rendered, nothing to claim'); return; }
  // stories in this reel (custom request or daily bulletin): a post with "Include promotion" puts its campaign's footer on the reel
  const stories = fs.existsSync(`${OUT}/story-ids.txt`) ? fs.readFileSync(`${OUT}/story-ids.txt`, 'utf8').split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0) : [];
  const res = await call({ action: 'claim_reel', tag, stories });
  if (!res.placement_id) { console.log('ads: no ad for this reel -', res.reason || 'none'); return; }
  try {
    const r = await fetch(res.creative_url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`band HTTP ${r.status}`);
    const band = Buffer.from(await r.arrayBuffer()); if (band.readUInt32BE(0) !== 0x89504e47) throw new Error('band is not a PNG');
    fs.writeFileSync(`${OUT}/ad-band.png`, band);
    const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', mp4]).toString().trim();
    const [w, h] = probe.split(',').map(Number);
    if (w !== 1080 || h !== 1920) throw new Error(`unexpected reel size ${probe}`);
    ff(['-i', mp4, '-i', `${OUT}/ad-band.png`, '-filter_complex', `[0:v][1:v]overlay=0:${BAND_Y}:format=auto,format=yuv420p[v]`, '-map', '[v]', '-map', '0:a?',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-c:a', 'copy', '-movflags', '+faststart', `${OUT}/reel-ad.mp4`]);
    fs.renameSync(`${OUT}/reel-ad.mp4`, mp4);
    if (fs.existsSync(`${OUT}/poster.jpg`)) ff(['-ss', '2', '-i', mp4, '-frames:v', '1', '-q:v', '3', `${OUT}/poster.jpg`]);
    fs.writeFileSync(`${OUT}/ad.json`, JSON.stringify({ placement_id: res.placement_id, campaign_id: res.campaign_id, band_y: BAND_Y }));
    console.log(`ads: campaign #${res.campaign_id}${res.promo ? ' (promotion included on a post in this reel)' : ''} footer added to ${tag} (placement #${res.placement_id}, pending until the release is published)`);
  } catch (e) {
    console.log('ads: overlay failed, releasing the slot -', String(e.message).slice(0, 160));
    await call({ action: 'confirm_reel', tag, ok: false }).catch(() => {});
  }
}
async function confirm() {
  const ok = okArg === 'ok';
  const repo = process.env.GITHUB_REPOSITORY || 'dippaun/at-this-time-news';
  const thumb = `https://github.com/${repo}/releases/download/${tag}/poster.jpg`;
  const res = await call({ action: 'confirm_reel', tag, ok, thumb });
  console.log(`ads: reel ${tag} ${ok ? 'counted' : 'released'} (${res.updated} placement)`);
}
try {
  if (!tag || !/^[A-Za-z0-9._-]{3,80}$/.test(tag)) console.log('ads: no/invalid tag, skipped');
  else if ((process.env.KALAVAD_SYNC_SECRET || '').length < 32) console.log('ads: sync secret not available, skipped');
  else if (cmd === 'claim') await claim(); else if (cmd === 'confirm') await confirm(); else console.log('usage: claim|confirm <tag> [ok|fail]');
} catch (e) { console.log('ads: skipped -', String(e.message).slice(0, 160)); }
