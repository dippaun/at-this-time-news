// media-ai: "Remake photo with AI" for the Kalavad admin editor.
// Auth: signed-in user's JWT AND role editor/admin in public.profiles (viewer 403, none 401). Rate-limited per user + globally.
// 1. Gemini (key from Supabase Vault, never returned or logged) turns the story's facts into ONE story-specific photo prompt
//    (same instructions the pipeline uses: the exact subject of THIS story in Saurashtra/Gujarat, no text/logos/identifiable faces).
// 2. Image: Gemini image models first (usually no free quota), then Pollinations (free). 3. Upload to Storage post-media/ai/.
// Returns a preview URL only. Accepting it is a normal RLS update of posts.media_override by the editor; the pipeline applies it.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';
import { Image, decode } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
const LIMITS = { perMinute: 3, perHour: 20, globalPerMinute: 8 };
const TEXT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest']; // Gemini Paid Tier 1 text models
const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-3-pro-image']; // Gemini Paid Tier 1: fast + crisp first, Pro fallback
const STYLE_SHORT = 'Real documentary news photograph, Canon EOS R5 35mm, natural daylight, authentic Saurashtra Gujarat village, muted true-to-life colours, film grain, candid. People only from behind or far away. No text, no signs, no logos. Not illustration, not 3D render, not CGI.';
const STYLE = 'Real photograph, not an illustration: documentary photojournalism shot on a Canon EOS R5 with a 35mm lens, natural daylight, authentic Gujarat Saurashtra village / small-town setting, true-to-life muted colours, realistic textures, slight film grain, candid composition. Ordinary Indian villagers only seen from behind or far away, faces not visible. Absolutely no text, letters, signage, number plates, logos or watermarks. Not a cartoon, not a painting, not 3D render, not CGI, not stock-photo glossy, no fantasy lighting.';
const clean = (s: string) => String(s || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
const timeout = (ms: number) => AbortSignal.timeout(ms);
let diag: string[] = []; // per-request provider statuses (no secrets), returned on failure

const SCENES: Record<string, string> = {
  agri: 'farm field with ripe crops in Saurashtra, Gujarat, a farmer seen from behind', Crime: 'police jeep parked outside a small-town police station in Gujarat at dusk, no faces',
  Weather: 'monsoon clouds over a village road in Saurashtra, Gujarat', Health: 'corridor of a government hospital in a Gujarat town, no faces',
  Education: 'village school classroom with wooden benches in Gujarat', Politics: 'taluka panchayat office building in a Gujarat town', default: 'main bazaar street of a small Saurashtra town in Gujarat, people far away',
};
/** Fallback when Gemini cannot write the prompt: English only (Pollinations does not understand Gujarati). */
function fallbackPrompt(focus: string, category: string) {
  const s = SCENES[focus] || SCENES[category] || SCENES.default;
  return `Documentary news photograph of a ${s}, Kalavad, Jamnagar district, natural daylight. No text, signs or logos.`;
}
async function aiPrompt(key: string, head: string, text: string, variant: number): Promise<string | null> {
  const ask = `For this Gujarat news headline, write ONE English sentence (max 30 words) describing a realistic, news-appropriate photograph that shows the SPECIFIC subject of THAT story (the exact crop, product, vehicle, building, place or event named), never a generic street or field scene, in Gujarat, India. No text, signs, logos or identifiable faces (people only from behind or far away). Never show officials, politicians or named persons. ${variant ? `Choose a different camera angle or moment than the obvious one (variant ${variant}).` : ''} Return JSON {"prompt": string}.\n\nHeadline: ${head}\nFacts: ${text.slice(0, 900)}`;
  for (const m of TEXT_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: timeout(25000),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: ask }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.6, maxOutputTokens: 1200 } }) });
      if (!r.ok) { diag.push(`text ${m} ${r.status}`); continue; }
      const j: any = await r.json();
      const p = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}').prompt;
      if (p && String(p).length > 20) return clean(String(p)).slice(0, 300);
    } catch { /* next model */ }
  }
  return null;
}
// POSTER_MODE=legacy_gemini re-enables the Gemini image models; default 'template' never calls them (Edge Function secret POSTER_MODE).
const legacyGeminiImages = () => String(Deno.env.get('POSTER_MODE') || 'template').trim().toLowerCase() === 'legacy_gemini';
async function geminiImage(key: string, prompt: string): Promise<{ bytes: Uint8Array; type: string; model: string } | null> {
  if (!legacyGeminiImages()) return null;
  for (const m of IMAGE_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', signal: timeout(45000),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `${prompt}. ${STYLE} Landscape 5:4.` }] }], generationConfig: { responseModalities: ['IMAGE'] } }) });
      if (!r.ok) { diag.push(`image ${m} ${r.status}`); continue; }
      const j: any = await r.json();
      const part = (j.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data);
      if (part) return { bytes: Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0)), type: part.inlineData.mimeType || 'image/png', model: m };
    } catch { /* next */ }
  }
  return null;
}
async function pollinations(prompt: string, seed: number): Promise<{ bytes: Uint8Array; type: string } | null> {
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(`${prompt.slice(0, 260)}. ${STYLE_SHORT}`)}?width=1280&height=1024&nologo=true&model=flux&seed=${seed}`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { accept: 'image/*' }, signal: timeout(45000) });
      const ct = r.headers.get('content-type') || '';
      if (r.ok && ct.startsWith('image/')) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length > 8000) return { bytes: b, type: ct.split(';')[0] }; }
      diag.push(`pollinations ${r.status}`); await r.body?.cancel().catch(() => {});
    } catch (e) { diag.push(`pollinations ${String((e as Error).name)}`); }
    await new Promise((res) => setTimeout(res, 4000 + i * 3000));
  }
  return null;
}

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
  const postId = Number(b.post_id), variant = Math.max(0, Math.min(50, Number(b.variant) || 0));
  if (!Number.isInteger(postId)) return json({ error: 'bad request' }, 400);
  diag = [];

  const rl = await sql.begin(async (tx: any) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'media-ai:' + u.user.id}))`;
    const [r] = await tx`select
        count(*) filter (where user_id = ${u.user.id} and at > now() - interval '1 minute')::int as m,
        count(*) filter (where user_id = ${u.user.id} and at > now() - interval '1 hour')::int as hr,
        count(*) filter (where at > now() - interval '1 minute')::int as g
      from private.ai_calls where mode = 'image' and at > now() - interval '1 hour'`;
    const blocked = r.m >= LIMITS.perMinute || r.hr >= LIMITS.perHour || r.g >= LIMITS.globalPerMinute;
    if (!blocked) await tx`insert into private.ai_calls (user_id, mode) values (${u.user.id}, 'image')`;
    return { ...r, blocked };
  });
  if (rl.blocked) { const retry = rl.hr >= LIMITS.perHour ? 300 : 30; return json({ error: 'rate_limited', message: 'Too many photo remakes, try again shortly', retry_after: retry }, 429, { 'retry-after': String(retry) }); }

  try {
    const [p] = await sql`select p.id, p.headline, p.summary, p.focus, p.category, s.title, s.body, s.excerpt from public.posts p left join public.stories s on s.id = p.story_id where p.id = ${postId}`;
    if (!p) return json({ error: 'post not found' }, 404);
    const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = 'gemini_api_key' limit 1`;
    const key = kv?.k as string | undefined;
    const head = clean(p.headline || p.title || '');
    const facts = clean(`${p.summary || ''} ${String((p.body && p.body.length > (p.excerpt || '').length ? p.body : p.excerpt) || '')}`);
    const t0 = Date.now();
    const prompt = (key && (await aiPrompt(key, head, facts, variant))) || fallbackPrompt(p.focus || '', p.category || '');
    let img: { bytes: Uint8Array; type: string } | null = null, via = 'pollinations', model = '';
    if (key && b.gemini_image !== false) { const g = await geminiImage(key, prompt); if (g) { img = g; via = 'gemini'; model = g.model; } }
    if (!img) {
      img = await pollinations(prompt, (postId * 7919 + Date.now()) % 1000000007);
      if (img) { // crop Pollinations' bottom-right watermark strip (8%) and re-encode as JPEG
        try { const im = await decode(img.bytes) as Image; const h = Math.floor(im.height * 0.92); im.crop(0, 0, im.width, h); img = { bytes: await im.encodeJPEG(88), type: 'image/jpeg' }; }
        catch (e) { console.log('crop failed', String((e as Error).message).slice(0, 80)); }
      }
    }
    if (!img) return json({ error: 'image_unavailable', message: 'The free image AI is busy; try again in a minute', diag }, 502);
    const ext = img.type.includes('png') ? 'png' : img.type.includes('webp') ? 'webp' : 'jpg';
    const path = `ai/${postId}-${Date.now().toString(36)}.${ext}`;
    const up = await admin.storage.from('post-media').upload(path, img.bytes, { contentType: img.type, upsert: false });
    if (up.error) throw new Error('upload: ' + up.error.message);
    const url = admin.storage.from('post-media').getPublicUrl(path).data.publicUrl;
    await sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details)
      values (${u.user.id}, ${me.email}, 'media.ai', 'post', ${String(postId)}, ${sql.json({ via, model, ms: Date.now() - t0, path } as any)})`.catch(() => {});
    return json({ url, prompt, via, model, ms: Date.now() - t0, kind: 'image', source: 'ai', diag });
  } catch (e) {
    console.error('media-ai error', String((e as Error).message).slice(0, 200));
    return json({ error: 'ai_unavailable', message: 'Photo AI is unavailable right now' }, 502);
  }
});
