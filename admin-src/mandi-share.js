// "Share mandi rates" (admin > Mandi rates). Separate lazy bundle (public/admin/mandi-share.js) so the main admin bundle stays small.
// One click: pick yard/date/crops -> live preview (satori, the SAME layout module the reel end card uses) -> caption in Gujarati ->
// "Create draft": PNGs go to Storage (post-media/mandi/), the mandi-share Edge Function re-reads the real rates and creates a draft in the normal queue.
// Accuracy: only rows of public.mandi_rates (real fetched rates). If the yard has no rates for today the latest real date is shown and labelled.
// The data source is never drawn on a creative or written into a caption.
import satori, { init } from 'satori/standalone';
import { shareTree, FMT, FONT_FILES, prepareShare, mandiCaption, mandiHashtags, pickDefaultYard, dmy, longDate, istToday } from '../lib/mandi-layout.mjs';

const BASE = new URL('.', import.meta.url).href;
const TX = {
  gu: { title: 'મંડી ભાવ શેર કરો', sub: 'ઇન્સ્ટા પોસ્ટ · સ્ટોરી · રીલ એન્ડ-કાર્ડ — ફક્ત સાચા, તારીખ સાથેના ભાવ', yard: 'યાર્ડ', date: 'ભાવની તારીખ', crops: 'પાક', top: 'મુખ્ય', none: 'સાફ', max: 'વધુમાં વધુ 8', caption: 'કૅપ્શન (ગુજરાતી)', regen: 'ફરી બનાવો',
    post: 'ઇન્સ્ટા પોસ્ટ', story: 'સ્ટોરી', endcard: 'રીલ એન્ડ-કાર્ડ', draft: 'ડ્રાફ્ટ કતારમાં બનાવો', dlPost: 'પોસ્ટ PNG', dlStory: 'સ્ટોરી PNG', rendering: 'બની રહ્યું છે…', today: 'આજના ભાવ', stale: 'આજના ભાવ હજી આવ્યા નથી — છેલ્લા ઉપલબ્ધ ભાવ બતાવ્યા છે', noRates: 'આ યાર્ડના કોઈ ભાવ મળ્યા નથી', created: 'ડ્રાફ્ટ બન્યો — કતારમાં જુઓ', open: 'ડ્રાફ્ટ ખોલો',
    viewerOnly: 'ફક્ત એડિટર/એડમિન ડ્રાફ્ટ બનાવી શકે', prevInfo: 'વધ-ઘટ', noPrev: 'અગાઉના દિવસનો ભાવ ઉપલબ્ધ નથી — વધ-ઘટ બતાવાશે નહીં', rows: 'ભાવ', reelT: 'રીલ એન્ડ-કાર્ડ', reelOn: 'ડેઇલી બુલેટિન રીલના અંતે મંડી ભાવ (4–6 સેકન્ડ)', reelHint: 'કસ્ટમ રીલ માટે “રીલ બનાવો” શીટમાં આ જ સ્વિચ છે (ડિફૉલ્ટ ચાલુ). રીલ રેન્ડર થતી વખતે તાજા ભાવ આપમેળે લાગે છે.',
    recent: 'તાજેતરના શેર', none2: 'હજી કોઈ શેર નથી', note: 'પ્રીવ્યૂ એ જ ઇમેજ છે જે ડ્રાફ્ટમાં સેવ થશે. પબ્લિશિંગ ડેમો છે — મંજૂર કરી ડાઉનલોડ કરો.', copy: 'કૉપિ', adminOnly: 'ફક્ત એડમિન બદલી શકે', saved: 'સેવ થયું', err: 'નિષ્ફળ', both: 'પોસ્ટ + સ્ટોરી', lastD: 'છેલ્લા ભાવ', todayIs: 'આજે', vidNote: 'વીડિયોમાં પંક્તિઓ એક પછી એક આવે છે (≈5 સેકન્ડ)', steps: ['ઇમેજ બને છે…', 'અપલોડ થાય છે…', 'ડ્રાફ્ટ બને છે…'] },
  en: { title: 'Share mandi rates', sub: 'Instagram post · story · reel end card — real, dated rates only', yard: 'Yard', date: 'Rate date', crops: 'Crops', top: 'Top', none: 'Clear', max: 'max 8', caption: 'Caption (Gujarati)', regen: 'Regenerate',
    post: 'Instagram post', story: 'Story', endcard: 'Reel end card', draft: 'Create draft in queue', dlPost: 'Post PNG', dlStory: 'Story PNG', rendering: 'Rendering…', today: "Today's rates", stale: "Today's rates are not in yet — showing the latest available date", noRates: 'No rates found for this yard', created: 'Draft created — see the queue', open: 'Open drafts',
    viewerOnly: 'Only editors/admins can create drafts', prevInfo: 'change vs', noPrev: 'No previous-day rates for this yard, so no up/down arrows', rows: 'rates', reelT: 'Reel end card', reelOn: 'Mandi rates at the end of the daily bulletin reel (4–6 s)', reelHint: 'For custom reels the same switch is in the "Make reel" sheet (default on). Fresh rates are applied automatically when the reel renders.',
    recent: 'Recent shares', none2: 'No shares yet', note: 'The preview is the exact image saved in the draft. Publishing is a demo stub: approve, then download.', copy: 'Copy', adminOnly: 'Admin only', saved: 'Saved', err: 'Failed', both: 'Post + Story', lastD: 'latest rates', todayIs: 'today', vidNote: 'rows animate in one by one in the video (~5 s)', steps: ['Rendering…', 'Uploading…', 'Creating draft…'] },
};
const CSS = `
.mshr{margin-bottom:18px}.mshr .ms-grid{display:grid;grid-template-columns:minmax(300px,1fr) minmax(300px,420px);gap:22px;align-items:start}
.mshr label{display:block}.mshr .lt{display:block;font-family:var(--mono);font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--mut);margin:12px 0 6px}
.mshr select,.mshr textarea{width:100%;background:rgba(255,255,255,.05);border:1px solid var(--line2);border-radius:12px;padding:10px 12px;color:var(--ink)}.mshr textarea{min-height:190px;resize:vertical;line-height:1.5;font-size:14px}
.mshr .row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.ms-stat{margin-top:10px;padding:9px 12px;border-radius:12px;font-size:13px;font-weight:600;border:1px solid var(--line2)}
.ms-stat.ok{background:rgba(34,197,94,.12);border-color:rgba(34,197,94,.4);color:#7ff0a8}.ms-stat.warn{background:rgba(245,165,36,.12);border-color:rgba(245,165,36,.45);color:#ffd48a}.ms-stat small{display:block;font-weight:500;opacity:.85;margin-top:2px}
.ms-ch{display:flex;flex-wrap:wrap;gap:7px}.ms-ch button{border:1px solid var(--line2);background:rgba(255,255,255,.04);border-radius:999px;padding:6px 12px;font-size:13px;font-weight:600;color:var(--mut);transition:.15s}.ms-ch button.on{background:var(--red);border-color:transparent;color:#fff;box-shadow:0 6px 18px -8px var(--red)}.ms-ch button:disabled{opacity:.35}
.ms-ctl .hd{display:flex;align-items:center;justify-content:space-between;margin-top:14px}.ms-ctl .hd .lt{margin:0}.ms-ctl .hd span button{background:none;border:0;color:var(--red2);font-weight:600;font-size:12.5px;padding:2px 6px}
.ms-act{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px;align-items:center}.ms-act .grow{flex:1 1 220px}.ms-k{display:flex;gap:14px;margin-top:12px;font-size:13px;color:var(--mut)}.ms-k label{display:flex;gap:8px;align-items:center;cursor:pointer}.ms-k input{width:18px;height:18px;min-height:0;padding:0;flex:none;accent-color:var(--red)}
.ms-prev .tabs{margin-bottom:10px}.ms-stage{position:relative;border-radius:16px;overflow:hidden;background:#190205;border:1px solid var(--line2);aspect-ratio:4/5;display:grid;place-items:center;box-shadow:0 24px 60px -30px #000}.ms-stage.s9{aspect-ratio:9/16;max-height:640px;margin:0 auto}
.ms-stage img{width:100%;height:100%;object-fit:contain;display:block}.ms-stage .ld{position:absolute;inset:0;display:grid;place-items:center;background:rgba(10,2,4,.55);backdrop-filter:blur(3px);font-weight:700;color:#fff;font-size:14px;opacity:0;pointer-events:none;transition:.2s;text-align:center}.ms-stage.busy .ld{opacity:1}
.ms-stage .ld i{width:26px;height:26px;border-radius:50%;border:3px solid rgba(255,255,255,.25);border-top-color:#fff;animation:msr .7s linear infinite;display:block;margin:0 auto 8px}@keyframes msr{to{transform:rotate(360deg)}}
.ms-note{font-size:12px;color:var(--mut);margin-top:8px}.ms-reel{margin-top:20px;padding-top:16px;border-top:1px solid var(--line);display:grid;grid-template-columns:1fr 1fr;gap:22px}
.ms-sw{display:flex;gap:12px;align-items:flex-start}.ms-sw input{width:42px;height:24px;min-height:0;min-width:42px;padding:0;border:0;appearance:none;border-radius:999px;background:rgba(255,255,255,.14);position:relative;flex:none;cursor:pointer;transition:.2s;margin-top:2px}.ms-sw input:before{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:.2s}.ms-sw input:checked{background:var(--red)}.ms-sw input:checked:before{left:21px}.ms-sw input:disabled{opacity:.5;cursor:not-allowed}
.ms-rec{display:flex;flex-direction:column;gap:6px;font-size:13px}.ms-rec div{display:flex;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04)}.ms-rec .m{color:var(--mut);font-family:var(--mono);font-size:11px;white-space:nowrap}
@media(max-width:860px){.mshr .ms-grid,.ms-reel{grid-template-columns:1fr}.ms-prev{order:-1}.mshr .row2{grid-template-columns:1fr}}
`;

// ---------------------------------------------------------------- satori boot + render
let booting = null, FONTS = null;
function boot() {
  return (booting ||= (async () => {
    await init(fetch(BASE + 'mfonts/layout.wasm'));
    FONTS = await Promise.all(FONT_FILES.map(async (f) => ({ name: f.name, weight: f.weight, style: 'normal', data: await (await fetch(BASE + 'mfonts/' + f.file)).arrayBuffer() })));
  })().catch((e) => { booting = null; throw e; }));
}
async function renderBlob(kind, sh, brand) {
  await boot();
  const F = FMT[kind];
  const svg = await satori(shareTree(kind, sh, brand), { width: F.w, height: F.h, fonts: FONTS });
  const img = new Image(); img.decoding = 'async';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas'); c.width = F.w; c.height = F.h;
  c.getContext('2d').drawImage(img, 0, 0, F.w, F.h);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('png failed'))), 'image/png'));
}

export function mountMandiShare(el, ctx) {
  const { sb, esc, toast, can } = ctx; const L = () => (ctx.lang && ctx.lang()) || 'gu'; const T = () => TX[L()] || TX.gu;
  if (!document.getElementById('ms-css')) { const s = document.createElement('style'); s.id = 'ms-css'; s.textContent = CSS; document.head.appendChild(s); }
  const rows = (ctx.rows || []).filter((r) => Number(r.max_price) > 0);
  if (!rows.length) { el.innerHTML = ''; return; }
  const yards = [...new Set(rows.map((r) => r.yard))];
  const lastOf = (y) => rows.filter((r) => r.yard === y).map((r) => String(r.date).slice(0, 10)).sort().pop();
  yards.sort((a, b) => lastOf(b).localeCompare(lastOf(a)));
  const st = { yard: pickDefaultYard(rows), date: '', picks: [], tab: 'post', cap: '', capDirty: false, busy: false, brand: ctx.brand || {}, gen: 0, urls: {} };
  const MAX = 8;
  const yrows = () => rows.filter((r) => r.yard === st.yard);
  const datesOf = () => [...new Set(yrows().map((r) => String(r.date).slice(0, 10)))].sort().reverse();
  const share = () => (st.picks.length ? prepareShare(rows, { yard: st.yard, date: st.date, pick: st.picks, limit: MAX }) : null);
  const defaults = () => (prepareShare(rows, { yard: st.yard, date: st.date, limit: MAX })?.rows || []).map((r) => r.name);
  const allCrops = () => { const sh = prepareShare(rows, { yard: st.yard, date: st.date, limit: 200 }); return sh ? sh.rows.map((r) => r.name) : []; };
  const setYard = (y) => { st.yard = y; st.date = datesOf()[0] || ''; st.picks = defaults(); st.capDirty = false; };
  setYard(st.yard);

  el.innerHTML = '<section class="panel brk mshr"><div class="ph"><h3><small>★</small><span data-k="title"></span></h3><span class="chip st-approved">NEW</span></div><p class="muted" data-k="sub" style="margin:-6px 0 8px"></p><div class="ms-grid"><div class="ms-ctl"></div><div class="ms-prev"></div></div><div class="ms-reel"></div></section>';
  const ctl = el.querySelector('.ms-ctl'), prev = el.querySelector('.ms-prev'), reel = el.querySelector('.ms-reel');
  const q = (s) => el.querySelector(s);

  function paintStatic() {
    const T_ = T(); q('[data-k=title]').textContent = T_.title; q('[data-k=sub]').textContent = T_.sub;
    ctl.innerHTML = `
      <div class="row2"><label><span class="lt">${esc(T_.yard)}</span><select id="ms-yard">${yards.map((y) => `<option ${y === st.yard ? 'selected' : ''} value="${esc(y)}">${esc(y)} · ${esc(dmy(lastOf(y)))}</option>`).join('')}</select></label>
        <label><span class="lt">${esc(T_.date)}</span><select id="ms-date">${datesOf().map((d) => `<option ${d === st.date ? 'selected' : ''} value="${d}">${esc(dmy(d))}</option>`).join('')}</select></label></div>
      <div id="ms-stat"></div>
      <div class="hd"><span class="lt">${esc(T_.crops)} <b id="ms-cnt"></b> · ${esc(T_.max)}</span><span><button id="ms-top">${esc(T_.top)}</button><button id="ms-none">${esc(T_.none)}</button></span></div>
      <div class="ms-ch" id="ms-chips"></div>
      <label><span class="lt">${esc(T_.caption)} <span id="ms-len" class="muted"></span></span><textarea id="ms-cap" spellcheck="false"></textarea></label>
      <div class="ms-act"><button class="btn sm" id="ms-regen">↻ ${esc(T_.regen)}</button><button class="btn sm" id="ms-copy">⧉ ${esc(T_.copy)}</button></div>
      <div class="ms-k"><label><input type="checkbox" id="ms-k-post" checked> ${esc(T_.post)}</label><label><input type="checkbox" id="ms-k-story" checked> ${esc(T_.story)}</label></div>
      <div class="ms-act"><button class="btn primary grow" id="ms-draft">★ ${esc(T_.draft)}</button><button class="btn" id="ms-dl-post">⬇ ${esc(T_.dlPost)}</button><button class="btn" id="ms-dl-story">⬇ ${esc(T_.dlStory)}</button></div>
      <div class="ms-note" id="ms-msg">${esc(T_.note)}</div>`;
    prev.innerHTML = `<div class="tabs" id="ms-tabs">${['post', 'story', 'endcard'].map((k) => `<button data-t="${k}" class="${k === st.tab ? 'on' : ''}">${esc(T_[k])}</button>`).join('')}</div>
      <div class="ms-stage ${st.tab === 'post' ? '' : 's9'}" id="ms-stage"><img alt="" id="ms-img"><div class="ld"><div><i></i><span>${esc(T_.rendering)}</span></div></div></div>
      <div class="ms-note" id="ms-info"></div>`;
    paintReel();
    bind();
    paintDyn(); renderPreview();
  }
  function paintDyn() {
    const T_ = T(); const sh = share(); const full = prepareShare(rows, { yard: st.yard, date: st.date, limit: 200 });
    const stat = q('#ms-stat');
    if (!full) { stat.className = 'ms-stat warn'; stat.textContent = T_.noRates; }
    else if (full.isToday) { stat.className = 'ms-stat ok'; stat.innerHTML = '✓ ' + esc(T_.today) + ' · ' + esc(longDate(full.date)); }
    else { stat.className = 'ms-stat warn'; stat.innerHTML = '⚠ ' + esc(T_.stale) + '<small>' + esc(T_.lastD) + ' ' + esc(dmy(full.date)) + ' · ' + esc(T_.todayIs) + ' ' + esc(dmy(istToday())) + '</small>'; }
    if (full && !full.showChange) stat.insertAdjacentHTML('beforeend', '<small>' + esc(T_.noPrev) + '</small>');
    const names = allCrops();
    q('#ms-chips').innerHTML = names.map((n) => `<button data-c="${esc(n)}" class="${st.picks.includes(n) ? 'on' : ''}" ${!st.picks.includes(n) && st.picks.length >= MAX ? 'disabled' : ''}>${esc(n)}</button>`).join('');
    q('#ms-cnt').textContent = st.picks.length + '/' + MAX;
    const ta = q('#ms-cap'); if (!st.capDirty) { st.cap = sh ? mandiCaption(sh, { handle: st.brand.handle }) : ''; ta.value = st.cap; } q('#ms-len').textContent = ta.value.length + ' / 2200';
    q('#ms-draft').disabled = !sh || st.busy || !can.edit();
    if (!can.edit()) q('#ms-msg').textContent = T_.viewerOnly;
    q('#ms-dl-post').disabled = q('#ms-dl-story').disabled = !sh;
    const info = q('#ms-info'); info.textContent = sh ? sh.yard + ' · ' + dmy(sh.date) + ' · ' + sh.rows.length + ' ' + T_.rows + (sh.prevDate ? ' · ' + T_.prevInfo + ' ' + dmy(sh.prevDate) : '') + (st.tab === 'endcard' ? ' · ' + T_.vidNote : '') : '';
  }
  let t0 = 0;
  function renderPreview() {
    clearTimeout(t0); t0 = setTimeout(async () => {
      const sh = share(); const img = q('#ms-img'); const stage = q('#ms-stage'); if (!img) return;
      stage.classList.toggle('s9', st.tab !== 'post'); if (!sh) { img.removeAttribute('src'); return; }
      const my = ++st.gen; stage.classList.add('busy');
      try {
        const kind = st.tab; const s2 = kind === 'endcard' ? { ...sh, rows: sh.rows.slice(0, FMT.endcard.maxRows) } : sh;
        const blob = await renderBlob(kind, s2, st.brand); if (my !== st.gen) return;
        if (st.urls.cur) URL.revokeObjectURL(st.urls.cur); st.urls.cur = URL.createObjectURL(blob); img.src = st.urls.cur;
      } catch (e) { console.error(e); toast(T().err + ': ' + (e.message || e), 'err'); }
      finally { if (my === st.gen) stage.classList.remove('busy'); }
    }, 140);
  }
  function bind() {
    q('#ms-yard').onchange = (e) => { setYard(e.target.value); paintStatic(); };
    q('#ms-date').onchange = (e) => { st.date = e.target.value; st.picks = defaults(); st.capDirty = false; paintDyn(); renderPreview(); };
    q('#ms-chips').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; const n = b.dataset.c; st.picks = st.picks.includes(n) ? st.picks.filter((x) => x !== n) : [...st.picks, n].slice(0, MAX); st.capDirty = false; paintDyn(); renderPreview(); };
    q('#ms-top').onclick = () => { st.picks = defaults(); st.capDirty = false; paintDyn(); renderPreview(); };
    q('#ms-none').onclick = () => { st.picks = []; paintDyn(); renderPreview(); };
    q('#ms-cap').oninput = (e) => { st.capDirty = true; st.cap = e.target.value; q('#ms-len').textContent = e.target.value.length + ' / 2200'; };
    q('#ms-regen').onclick = () => { st.capDirty = false; paintDyn(); };
    q('#ms-copy').onclick = async () => { try { await navigator.clipboard.writeText(q('#ms-cap').value); toast('✓ ' + T().copy); } catch { q('#ms-cap').select(); document.execCommand('copy'); } };
    q('#ms-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; st.tab = b.dataset.t; el.querySelectorAll('#ms-tabs button').forEach((x) => x.classList.toggle('on', x === b)); paintDyn(); renderPreview(); };
    const dl = (kind) => async () => { const sh = share(); if (!sh) return; const btn = q('#ms-dl-' + kind); btn.disabled = true; try { const blob = await renderBlob(kind, sh, st.brand); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mandi-' + kind + '-' + sh.date + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } catch (e) { toast(T().err + ': ' + e.message, 'err'); } btn.disabled = false; };
    q('#ms-dl-post').onclick = dl('post'); q('#ms-dl-story').onclick = dl('story');
    q('#ms-draft').onclick = createDraft;
  }
  async function createDraft() {
    const T_ = T(); const sh = share(); if (!sh || st.busy) return;
    const kinds = ['post', 'story'].filter((k) => q('#ms-k-' + k).checked); if (!kinds.length) return toast(T_.post + ' / ' + T_.story, 'err');
    const caption = q('#ms-cap').value.trim(); const btn = q('#ms-draft'); const msg = q('#ms-msg'); st.busy = true; btn.disabled = true;
    try {
      msg.textContent = T_.steps[0]; const blobs = {}; for (const k of kinds) blobs[k] = await renderBlob(k, sh, st.brand);
      msg.textContent = T_.steps[1]; const stamp = sh.date + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); const paths = {};
      for (const k of kinds) { paths[k] = 'mandi/' + stamp + '-' + k + '.png'; const { error } = await sb.storage.from('post-media').upload(paths[k], blobs[k], { contentType: 'image/png', upsert: false, cacheControl: '31536000' }); if (error) throw new Error(error.message); }
      msg.textContent = T_.steps[2];
      const { error } = await sb.functions.invoke('mandi-share', { body: { yard: sh.yard, date: sh.date, crops: sh.rows.map((r) => r.name), kinds, caption, hashtags: mandiHashtags(sh), post_path: paths.post, story_path: paths.story } });
      if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
      toast('✓ ' + T_.created); msg.innerHTML = '✓ ' + esc(T_.created) + ' · <a class="link" href="#/drafts">' + esc(T_.open) + ' →</a>';
      loadRecent();
    } catch (e) { console.error(e); toast(T_.err + ': ' + (e.message || e), 'err'); msg.textContent = T_.err + ': ' + (e.message || e); }
    st.busy = false; btn.disabled = !can.edit();
  }
  async function paintReel() {
    const T_ = T(); const set = (await sb.from('app_settings').select('value').eq('key', 'reels').maybeSingle().then((r) => r.data, () => null));
    const on = set?.value?.mandi_endcard !== false;
    reel.innerHTML = `<div><h4 style="margin:0 0 10px">${esc(T_.reelT)}</h4><label class="ms-sw"><input type="checkbox" id="ms-daily" ${on ? 'checked' : ''} ${can.admin() ? '' : 'disabled'}><span><b>${esc(T_.reelOn)}</b><br><small class="muted">${esc(T_.reelHint)}${can.admin() ? '' : ' · ' + esc(T_.adminOnly)}</small></span></label></div>
      <div><h4 style="margin:0 0 10px">${esc(T_.recent)}</h4><div class="ms-rec" id="ms-rec"><span class="muted small">…</span></div></div>`;
    q('#ms-daily').onchange = async (e) => { const value = { ...(set?.value || {}), mandi_endcard: e.target.checked }; const { data, error } = await sb.from('app_settings').update({ value }).eq('key', 'reels').select('key'); if (error || !data?.length) { toast(T_.err + ': ' + (error?.message || T_.adminOnly), 'err'); e.target.checked = !e.target.checked; } else toast('✓ ' + T_.saved); };
    loadRecent();
  }
  async function loadRecent() {
    const box = q('#ms-rec'); if (!box) return; const T_ = T();
    const { data } = await sb.from('mandi_shares').select('id, post_id, yard, rate_date, kinds, crops, created_at').order('created_at', { ascending: false }).limit(5);
    box.innerHTML = (data || []).length ? data.map((r) => `<div><span><b>${esc(r.yard)}</b> · ${esc(dmy(r.rate_date))} · ${esc(r.kinds.length > 1 ? T_.both : T_[r.kinds[0]])} · ${r.crops.length} ${esc(T_.rows)}</span><span class="m">${esc(new Date(r.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span></div>`).join('') : `<span class="muted small">${esc(T_.none2)}</span>`;
  }
  paintStatic();
  return { destroy() { if (st.urls.cur) URL.revokeObjectURL(st.urls.cur); } };
}
