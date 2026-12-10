// reel-requests: pipeline side of "Make reel from selected posts" (admin -> public.reel_requests).
// Auth: header `x-sync-secret`, checked (constant time) against the SHA-256 in private.sync_secret (same secret as pipeline-sync).
// Actions:  claim  -> oldest queued request becomes 'dispatched'; returns {id, story_ids (in the chosen order), title}
//           status -> {id, status: rendering|ready|failed, progress?, run_url?, url?, poster?, tag?, duration?, error?}
//                     'ready' also upserts public.reels so the reel shows in the admin + portal lists.
// Nothing secret is logged or returned.
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const str = (x: unknown, n: number) => (x == null || x === '' ? null : String(x).slice(0, n));
const httpsUrl = (x: unknown) => { const s = str(x, 500); return s && /^https:\/\//.test(s) ? s : null; };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = req.headers.get('x-sync-secret') || '';
  const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
  if (!row || secret.length < 32 || !same(await sha256(secret), row.sha256)) return json({ error: 'unauthorized' }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }

  try {
    if (body.action === 'claim') {
      // a dispatch that never reported 'rendering' within 2 h (renders run one at a time) goes back to the queue
      await sql`update public.reel_requests set status = 'queued', progress = 'retrying dispatch', updated_at = now()
                where status = 'dispatched' and claimed_at < now() - interval '120 minutes'`;
      const rows = await sql`
        with r as (
          select id from public.reel_requests where status = 'queued' order by created_at limit 1 for update skip locked
        ), s as (
          select r.id, array_agg(p.story_id order by u.ord) as story_ids
          from r join public.reel_requests q on q.id = r.id
          cross join lateral unnest(q.post_ids) with ordinality as u(post_id, ord)
          join public.posts p on p.id = u.post_id
          group by r.id
        )
        update public.reel_requests q set status = 'dispatched', story_ids = s.story_ids, claimed_at = now(), updated_at = now(), progress = 'starting renderer'
        from s where q.id = s.id
        returning q.id, q.story_ids, q.title, q.post_ids, q.mandi_endcard`;
      return json({ request: rows[0] || null });
    }

    if (body.action === 'status') {
      const id = Number(body.id);
      const st = String(body.status || '');
      if (!id || !['dispatched', 'rendering', 'ready', 'failed'].includes(st)) return json({ error: 'bad status' }, 400);
      const done = st === 'ready' || st === 'failed';
      const [q] = await sql`
        update public.reel_requests set status = ${st}, progress = ${str(body.progress, 200)},
          run_url = coalesce(${httpsUrl(body.run_url)}, run_url), url = coalesce(${httpsUrl(body.url)}, url), poster = coalesce(${httpsUrl(body.poster)}, poster),
          tag = coalesce(${str(body.tag, 80)}, tag), duration = coalesce(${body.duration == null ? null : Number(body.duration)}, duration),
          error = ${st === 'failed' ? str(body.error, 300) : null}, updated_at = now(), done_at = ${done ? sql`now()` : null}
        where id = ${id} and status <> 'cancelled' and (${st} <> 'dispatched' or status in ('queued', 'dispatched'))   -- never step back from rendering
        returning id, title, story_ids, url, poster, tag`;
      if (!q) return json({ error: 'not found' }, 404);
      if (st === 'ready' && q.url && q.tag) {
        await sql`insert into public.reels (tag, url, poster, title, story_ids, created_at, synced_at)
                  select tag, url, poster, coalesce(nullif(title, ''), 'કાલાવડ સમાચાર બુલેટિન'), to_jsonb(coalesce(story_ids, '{}')), now(), now()
                  from public.reel_requests where id = ${id}
                  on conflict (tag) do update set url = excluded.url, poster = excluded.poster, title = excluded.title, story_ids = excluded.story_ids, synced_at = now()`;
      }
      return json({ ok: true });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('reel-requests error', (e as Error).message?.slice(0, 300));
    return json({ error: 'failed', detail: (e as Error).message?.slice(0, 300) }, 500);
  }
});
