// ads-sync: pipeline-only endpoint for ad placements (posts + reels). Same shared secret as pipeline-sync
// (header x-sync-secret, SHA-256 compared in constant time against private.sync_secret). Nothing secret is logged or returned.
// All counting happens inside Postgres functions under an advisory lock => idempotent and never over target.
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const TAG = /^[A-Za-z0-9._-]{3,80}$/;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = req.headers.get('x-sync-secret') || '';
  const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
  if (!row || secret.length < 32 || !same(await sha256(secret), row.sha256)) return json({ error: 'unauthorized' }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  try {
    if (body.action === 'claim_posts') {
      const ids = (Array.isArray(body.posts) ? body.posts : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 400);
      const [r] = await sql`select private.ads_claim_posts(${sql.json(ids)}::jsonb) as r`;
      return json({ ok: true, ...r.r });
    }
    if (body.action === 'claim_reel') {
      const tag = String(body.tag || ''); if (!TAG.test(tag)) return json({ error: 'bad tag' }, 400);
      const stories = (Array.isArray(body.stories) ? body.stories : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 50);
      const [r] = await sql`select private.ads_claim_reel(${tag}, ${sql.json(stories)}::jsonb) as r`;
      return json({ ok: true, ...r.r });
    }
    if (body.action === 'confirm_reel') {
      const tag = String(body.tag || ''); if (!TAG.test(tag)) return json({ error: 'bad tag' }, 400);
      const thumb = typeof body.thumb === 'string' && /^https:\/\//.test(body.thumb) ? body.thumb.slice(0, 500) : null;
      const [r] = await sql`select private.ads_confirm_reel(${tag}, ${!!body.ok}, ${thumb}) as r`;
      return json({ ok: true, ...r.r });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('ads-sync error', (e as Error).message?.slice(0, 300));
    return json({ error: 'ads sync failed', detail: (e as Error).message?.slice(0, 300) }, 500);
  }
});
