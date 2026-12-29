// Signed worker access to recent Instagram publication history.
// Separate from atur-bridge so publication deduplication can be deployed independently.
import postgres from 'npm:postgres@3.4.5';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, prepare: false, idle_timeout: 20 });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function secrets(): Promise<string[]> {
  const out: string[] = [];
  const worker = Deno.env.get('ATUR_BRIDGE_WORKER_SECRET') || '';
  const signing = Deno.env.get('ATUR_BRIDGE_SIGNING_SECRET') || '';
  if (worker.length >= 16) out.push(worker);
  if (signing.length >= 16) out.push(signing);
  const rows = await sql`select decrypted_secret from vault.decrypted_secrets
    where name in ('atur_bridge_worker_secret', 'atur_bridge_signing_secret')`;
  for (const r of rows) {
    const value = String(r.decrypted_secret || '').trim();
    if (value.length >= 16) out.push(value);
  }
  return out;
}

async function valid(header: string, raw: string): Promise<boolean> {
  const m = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/i);
  if (!m) return false;
  const t = Number(m[1]);
  if (Math.abs(Math.floor(Date.now() / 1000) - t) > 300) return false;
  const enc = new TextEncoder();
  for (const secret of await secrets()) {
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + raw)));
    const hex = Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
    const given = m[2].toLowerCase();
    let diff = 0;
    for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
    if (diff === 0) return true;
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 10000) return json({ error: 'request too large' }, 413);
    if (!(await valid(req.headers.get('x-atur-signature') || '', raw))) return json({ error: 'unauthorized' }, 401);
    const body = JSON.parse(raw || '{}');
    if (body.scope !== 'ig-published-incidents') return json({ error: 'invalid scope' }, 400);
    if (body.op === 'list') {
      const days = Math.max(1, Math.min(14, Math.trunc(Number(body.days) || 5)));
      const rows = await sql`select private.recent_ig_published(${days}) as published`;
      return json({ ok: true, published: rows[0].published });
    }
    if (body.op === 'reject_duplicate') {
      const postId = Number(body.post_id);
      const duplicateOf = Number(body.duplicate_of);
      if (!Number.isSafeInteger(postId) || postId <= 0 || postId === 7 || !Number.isSafeInteger(duplicateOf) || duplicateOf <= 0 || postId === duplicateOf) {
        return json({ error: 'invalid post ids' }, 400);
      }
      const rows = await sql`
        update public.posts p
        set status = 'rejected',
            pipeline_updated_at = now(),
            validation = (case when jsonb_typeof(p.validation) = 'object' then p.validation else '{}'::jsonb end)
              || jsonb_build_object('duplicate_of', ${duplicateOf}::bigint, 'duplicate_reason', 'same_incident_already_published_to_instagram')
        where p.id = ${postId}
          and p.status = 'approved'
          and p.ig_media_id is null and p.ig_published_at is null
          and p.approved_by is null and p.edited_by is null and p.edited_at is null
          and coalesce(p.admin_version, 0) <= coalesce(p.admin_synced_version, 0)
          and exists (select 1 from private.ig_published_links l where l.post_id = ${duplicateOf})
        returning p.id`;
      return json({ ok: true, rejected: rows.length > 0 });
    }
    return json({ error: 'unknown operation' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
});
