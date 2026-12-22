// caption-ai: "AI લખો" for the Kalavad admin editor.
// Auth: caller must send a signed-in user's JWT AND have role editor/admin in public.profiles (viewers: 403, no JWT: 401).
// Reads the draft + its full source text from the DB, calls Claude (primary) / Gemini Paid Tier (fallback) with the keys stored in Supabase Vault (never in the browser, never returned/logged),
// rate-limits per user, writes an audit row and returns text only. Saving is done by the editor through normal RLS-protected updates.
// Each button (mode) has its own task; every click sends a variant counter + the previous outputs of that mode ("do not repeat") and uses a
// fresh temperature, so repeated clicks give a new variant. Results are never cached.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import * as C from './core.ts';
import { stripNewsBoilerplate } from '../_shared/gujarati-text.ts';
import { dedupeSpokenLines, findVillageName, sanitizeReelCaption, stripFiller } from '../_shared/reel-script.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
const MODES = ['generate', 'expand', 'shorter', 'formal', 'hashtags', 'translate', 'reel_caption', 'reel_script'];
const LIMITS = { perMinute: 8, perHour: 60, globalPerMinute: 14 }; // per user / all users (the pipeline shares the same free Gemini quota)
// expand / detailed: try the stronger flash models first, fall back to flash-lite (free-tier quota is per model)
const STRONG = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest', ...C.MODELS]; // Gemini fallback order when Claude is unavailable

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { ...h, ...extra, 'content-type': 'application/json', 'cache-control': 'no-store' } });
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
  if (!MODES.includes(mode) || (!['reel_caption', 'reel_script'].includes(mode) && !Number.isInteger(postId))) return json({ error: 'bad request' }, 400);
  const variant = Math.abs(Math.floor(Number(b.variant) || 0)) % 1000;
  const avoid: string[] = (Array.isArray(b.avoid) ? b.avoid : []).map((x: unknown) => String(x || '').slice(0, 3000)).filter(Boolean).slice(-3);

  // ---- rate limit (per user + global) ----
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
    if (mode === 'reel_caption') {
    const title = sanitizeReelCaption(String(b.title || 'કાલાવડ સમાચાર બુલેટિન').slice(0, 300));
    const script = dedupeSpokenLines(stripFiller(String(b.script || '')).split(/(?<=[।.!?])\s+/)).join(' ').slice(0, 4000);
    const heads = dedupeSpokenLines((Array.isArray(b.headlines) ? b.headlines : []).map((x: unknown) => stripFiller(String(x || '').slice(0, 200))).filter(Boolean)).slice(0, 8);
    const village = findVillageName([title, script, ...heads].join(' '));
    const [k1, k2] = await Promise.all([
      sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'anthropic_api_key' limit 1`,
      sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`,
    ]);
    const claudeKey = k1[0]?.k || Deno.env.get('ANTHROPIC_API_KEY') || '';
    const key = k2[0]?.k || Deno.env.get('GEMINI_API_KEY') || '';
    if (!claudeKey && !key) return json({ error: 'ai_unavailable', message: 'AI key not configured' }, 502);
    const prompt = `You are the Gujarati social media editor for AT THIS TIME KALAVAD (@at_this_time_kalavad).
Write a crisp, engaging Instagram Reel caption in natural Gujarati for this Kalavad news bulletin reel.
RULES:
- Use ONLY facts from TITLE, HEADLINES, and SCRIPT below. Never invent facts, dates, or names.
- Never mention any newspaper, TV channel, website, social media page, source name, or third-party handle.
- Never repeat the same headline or sentence twice. Strip filler such as "આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી."
- Location line: ${village ? `mention the village ${village} once` : 'no village is named, so write મહત્વના મુદ્દા / કાલાવડ and never invent a ગામ'}.
- Format: 1 punchy hook line with 🎥 emoji, 2-4 concise bullet points (▪️), specific village/locality line (📍), follow CTA for એટ ધીસ ટાઈમ કાલાવડ, and 8-10 relevant hashtags (#Kalavad #કાલાવડ #AtThisTimeKalavad #Jamnagar #KalavadNews #SaurashtraNews ...).
- Keep total length 350-900 characters. Variant #${variant + 1}.
TITLE: ${title}
HEADLINES:
${heads.map((h: string) => '- ' + h).join('\n') || '(none)'}
SCRIPT:
${script || '(none)'}
Return JSON: {"caption": "full Gujarati Instagram Reel caption"}`;
    try {
      const r = await C.aiJson({ claudeKey, key, prompt, schema: { type: 'object', properties: { caption: { type: 'string' } }, required: ['caption'] }, temperature: 0.7, maxTokens: 1400 });
      const caption = sanitizeReelCaption(C.scrubText(String(r.json.caption || '').trim(), ''));
      if (!caption) return json({ error: 'ai_empty' }, 502);
      await sql`insert into public.ai_calls (user_id, post_id, mode, model, chars) values (${u.user.id}, null, 'reel_caption', ${r.model}, ${caption.length})`.catch(() => {});
      return json({ mode: 'reel_caption', caption, model: r.model });
    } catch (e) {
      console.error('reel_caption error', String((e as Error).message).slice(0, 200));
      return json({ error: 'ai_unavailable', message: 'AI is unavailable right now' }, 502);
    }
  }

    if (mode === 'reel_script') {
    const title = sanitizeReelCaption(String(b.title || 'કાલાવડ સમાચાર બુલેટિન').slice(0, 300));
    const script = dedupeSpokenLines(stripFiller(String(b.script || '')).split(/(?<=[।.!?])\s+/)).join(' ').slice(0, 4000);
    const heads = dedupeSpokenLines((Array.isArray(b.headlines) ? b.headlines : []).map((x: unknown) => stripFiller(String(x || '').slice(0, 200))).filter(Boolean)).slice(0, 8);
    const village = findVillageName([title, script, ...heads].join(' '));
    const [k1, k2] = await Promise.all([
      sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'anthropic_api_key' limit 1`,
      sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`,
    ]);
    const claudeKey = k1[0]?.k || Deno.env.get('ANTHROPIC_API_KEY') || '';
    const key = k2[0]?.k || Deno.env.get('GEMINI_API_KEY') || '';
    if (!claudeKey && !key) return json({ error: 'ai_unavailable', message: 'AI key not configured' }, 502);
    const prompt = `You are the Gujarati news anchor writer for AT THIS TIME KALAVAD.
Write a spoken Gujarati voiceover script for this Kalavad bulletin reel. The AI reporter will read it aloud.
RULES:
- Use ONLY facts from TITLE, HEADLINES, and SCRIPT below. Never invent facts, dates, or names.
- Natural newsroom Gujarati, short spoken sentences, one story after another in the given headline order.
- Separate stories with a line that is exactly ---
- Never mention any newspaper, TV channel, website, social media page, source name, or third-party handle.
- Never repeat the same headline or sentence twice. Strip filler such as "આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી."
- ${village ? `Mention the village ${village} once.` : 'No village is named, so stay with કાલાવડ and never invent a ગામ.'}
- Open with a short bulletin greeting and close with a short sign-off for એટ ધીસ ટાઈમ કાલાવડ.
- Keep total length 400-1800 characters. Variant #${variant + 1}.
TITLE: ${title}
HEADLINES:
${heads.map((h: string) => '- ' + h).join('\n') || '(none)'}
SCRIPT:
${script || '(none)'}
Return JSON: {"script": "full Gujarati voiceover script"}`;
    try {
      const r = await C.aiJson({ claudeKey, key, prompt, schema: { type: 'object', properties: { script: { type: 'string' } }, required: ['script'] }, temperature: 0.6, maxTokens: 1800 });
      const out = sanitizeReelCaption(C.scrubText(String(r.json.script || '').trim(), ''));
      if (!out) return json({ error: 'ai_empty' }, 502);
      await sql`insert into public.ai_calls (user_id, post_id, mode, model, chars) values (${u.user.id}, null, 'reel_script', ${r.model}, ${out.length})`.catch(() => {});
      return json({ mode: 'reel_script', script: out, model: r.model });
    } catch (e) {
      console.error('reel_script error', String((e as Error).message).slice(0, 200));
      return json({ error: 'ai_unavailable', message: 'AI is unavailable right now' }, 502);
    }
  }

  const [p] = await sql`select p.id, p.headline, p.summary, p.caption, p.focus, p.keyword, p.location, s.title, s.body, s.excerpt, s.publisher, s.place
      from public.posts p left join public.stories s on s.id = p.story_id where p.id = ${postId}`;
    if (!p) return json({ error: 'post not found' }, 404);
    const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`;
    const key = kv?.k as string | undefined;
    const [ck] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'anthropic_api_key' limit 1`;
    const claudeKey = (Deno.env.get('ANTHROPIC_API_KEY') || ck?.k) as string | undefined; // primary Gujarati writer; Gemini is the fallback
    const text = stripNewsBoilerplate(C.pickSource({ body: p.body, excerpt: p.excerpt, title: p.title, summary: p.summary, headline: p.headline }));
    const [brand] = await sql`select value from public.app_settings where key = 'brand'`;
    const rows = await sql`select commodity, min_price as min, max_price as max, date::text as date from public.mandi_rates
      where yard like '%કાલાવડ%' and date = (select max(date) from public.mandi_rates where yard like '%કાલાવડ%') order by max_price desc`;
    const inp: C.CapInput = {
      title: p.title || p.headline, text, focus: p.focus || '', place: p.place || p.location || 'કાલાવડ', publisher: p.publisher || '',
      handle: brand?.value?.handle || '@at_this_time_kalavad', location: '📍 કાલાવડ, જામનગર', yard: 'કાલાવડ યાર્ડ', seed: postId, avoid, variant,
      rates: mode === 'shorter' ? [] : rows.map((r: any) => ({ commodity: r.commodity, min: Number(r.min), max: Number(r.max) })), ratesDate: rows[0]?.date,
    };
    const audit = (extra: Record<string, unknown> = {}) => sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
      values (${u.user.id}, ${me.email}, 'caption.ai', 'post', ${String(postId)}, ${sql.json({ mode, variant, ...extra } as any)})`.catch(() => {});
    const temp = (base: number, attempt: number) => Math.min(1.3, base + 0.15 * ((variant + attempt) % 4));
    const strong = mode === 'expand' || mode === 'generate';
    if (!key && !claudeKey) return json({ error: 'ai_not_configured' }, 503);

    if (mode === 'translate') {
      const prev = avoid.map((x) => x.trim().toLowerCase());
      let english = '', model = '';
      for (let a = 0; a < 2; a++) {
        const { prompt, schema } = C.buildPrompt('translate', { ...inp, title: String(b.heading || p.headline || '').slice(0, 300), avoid: a ? [...avoid, english] : avoid, variant: variant + a });
        const r = await C.aiJson({ claudeKey, key, prompt, schema, temperature: temp(0.5, a), maxTokens: 400 });
        english = C.scrubText(String(r.json.english || '').replace(/\s+/g, ' ').trim(), p.publisher || ''); model = r.model;
        if (!prev.includes(english.toLowerCase())) break;
      }
      if (!english) return json({ error: 'empty' }, 502);
      await audit({ model });
      return json({ mode, english, model });
    }

    const current = String(b.caption || p.caption || '').slice(0, 4000);
    if (mode === 'hashtags') {
      const cur = C.parseCaption(current);
      const curSet = new Set(cur.tags.map((t) => t.toLowerCase()));
      const seenSets = avoid.map((x) => new Set((x.match(/#[^\s#]+/g) || []).map((t) => t.toLowerCase())));
      let tags: string[] = [], model = '';
      for (let a = 0; a < 2; a++) {
        const { prompt, schema } = C.buildPrompt('hashtags', { ...inp, variant: variant + a }, cur.tags.join(' '));
        const r = await C.aiJson({ claudeKey, key, prompt, schema, temperature: temp(0.9, a), maxTokens: 900 });
        model = r.model;
        const model_tags: string[] = Array.isArray(r.json.hashtags) ? r.json.hashtags : [];
        // rotate the model's list by the click counter so the filler order differs per click
        const rot = model_tags.length ? [...model_tags.slice((variant + a) % model_tags.length), ...model_tags.slice(0, (variant + a) % model_tags.length)] : [];
        tags = C.buildHashtags(rot, { focus: inp.focus, publisher: inp.publisher });
        const set = new Set(tags.map((t) => t.toLowerCase()));
        const overlap = (o: Set<string>) => (o.size ? [...set].filter((t) => o.has(t)).length / Math.max(set.size, o.size) : 0);
        if (overlap(curSet) < 0.8 && seenSets.every((o) => overlap(o) < 0.85)) break;
      }
      const caption = [cur.text, tags.join(' ')].filter(Boolean).join('\n\n'); // only the hashtags change
      await audit({ model, n: tags.length });
      return json({ mode, hashtags: tags, caption, chars: C.len(caption), model });
    }

    // generate / expand / shorter / formal
    if (text.length < 60 && mode !== 'shorter') {
      const b2 = C.thinCaption(inp, p.headline, p.summary || '');
      await audit({ thin: true });
      const caption = stripNewsBoilerplate(b2.caption);
      return json({ mode, caption, parts: b2.parts, hashtags: b2.parts.hashtags, chars: C.len(caption), thin: true, note: 'source_too_thin' });
    }
    const curLen = C.len(current);
    let best: { caption: string; parts: C.CaptionParts; model: string; dropped: number; score: number } | null = null;
    let extraAvoid = [...avoid];
    for (let a = 0; a < 3; a++) {
      const { prompt, schema } = C.buildPrompt(mode as C.Mode, { ...inp, avoid: extraAvoid, variant: variant + a }, mode === 'generate' && !current ? '' : current);
      const { json: raw, model } = await C.aiJson({ claudeKey, key, prompt, schema, maxTokens: 3500, temperature: temp(0.8, a), models: strong ? STRONG : undefined });
      const sp = C.sanitizeParts(raw, inp, { headline: p.headline });
      if (!sp || !sp.parts.body.length) continue;
      const shaped = C.shapeForMode(sp.parts, mode as C.Mode, { ...inp, variant: variant + a });
      const built = C.finish(shaped, inp);
      const n = C.len(built.caption);
      // acceptance: different from the current caption and earlier outputs of this mode; shorter really shorter; expand really longer
      const sims = [current, ...avoid].filter(Boolean).map((x) => C.similarity(built.caption, x));
      const tooSimilar = mode !== 'generate' && sims.some((x) => x > 0.8);
      const lenBad = (mode === 'shorter' && curLen > 0 && n > curLen * 0.8) || ((mode === 'expand') && curLen > 0 && n < curLen * 1.15);
      const score = (tooSimilar ? 0 : 2) + (lenBad ? 0 : 1) + (mode === 'expand' ? n / 5000 : mode === 'shorter' ? -n / 5000 : 0);
      if (!best || score > best.score) best = { caption: built.caption, parts: built.parts, model, dropped: sp.notes.length, score };
      if (!tooSimilar && !lenBad) break;
      extraAvoid = [...extraAvoid, built.caption].slice(-3);
    }
    if (!best) return json({ error: 'ai_empty', message: 'AI returned nothing usable; try again' }, 502);
    await audit({ model: best.model, chars: C.len(best.caption), dropped: best.dropped });
    const caption = stripNewsBoilerplate(best.caption);
    return json({ mode, caption, parts: best.parts, hashtags: best.parts.hashtags, chars: C.len(caption), model: best.model, dropped: best.dropped, thin: C.richness(text) === 'thin', variant });
  } catch (e) {
    const st = (e as any)?.status || 0;
    console.error('caption-ai error', String((e as Error).message).slice(0, 200));
    if (st === 429) return json({ error: 'ai_busy', message: 'The free AI quota is busy; try again in a minute', retry_after: 60 }, 429, { 'retry-after': '60' });
    return json({ error: 'ai_unavailable', message: 'AI is unavailable right now' }, 502);
  }
});
