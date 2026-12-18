// "Make reel from selected posts" + full Reels tab Edit / AI Caption / Share / Re-render controls.
export function reelMaker(ctx) {
  const { sb, $, $$, esc, toast, ic, can, L, fmt, ago, callAI } = ctx;
  const MAX = 8;
  const tx = {
    gu: { sel: 'પસંદ', make: 'રીલ બનાવો', clear: 'સાફ કરો', order: 'રીલનો ક્રમ', title: 'રીલનું શીર્ષક', titlePh: 'કાલાવડ સમાચાર બુલેટિન', submit: 'રીલ બનાવવા મોકલો',
      hint: 'AI રિપોર્ટર આ જ ક્રમમાં દરેક સમાચાર વાંચશે. ઉપર/નીચે ખસેડી ક્રમ બદલો.', sent: 'રીલ કતારમાં મૂકી — સ્ટેટસ રીલ્સ પેજ પર', max: `વધુમાં વધુ ${MAX} પોસ્ટ`,
      myReels: 'પસંદ કરેલી પોસ્ટની રીલ્સ', queued: 'કતારમાં', dispatched: 'શરૂ થાય છે', rendering: 'બની રહી છે', ready: 'તૈયાર', failed: 'નિષ્ફળ', cancelled: 'રદ',
      cancel: 'રદ કરો', dl: 'ડાઉનલોડ', run: 'લૉગ', stories: 'સમાચાર', eta: 'સામાન્ય રીતે 10–20 મિનિટ', mend: 'અંતે આજના બજાર ભાવ (end card) જોડો', mendHint: 'ફક્ત અસલી ભાવ · ભાવ ન હોય તો કંઈ ઉમેરાશે નહીં', none: 'હજુ કોઈ વિનંતી નથી. ઉપર “રીલ બનાવો” પર ક્લિક કરો અથવા ડ્રાફ્ટ કતારમાંથી પોસ્ટ પસંદ કરો.', pick: 'પોસ્ટ પસંદ કરો',
      edit: 'ફેરફાર', close: 'બંધ', caption: 'Instagram કૅપ્શન', script: 'એન્કર સ્ક્રિપ્ટ (ગુજરાતી)', customScript: 'કસ્ટમ એન્કર સ્ક્રિપ્ટ (વૈકલ્પિક)', customScriptPh: 'ખાલી રાખો તો AI જાતે સ્ક્રિપ્ટ બનાવશે; લખશો તો આ જ ગુજરાતી સ્ક્રિપ્ટ વંચાશે (સમાચાર વચ્ચે --- મૂકો)',
      aiCap: 'AI કૅપ્શન', aiWorking: 'AI લખી રહ્યું છે…', save: 'સેવ કરો', saved: 'સેવ થયું', rerender: 'નવી સ્ક્રિપ્ટથી ફરી બનાવો', rerenderSent: 'નવી સ્ક્રિપ્ટ સાથે રીલ કતારમાં મૂકી',
      copyCap: 'કૅપ્શન કૉપિ', copied: 'કૅપ્શન કૉપિ થયું', share: 'શેર', igPost: 'Instagram પોસ્ટ',
      igStub: 'ડેમો: રીલ અને કૅપ્શન તૈયાર (કૅપ્શન કૉપિ થયું છે). Instagram ઓટો-પબ્લિશિંગ હજુ જોડાયેલું નથી — MP4 ડાઉનલોડ કરીને પોસ્ટ કરો.',
      pickPosts: 'સમાચાર પસંદ કરો (1–8)', noCap: 'કૅપ્શન ખાલી છે' },
    en: { sel: 'selected', make: 'Make reel', clear: 'Clear', order: 'Reel order', title: 'Reel title', titlePh: 'Kalavad news bulletin', submit: 'Send to the reel maker',
      hint: 'The AI reporter reads the stories in exactly this order. Move them up/down to change it.', sent: 'Reel queued — follow it on the Reels page', max: `Up to ${MAX} posts`,
      myReels: 'Reels from selected posts', queued: 'Queued', dispatched: 'Starting', rendering: 'Rendering', ready: 'Ready', failed: 'Failed', cancelled: 'Cancelled',
      cancel: 'Cancel', dl: 'Download', run: 'Log', stories: 'stories', eta: 'usually 10–20 min', mend: "Add today's mandi rates at the end", mendHint: 'real rates only · nothing is added if none are available', none: 'No requests yet. Click “Make reel” above or select posts in Drafts.', pick: 'Select post',
      edit: 'Edit', close: 'Close', caption: 'Instagram caption', script: 'Anchor script (Gujarati)', customScript: 'Custom anchor script (optional)', customScriptPh: 'Leave blank for AI script; if entered, the anchor narrates this exact Gujarati text (separate stories with ---)',
      aiCap: 'AI Caption', aiWorking: 'AI writing…', save: 'Save', saved: 'Saved', rerender: 'Re-render with edited script', rerenderSent: 'Re-render queued with your edited script',
      copyCap: 'Copy caption', copied: 'Caption copied', share: 'Share', igPost: 'Post to Instagram',
      igStub: 'Demo: reel & caption ready (caption copied). Direct Instagram publishing is not connected yet — download the MP4 and post it.',
      pickPosts: 'Pick stories (1–8)', noCap: 'Caption is empty' },
  };
  const t = (k) => tx[L()][k] ?? tx.en[k] ?? k;
  const sel = new Map();

  const defaultCaption = (title, heads = []) => {
    const b = heads.filter(Boolean).map((h) => `▪️ ${h}`).join('\n');
    return `🎥 ${title || 'આજના મુખ્ય સમાચાર બુલેટિન'} | AT THIS TIME KALAVAD${b ? `\n\n${b}` : ''}\n\n🔔 રોજ તાજા સ્થાનિક સમાચાર માટે @at_this_time_kalavad ને ફોલો કરો\n📍 કાલાવડ, જામનગર\n\n#Kalavad #કાલાવડ #AtThisTimeKalavad #Jamnagar #KalavadNews #SaurashtraNews`;
  };

  async function copyText(str) {
    try { await navigator.clipboard.writeText(str); return true; } catch {
      const ta = document.createElement('textarea'); ta.value = str; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    }
  }

  async function shareReel({ title, caption, url }) {
    const text = [caption || title || 'AT THIS TIME KALAVAD', url].filter(Boolean).join('\n\n');
    if (navigator.share) {
      try { await navigator.share({ title: title || 'AT THIS TIME KALAVAD', text: caption || title || '', url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }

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
    $('[data-rmake]', b).onclick = () => openOrder([...sel.values()]);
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

  function openOrder(initialList, onDone) {
    let list = [...(initialList || [])]; let mend = true; let titleVal = ''; let scriptVal = '';
    const m = $('#modal');
    const close = () => { m.innerHTML = ''; document.body.classList.remove('noscroll'); };
    const paint = () => {
      const cb0 = $('#rmend', m); if (cb0) mend = cb0.checked;
      const t0 = $('#rtitle', m); if (t0) titleVal = t0.value;
      const s0 = $('#rscript', m); if (s0) scriptVal = s0.value;
      m.innerHTML = `<div class="ov" data-rclose></div><div class="rsheet" role="dialog" aria-modal="true">
        <button class="x" data-rclose aria-label="close">${ic('x')}</button>
        <h3>${ic('reels')} ${esc(t('order'))} <small class="muted">${list.length} ${esc(t('stories'))}</small></h3>
        <p class="muted">${esc(t('hint'))}</p>
        <ol class="rorder">${list.map((s, i) => `<li><span class="num">${i + 1}</span>${s.img ? `<img src="${esc(s.img)}" alt="">` : ''}<span class="gu h">${esc(s.headline)}</span>
          <span class="mv"><button type="button" class="btn sm" data-up="${i}" ${i ? '' : 'disabled'} aria-label="up">↑</button><button type="button" class="btn sm" data-dn="${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="down">↓</button><button type="button" class="btn sm" data-rm="${i}" aria-label="remove">${ic('x')}</button></span></li>`).join('')}</ol>
        <label><span class="lt">${esc(t('title'))}</span><input id="rtitle" maxlength="100" class="gu" value="${esc(titleVal)}" placeholder="${esc(t('titlePh'))}"></label>
        <label style="margin-top:8px"><span class="lt">${esc(t('customScript'))}</span><textarea id="rscript" rows="4" class="gu" placeholder="${esc(t('customScriptPh'))}">${esc(scriptVal)}</textarea></label>
        <label class="row" style="gap:8px;align-items:center;margin:8px 0;cursor:pointer"><input type="checkbox" id="rmend" ${mend ? 'checked' : ''} style="width:18px;height:18px;min-height:0;padding:0;flex:none;accent-color:var(--red)"><span>${esc(t('mend'))} <small class="muted">· ${esc(t('mendHint'))}</small></span></label>
        <div class="row" style="justify-content:space-between"><small class="muted">${ic('clock')} ${esc(t('eta'))}</small><button class="btn primary" id="rsubmit" ${list.length ? '' : 'disabled'}>${ic('reels')} ${esc(t('submit'))}</button></div></div>`;
      document.body.classList.add('noscroll');
      $$('[data-rclose]', m).forEach((x) => (x.onclick = close));
      $$('[data-up]', m).forEach((b) => (b.onclick = () => { const i = +b.dataset.up; [list[i - 1], list[i]] = [list[i], list[i - 1]]; paint(); }));
      $$('[data-dn]', m).forEach((b) => (b.onclick = () => { const i = +b.dataset.dn; [list[i + 1], list[i]] = [list[i], list[i + 1]]; paint(); }));
      $$('[data-rm]', m).forEach((b) => (b.onclick = () => { const s = list.splice(+b.dataset.rm, 1)[0]; sel.delete(s.id); $$(`[data-rsel="${s.id}"]`).forEach((x) => { x.classList.remove('on'); $('input', x).checked = false; }); bar(); paint(); }));
      $('#rsubmit', m).onclick = async (e) => {
        e.target.disabled = true;
        const cs = ($('#rscript', m).value || '').trim();
        const payload = { post_ids: list.map((s) => s.id), title: ($('#rtitle', m).value || '').trim(), mandi_endcard: !!$('#rmend', m).checked };
        if (cs) payload.custom_script = cs;
        const { error } = await sb.from('reel_requests').insert(payload);
        if (error) { e.target.disabled = false; return toast(error.message, 'err'); }
        sel.clear(); bar(); close(); toast(t('sent'));
        if (onDone) onDone(); else location.hash = '#/reels';
      };
    };
    paint();
  }

  async function openCreateFromReels(onDone) {
    const { data, error } = await sb.from('posts').select('id, headline, status, created_at, template').in('status', ['draft', 'approved', 'published']).order('created_at', { ascending: false }).limit(24);
    if (error) return toast(error.message, 'err');
    const posts = (data || []).filter((p) => !/^mandi_/.test(p.template || ''));
    const chosen = new Map();
    const m = $('#modal');
    const close = () => { m.innerHTML = ''; document.body.classList.remove('noscroll'); };
    const paint = () => {
      m.innerHTML = `<div class="ov" data-rclose></div><div class="rsheet" role="dialog" aria-modal="true">
        <button class="x" data-rclose aria-label="close">${ic('x')}</button>
        <h3>${ic('reels')} ${esc(t('make'))} <small class="muted">${chosen.size}/${MAX}</small></h3>
        <p class="muted">${esc(t('pickPosts'))}</p>
        <div class="rpick-list">${posts.map((p) => `<label class="rpick-item ${chosen.has(p.id) ? 'on' : ''}"><input type="checkbox" data-pk="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}><span class="gu">${esc(p.headline || `#${p.id}`)}</span><small class="chip st-${esc(p.status)}">${esc(p.status)}</small></label>`).join('')}</div>
        <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn primary" id="rnext" ${chosen.size ? '' : 'disabled'}>${esc(t('order'))} →</button></div></div>`;
      document.body.classList.add('noscroll');
      $$('[data-rclose]', m).forEach((x) => (x.onclick = close));
      $$('[data-pk]', m).forEach((cb) => cb.addEventListener('change', () => {
        const id = Number(cb.dataset.pk);
        const p = posts.find((x) => x.id === id);
        if (cb.checked) {
          if (chosen.size >= MAX) { cb.checked = false; return toast(t('max'), 'err'); }
          chosen.set(id, { id, headline: p?.headline || `#${id}`, img: '' });
        } else chosen.delete(id);
        paint();
      }));
      $('#rnext', m).onclick = () => openOrder([...chosen.values()], onDone);
    };
    paint();
  }

  // Reels page: live status of requests + Edit / AI Caption / Share / Re-render controls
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
    const ed = can.edit();
    el.innerHTML = `<div class="panel rq"><div class="rq-h"><b>${ic('reels')} ${esc(t('myReels'))}</b><div class="row">${ed ? `<button type="button" class="btn sm primary" id="rm-create-btn">${ic('plus')} ${esc(t('make'))}</button>` : ''}<a class="btn sm" href="#/drafts">${esc(t('pick'))}</a></div></div>
      ${rows.length ? rows.map((r) => {
        const cap = r.caption || defaultCaption(r.title, (r.post_ids || []).map((id) => heads[id]));
        const scr = r.script || r.custom_script || '';
        return `<div class="rq-i st-${esc(r.status)}" data-rqcard="${r.id}">
        <div class="rq-v">${r.status === 'ready' && r.url ? `<video src="${esc(r.url)}" poster="${esc(r.poster || '')}" controls playsinline webkit-playsinline preload="metadata"></video>` : `<div class="rq-ph"><span class="spin ${['queued', 'dispatched', 'rendering'].includes(r.status) ? 'on' : ''}"></span></div>`}</div>
        <div class="rq-b"><div class="row"><span class="chip st-${r.status === 'ready' ? 'approved' : r.status === 'failed' || r.status === 'cancelled' ? 'rejected' : 'draft'}">${esc(t(r.status))}</span><small class="muted mono">#${r.id} · ${fmt(r.created_at)}${r.duration ? ` · ${Math.round(r.duration)}s` : ''}</small></div>
          <b class="gu rq-title">${esc(r.title || tx.gu.titlePh)}</b>
          <div class="rq-steps">${[1, 2, 3, 4].map((k) => `<i class="${step[r.status] >= k ? 'on' : ''} ${r.status === 'failed' && k === 4 ? 'bad' : ''}"></i>`).join('')}</div>
          <small class="muted">${esc(r.status === 'failed' ? (r.error || '') : (r.progress || ''))}${['queued', 'dispatched', 'rendering'].includes(r.status) ? ` · ${ago(r.created_at)}` : ''}</small>
          <ol class="rq-list gu">${(r.post_ids || []).map((id) => `<li>${esc(heads[id] || `#${id}`)}</li>`).join('')}</ol>
          <div class="row rq-actions">
            ${r.status === 'ready' && r.url ? `
              ${ed ? `<button type="button" class="btn sm" data-redit="${r.id}">✎ ${esc(t('edit'))}</button>` : ''}
              <button type="button" class="btn sm" data-rcopy="${r.id}">${esc(t('copyCap'))}</button>
              <button type="button" class="btn sm" data-rshare="${r.id}">${esc(t('share'))}</button>
              <a class="btn sm primary" href="${esc(r.url)}" download="kalavad-reel-${r.id}.mp4" target="_blank" rel="noopener">${ic('ext')} ${esc(t('dl'))} MP4</a>
              <button type="button" class="btn sm" data-rig="${r.id}">${esc(t('igPost'))}</button>
            ` : ''}
            ${r.run_url ? `<a class="btn sm" href="${esc(r.run_url)}" target="_blank" rel="noopener">${esc(t('run'))}</a>` : ''}
            ${r.status === 'queued' && ed ? `<button type="button" class="btn sm" data-rcancel="${r.id}">${esc(t('cancel'))}</button>` : ''}
          </div>
          ${ed && r.status === 'ready' ? `<div class="rq-edit" data-reditbox="${r.id}" hidden>
            <label><span class="lt">${esc(t('title'))}</span><input type="text" class="gu" data-ftitle maxlength="100" value="${esc(r.title || '')}" placeholder="${esc(t('titlePh'))}"></label>
            <label><span class="lt" style="display:flex;justify-content:space-between;align-items:center"><span>${esc(t('caption'))}</span><button type="button" class="btn sm" data-rai="${r.id}">✨ ${esc(t('aiCap'))}</button></span><textarea rows="5" class="gu" data-fcap>${esc(cap)}</textarea></label>
            <label><span class="lt">${esc(t('script'))}</span><textarea rows="5" class="gu" data-fscr placeholder="${esc(t('customScriptPh'))}">${esc(scr)}</textarea></label>
            <div class="row" style="justify-content:flex-end;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn sm primary" data-rsave="${r.id}">${esc(t('save'))}</button>
              ${(r.post_ids || []).length ? `<button type="button" class="btn sm" data-rrerender="${r.id}">${ic('reels')} ${esc(t('rerender'))}</button>` : ''}
            </div>
          </div>` : ''}
        </div></div>`;
      }).join('') : `<p class="muted">${esc(t('none'))}</p>`}</div>`;

    $('#rm-create-btn', el)?.addEventListener('click', () => openCreateFromReels(() => panel(el, live)));

    const byId = Object.fromEntries(rows.map((r) => [String(r.id), r]));
    const curCapOf = (id) => {
      const box = $(`[data-reditbox="${id}"]`, el);
      const ta = box && $('[data-fcap]', box);
      if (ta) return ta.value.trim();
      const r = byId[String(id)];
      return (r?.caption || defaultCaption(r?.title, (r?.post_ids || []).map((pid) => heads[pid]))).trim();
    };

    $$('[data-redit]', el).forEach((b) => (b.onclick = () => {
      const box = $(`[data-reditbox="${b.dataset.redit}"]`, el);
      if (!box) return;
      box.hidden = !box.hidden;
      b.textContent = box.hidden ? `✎ ${t('edit')}` : `✕ ${t('close')}`;
    }));

    $$('[data-rcopy]', el).forEach((b) => (b.onclick = async () => {
      const c = curCapOf(b.dataset.rcopy);
      if (!c) return toast(t('noCap'), 'err');
      await copyText(c); toast('✓ ' + t('copied'));
    }));

    $$('[data-rshare]', el).forEach((b) => (b.onclick = () => {
      const r = byId[b.dataset.rshare]; if (!r) return;
      shareReel({ title: r.title || t('titlePh'), caption: curCapOf(r.id), url: r.url });
    }));

    $$('[data-rig]', el).forEach((b) => (b.onclick = async () => {
      const c = curCapOf(b.dataset.rig);
      if (c) await copyText(c);
      toast(t('igStub'), 'info');
    }));

    let aiVar = 0;
    $$('[data-rai]', el).forEach((b) => (b.onclick = async () => {
      const id = b.dataset.rai, r = byId[id];
      const box = $(`[data-reditbox="${id}"]`, el); if (!box || !callAI) return;
      b.disabled = true; const orig = b.textContent; b.textContent = t('aiWorking');
      try {
        const res = await callAI({
          mode: 'reel_caption',
          title: $('[data-ftitle]', box).value.trim() || r?.title || '',
          script: $('[data-fscr]', box).value.trim() || r?.script || '',
          headlines: (r?.post_ids || []).map((pid) => heads[pid]).filter(Boolean),
          variant: aiVar++,
        });
        if (res?.caption) { $('[data-fcap]', box).value = res.caption; toast('✓ ' + t('aiCap')); }
        else toast(res?.message || res?.error || 'AI error', 'err');
      } catch (e) { toast(e?.message || 'AI error', 'err'); }
      b.disabled = false; b.textContent = orig;
    }));

    $$('[data-rsave]', el).forEach((b) => (b.onclick = async () => {
      const id = Number(b.dataset.rsave), r = byId[String(id)];
      const box = $(`[data-reditbox="${id}"]`, el); if (!box) return;
      b.disabled = true;
      const upd = {
        title: $('[data-ftitle]', box).value.trim(),
        caption: $('[data-fcap]', box).value.trim(),
        script: $('[data-fscr]', box).value.trim(),
      };
      const { error: e1 } = await sb.from('reel_requests').update(upd).eq('id', id);
      if (e1) { b.disabled = false; return toast(e1.message, 'err'); }
      if (r?.tag) await sb.from('reels').update({ title: upd.title || r.title, caption: upd.caption, script: upd.script }).eq('tag', r.tag);
      const card = $(`[data-rqcard="${id}"]`, el);
      if (card) $('.rq-title', card).textContent = upd.title || tx.gu.titlePh;
      Object.assign(r, upd);
      b.disabled = false; toast('✓ ' + t('saved'));
    }));

    $$('[data-rrerender]', el).forEach((b) => (b.onclick = async () => {
      const id = Number(b.dataset.rrerender), r = byId[String(id)];
      const box = $(`[data-reditbox="${id}"]`, el); if (!box || !r) return;
      b.disabled = true;
      const title = $('[data-ftitle]', box).value.trim() || r.title || '';
      const custom_script = $('[data-fscr]', box).value.trim();
      const { error: er } = await sb.from('reel_requests').insert({
        post_ids: r.post_ids,
        title,
        mandi_endcard: r.mandi_endcard !== false,
        custom_script: custom_script || null,
      });
      b.disabled = false;
      if (er) return toast(er.message, 'err');
      toast('✓ ' + t('rerenderSent'));
      panel(el, live);
    }));

    $$('[data-rcancel]', el).forEach((b) => (b.onclick = async () => { const { error: er } = await sb.from('reel_requests').update({ status: 'cancelled' }).eq('id', b.dataset.rcancel); if (er) return toast(er.message, 'err'); panel(el, live); }));
    if (rows.some((r) => ['queued', 'dispatched', 'rendering'].includes(r.status))) setTimeout(() => { if (live() && el.isConnected) panel(el, live); }, 8000);
  }

  window.addEventListener('hashchange', () => setTimeout(bar, 0));
  return { box, bind, panel, bar, copyText, shareReel, defaultCaption };
}
