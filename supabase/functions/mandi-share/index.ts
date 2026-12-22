// mandi-share: turns the creatives the admin rendered (post 1080x1350 / story 1080x1920 PNGs already uploaded to post-media/mandi/) into a normal DRAFT.
// Auth: signed-in user's JWT + role editor/admin in public.profiles. The numbers are NOT trusted from the browser: the function re-reads the crops from
// public.mandi_rates (yard + real rate date) and stores that snapshot (public.mandi_shares) next to the draft. The data source is never written anywhere.
// Publishing to Instagram stays stubbed (status 'draft' -> approve in the queue as usual).
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import { sanitizeHeadline, sanitizePosterText } from '../_shared/gujarati-text.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
const SOURCE_RE = /apmcrajkot|agmarknet|data\.gov|divya|sandesh|bhaskar|times of india/i;
const PATH_RE = /^mandi\/[A-Za-z0-9._-]{4,80}\.png$/;
const dmy = (iso: string) => iso.split('-').reverse().join('/');
const MONTHS = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'not signed in' }, 401);
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user) return json({ error: 'not signed in' }, 401);
  const [me] = await sql`select role, email from public.profiles where id = ${u.user.id}`;
  if (!me || !['editor', 'admin'].includes(me.role)) return json({ error: 'editors and admins only' }, 403);

  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const yard = String(b.yard || '').slice(0, 40), date = String(b.date || '');
  const crops: string[] = Array.isArray(b.crops) ? b.crops.map((x: unknown) => String(x).slice(0, 60)) : [];
  const kinds: string[] = Array.isArray(b.kinds) ? [...new Set<string>(b.kinds.map(String))].filter((k) => k === 'post' || k === 'story') : [];
  const caption = String(b.caption || '').trim();
  const tags: string[] = (Array.isArray(b.hashtags) ? b.hashtags : []).map((x: unknown) => String(x).slice(0, 40)).filter((x: string) => /^#\S+$/.test(x)).slice(0, 30);
  const postPath = b.post_path ? String(b.post_path) : '', storyPath = b.story_path ? String(b.story_path) : '';
  if (!yard || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !crops.length || crops.length > 10 || !kinds.length) return json({ error: 'bad request' }, 400);
  if (caption.length < 20 || caption.length > 2200 || SOURCE_RE.test(caption)) return json({ error: 'caption must be 20-2200 chars and must not name a data source' }, 400);
  if ((kinds.includes('post') && !PATH_RE.test(postPath)) || (kinds.includes('story') && !PATH_RE.test(storyPath))) return json({ error: 'bad image path' }, 400);

  try {
    // the images must really be in the bucket (uploaded by this editor through storage RLS)
    const need = [kinds.includes('post') ? postPath : null, kinds.includes('story') ? storyPath : null].filter(Boolean) as string[];
    const have = await sql`select name from storage.objects where bucket_id = 'post-media' and name = any(${need})`;
    if (have.length !== need.length) return json({ error: 'image upload not found' }, 422);

    // ---- the REAL numbers (never from the browser)
    const cur = await sql`select commodity, min_price::float8 as min, max_price::float8 as max, modal_price::float8 as modal from public.mandi_rates
      where yard = ${yard} and date = ${date} and commodity = any(${crops}) and max_price > 0 order by commodity`;
    const byName = new Map(cur.map((r: any) => [r.commodity, r]));
    const missing = crops.filter((c) => !byName.has(c));
    if (missing.length) return json({ error: 'no real rates for: ' + missing.join(', ') }, 422);
    const [pd] = await sql`select max(date)::text as d from public.mandi_rates where yard = ${yard} and date < ${date}`;
    const prev = pd?.d ? await sql`select commodity, max_price::float8 as max from public.mandi_rates where yard = ${yard} and date = ${pd.d}` : [];
    const prevBy = new Map(prev.map((r: any) => [r.commodity, r.max]));
    const snap = crops.map((c) => { const r: any = byName.get(c); const p = prevBy.get(c); return { name: c, min: r.min, max: r.max, modal: r.modal, delta: p == null ? null : Math.round(r.max - Number(p)) }; });

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const [y, m, d] = date.split('-').map(Number);
    const headline = sanitizeHeadline((date === today ? 'આજના બજાર ભાવ – ' : 'બજાર ભાવ – ') + yard + ' યાર્ડ');
    const summary = sanitizePosterText(yard + ' યાર્ડના ' + d + ' ' + MONTHS[m - 1] + ' ' + y + ' ના ભાવ: ' + snap.slice(0, 4).map((s) => s.name + ' ₹' + Math.round(s.min) + '–₹' + Math.round(s.max)).join(', ') + '.');
    const img = (p: string) => admin.storage.from('post-media').getPublicUrl(p).data.publicUrl;
    const frame = kinds.includes('post') ? img(postPath) : img(storyPath);
    const reelFrame = kinds.includes('story') ? img(storyPath) : null;
    const template = kinds.includes('post') ? 'mandi_post' : 'mandi_story';

    const out = await sql.begin(async (tx: any) => {
      const [{ sid }] = await tx`select nextval('private.mandi_share_seq') as sid`;
      const [{ pid }] = await tx`select nextval('private.mandi_share_seq') as pid`;
      await tx`insert into public.stories (id, title, excerpt, body, link, publisher, image_url, published_at, tag, place, kalavad, kscore, focus, category, via, public_url)
        values (${sid}, ${headline}, ${summary}, ${summary}, null, null, ${frame}, now(), 'mandi', 'કાલાવડ', true, 0, 'agri', 'mandi', 'admin', null)`;
      await tx`insert into public.posts (id, story_id, headline, summary, caption, hashtags, keywords, category, focus, lang, template, score, status, keyword, location, frame_url, reel_frame_url, slides, rev, summarizer, active, created_at, pipeline_updated_at)
        values (${pid}, ${sid}, ${headline}, ${summary}, ${caption}, ${tx.json(tags)}, ${tx.json(['બજાર ભાવ', yard, 'APMC'])}, 'mandi', 'agri', 'gu', ${template}, 5, 'draft', 'mandi', 'કાલાવડ', ${frame}, ${reelFrame}, '[]'::jsonb, 1, 'mandi-share', true, now(), now())`;
      await tx`insert into public.mandi_shares (post_id, yard, rate_date, kinds, crops, caption, created_by) values (${pid}, ${yard}, ${date}, ${kinds}, ${tx.json(snap)}, ${caption}, ${u.user.id})`;
      await tx`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details) values (${u.user.id}, ${me.email}, 'mandi.share', 'post', ${String(pid)}, ${tx.json({ yard, date, crops: crops.length, kinds })})`;
      return { post_id: Number(pid), story_id: Number(sid) };
    });
    return json({ ok: true, ...out, headline, stale: date !== today, rate_date: date, prev_date: pd?.d || null });
  } catch (e) {
    console.error('mandi-share error', (e as Error).message?.slice(0, 300));
    return json({ error: 'failed', detail: (e as Error).message?.slice(0, 200) }, 500);
  }
});
