// "Make reel from selected posts": multi-select on the draft queue -> ordered request in public.reel_requests (RLS: editors insert,
// members read). The pipeline (reel-requests watcher -> anchor-reel.yml) renders an AI-reporter bulletin of exactly those stories,
// in this order, and writes the status back (queued -> rendering -> ready, with the MP4 URL). Kept in its own module so the main
// admin file only needs four small hooks.
export function reelMaker(ctx) {
  const { sb, $, $$, esc, toast, ic, can, L, fmt, ago } = ctx;
  const MAX = 8;
  const tx = {
    gu: { sel: 'પસંદ', make: 'રીલ બનાવો', clear: 'સાફ કરો', order: 'રીલનો ક્રમ', title: 'રીલનું શીર્ષક', titlePh: 'કાલાવડ સમાચાર બુલેટિન', submit: 'રીલ બનાવવા મોકલો',
      hint: 'AI રિપોર્ટર આ જ ક્રમમાં દરેક સમાચાર વાંચશે. ઉપર/નીચે ખસેડી ક્રમ બદલો.', sent: 'રીલ કતારમાં મૂકી — સ્ટેટસ રીલ્સ પેજ પર', max: `વધુમાં વધુ ${MAX} પોસ્ટ`,
      myReels: 'પસંદ કરેલી પોસ્ટની રીલ્સ', queued: 'કતારમાં', dispatched: 'શરૂ થાય છે', rendering: 'બની રહી છે', ready: 'તૈયાર', failed: 'નિષ્ફળ', cancelled: 'રદ',
      cancel: 'રદ કરો', dl: 'ડાઉનલોડ', run: 'લૉગ', stories: 'સમાચાર', eta: 'સામાન્ય રીતે 10–20 મિનિટ', mend: 'અંતે આજના બજાર ભાવ (end card) જોડો', mendHint: 'ફક્ત અસલી ભાવ · ભાવ ન હોય તો કંઈ ઉમેરાશે નહીં', none: 'હજુ કોઈ વિનંતી નથી. ડ્રાફ્ટ કતારમાં પોસ્ટ પસંદ કરો → “રીલ બનાવો”.', pick: 'પોસ્ટ પસંદ કરો' },
    en: { sel: 'selected', make: 'Make reel', clear: 'Clear', order: 'Reel order', title: 'Reel title', titlePh: 'Kalavad news bulletin', submit: 'Send to the reel maker',
      hint: 'The AI reporter reads the stories in exactly this order. Move them up/down to change it.', sent: 'Reel queued — follow it on the Reels page', max: `Up to ${MAX} posts`,
      myReels: 'Reels from selected posts', queued: 'Queued', dispatched: 'Starting', rendering: 'Rendering', ready: 'Ready', failed: 'Failed', cancelled: 'Cancelled',
      cancel: 'Cancel', dl: 'Download', run: 'Log', stories: 'stories', eta: 'usually 10–20 min', mend: "Add today's mandi rates at the end", mendHint: 'real rates only · nothing is added if none are available', none: 'No requests yet. Select posts in the draft queue → “Make reel”.', pick: 'Select post' },
  };
  const t = (k) => tx[L()][k] ?? tx.en[k] ?? k;
  const sel = new Map(); // post id -> {id, headline, img} (insertion order = default reel order)

  const box = (p) => (can.edit() && !/^mandi_/.test(p.template || '') ? `<label class="rsel ${sel.has(p.id) ? 'on' : ''}" data-rsel="${p.id}" title="${esc(t('pick'))}"><input type="checkbox" ${sel.has(p.id) ? 'checked' : ''} aria-label="${esc(t('pick'))}"><i>${ic('check')}</i></label>` : '');
  const imgOf = (card) => card?.querySelector('.trk img')?.getAttribute('src') || '';

  function bar() {
    let b = $('#rbar');
    if (!sel.size || !can.edit() || !/^#\/drafts/.test(location.hash)) { b?.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'rbar'; document.body.appendChild(b); }
    b.innerHTML = `<div class="rb-thumbs">${[...sel.values()].slice(0, 5).map((s) => `<img src="${esc(s.img)}" alt="">`).join('')}</div>
      <b><span class="n">${sel.size}</span> ${esc(t('sel'))}</b><button class="btn sm ghost" data-rclear>${esc(t('clear'))}</button>
      <button class="btn primary" data-rmake>${ic('reels')} ${esc(t('make'))}</button>`;
    $('[data-rclear]', b).onclick = () => { sel.clear(); $$('[data-rsel]').forEach((x) => { x.classList.remove('on'); $('input', x).checked = false; }); bar(); };
    $('[data-rmake]', b).onclick = openOrder;
  }

  function bind(root) {
    $$('[data-rsel]', root).forEach((el) => {
      ['pointerdown', 'pointerup', 'click'].forEach((ev) => el.addEventListener(ev, (e) => e.stopPropagation()));
      $('input', el).addEventListener('change', (e) => {
        const id = Number(el.dataset.rsel), card = el.closest('.pcard');
        if (e.target.checked) {
          if (sel.size >= MAX) { e.target.checked = false; return toast(t('max'), 'err'); }
          sel.set(id, { id, headline: card?.querySelector('h4')?.textContent || `#${id}`, img: imgOf(card) });
        } else sel.delete(id);
        el.classList.toggle('on', e.target.checked); bar();
      });
    });
    bar();
  }

  function openOrder() {
    let list = [...sel.values()]; let mend = true; // mandi end card on by default
    const m = $('#modal');
    const paint = () => {
      const cb0 = $('#rmend', m); if (cb0) mend = cb0.checked;
      m.innerHTML = `<div class="ov" data-rclose></div><div class="rsheet" role="dialog" aria-modal="true">
        <button class="x" data-rclose aria-label="close">${ic('x')}</button>
        <h3>${ic('reels')} ${esc(t('order'))} <small class="muted">${list.length} ${esc(t('stories'))}</small></h3>
        <p class="muted">${esc(t('hint'))}</p>
        <ol class="rorder">${list.map((s, i) => `<li><span class="num">${i + 1}</span><img src="${esc(s.img)}" alt=""><span class="gu h">${esc(s.headline)}</span>
          <span class="mv"><button type="button" class="btn sm" data-up="${i}" ${i ? '' : 'disabled'} aria-label="up">↑</button><button type="button" class="btn sm" data-dn="${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="down">↓</button><button type="button" class="btn sm" data-rm="${i}" aria-label="remove">${ic('x')}</button></span></li>`).join('')}</ol>
        <label><span class="lt">${esc(t('title'))}</span><input id="rtitle" maxlength="100" class="gu" placeholder="${esc(t('titlePh'))}"></label>
        <label class="row" style="gap:8px;align-items:center;margin:8px 0;cursor:pointer"><input type="checkbox" id="rmend" ${mend ? 'checked' : ''} style="width:18px;height:18px;min-height:0;padding:0;flex:none;accent-color:var(--red)"><span>${esc(t('mend'))} <small class="muted">· ${esc(t('mendHint'))}</small></span></label>
        <div class="row" style="justify-content:space-between"><small class="muted">${ic('clock')} ${esc(t('eta'))}</small><button class="btn primary" id="rsubmit" ${list.length ? '' : 'disabled'}>${ic('reels')} ${esc(t('submit'))}</button></div></div>`;
      document.body.classList.add('noscroll');
      $$('[data-rclose]', m).forEach((x) => (x.onclick = close));
      $$('[data-up]', m).forEach((b) => (b.onclick = () => { const i = +b.dataset.up; [list[i - 1], list[i]] = [list[i], list[i - 1]]; paint(); }));
      $$('[data-dn]', m).forEach((b) => (b.onclick = () => { const i = +b.dataset.dn; [list[i + 1], list[i]] = [list[i], list[i + 1]]; paint(); }));
      $$('[data-rm]', m).forEach((b) => (b.onclick = () => { const s = list.splice(+b.dataset.rm, 1)[0]; sel.delete(s.id); $$(`[data-rsel="${s.id}"]`).forEach((x) => { x.classList.remove('on'); $('input', x).checked = false; }); bar(); paint(); }));
      $('#rsubmit', m).onclick = async (e) => {
        e.target.disabled = true;
        const { error } = await sb.from('reel_requests').insert({ post_ids: list.map((s) => s.id), title: ($('#rtitle', m).value || '').trim(), mandi_endcard: !!$('#rmend', m).checked });
        if (error) { e.target.disabled = false; return toast(error.message, 'err'); }
        sel.clear(); bar(); close(); toast(t('sent')); location.hash = '#/reels';
      };
    };
    const close = () => { m.innerHTML = ''; document.body.classList.remove('noscroll'); };
    paint();
  }

  // Reels page: live status of requests (polls every 8 s while one is open).
  async function panel(el, live) {
    if (!el) return;
    const { data, error } = await sb.from('reel_requests').select('*').order('created_at', { ascending: false }).limit(12);
    if (!live() || error) { if (error) el.innerHTML = ''; return; }
    const rows = data || [];
    const ids = [...new Set(rows.flatMap((r) => r.post_ids || []))];
    const heads = {};
    if (ids.length) { const { data: ps } = await sb.from('posts').select('id, headline').in('id', ids); (ps || []).forEach((p) => (heads[p.id] = p.headline)); }
    if (!live()) return;
    const step = { queued: 1, dispatched: 2, rendering: 3, ready: 4, failed: 4, cancelled: 4 };
    el.innerHTML = `<div class="panel rq"><div class="rq-h"><b>${ic('reels')} ${esc(t('myReels'))}</b><a class="btn sm" href="#/drafts">${ic('plus')} ${esc(t('make'))}</a></div>
      ${rows.length ? rows.map((r) => `<div class="rq-i st-${esc(r.status)}">
        <div class="rq-v">${r.status === 'ready' && r.url ? `<video src="${esc(r.url)}" poster="${esc(r.poster || '')}" controls playsinline preload="none"></video>` : `<div class="rq-ph"><span class="spin ${['queued', 'dispatched', 'rendering'].includes(r.status) ? 'on' : ''}"></span></div>`}</div>
        <div class="rq-b"><div class="row"><span class="chip st-${r.status === 'ready' ? 'approved' : r.status === 'failed' || r.status === 'cancelled' ? 'rejected' : 'draft'}">${esc(t(r.status))}</span><small class="muted mono">#${r.id} · ${fmt(r.created_at)}${r.duration ? ` · ${Math.round(r.duration)}s` : ''}</small></div>
          <b class="gu">${esc(r.title || tx.gu.titlePh)}</b>
          <div class="rq-steps">${[1, 2, 3, 4].map((k) => `<i class="${step[r.status] >= k ? 'on' : ''} ${r.status === 'failed' && k === 4 ? 'bad' : ''}"></i>`).join('')}</div>
          <small class="muted">${esc(r.status === 'failed' ? (r.error || '') : (r.progress || ''))}${['queued', 'dispatched', 'rendering'].includes(r.status) ? ` · ${ago(r.created_at)}` : ''}</small>
          <ol class="rq-list gu">${(r.post_ids || []).map((id) => `<li>${esc(heads[id] || `#${id}`)}</li>`).join('')}</ol>
          <div class="row">${r.status === 'ready' && r.url ? `<a class="btn sm primary" href="${esc(r.url)}" download target="_blank" rel="noopener">${ic('ext')} ${esc(t('dl'))} MP4</a>` : ''}${r.run_url ? `<a class="btn sm" href="${esc(r.run_url)}" target="_blank" rel="noopener">${esc(t('run'))}</a>` : ''}${r.status === 'queued' && can.edit() ? `<button class="btn sm" data-rcancel="${r.id}">${esc(t('cancel'))}</button>` : ''}</div>
        </div></div>`).join('') : `<p class="muted">${esc(t('none'))}</p>`}</div>`;
    $$('[data-rcancel]', el).forEach((b) => (b.onclick = async () => { const { error: er } = await sb.from('reel_requests').update({ status: 'cancelled' }).eq('id', b.dataset.rcancel); if (er) return toast(er.message, 'err'); panel(el, live); }));
    if (rows.some((r) => ['queued', 'dispatched', 'rendering'].includes(r.status))) setTimeout(() => { if (live() && el.isConnected) panel(el, live); }, 8000);
  }

  window.addEventListener('hashchange', () => setTimeout(bar, 0));
  return { box, bind, panel, bar };
}
