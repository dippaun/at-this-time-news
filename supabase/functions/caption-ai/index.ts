// caption-ai: "AI લખો" for the Kalavad admin editor.
// Auth: caller must send a signed-in user's JWT AND have role editor/admin in public.profiles (viewers: 403, no JWT: 401).
// Reads the draft + its full source text from the DB, calls Gemini with the key stored in Supabase Vault (never in the browser, never returned/logged),
// rate-limits per user, writes an audit row and returns text only. Saving is done by the editor through normal RLS-protected updates.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import * as C from './core.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
const MODES = ['generate', 'expand', 'shorter', 'formal', 'hashtags', 'translate'];
const LIMITS = { perMinute: 5, perHour: 40, globalPerMinute: 10 }; // per user / all users (the pipeline shares the same free Gemini quota)

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { ...h, ...extra, 'content-type': 'application/json' } });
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
  const mode = String(b.mode || 'generate');
  const postId = Number(b.post_id);
  if (!MODES.includes(mode) || !Number.isInteger(postId)) return json({ error: 'bad request' }, 400);

  // ---- rate limit (per user + global) ----
  // check + insert in one transaction under a per-user advisory lock, so parallel requests cannot slip past the limit
  const rl = await sql.begin(async (tx: any) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'caption-ai:' + u.user.id}))`;
    const [r] = await tx`select
        count(*) filter (where user_id = ${u.user.id} and at > now() - interval '1 minute')::int as m,
        count(*) filter (where user_id = ${u.user.id} and at > now() - interval '1 hour')::int as hr,
        count(*) filter (where at > now() - interval '1 minute')::int as g
      from private.ai_calls where at > now() - interval '1 hour'`;
    const blocked = r.m >= LIMITS.perMinute || r.hr >= LIMITS.perHour || r.g >= LIMITS.globalPerMinute;
    if (!blocked) await tx`insert into private.ai_calls (user_id, mode) values (${u.user.id}, ${mode})`;
    return { ...r, blocked };
  });
  if (rl.blocked) {
    const retry = rl.hr >= LIMITS.perHour ? 300 : 20;
    return json({ error: 'rate_limited', message: 'Too many AI requests, try again shortly', retry_after: retry }, 429, { 'retry-after': String(retry) });
  }
  sql`delete from private.ai_calls where at < now() - interval '2 days'`.catch(() => {});

  try {
    const [p] = await sql`select p.id, p.headline, p.summary, p.caption, p.focus, p.keyword, p.location, s.title, s.body, s.excerpt, s.publisher, s.place
      from public.posts p left join public.stories s on s.id = p.story_id where p.id = ${postId}`;
    if (!p) return json({ error: 'post not found' }, 404);
    const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`;
    const key = kv?.k as string | undefined;
    const text = C.cleanSource(String((p.body && p.body.length > (p.excerpt || '').length ? p.body : p.excerpt) || '').trim());
    const [brand] = await sql`select value from public.app_settings where key = 'brand'`;
    const rows = await sql`select commodity, min_price as min, max_price as max, date::text as date from public.mandi_rates
      where yard like '%કાલાવડ%' and date = (select max(date) from public.mandi_rates where yard like '%કાલાવડ%') order by max_price desc`;
    const inp: C.CapInput = {
      title: p.title || p.headline, text, focus: p.focus || '', place: p.place || p.location || 'કાલાવડ', publisher: p.publisher || '',
      handle: brand?.value?.handle || '@at_this_time_kalavad', location: '📍 કાલાવડ, જામનગર', yard: 'કાલાવડ યાર્ડ', seed: postId,
      rates: mode === 'shorter' ? [] : rows.map((r: any) => ({ commodity: r.commodity, min: Number(r.min), max: Number(r.max) })), ratesDate: rows[0]?.date,
    };
    const audit = (extra: Record<string, unknown> = {}) => sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
      values (${u.user.id}, ${me.email}, 'caption.ai', 'post', ${String(postId)}, ${sql.json({ mode, ...extra } as any)})`.catch(() => {});

    if (mode === 'translate') {
      if (!key) return json({ error: 'ai_not_configured' }, 503);
      const { prompt, schema } = C.buildPrompt('translate', { ...inp, title: String(b.heading || p.headline || '').slice(0, 300) });
      const { json: r, model } = await C.geminiJson({ key, prompt, schema, temperature: 0.2, maxTokens: 400 });
      const english = C.scrubText(String(r.english || '').replace(/\s+/g, ' ').trim(), p.publisher || '');
      if (!english) return json({ error: 'empty' }, 502);
      await audit({ model });
      return json({ mode, english, model });
    }

    const current = String(b.caption || p.caption || '').slice(0, 4000);
    if (mode === 'hashtags') {
      if (!key) return json({ error: 'ai_not_configured' }, 503);
      const { prompt, schema } = C.buildPrompt('hashtags', inp);
      const { json: r, model } = await C.geminiJson({ key, prompt, schema, temperature: 0.4, maxTokens: 900 });
      const tags = C.buildHashtags(Array.isArray(r.hashtags) ? r.hashtags : [], { focus: inp.focus, publisher: inp.publisher });
      const cur = C.parseCaption(current);
      const caption = [cur.text, tags.join(' ')].filter(Boolean).join('\n\n');
      await audit({ model, n: tags.length });
      return json({ mode, hashtags: tags, caption, chars: C.len(caption), model });
    }

    // generate / expand / shorter / formal
    if (text.length < 120 && mode !== 'shorter') {
      const b2 = C.thinCaption(inp, p.headline, p.summary || '');
      await audit({ thin: true });
      return json({ mode, caption: b2.caption, parts: b2.parts, hashtags: b2.parts.hashtags, chars: C.len(b2.caption), thin: true, note: 'source_too_thin' });
    }
    if (!key) return json({ error: 'ai_not_configured' }, 503);
    const { prompt, schema } = C.buildPrompt(mode as C.Mode, inp, mode === 'generate' ? '' : current);
    const { json: raw, model } = await C.geminiJson({ key, prompt, schema, maxTokens: 3500 });
    const sp = C.sanitizeParts(raw, inp, { headline: p.headline });
    if (!sp || !sp.parts.body.length) return json({ error: 'ai_empty', message: 'AI returned nothing usable; try again' }, 502);
    const built = C.finish(sp.parts, inp);
    await audit({ model, chars: C.len(built.caption), dropped: sp.notes.length });
    return json({ mode, caption: built.caption, parts: built.parts, hashtags: built.parts.hashtags, chars: C.len(built.caption), model, dropped: sp.notes.length, thin: C.richness(text) === 'thin' });
  } catch (e) {
    const st = (e as any)?.status || 0;
    console.error('caption-ai error', String((e as Error).message).slice(0, 200));
    if (st === 429) return json({ error: 'ai_busy', message: 'The free AI quota is busy; try again in a minute', retry_after: 60 }, 429, { 'retry-after': '60' });
    return json({ error: 'ai_unavailable', message: 'AI is unavailable right now' }, 502);
  }
});
