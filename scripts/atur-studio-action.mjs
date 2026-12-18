#!/usr/bin/env node
/**
 * scripts/atur-studio-action.mjs
 * Live Studio Action Helper for AT THIS TIME KALAVAD.
 *
 * Usage:
 *   node scripts/atur-studio-action.mjs --action update_photo --post <id> [--query "..."] [--photo-url "..."] [--request-id <uuid>]
 *   node scripts/atur-studio-action.mjs --action update_copy --post <id> --headline "..." [--detail "..."] [--caption "..."] [--request-id <uuid>]
 *   node scripts/atur-studio-action.mjs --action make_audio_video --post <id> [--note "..."] [--request-id <uuid>]
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import {
  callAturBridge,
  renderAndUploadPosters,
  uploadPhotoBytes,
  sanitizePublicGujarati,
} from './atur-bridge-client.mjs';
import { renderPosterTemplate, renderPosterDetail } from '../lib/poster-template.mjs';
import { atmDate } from '../lib/atm-layout.mjs';

process.env.POSTER_MODE = 'template';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true });
const { resolvePosterPhoto, stockPhotoQueries, usablePhoto } = jiti(path.join(root, 'lib', 'poster-photo.ts'));
const { englishVisualQueries } = jiti(path.join(root, 'lib', 'photo-translate.ts'));

const args = process.argv.slice(2);
const argVal = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

const ACTION = argVal('--action', '');
const POST_ID = Number(argVal('--post', '0'));
const REQUEST_ID = argVal('--request-id', null);
const QUERY = argVal('--query', '');
const PHOTO_URL = argVal('--photo-url', '');
const HEADLINE_ARG = argVal('--headline', null);
const DETAIL_ARG = argVal('--detail', null);
const CAPTION_ARG = argVal('--caption', null);
const NOTE = argVal('--note', '');

const KANIKA_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || 'y2H4TwIU5I2L0JXOdBeX';
const EL_MODEL = process.env.ELEVENLABS_MODEL || 'eleven_v3';

async function downloadCleanPhoto(url) {
  const r = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36', accept: 'image/*' },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`Photo download HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const check = usablePhoto(buf, 500, 320);
  if (!check.ok) throw new Error(`Photo rejected: ${check.reason}`);
  return buf;
}

async function resolvePhotoForPost(post, customQuery, customUrl) {
  if (customUrl) {
    return { bytes: await downloadCleanPhoto(customUrl), via: 'custom-url', detail: customUrl.slice(0, 120) };
  }
  const log = [];
  if (customQuery) {
    const tq = await englishVisualQueries(customQuery, '').catch(() => null);
    const queries = [...(tq?.queries || []), customQuery].filter(Boolean);
    const hit = await stockPhotoQueries(queries, log, tq?.geo ?? true);
    if (hit) return hit;
  }
  const cands = [post.story_image_url].filter(Boolean);
  return await resolvePosterPhoto(
    {
      article: { candidates: cands, referer: post.story_link || undefined },
      link: post.story_link || undefined,
      keywords: `${post.category || ''} ${post.location || ''}`,
      allowFlux: false,
      headline: post.headline || post.story_title || '',
      summary: post.summary || post.story_excerpt || '',
    },
    log
  );
}

async function generateKanikaVoiceover(scriptText, outMp3) {
  const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${KANIKA_VOICE_ID}`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: scriptText,
      model_id: EL_MODEL,
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) {
    const msg = (await r.text().catch(() => '')).slice(0, 200);
    throw new Error(`ElevenLabs HTTP ${r.status}: ${msg}`);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(outMp3, buf);
  return buf;
}

function probeDurationSec(filePath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ], { encoding: 'utf8' }).trim();
  const v = Number(out);
  return Number.isFinite(v) && v > 0 ? v : 15;
}

async function main() {
  if (!ACTION || !Number.isInteger(POST_ID) || POST_ID <= 0) {
    console.error('Usage: node scripts/atur-studio-action.mjs --action <update_photo|update_copy|make_audio_video> --post <id>');
    process.exit(1);
  }

  if (REQUEST_ID) {
    await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'running', result_note: `Running ${ACTION} on post #${POST_ID}...` }).catch(() => {});
  }

  const { post } = await callAturBridge({ op: 'get_post', post_id: POST_ID });
  const pubAt = post.story_published_at || post.created_at || Date.now();
  const loc = post.location || post.story_place || 'કાલાવડ';

  if (ACTION === 'update_photo') {
    const resolved = await resolvePhotoForPost(post, QUERY, PHOTO_URL);
    const slug = `post-${POST_ID}-p${Date.now()}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: post.headline,
      summary: post.summary || post.story_excerpt || '',
      location: loc,
      publishedAt: pubAt,
      photoBytes: resolved?.bytes || null,
    });
    // Store the photo itself too (CORS-enabled post-media URL) so the admin's live Slide 1 draws it.
    const photoUrl = resolved?.bytes ? await uploadPhotoBytes(resolved.bytes, slug).catch(() => null) : null;
    const upd = await callAturBridge({
      op: 'update_post',
      post_id: POST_ID,
      frame_url: posters.frame_url,
      slides: [posters.slide2_url],
      story_image_url: photoUrl || PHOTO_URL || undefined,
    });
    const summaryNote = `Photo updated (${resolved ? resolved.via : 'branded-frame'}) -> ${posters.frame_url}`;
    if (REQUEST_ID) await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'done', result_note: summaryNote }).catch(() => {});
    console.log(JSON.stringify({ ok: true, action: ACTION, post_id: POST_ID, rev: upd.rev, photo_via: resolved?.via || 'branded-frame', frame_url: posters.frame_url, slide2_url: posters.slide2_url }));
    return;
  }

  if (ACTION === 'update_copy') {
    const newHeadline = HEADLINE_ARG != null ? sanitizePublicGujarati(HEADLINE_ARG) : post.headline;
    const newSummary = DETAIL_ARG != null ? sanitizePublicGujarati(DETAIL_ARG) : (post.summary || post.story_excerpt || '');
    const newCaption = CAPTION_ARG != null ? sanitizePublicGujarati(CAPTION_ARG) : post.caption;
    const resolved = await resolvePhotoForPost({ ...post, headline: newHeadline, summary: newSummary }, '', '');
    const slug = `post-${POST_ID}-c${Date.now()}`;
    const posters = await renderAndUploadPosters({
      slug,
      headline: newHeadline,
      summary: newSummary,
      location: loc,
      publishedAt: pubAt,
      photoBytes: resolved?.bytes || null,
    });
    const photoUrl = resolved?.bytes && !post.story_image_url ? await uploadPhotoBytes(resolved.bytes, slug).catch(() => null) : null;
    const upd = await callAturBridge({
      op: 'update_post',
      post_id: POST_ID,
      story_image_url: photoUrl || undefined,
      headline: newHeadline,
      summary: newSummary,
      caption: newCaption,
      frame_url: posters.frame_url,
      slides: [posters.slide2_url],
    });
    const summaryNote = `Copy & posters updated (rev ${upd.rev})`;
    if (REQUEST_ID) await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'done', result_note: summaryNote }).catch(() => {});
    console.log(JSON.stringify({ ok: true, action: ACTION, post_id: POST_ID, rev: upd.rev, headline: newHeadline, frame_url: posters.frame_url, slide2_url: posters.slide2_url }));
    return;
  }

  if (ACTION === 'make_audio_video') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `atm-reel-${POST_ID}-`));
    try {
      const headline = sanitizePublicGujarati(post.headline || post.story_title || '');
      const detail = sanitizePublicGujarati(post.summary || post.story_excerpt || '');
      const script = [
        'નમસ્કાર, AT THIS TIME KALAVAD માં આપનું સ્વાગત છે.',
        headline + '.',
        detail && detail !== headline ? detail.slice(0, 320) : '',
        'તાજા અને વિશ્વસનીય સમાચાર માટે AT THIS TIME KALAVAD સાથે જોડાયેલા રહો.',
      ].filter(Boolean).join(' ');

      const audioPath = path.join(tmpDir, 'voiceover.mp3');
      const audioBuf = await generateKanikaVoiceover(script, audioPath);
      const duration = Math.max(8, Math.ceil(probeDurationSec(audioPath) + 0.6));

      // Render high-res official Slide 1 & Slide 2 (Baloo Bhai 2 + Hind Vadodara via poster-template.mjs)
      const resolved = await resolvePhotoForPost(post, '', '');
      const dateLabel = atmDate(pubAt);
      const s1 = await renderPosterTemplate({ headline, location: loc, date: dateLabel, photo: resolved?.bytes || null, handle: '@at_this_time_kalavad' });
      const s2 = await renderPosterDetail({ headline, summary: detail, location: loc, date: dateLabel, handle: '@at_this_time_kalavad' });

      const s1Path = path.join(tmpDir, 's1.png');
      const s2Path = path.join(tmpDir, 's2.png');
      const poster916Path = path.join(tmpDir, 'poster.jpg');
      const reelPath = path.join(tmpDir, 'reel.mp4');
      fs.writeFileSync(s1Path, s1.png);
      fs.writeFileSync(s2Path, s2.png);

      // Build 9:16 (1080x1920) poster JPG from Slide 1 on branded dark canvas
      execFileSync('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-i', s1Path,
        '-vf', 'scale=1080:1350,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0B0B0D',
        '-q:v', '3',
        poster916Path,
      ]);

      // Build 9:16 (1080x1920) animated MP4: Slide 1 first half, crossfade to Slide 2 second half, synced with Kanika MP3
      const half = Math.max(4, Math.floor(duration / 2));
      const secondDur = Math.max(4, duration - half + 1);
      execFileSync('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-loop', '1', '-t', String(half + 1), '-i', s1Path,
        '-loop', '1', '-t', String(secondDur), '-i', s2Path,
        '-i', audioPath,
        '-filter_complex',
        `[0:v]scale=1080:1350,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0B0B0D,fps=30,format=yuv420p[v0];` +
        `[1:v]scale=1080:1350,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0B0B0D,fps=30,format=yuv420p[v1];` +
        `[v0][v1]xfade=transition=fade:duration=0.7:offset=${half - 0.7}[v]`,
        '-map', '[v]', '-map', '2:a',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest', '-movflags', '+faststart',
        reelPath,
      ]);

      const tag = `atur-reel-${POST_ID}-${Date.now()}`;
      const reelBuf = fs.readFileSync(reelPath);
      const posterBuf = fs.readFileSync(poster916Path);

      const [upAudio, upPoster, upVideo] = await Promise.all([
        callAturBridge({ op: 'upload_storage', bucket: 'reels', path: `${tag}/audio.mp3`, content_type: 'audio/mpeg', bytes_b64: audioBuf.toString('base64') }, 90000),
        callAturBridge({ op: 'upload_storage', bucket: 'reels', path: `${tag}/poster.jpg`, content_type: 'image/jpeg', bytes_b64: posterBuf.toString('base64') }, 90000),
        callAturBridge({ op: 'upload_storage', bucket: 'reels', path: `${tag}/reel.mp4`, content_type: 'video/mp4', bytes_b64: reelBuf.toString('base64') }, 120000),
      ]);

      const caption = post.caption || `${headline}\n\n📍 ${loc} | @at_this_time_kalavad #AtThisTimeKalavad #Kalavad`;
      const reelRow = await callAturBridge({
        op: 'upsert_reel',
        tag,
        url: upVideo.public_url,
        poster: upPoster.public_url,
        title: headline.slice(0, 140),
        post_ids: [POST_ID],
        story_ids: post.story_id ? [Number(post.story_id)] : [],
        duration,
        caption,
        script: `${script}\n\n[Audio MP3: ${upAudio.public_url}]`,
      });

      const summaryNote = `Audio + 9:16 Reel ready (${duration}s): ${upVideo.public_url}`;
      if (REQUEST_ID) await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'done', result_note: summaryNote }).catch(() => {});
      console.log(JSON.stringify({
        ok: true,
        action: ACTION,
        post_id: POST_ID,
        tag,
        duration,
        audio_url: upAudio.public_url,
        video_url: upVideo.public_url,
        poster_url: upPoster.public_url,
        reel_request_id: reelRow.reel_request_id,
      }));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  throw new Error(`Unknown action: ${ACTION}`);
}

main().catch(async (err) => {
  console.error('atur-studio-action failed:', err?.message || err);
  if (REQUEST_ID) {
    await callAturBridge({ op: 'update_request', request_id: REQUEST_ID, status: 'failed', result_note: String(err?.message || err).slice(0, 400) }).catch(() => {});
  }
  process.exit(1);
});
