// social-media-sync: tracks public social-media accounts + keywords for the Kalavad desk and stores what it finds in public.social_items.
// Auth: a signed-in editor/admin JWT (admin "Scan now"), or header x-sync-secret (GitHub Actions schedule, same secret as pipeline-sync).
// Actions: scan (fetch now) | ingest (results fetched by the GitHub runner, secret only).
// Rules: public pages only (no login, no cookies); never invents posts; nothing is published here: "Make News Draft" (RPC social_make_draft)
// queues a draft job for the pipeline. The source handle/link stays internal (admin only). No secret is logged or returned.
import postgres from 'npm:postgres@3.4.5';
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import * as F from './fetchers.js';
import * as A from './apify.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 3, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const BUCKET = 'social-media';
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest']; // Gemini Paid Tier 1 (fallback writer + news scoring)
// Claude is the primary Gujarati news writer for "Make News Draft" (newest Sonnet, then Haiku); Gemini is the automatic fallback.
const CLAUDE_MODELS = ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001'];
/** API keys live in Supabase Vault (encrypted; set by the set-ai-key workflow via pipeline-sync) or the function's env. Never logged or returned. */
async function vaultKey(name: string, env: string): Promise<string> {
  const e = Deno.env.get(env); if (e) return e;
  try { const [kv] = await sql`select decrypted_secret as k from vault.decrypted_secrets where name = ${name} limit 1`; return kv?.k || ''; } catch { return ''; }
}
async function claudeJson(key: string, prompt: string, maxTokens = 2000): Promise<any | null> {
  for (const model of CLAUDE_MODELS) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, ...(/claude-(3|[a-z]+-4)/.test(model) ? { temperature: 0.3 } : {}), messages: [{ role: 'user', content: prompt + '\nReturn ONLY the JSON object, no markdown fences, no commentary.' }] }) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) { if (r.status === 401 || r.status === 403) return null; continue; }
      const t = (j.content || []).map((c: any) => c.text || '').join(''); const m = t.match(/\{[\s\S]*\}/); if (!m) continue;
      return { json: JSON.parse(m[0]), model };
    } catch { /* next model */ }
  }
  return null;
}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
async function pool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const k = i++; out[k] = await fn(xs[k]); } }));
  return out;
}

/** Copy the post's image (or video thumbnail) into our own Storage so the admin preview and the pipeline do not depend on expiring CDN links. */
async function storeMedia(it: any): Promise<string | null> {
  const src = it.thumb_url || (it.media_type === 'image' ? it.media_url : null); if (!src) return null;
  try {
    const r = await fetch(src, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    const ct = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\//.test(ct)) return null;
    const buf = new Uint8Array(await r.arrayBuffer()); if (buf.length < 2000 || buf.length > 12e6) return null;
    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
    const path = it.platform + '/' + String(it.external_id).replace(/[^A-Za-z0-9_-]/g, '_') + '.' + ext;
    const up = await fetch(URL_ + '/storage/v1/object/' + BUCKET + '/' + path, { method: 'POST', headers: { authorization: 'Bearer ' + SERVICE, apikey: SERVICE, 'content-type': ct, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: buf });
    if (!up.ok) return null;
    return URL_ + '/storage/v1/object/public/' + BUCKET + '/' + path;
  } catch { return null; }
}

/** Gemini: is this a real local news item for Kalavad / Jamnagar district? score 0-100 + one-line reason. Falls back to the heuristic. */
async function aiScore(items: any[]): Promise<Map<number, { score: number; reason: string }>> {
  const out = new Map<number, { score: number; reason: string }>(); if (!items.length) return out;
  const key = await vaultKey('gemini_api_key', 'GEMINI_API_KEY');
  if (!key) return out;
  const prompt = 'You are the news editor of a Gujarati local news portal for Kalavad town (Jamnagar district, Gujarat, India). '
    + 'For each social-media post below, rate 0-100 how good it is as a NEWS story for our readers (real local event/incident/public information in or near Kalavad, Jamnagar, Rajkot; '
    + 'high = fresh local news; low = ads, promotions, greetings, memes, motivational quotes, unrelated places, personal posts). Give a short English reason (max 12 words). '
    + 'Return JSON array [{"i":index,"score":n,"reason":"..."}].\n\n'
    + items.map((it, i) => '#' + i + ' [' + it.platform + (it.posted_at ? ' ' + it.posted_at.slice(0, 10) : '') + '] ' + String(it.caption || '').replace(/\s+/g, ' ').slice(0, 600)).join('\n');
  for (const model of MODELS) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 4000 } }),
        signal: AbortSignal.timeout(45000),
      });
      const j: any = await r.json().catch(() => ({})); if (!r.ok) continue;
      const t = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
      const arr = JSON.parse(t);
      for (const x of Array.isArray(arr) ? arr : []) { const i = Number(x.i), s = Math.round(Number(x.score)); if (Number.isInteger(i) && i >= 0 && i < items.length && s >= 0 && s <= 100) out.set(i, { score: s, reason: 'AI: ' + String(x.reason || '').slice(0, 140) }); }
      return out;
    } catch { /* next model */ }
  }
  return out;
}

type Result = { kind: 'account' | 'keyword'; account_id?: number; platform: string; label: string; status: string; note: string; items: any[] };

async function fetchAll(only: number | null): Promise<Result[]> {
  const accts = await sql`select id, platform, handle from public.social_accounts where active and (${only}::bigint is null or id = ${only}) order by id`;
  const words: string[] = only ? [] : (await sql`select word from public.social_keywords where active order by id`).map((w: any) => w.word);
  // Paid path (Apify) first: one batched run per platform; any account it cannot serve falls back to the free public fetchers below.
  const token = await vaultKey('apify_api_token', 'APIFY_API_TOKEN');
  const bud = await A.budget(token);
  // look-back window = time since the last scan that used Apify (+1 h overlap): each post is fetched (and paid for) about once
  const [last] = await sql`select extract(epoch from now() - max(started_at))::float as s from public.social_scan_runs where status in ('ok', 'partial') and (report->'apify'->>'used')::boolean`;
  const win = A.setWindow(last?.s ? last.s / 3600 + 1 : 48);
  const by = (p: string) => accts.filter((a: any) => a.platform === p).map((a: any) => String(a.handle).toLowerCase());
  const safe = async (f: () => Promise<Map<string, any>>, what: string) => { try { return await f(); } catch (e) { apifyNotes.push(what + ': ' + String((e as Error).message || e).slice(0, 140)); return new Map(); } };
  const apifyNotes: string[] = [bud.note + '; window ' + win + ' h'];
  const [ig, fb, xx, tags] = bud.ok ? await Promise.all([
    safe(() => A.instagramProfiles(token, by('instagram')), 'instagram'),
    safe(() => A.facebookPages(token, by('facebook')), 'facebook'),
    safe(() => A.xAccounts(token, by('x')), 'x'),
    bud.tags && words.length ? safe(() => A.instagramHashtags(token, words), 'hashtags') : Promise.resolve(new Map()),
  ]) : [new Map(), new Map(), new Map(), new Map()];
  lastApify = { used: !!(bud.ok), notes: apifyNotes, budget: bud };
  const jobs: (() => Promise<Result>)[] = [];
  for (const a of accts) jobs.push(async () => {
    const h = String(a.handle).toLowerCase();
    const paid = (a.platform === 'instagram' ? ig : a.platform === 'facebook' ? fb : a.platform === 'x' ? xx : new Map()).get(h);
    const r = paid && paid.status === 'ok' ? paid
      : a.platform === 'instagram' ? await F.instagramAccount(a.handle) : a.platform === 'youtube' ? await F.youtubeAccount(a.handle) : F.needsLogin(a.platform);
    return { kind: 'account', account_id: Number(a.id), platform: a.platform, label: '@' + a.handle, ...r } as Result;
  });
  // keyword search: YouTube (public, free) for every keyword + Instagram hashtags via Apify when the budget allows
  for (const w of words) jobs.push(async () => ({ kind: 'keyword', platform: 'youtube', label: w, ...(await F.youtubeSearch(w)) } as Result));
  for (const [t, r] of tags) jobs.push(async () => ({ kind: 'keyword', platform: 'instagram', label: '#' + t, ...r } as Result));
  return pool(jobs, 4, (f) => f());
}
let lastApify: any = null;

async function runScan(results: Result[], trigger: string, by: string | null) {
  const words: string[] = (await sql`select word from public.social_keywords where active`).map((r: any) => r.word);
  const [run] = await sql`insert into public.social_scan_runs (trigger, requested_by) values (${trigger}, ${by}) returning id`;
  const now = Date.now(); const fresh: any[] = []; let found = 0;
  const report: any = { sources: [], apify: lastApify, not_tracked: lastApify?.used ? { x_keyword_search: 'off (budget)', facebook_keyword_search: 'off (budget)' } : { instagram_keyword_search: 'needs Apify', x: 'needs Apify', facebook: 'needs Apify' } };
  for (const r of results) {
    let kept = 0;
    for (const it of r.items || []) {
      if (!it?.external_id || !/^https:\/\//.test(it.permalink || '')) continue;
      const matched = F.matchWords(it.caption + ' ' + (it.author || ''), words);
      if (r.kind === 'keyword') { // search results: only real matches from the last 14 days
        if (!matched.length) continue;
        if (it.posted_at && now - Date.parse(it.posted_at) > 14 * 86400e3) continue;
      }
      kept++; found++;
      const [row] = await sql`insert into public.social_items (platform, account_id, handle, author, external_id, permalink, caption, media_type, media_url, thumb_url, posted_at, matched_keywords, found_via, news_score, run_id)
        values (${it.platform}, ${r.account_id ?? null}, ${String(it.handle || '').slice(0, 120)}, ${String(it.author || '').slice(0, 200)}, ${String(it.external_id).slice(0, 200)}, ${it.permalink}, ${String(it.caption || '').slice(0, 5000)},
          ${it.media_type || 'image'}, ${it.media_url || null}, ${it.thumb_url || null}, ${it.posted_at || null}, ${matched}, ${r.kind}, ${F.heuristicScore(it, matched)}, ${run.id})
        on conflict (platform, external_id) do update set caption = excluded.caption, matched_keywords = excluded.matched_keywords,
          media_url = coalesce(excluded.media_url, public.social_items.media_url), thumb_url = coalesce(excluded.thumb_url, public.social_items.thumb_url),
          account_id = coalesce(public.social_items.account_id, excluded.account_id), updated_at = now()
        returning id, (xmax = 0) as inserted, stored_media_url`;
      if (row.inserted || !row.stored_media_url) fresh.push({ ...it, id: Number(row.id), matched, isNew: row.inserted });
    }
    if (r.kind === 'account' && r.account_id) await sql`update public.social_accounts set last_scan_at = now(), last_status = ${r.status}, last_found = ${(r.items || []).length}, last_error = ${r.status === 'ok' ? null : r.note.slice(0, 300)} where id = ${r.account_id}`;
    report.sources.push({ kind: r.kind, platform: r.platform, label: r.label, status: r.status, note: r.note, fetched: (r.items || []).length, kept });
  }
  // media copies + AI news score for new items
  await pool(fresh, 6, async (it) => { const u = await storeMedia(it); if (u) await sql`update public.social_items set stored_media_url = ${u} where id = ${it.id}`; });
  const toScore = fresh.filter((x) => x.isNew).slice(0, 30);
  const ai = await aiScore(toScore);
  for (const [i, v] of ai) await sql`update public.social_items set news_score = ${v.score}, news_reason = ${v.reason} where id = ${toScore[i].id}`;
  const newItems = fresh.filter((x) => x.isNew).length;
  const bad = report.sources.filter((s: any) => s.status !== 'ok' && s.status !== 'needs_login').length;
  const status = bad === 0 ? 'ok' : bad < report.sources.length ? 'partial' : 'error';
  report.ai_scored = ai.size;
  await sql`update public.social_scan_runs set finished_at = now(), status = ${status}, found = ${found}, new_items = ${newItems}, report = ${sql.json(report)} where id = ${run.id}`;
  return { run: Number(run.id), status, found, new_items: newItems, ai_scored: ai.size, apify: lastApify ? { used: lastApify.used, notes: lastApify.notes } : null, sources: report.sources };
}


// ---------------------------------------------------------------- Instant drafts (Social Media "Make News Draft", Google Location Traffic "Create draft")
// Creates the stories + posts rows RIGHT AWAY (ids from private.mandi_share_seq, like the admin mandi drafts): status 'draft', our wording in Gujarati,
// the item's photo (or video thumbnail) copied into our Storage. The source account / page is never named in the post; the source link stays in
// stories.link (admin only). The admin draws Slide 1 + 2 live in the AT THIS TIME MEDIA frame with the post's DB promotion, so it shows in Drafts at once.
const strip = (t: string) => String(t || '').replace(/https?:\/\/\S+/g, ' ').replace(/[#@][\w\u0A80-\u0AFF_.]+/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
async function ogImage(url: string): Promise<string | null> {
  try {
    if (!/^https:\/\//.test(url) || /google\.[a-z.]+\/maps|maps\.app\.goo/.test(url)) return null;
    const r = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(15000) }); if (!r.ok) return null;
    const h = (await r.text()).slice(0, 400000);
    const m = h.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]*content=["']([^"']+)["']/i) || h.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/i);
    return m ? new URL(m[1].replace(/&amp;/g, '&'), url).href : null;
  } catch { return null; }
}
type Rewritten = { headline: string; summary: string; points: string[]; location: string; hashtags: string[]; model: string };
async function rewrite(text: string, place: string): Promise<Rewritten> {
  const key = await vaultKey('gemini_api_key', 'GEMINI_API_KEY'), ckey = await vaultKey('anthropic_api_key', 'ANTHROPIC_API_KEY');
  const clean = strip(text);
  const fallback = () => { const lines = clean.split(/\n+/).map((x) => x.trim()).filter(Boolean); const head = (lines.find((x) => x.length >= 12) || lines[0] || '').slice(0, 110);
    return { headline: head, summary: lines.filter((x) => x !== head).join(' ').slice(0, 420) || head, points: [] as string[], location: place || 'કાલાવડ', hashtags: [] as string[], model: 'extractive' as string }; };
  if ((!key && !ckey) || clean.length < 8) return fallback();
  const prompt = 'You are the senior Gujarati news editor of the AT THIS TIME KALAVAD news page (Kalavad taluka, Jamnagar district, Gujarat, India). Rewrite the social-media post / lead below as a short, factual local news item. '
    + 'LANGUAGE: crisp, natural, newspaper-standard Gujarati in Gujarati script only; no Hindi words or Devanagari, no Hinglish, no English words except proper names that have no Gujarati form; no emojis. '
    + 'FACTS: use ONLY facts written in the TEXT. Never invent or change names, numbers, amounts, dates, times or places; if a detail is missing, leave it out. Spell Kalavad-taluka, Jamnagar and Rajkot place names correctly in Gujarati (કાલાવડ, જામનગર, રાજકોટ, ધ્રોલ, લાલપુર, નિકાવા). '
    + 'SOURCE RULE: NEVER mention the source account, page, handle, channel, newspaper, website, link, or that it came from social media, in any field. '
    + 'Return JSON {"headline": Gujarati headline max 70 characters, "summary": 2-3 Gujarati sentences, "points": 3-4 short Gujarati key facts (for the detail slide), "location": place name in Gujarati (default કાલાવડ), "hashtags": 6 hashtags without # (Gujarati or English)}.\n\nPLACE HINT: '
    + (place || 'કાલાવડ') + '\nTEXT:\n' + clean.slice(0, 3000);
  // Fact check on the model output: Gujarati script only (no Devanagari / other Indic scripts) and every number must exist in the source text.
  const digits = (t: string) => String(t || '').replace(/[\u0AE6-\u0AEF]/g, (c) => String(c.charCodeAt(0) - 0x0AE6));
  const srcNums = new Set((digits(clean).match(/\d+(?:[.,]\d+)?/g) || []).map((n) => n.replace(/,/g, '')));
  const okText = (t: string) => !/[\u0900-\u0A7F\u0B00-\u0DFF]/.test(t) && (digits(t).match(/\d+(?:[.,]\d+)?/g) || []).every((n) => srcNums.has(n.replace(/,/g, '')) || Number(n.replace(/,/g, '')) <= 10);
  const accept = (o: any) => {
    if (!o?.headline || !o?.summary) return null;
    const pts: string[] = (Array.isArray(o.points) ? o.points : []).map((x: any) => strip(String(x)).slice(0, 160)).filter((x: string) => x && okText(x)).slice(0, 4);
    if (!okText(o.headline + ' ' + o.summary)) return null;
    return { headline: strip(o.headline).slice(0, 120), summary: strip(o.summary).slice(0, 700), points: pts,
      location: strip(o.location || place || 'કાલાવડ').slice(0, 40) || 'કાલાવડ', hashtags: (Array.isArray(o.hashtags) ? o.hashtags : []).map((x: any) => String(x).replace(/[#\s]/g, '')).filter(Boolean).slice(0, 8) };
  };
  if (ckey) { // primary writer: Claude
    for (let k = 0; k < 2; k++) { const c = await claudeJson(ckey, prompt); const ok = c && accept(c.json); if (ok) return { ...ok, model: c!.model }; if (!c) break; }
  }
  if (key) for (const model of MODELS) { // fallback writer: Gemini Paid Tier
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 2000 } }), signal: AbortSignal.timeout(40000) });
      const j: any = await r.json().catch(() => ({})); if (!r.ok) continue;
      const ok = accept(JSON.parse(j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '{}'));
      if (ok) return { ...ok, model };
    } catch { /* next model */ }
  }
  return fallback();
}
async function makeDraft(kind: string, id: number, uid: string, email: string) {
  let src: any, text = '', place = '', link = '', img: string | null = null, at: string | null = null, via = 'social';
  if (kind === 'social') {
    [src] = await sql`select * from public.social_items where id = ${id}`; if (!src) throw new Error('item not found');
    if (src.post_id) return { post_id: Number(src.post_id), existed: true };
    text = src.caption; link = src.permalink; at = src.posted_at ? new Date(src.posted_at).toISOString() : null; img = src.stored_media_url || (await storeMedia(src));
    if (!img) throw new Error('this post has no image we can use');
  } else {
    [src] = await sql`select * from public.local_leads where id = ${id}`; if (!src) throw new Error('lead not found');
    if (src.post_id) return { post_id: Number(src.post_id), existed: true };
    via = 'local-radar'; text = [src.title, src.summary].filter(Boolean).join('\n'); place = src.village || ''; link = src.source_url || src.maps_url || '';
    const t0 = src.published_at || src.detected_at; at = t0 ? new Date(t0).toISOString() : null;
    const og = link ? await ogImage(link) : null; if (og) img = await storeMedia({ platform: 'web', external_id: 'lead-' + id, thumb_url: og, media_type: 'image' });
  }
  const c = await rewrite(text, place);
  const loc = c.location || 'કાલાવડ';
  const tags = [...new Set(['Kalavad', 'કાલાવડ', 'Jamnagar', ...c.hashtags])].slice(0, 10).map((x) => '#' + x);
  const caption = '📰 ' + c.headline + '\n\n' + c.summary + (c.points.length ? '\n\n' + c.points.map((p) => '▪️ ' + p).join('\n') : '')
    + '\n\n🔔 રોજ તાજા સ્થાનિક સમાચાર માટે @at_this_time_kalavad ને ફોલો કરો\n💬 તમારો અભિપ્રાય કોમેન્ટમાં જણાવો\n📍 ' + loc + ', જામનગર\n\n' + tags.join(' ');
  const body = c.points.join('\n');
  return await sql.begin(async (tx: any) => {
    const [{ sid }] = await tx`select nextval('private.mandi_share_seq') as sid`; const [{ pid }] = await tx`select nextval('private.mandi_share_seq') as pid`;
    await tx`insert into public.stories (id, title, excerpt, body, link, publisher, image_url, published_at, tag, place, kalavad, kscore, focus, category, via, public_url)
      values (${sid}, ${c.headline}, ${c.summary}, ${body}, ${link || null}, null, ${img}, ${at || new Date().toISOString()}, 'kalavad', ${loc}, true, 60, 'local', 'general', ${via}, null)`;
    await tx`insert into public.posts (id, story_id, headline, summary, caption, hashtags, keywords, category, focus, lang, template, score, status, keyword, location, frame_url, reel_frame_url, slides, rev, summarizer, active, created_at, pipeline_updated_at)
      values (${pid}, ${sid}, ${c.headline}, ${c.summary}, ${caption}, ${tx.json(tags)}, ${tx.json([loc])}, 'general', 'local', 'gu', 'news', 60, 'draft', ${loc}, ${loc}, null, null, '[]'::jsonb, 1, ${via + '-draft'}, true, now(), now())`;
    if (kind === 'social') await tx`update public.social_items set status = 'drafted', post_id = ${pid}, updated_at = now() where id = ${id}`;
    else await tx`update public.local_leads set status = 'converted', post_id = ${pid}, updated_by = ${uid}, updated_at = now() where id = ${id}`;
    await tx`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details) values (${uid}, ${email}, ${kind === 'social' ? 'social.make_draft' : 'lead.make_draft'}, 'post', ${String(pid)}, ${tx.json({ item: id, kind })})`;
    return { post_id: Number(pid), headline: c.headline, image: !!img, writer: c.model };
  });
}

Deno.serve(async (req) => {
  const o = req.headers.get('origin');
  const h = { 'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0], 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-sync-secret', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  let viaSecret = false, by: string | null = null, byEmail = '';
  const secret = req.headers.get('x-sync-secret') || '';
  if (secret) {
    const [row] = await sql`select sha256 from private.sync_secret where id = 1`;
    if (!row || secret.length < 32 || !same(await sha256(secret), row.sha256)) return json({ error: 'unauthorized' }, 401);
    viaSecret = true;
  } else {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'not signed in' }, 401);
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: u, error } = await admin.auth.getUser(token);
    if (error || !u?.user) return json({ error: 'not signed in' }, 401);
    const [me] = await sql`select role, email from public.profiles where id = ${u.user.id}`;
    if (!me || !['editor', 'admin'].includes(me.role)) return json({ error: 'editors and admins only' }, 403);
    by = u.user.id; byEmail = me.email || '';
  }
  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  try {
    if (b.action === 'scan') {
      if (!viaSecret) { // one manual scan per minute (public sites rate-limit us)
        const [r] = await sql`select count(*)::int n from public.social_scan_runs where started_at > now() - interval '60 seconds' and trigger = 'manual'`;
        if (r.n > 0) return json({ error: 'rate_limited', message: 'A scan just ran, try again in a minute' }, 429);
      }
      const only = Number.isInteger(Number(b.account_id)) && b.account_id ? Number(b.account_id) : null;
      return json({ ok: true, ...(await runScan(await fetchAll(only), viaSecret ? 'schedule' : 'manual', by)) });
    }
    if (b.action === 'make_draft' && by) {
      const kind = b.kind === 'lead' ? 'lead' : 'social', id = Number(b.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'bad id' }, 400);
      return json({ ok: true, ...(await makeDraft(kind, id, by, byEmail)) });
    }
    if (b.action === 'ingest' && viaSecret) { // results fetched from the GitHub Actions runner (different IP), same rules
      const results: Result[] = (Array.isArray(b.results) ? b.results : []).slice(0, 80).map((r: any) => ({ kind: r.kind === 'keyword' ? 'keyword' : 'account', account_id: Number(r.account_id) || undefined, platform: String(r.platform || ''), label: String(r.label || '').slice(0, 80), status: String(r.status || 'error').slice(0, 20), note: String(r.note || '').slice(0, 300), items: (Array.isArray(r.items) ? r.items : []).slice(0, 30) }));
      return json({ ok: true, ...(await runScan(results, 'schedule', null)) });
    }
    if (b.action === 'targets' && viaSecret) {
      const accounts = await sql`select id, platform, handle from public.social_accounts where active order by id`;
      const words = await sql`select word from public.social_keywords where active order by id`;
      return json({ ok: true, accounts, words: words.map((w: any) => w.word) });
    }
    return json({ error: 'bad action' }, 400);
  } catch (e) { return json({ error: 'failed', message: String((e as Error).message || e).slice(0, 200) }, 500); }
});
