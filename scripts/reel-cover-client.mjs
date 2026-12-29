// Resolve the saved reel cover through the worker bridge, with the sync-secret cover endpoint as fallback.
import { callAturBridge, getBridgeSecret } from './atur-bridge-client.mjs';

const COVER_ENDPOINT = (String(process.env.SUPABASE_URL || '').trim() || 'https://ieuvqiuzqyqfiiayafqo.supabase.co').replace(/\/+$/, '') + '/functions/v1/reel-cover';

function bridgeAvailable() {
  try { return getBridgeSecret().length >= 16; } catch { return false; }
}

async function coverCall(body, timeoutMs = 15000) {
  const secret = String(process.env.KALAVAD_SYNC_SECRET || '').trim();
  if (secret.length < 32) throw new Error('Neither atur-bridge nor KALAVAD_SYNC_SECRET is available for the reel cover');
  const res = await fetch(COVER_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sync-secret': secret },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 404 && body.action === 'get') return { ok: true, reel: null };
  if (!res.ok || !data.ok) throw new Error('reel-cover HTTP ' + res.status + ': ' + String(data.error || 'failed').slice(0, 200));
  return data;
}

const urlOf = (v) => {
  const s = String(v || '').trim();
  return /^https:\/\//i.test(s) ? s : '';
};

export async function lookupReel({ tag = '', requestId = '', videoUrl = '' } = {}) {
  const lookup = tag ? { tag } : requestId ? { request_id: requestId } : { video_url: videoUrl };
  const sync = String(process.env.KALAVAD_SYNC_SECRET || '').trim().length >= 32;
  let bridgeError = null;
  if (bridgeAvailable()) {
    try {
      const data = await callAturBridge({ op: 'get_reel', ...lookup });
      return data.reel || null;
    } catch (e) {
      bridgeError = e;
    }
  }
  if (sync) return (await coverCall({ action: 'get', ...lookup })).reel || null;
  throw bridgeError || new Error('No credentials available to read the reel cover');
}

export async function resolveReelCover(reel, { live = true } = {}) {
  const stored = urlOf(reel?.cover_url);
  if (stored) return { coverUrl: stored, generated: false };
  const tag = String(reel?.tag || '').trim();
  if (!tag) throw new Error('Reel is not saved; cannot generate its cover');

  // Re-read immediately before publishing in case the background cover finished.
  const fresh = await lookupReel({ tag });
  if (!fresh) throw new Error('Reel not found: ' + tag);
  if (urlOf(fresh.cover_url)) return { coverUrl: urlOf(fresh.cover_url), generated: false };
  if (!live) return { coverUrl: '', generated: false, wouldGenerate: true };

  const sync = String(process.env.KALAVAD_SYNC_SECRET || '').trim().length >= 32;
  let data;
  if (sync) {
    data = await coverCall({ tag, only_if_missing: true }, 240000);
  } else {
    data = await callAturBridge({ op: 'ensure_reel_cover', tag }, 240000);
  }
  const coverUrl = urlOf(data?.cover_url);
  if (!data?.ok || !coverUrl) throw new Error('Reel cover was not generated: ' + String(data?.error || 'missing cover_url'));
  const saved = await lookupReel({ tag });
  const persisted = urlOf(saved?.cover_url);
  if (!persisted) throw new Error('Reel cover was not saved for ' + tag);
  return { coverUrl: persisted, generated: data.mode !== 'existing' };
}
