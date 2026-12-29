// "Make reel from selected posts" + full Reels tab management with post-level parity.
export function reelMaker(ctx) {
  const openReels = new Set();
  const reelDrafts = new Map();
  const { sb, $, $$, esc, toast, ic, can, L, fmt, ago, callAI, callAturBridge, aturWatch, startAturWatch, trackDeepRequest, ackDeepRequest, dropDeepRequest, paintDeepNotices, openIgReel } = ctx;
  const MAX = 8;
  const DEFAULT_AD = 7;
  const tx = {
    gu: { sel: 'પસંદ', make: 'રીલ બનાવો', clear: 'સાફ કરો', order: 'રીલનો ક્રમ', title: 'રીલનું શીર્ષક', titlePh: 'કાલાવડ સમાચાર બુલેટિન', submit: 'રીલ બનાવવા મોકલો',
      hint: 'AI રિપોર્ટર આ જ ક્રમમાં દરેક સમાચાર વાંચશે. ઉપર/નીચે ખસેડી અથવા ખેંચીને ક્રમ બદલો.', sent: 'રીલ કતારમાં મૂકી — સ્ટેટસ રીલ્સ પેજ પર', max: `વધુમાં વધુ ${MAX} પોસ્ટ`,
      myReels: 'પસંદ કરેલી પોસ્ટની રીલ્સ', queued: 'કતારમાં', dispatched: 'શરૂ થાય છે', rendering: 'બની રહી છે', ready: 'તૈયાર', failed: 'નિષ્ફળ', cancelled: 'રદ',
      cancel: 'રદ કરો', dl: 'ડાઉનલોડ', run: 'લૉગ', stories: 'સમાચાર', eta: 'સામાન્ય રીતે 10–20 મિનિટ', mend: 'અંતે આજના બજાર ભાવ (end card) જોડો', mendHint: 'ફક્ત અસલી ભાવ · ભાવ ન હોય તો કંઈ ઉમેરાશે નહીં', none: 'હજુ કોઈ વિનંતી નથી. ઉપર “રીલ બનાવો” પર ક્લિક કરો અથવા ડ્રાફ્ટ કતારમાંથી પોસ્ટ પસંદ કરો.', pick: 'પોસ્ટ પસંદ કરો',
      edit: 'ફેરફાર', close: 'બંધ', caption: 'Instagram કૅપ્શન', script: 'ગુજરાતી વૉઇસઓવર સ્ક્રિપ્ટ', customScript: 'કસ્ટમ એન્કર સ્ક્રિપ્ટ (વૈકલ્પિક)', customScriptPh: 'ખાલી રાખો તો AI જાતે સ્ક્રિપ્ટ બનાવશે; લખશો તો આ જ ગુજરાતી સ્ક્રિપ્ટ વંચાશે (સમાચાર વચ્ચે --- મૂકો)',
      aiCap: 'AI કૅપ્શન', aiScr: 'AI સ્ક્રિપ્ટ', aiWorking: 'AI લખી રહ્યું છે…', save: 'સેવ કરો', saved: 'સેવ થયું', rerender: 'ફરી બનાવો', rerenderSent: 'નવી સ્ક્રિપ્ટ અને ક્રમ સાથે રીલ કતારમાં મૂકી',
      copyCap: 'કૅપ્શન કૉપિ', copied: 'કૅપ્શન કૉપિ થયું', share: 'શેર', igPost: 'Instagram પર અપલોડ',
      igStub: 'Instagram અપલોડ પુષ્ટિ મોડલમાં થાય છે. કંઈ આપમેળે અપલોડ થતું નથી.',
      pickPosts: 'સમાચાર પસંદ કરો (1–8)', noCap: 'કૅપ્શન ખાલી છે',
      promo: 'જાહેરાત / પ્રમોશન', promoHint: 'પસંદ કરેલી જાહેરાત Supabaseમાં સેવ થાય છે અને આગલી રીલ રેન્ડર વખતે લાગે છે.', nonePromo: 'પ્રમોશન નહીં', defPromo: 'ડિફૉલ્ટ · Atur જીરુ',
      draft: 'ડ્રાફ્ટ', approved: 'તૈયાર', published: 'પ્રકાશિત', archived: 'આર્કાઇવ', toDraft: 'ડ્રાફ્ટમાં પાછું', markReady: 'તૈયાર માર્ક', markPublished: 'પ્રકાશિત માર્ક', archive: 'આર્કાઇવ', restore: 'પાછી લાવો', del: 'કાઢી નાખો',
      deepWait: 'Deep તમારી રીલ તૈયાર કરી રહ્યા છે / અપડેટ ટૂંક સમયમાં', deepAudio: 'Deep ઓડિયો + રીલ બનાવી દે?', deepCopy: 'Deep લખાણ બનાવી દે?', deepCap: 'Deep કૅપ્શન બનાવી દે?', deepUpd: 'Deep અપડેટ કરી દે?',
      gallery: 'તૈયાર રીલ્સ', reorderReels: 'રીલનો ક્રમ', moveUp: 'ઉપર', moveDn: 'નીચે', confirmDel: 'આ રીલ કાઢી નાખીએ?', openEdit: 'સંપાદન', closeEdit: 'બંધ કરો', regenCover: 'કવર ફરી બનાવો', coverWorking: 'કવર બની રહ્યું છે…', noPosts: 'આ રીલની પોસ્ટ મળી નથી — ફરી બનાવવા પોસ્ટ જોઈએ',
      hide: 'છુપાવો', show: 'બતાવો' },
    en: { sel: 'selected', make: 'Make reel', clear: 'Clear', order: 'Reel order', title: 'Reel title', titlePh: 'Kalavad news bulletin', submit: 'Send to the reel maker',
      hint: 'The AI reporter reads the stories in exactly this order. Move them up/down or drag to change it.', sent: 'Reel queued — follow it on the Reels page', max: `Up to ${MAX} posts`,
      myReels: 'Reels from selected posts', queued: 'Queued', dispatched: 'Starting', rendering: 'Rendering', ready: 'Ready', failed: 'Failed', cancelled: 'Cancelled',
      cancel: 'Cancel', dl: 'Download', run: 'Log', stories: 'stories', eta: 'usually 10–20 min', mend: "Add today's mandi rates at the end", mendHint: 'real rates only · nothing is added if none are available', none: 'No requests yet. Click “Make reel” above or select posts in Drafts.', pick: 'Select post',
      edit: 'Edit', close: 'Close', caption: 'Instagram caption', script: 'Gujarati voiceover script', customScript: 'Custom anchor script (optional)', customScriptPh: 'Leave blank for AI script; if entered, the anchor narrates this exact Gujarati text (separate stories with ---)',
      aiCap: 'AI Caption', aiScr: 'AI Script', aiWorking: 'AI writing…', save: 'Save', saved: 'Saved', rerender: 'Recreate reel', rerenderSent: 'Re-render queued with your script and story order',
      copyCap: 'Copy caption', copied: 'Caption copied', share: 'Share', igPost: 'Upload to Instagram',
      igStub: 'Instagram upload opens a confirmation modal. Nothing is posted automatically.',
      pickPosts: 'Pick stories (1–8)', noCap: 'Caption is empty',
      promo: 'Ad / promotion', promoHint: 'The chosen ad is saved in Supabase and applied the next time this reel is rendered.', nonePromo: 'No promotion', defPromo: 'Default · Atur જીરુ',
      draft: 'Draft', approved: 'Ready', published: 'Published', archived: 'Archived', toDraft: 'Back to draft', markReady: 'Mark ready', markPublished: 'Mark published', archive: 'Archive', restore: 'Restore', del: 'Delete',
      deepWait: 'Deep is preparing your reel / updates soon', deepAudio: 'Deep, make the audio + reel?', deepCopy: 'Deep, write the script?', deepCap: 'Deep, write the caption?', deepUpd: 'Deep, apply the update?',
      gallery: 'Finished reels', reorderReels: 'Reel order', moveUp: 'Up', moveDn: 'Down', confirmDel: 'Delete this reel?', openEdit: 'Edit', closeEdit: 'Close', regenCover: 'Regenerate cover', coverWorking: 'Making cover…', noPosts: 'No posts found for this reel — recreate needs the source posts',
      hide: 'Hide', show: 'Show' },
  };
  const t = (k) => tx[L()][k] ?? tx.en[k] ?? k;
  const sel = new Map();
  let campaigns = [];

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
        const payload = { post_ids: list.map((s) => s.id), title: ($('#rtitle', m).value || '').trim() || t('titlePh'), mandi_endcard: !!$('#rmend', m).checked, custom_script: cs || null, ad_campaign_id: DEFAULT_AD, promo_mode: 'default' };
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

  async function loadCampaigns() {
    const { data } = await sb.rpc('promo_campaigns');
    campaigns = Array.isArray(data) ? data : [];
    if (!campaigns.length) {
      const { data: rows } = await sb.from('ad_campaigns').select('id, advertiser, is_builtin, is_default, band_reel_url, status').eq('status', 'active').order('id');
      campaigns = rows || [];
    }
    return campaigns;
  }

  const storyIdsOf = (r) => (Array.isArray(r.story_ids) ? r.story_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const postIdsOf = (r) => (Array.isArray(r.post_ids) ? r.post_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);

  async function resolvePosts(row) {
    let ids = postIdsOf(row);
    const stories = storyIdsOf(row);
    if (!ids.length && stories.length) {
      const { data } = await sb.from('posts').select('id, story_id, headline').in('story_id', stories).order('id', { ascending: false });
      const byStory = {};
      (data || []).forEach((p) => { if (!byStory[p.story_id]) byStory[p.story_id] = p; });
      ids = stories.map((sid) => byStory[sid]?.id).filter(Boolean);
    }
    if (!ids.length) return [];
    const { data: posts } = await sb.from('posts').select('id, story_id, headline').in('id', ids);
    const byId = Object.fromEntries((posts || []).map((p) => [p.id, p]));
    const resolved = ids.map((id) => byId[id] || { id, headline: `#${id}`, missing: true });
    return fillMissingHeadlines(row, resolved);
  }

  function captionHeadlines(row) {
    const cap = String(row.caption || '');
    if (!cap.includes('▪')) return [];
    const parts = cap.split('▪').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return [];
    const stories = parts.slice(1);
    const last = stories[stories.length - 1] || '';
    const cut = last.search(/\s+રોજ તાજા|\s+એટ ધીસ ટાઈમ|\s+#/);
    if (cut > 0) stories[stories.length - 1] = last.slice(0, cut).trim();
    return stories.filter(Boolean);
  }

  function fillMissingHeadlines(row, posts) {
    const stored = captionHeadlines(row);
    if (!stored.length) return posts;
    return posts.map((p, i) => {
      if (!p.missing && p.headline && !String(p.headline).startsWith('#')) return p;
      const h = stored[i];
      return h ? { ...p, headline: h, missing: true } : p;
    });
  }

  async function headlinesFor(row, posts) {
    if (posts?.length) return posts.map((p) => p.headline).filter(Boolean);
    const ids = storyIdsOf(row);
    if (!ids.length) return [];
    const { data } = await sb.from('stories').select('id, title').in('id', ids);
    const byId = Object.fromEntries((data || []).map((s) => [s.id, s.title]));
    return ids.map((id) => byId[id]).filter(Boolean);
  }


  const coverOf = (r) => r.cover_url || r.poster || '';
  const reelKey = (r) => r.tag ? 'reel:' + r.tag : 'req:' + r.id;

  function reelDate(d) {
    if (!d) return '—';
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  function captureDrafts(el) {
    $('[data-reelkey]', el);
    $$('[data-reelkey]', el).forEach((card) => {
      if (!card.classList.contains('is-open')) return;
      const key = card.dataset.reelkey;
      openReels.add(key);
      reelDrafts.set(key, {
        title: $('[data-ftitle]', card)?.value,
        caption: $('[data-fcap]', card)?.value,
        script: $('[data-fscr]', card)?.value,
        promo: $('[data-rpromo]', card)?.value,
      });
    });
  }

  function restoreDrafts(el) {
    $$('[data-reelkey]', el).forEach((card) => {
      const key = card.dataset.reelkey;
      const open = openReels.has(key);
      card.classList.toggle('is-open', open);
      card.classList.toggle('is-collapsed', !open);
      const d = reelDrafts.get(key);
      if (!open || !d) return;
      if (d.title != null && $('[data-ftitle]', card)) $('[data-ftitle]', card).value = d.title;
      if (d.caption != null && $('[data-fcap]', card)) $('[data-fcap]', card).value = d.caption;
      if (d.script != null && $('[data-fscr]', card)) $('[data-fscr]', card).value = d.script;
      if (d.promo != null && $('[data-rpromo]', card)) $('[data-rpromo]', card).value = d.promo;
    });
  }

  function closeReelCard(card, discard = false) {
    if (!card) return;
    const key = card.dataset.reelkey;
    if (card.matches(':popover-open')) card.hidePopover();
    card.removeAttribute('popover');
    card.classList.remove('is-open'); card.classList.add('is-collapsed');
    openReels.delete(key);
    if (discard) reelDrafts.delete(key);
    $$('video', card).forEach((v) => v.pause());
    document.body.style.overflow = '';
    $('[data-reel-open]', card)?.focus({ preventScroll: true });
  }

  function showReelCard(card) {
    $$('.reel-portrait.is-open').forEach((other) => { if (other !== card) closeReelCard(other); });
    card.classList.add('is-open'); card.classList.remove('is-collapsed');
    openReels.add(card.dataset.reelkey);
    if (typeof card.showPopover === 'function') {
      card.setAttribute('popover', 'manual');
      if (!card.matches(':popover-open')) card.showPopover();
    }
    document.body.style.overflow = 'hidden';
    $('[data-reel-close]', card)?.focus({ preventScroll: true });
  }

  function closeAllForInstagram() {
    $$('.reel-portrait.is-open', document).forEach((card) => closeReelCard(card));
    return true;
  }

  function bindCollapse(el) {
    $$('.reel-portrait', el).forEach((card) => {
      card.setAttribute('aria-label', $('.reel-card-title', card)?.textContent || 'Reel');
      card.addEventListener('click', (e) => {
        if (!card.classList.contains('is-open')) {
          if (e.target.closest('a, button:not([data-reel-open])')) return;
          e.preventDefault();
          showReelCard(card);
        } else if (e.target === card && card.hasAttribute('popover')) {
          // The card itself fills the modal; clicks on its outer padding are ignored.
        }
      });
      $$('[data-reel-open]', card).forEach((btn) => btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!card.classList.contains('is-open')) showReelCard(card); }
      }));
      $$('[data-reel-close]', card).forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        closeReelCard(card, true);
      }));
      if (card.classList.contains('is-open')) {
        if (typeof card.showPopover === 'function') {
          card.setAttribute('popover', 'manual');
          if (!card.matches(':popover-open')) card.showPopover();
        }
        document.body.style.overflow = 'hidden';
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const card = $('.reel-portrait.is-open', document);
    if (card) { captureDrafts(card.parentElement); closeReelCard(card); }
  });
  document.addEventListener('pointerdown', (e) => {
    const card = $('.reel-portrait.is-open', document);
    if (!card) return;
    const box = card.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) {
      if (e.target === card || !card.contains(e.target)) {
        captureDrafts(card.parentElement);
        closeReelCard(card);
      }
    }
  }, true);
  window.addEventListener('hashchange', () => {
    $$('.reel-portrait.is-open', document).forEach((card) => closeReelCard(card));
    document.body.style.overflow = '';
  });

  async function regenCover(tag, btn, reload) {
    if (!tag) return;
    const orig = btn.textContent;
    btn.disabled = true; btn.textContent = t('coverWorking');
    try {
      const { data: sess } = await sb.auth.getSession();
      const token = sess?.session?.access_token;
      const base = 'https://ieuvqiuzqyqfiiayafqo.supabase.co'.replace(/\/$/, '');
      const res = await fetch(base + '/functions/v1/reel-cover', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ tag }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) throw new Error(body.error || 'cover failed');
      toast('✓ ' + t('regenCover'));
      reload();
    } catch (e) { toast(e.message || 'cover failed', 'err'); }
    btn.disabled = false; btn.textContent = orig;
  }

  function promoChoice(row) {
    if (row.promo_mode === 'none') return 'none';
    if (row.promo_mode === 'campaign' && row.ad_campaign_id) return String(row.ad_campaign_id);
    return 'default';
  }

  function promoHtml(row, ed) {
    const cur = promoChoice(row);
    const opts = [`<option value="default" ${cur === 'default' ? 'selected' : ''}>${esc(t('defPromo'))}</option>`]
      .concat(campaigns.filter((c) => Number(c.id) !== DEFAULT_AD).map((c) => `<option value="${c.id}" ${cur === String(c.id) ? 'selected' : ''}>${esc(c.advertiser)}</option>`))
      .concat([`<option value="none" ${cur === 'none' ? 'selected' : ''}>${esc(t('nonePromo'))}</option>`]);
    const picked = cur === 'none' ? null : campaigns.find((c) => String(c.id) === (cur === 'default' ? String(DEFAULT_AD) : cur)) || campaigns.find((c) => Number(c.id) === DEFAULT_AD);
    return `<div class="reel-promo">
      <label><span class="lt">${esc(t('promo'))}</span>
        <select data-rpromo ${ed ? '' : 'disabled'}>${opts.join('')}</select></label>
      ${picked?.band_reel_url ? `<img class="reel-band" src="${esc(picked.band_reel_url)}" alt="">` : ''}
      <p class="muted small">${esc(t('promoHint'))}</p>
    </div>`;
  }

  function orderHtml(items, ed, kind) {
    if (!items.length) return '';
    return `<div class="reel-order"><span class="lt">${esc(t('order'))}</span>
      <ol class="rorder" data-rorder="${esc(kind)}">${items.map((s, i) => `<li draggable="${ed ? 'true' : 'false'}" data-oid="${s.id || s.story_id || i}">
        <span class="num">${i + 1}</span><span class="gu h">${esc(s.headline || s.title || `#${s.id}`)}</span>
        ${ed ? `<span class="mv"><button type="button" class="btn sm" data-up="${i}" ${i ? '' : 'disabled'} aria-label="${esc(t('moveUp'))}">↑</button>
          <button type="button" class="btn sm" data-dn="${i}" ${i < items.length - 1 ? '' : 'disabled'} aria-label="${esc(t('moveDn'))}">↓</button></span>` : ''}
      </li>`).join('')}</ol></div>`;
  }

  function deepHtml(ed, tag) {
    if (!ed) return '';
    return `<div class="atur-studio" data-atur-box data-reel-tag="${esc(tag || '')}">
      <div class="atur-hdr"><span>⚡ Deep Live Studio</span><em class="atur-st" data-atur-st></em></div>
      <input type="text" class="atur-note" data-atur-note placeholder="${L() === 'gu' ? 'નોંધ (દા.ત. નવી સ્ક્રિપ્ટ / જાહેરાત)…' : 'Optional note…'}" aria-label="Deep note">
      <div class="atur-btns">
        <button type="button" class="btn xs" data-atur="make_audio_video">${esc(t('deepAudio'))}</button>
        <button type="button" class="btn xs" data-atur="update_copy">${esc(t('deepCopy'))}</button>
        <button type="button" class="btn xs" data-atur="reel_caption">${esc(t('deepCap'))}</button>
        <button type="button" class="btn xs" data-atur="custom">${esc(t('deepUpd'))}</button>
      </div>
      <div class="deep-load" data-deep-load hidden><span class="spin on"></span><b>${esc(t('deepWait'))}</b></div>
    </div>`;
  }

  function editorHtml(row, cap, scr, posts, ed) {
    return `<div class="rq-edit reel-manage">
      <label><span class="lt">${esc(t('title'))}</span><input type="text" class="gu" data-ftitle maxlength="100" value="${esc(row.title || '')}" placeholder="${esc(t('titlePh'))}" ${ed ? '' : 'readonly'}></label>
      ${orderHtml(posts, ed, 'stories')}
      <label><span class="lt" style="display:flex;justify-content:space-between;align-items:center"><span>${esc(t('caption'))}</span>${ed ? `<span class="row"><button type="button" class="btn sm" data-rai>✨ ${esc(t('aiCap'))}</button></span>` : ''}</span><textarea rows="5" class="gu" data-fcap ${ed ? '' : 'readonly'}>${esc(cap)}</textarea></label>
      <label><span class="lt" style="display:flex;justify-content:space-between;align-items:center"><span>${esc(t('script'))}</span>${ed ? `<button type="button" class="btn sm" data-rais>✨ ${esc(t('aiScr'))}</button>` : ''}</span><textarea rows="6" class="gu" data-fscr placeholder="${esc(t('customScriptPh'))}" ${ed ? '' : 'readonly'}>${esc(scr)}</textarea></label>
      ${promoHtml(row, ed)}
      ${deepHtml(ed, row.tag || row.id || '')}
      ${ed ? `<div class="row reel-savebar">
        <button type="button" class="btn sm primary" data-rsave>${esc(t('save'))}</button>
        <button type="button" class="btn sm" data-rrerender>${ic('reels')} ${esc(t('rerender'))}</button>
      </div>` : ''}
    </div>`;
  }

  function readEditor(card) {
    return {
      title: ($('[data-ftitle]', card)?.value || '').trim(),
      caption: ($('[data-fcap]', card)?.value || '').trim(),
      script: ($('[data-fscr]', card)?.value || '').trim(),
      promo: $('[data-rpromo]', card)?.value || 'default',
    };
  }

  function promoFields(choice) {
    if (choice === 'none') return { promo_mode: 'none', ad_campaign_id: null };
    if (choice === 'default') return { promo_mode: 'default', ad_campaign_id: DEFAULT_AD };
    return { promo_mode: 'campaign', ad_campaign_id: Number(choice) };
  }

  async function persistReel(tag, upd) {
    const { error } = await sb.from('reels').update(upd).eq('tag', tag);
    if (error) throw error;
    await sb.from('reel_requests').update(upd).eq('tag', tag);
  }

  async function persistRequest(id, upd) {
    const { error } = await sb.from('reel_requests').update(upd).eq('id', id);
    if (error) throw error;
  }

  function bindOrder(card, items, onChange) {
    const list = $('[data-rorder]', card); if (!list) return;
    const swap = (i, j) => { if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; onChange(items); };
    $$('[data-up]', list).forEach((b) => (b.onclick = () => swap(+b.dataset.up, +b.dataset.up - 1)));
    $$('[data-dn]', list).forEach((b) => (b.onclick = () => swap(+b.dataset.dn, +b.dataset.dn + 1)));
    let dragI = null;
    $$('li', list).forEach((li, i) => {
      li.addEventListener('dragstart', () => { dragI = i; li.classList.add('drag'); });
      li.addEventListener('dragend', () => { dragI = null; li.classList.remove('drag'); });
      li.addEventListener('dragover', (e) => e.preventDefault());
      li.addEventListener('drop', (e) => { e.preventDefault(); if (dragI === null || dragI === i) return; const [moved] = items.splice(dragI, 1); items.splice(i, 0, moved); onChange(items); });
    });
  }

  async function queueRegen(row, card, posts) {
    const ed = readEditor(card);
    const ids = (posts || []).map((p) => p.id).filter(Boolean);
    if (!ids.length) throw new Error(t('noPosts'));
    const promo = promoFields(ed.promo);
    const payload = {
      post_ids: ids,
      title: ed.title || row.title || t('titlePh'),
      mandi_endcard: row.mandi_endcard !== false,
      custom_script: ed.script || null,
      caption: ed.caption || null,
      script: ed.script || null,
      ...promo,
    };
    const { error } = await sb.from('reel_requests').insert(payload);
    if (error) throw error;
  }

  async function sendDeep(card, row, action) {
    const stEl = $('[data-atur-st]', card);
    const load = $('[data-deep-load]', card);
    const note = ($('[data-atur-note]', card)?.value || '').trim();
    const ed = readEditor(card);
    $$('[data-atur]', card).forEach((b) => (b.disabled = true));
    if (stEl) { stEl.textContent = L() === 'gu' ? 'મોકલી રહ્યા છીએ…' : 'Sending…'; stEl.className = 'atur-st busy'; }
    if (load) load.hidden = true;
    const pendingId = 'pending-reel-' + (row.tag || row.id || 'x');
    trackDeepRequest?.({ id: pendingId, action, reel_tag: row.tag || String(row.id || ''), post_id: (row._posts || [])[0]?.id ? String(row._posts[0].id) : null, status: 'queued' });
    try {
      if (row.tag) await persistReel(row.tag, { title: ed.title, caption: ed.caption, script: ed.script, custom_script: ed.script || null, ...promoFields(ed.promo) }).catch(() => {});
      if (row.id && !row.tag) await persistRequest(row.id, { title: ed.title, caption: ed.caption, script: ed.script, custom_script: ed.script || null, ...promoFields(ed.promo) }).catch(() => {});
      if (action === 'reel_caption' && callAI) {
        const res = await callAI({ mode: 'reel_caption', title: ed.title, script: ed.script, headlines: (row._heads || []), variant: Date.now() % 1000 });
        if (res?.caption && $('[data-fcap]', card)) $('[data-fcap]', card).value = res.caption;
      } else if (action === 'update_copy' && callAI) {
        const res = await callAI({ mode: 'reel_script', title: ed.title, script: ed.script, headlines: (row._heads || []), variant: Date.now() % 1000 });
        if (res?.script && $('[data-fscr]', card)) $('[data-fscr]', card).value = res.script;
      }
      if (callAturBridge) {
        const j = await callAturBridge({
          action: action === 'reel_caption' ? 'update_copy' : action,
          reel_tag: row.tag || String(row.id || ''),
          reel_request_id: row.id || null,
          post_id: (row._posts || [])[0]?.id || null,
          story_id: storyIdsOf(row)[0] || null,
          caption: $('[data-fcap]', card)?.value || ed.caption,
          script: $('[data-fscr]', card)?.value || ed.script,
          ad_campaign_id: promoFields(ed.promo).ad_campaign_id,
          note: note || undefined,
        });
        dropDeepRequest?.(pendingId);
        if (j?.request_id) {
          trackDeepRequest?.({ id: j.request_id, action, reel_tag: row.tag || String(row.id || ''), post_id: (row._posts || [])[0]?.id ? String(row._posts[0].id) : null, status: 'queued' });
        }
        startAturWatch?.();
        paintDeepNotices?.();
      }
      if (action === 'make_audio_video' || action === 'custom') {
        try { await queueRegen(row, card, row._posts || []); } catch { /* Deep request is already logged */ }
      }
      if (stEl) { stEl.textContent = L() === 'gu' ? 'કતારમાં' : 'Queued'; stEl.className = 'atur-st busy'; }
    } catch (err) {
      if (stEl) { stEl.textContent = L() === 'gu' ? 'નિષ્ફળ' : 'Failed'; stEl.className = 'atur-st err'; }
      dropDeepRequest?.(pendingId);
      trackDeepRequest?.({ id: pendingId + '-err', action, reel_tag: row.tag || String(row.id || ''), status: 'failed', result_note: err?.message || String(err) });
    } finally {
      paintDeepNotices?.(card);
      if (load) load.hidden = true;
    }
  }

  function bindEditor(card, row, posts, reload) {
    row._posts = posts;
    bindOrder(card, posts, async (next) => {
      row._posts = next;
      const ids = next.map((p) => p.id);
      const sids = next.map((p) => p.story_id).filter(Boolean);
      try {
        if (row.tag) await persistReel(row.tag, { post_ids: ids, story_ids: sids });
        else if (row.id) await persistRequest(row.id, { post_ids: ids });
        toast('✓ ' + t('saved'));
        reload();
      } catch (e) { toast(e.message, 'err'); }
    });
    $('[data-rpromo]', card)?.addEventListener('change', async (e) => {
      const fields = promoFields(e.target.value);
      try {
        if (row.tag) {
          const { error } = await sb.rpc('set_reel_promo', { p_tag: row.tag, p_choice: e.target.value });
          if (error) await persistReel(row.tag, fields);
        } else if (row.id) await persistRequest(row.id, fields);
        Object.assign(row, fields);
        toast('✓ ' + t('saved'));
      } catch (err) { toast(err.message, 'err'); }
    });
    $('[data-rsave]', card)?.addEventListener('click', async (b) => {
      const btn = b.currentTarget; btn.disabled = true;
      const ed = readEditor(card);
      const upd = { title: ed.title, caption: ed.caption, script: ed.script, custom_script: ed.script || null, ...promoFields(ed.promo) };
      try {
        if (row.tag) await persistReel(row.tag, upd);
        if (row.id) await persistRequest(row.id, upd);
        toast('✓ ' + t('saved'));
      } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false;
    });
    $('[data-rrerender]', card)?.addEventListener('click', async (b) => {
      const btn = b.currentTarget; btn.disabled = true;
      try {
        const ed = readEditor(card);
        if (row.tag) await persistReel(row.tag, { title: ed.title, caption: ed.caption, script: ed.script, custom_script: ed.script || null, ...promoFields(ed.promo) });
        await queueRegen(row, card, row._posts || posts);
        toast('✓ ' + t('rerenderSent'));
        reload();
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
    });
    let aiVar = 0;
    $('[data-rai]', card)?.addEventListener('click', async (b) => {
      const btn = b.currentTarget; btn.disabled = true; const orig = btn.textContent; btn.textContent = t('aiWorking');
      try {
        const ed = readEditor(card);
        const res = await callAI({ mode: 'reel_caption', title: ed.title, script: ed.script, headlines: row._heads || [], variant: aiVar++ });
        if (res?.caption) { $('[data-fcap]', card).value = res.caption; toast('✓ ' + t('aiCap')); }
        else toast(res?.message || res?.error || 'AI error', 'err');
      } catch (e) { toast(e?.message || 'AI error', 'err'); }
      btn.disabled = false; btn.textContent = orig;
    });
    $('[data-rais]', card)?.addEventListener('click', async (b) => {
      const btn = b.currentTarget; btn.disabled = true; const orig = btn.textContent; btn.textContent = t('aiWorking');
      try {
        const ed = readEditor(card);
        const res = await callAI({ mode: 'reel_script', title: ed.title, script: ed.script, headlines: row._heads || [], variant: aiVar++ });
        if (res?.script) { $('[data-fscr]', card).value = res.script; toast('✓ ' + t('aiScr')); }
        else toast(res?.message || res?.error || 'AI error', 'err');
      } catch (e) { toast(e?.message || 'AI error', 'err'); }
      btn.disabled = false; btn.textContent = orig;
    });
    $$('[data-atur]', card).forEach((btn) => btn.addEventListener('click', () => sendDeep(card, row, btn.dataset.atur)));
  }

  async function panel(el, live) {
    if (!el) return;
    await loadCampaigns();
    const { data, error } = await sb.from('reel_requests').select('*').order('created_at', { ascending: false }).limit(12);
    if (!live() || error) { if (error) el.innerHTML = ''; return; }
    const rows = data || [];
    const tags = rows.map((r) => r.tag).filter(Boolean);
    if (tags.length) {
      const saved = await sb.from('reels').select('tag,cover_url,poster').in('tag', tags);
      const savedByTag = new Map((saved.data || []).map((r) => [r.tag, r]));
      rows.forEach((r) => {
        const match = savedByTag.get(r.tag);
        if (match) { r.cover_url = match.cover_url || null; r.poster = match.poster || r.poster || ''; }
      });
    }
    if (!live()) return;
    const packed = [];
    for (const r of rows) {
      const posts = await resolvePosts(r);
      const heads = await headlinesFor(r, posts);
      packed.push({ r, posts, heads });
    }
    if (!live()) return;
    captureDrafts(el);
    const step = { queued: 1, dispatched: 2, rendering: 3, ready: 4, failed: 4, cancelled: 4 };
    const ed = can.edit();
    el.innerHTML = `<div class="panel rq"><div class="rq-h"><b>${ic('reels')} ${esc(t('myReels'))}</b><div class="row">${ed ? `<button type="button" class="btn sm primary" id="rm-create-btn">${ic('reels')} ${esc(t('make'))}</button>` : ''}<a class="btn sm" href="#/drafts">${esc(t('pick'))}</a></div></div>
      <div class="reels reel-portrait-grid">${packed.length ? packed.map(({ r, posts, heads }) => {
        const cap = r.caption || defaultCaption(r.title, heads);
        const scr = r.custom_script || r.script || '';
        const key = reelKey(r);
        const open = openReels.has(key);
        const cover = coverOf(r);
        return `<div class="rq-i reel-fold reel-portrait st-${esc(r.status)} ${open ? 'is-open' : 'is-collapsed'}" data-rqcard="${esc(r.id)}" data-reelkey="${esc(key)}">
        <button type="button" class="btn sm reel-modal-close" data-reel-close aria-label="${esc(t('close'))}">${esc(t('close'))} ×</button>
        <div class="rq-v reel-card-media">
          <div class="reel-open" data-reel-open role="button" tabindex="0" aria-label="${esc(t('openEdit'))}: ${esc(r.title || tx.gu.titlePh)}">
            ${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" />` : ''}
            ${r.status !== 'ready' ? `<div class="rq-ph reel-status-overlay"><span class="spin ${['queued', 'dispatched', 'rendering'].includes(r.status) ? 'on' : ''}"></span><span>${esc(t(r.status) || r.status)}</span></div>` : ''}
          </div>
          <div class="reel-modal-video"></div>
        </div>
        <div class="rq-b">
          <b class="gu rq-title reel-card-title">${esc(r.title || tx.gu.titlePh)}</b>
          <small class="muted mono reel-card-date">${esc(reelDate(r.created_at))}</small>
          <div class="reel-editwrap">
          <div class="row"><span class="chip">${esc(t(r.status) || r.status)}</span><small class="muted mono">#${esc(r.id)}</small></div>
          <small class="muted">${esc(r.status === 'failed' ? (r.error || '') : (r.progress || ''))}${['queued', 'dispatched', 'rendering'].includes(r.status) ? ` · ${ago(r.created_at)}` : ''}</small>
          <div class="row rq-actions">
            ${r.status === 'ready' && r.url ? `
              <button type="button" class="btn sm" data-rcopy="${r.id}">${esc(t('copyCap'))}</button>
              <button type="button" class="btn sm" data-rshare="${r.id}">${esc(t('share'))}</button>
              <a class="btn sm primary" href="${esc(r.url)}" download="kalavad-reel-${r.id}.mp4" target="_blank" rel="noopener">${ic('ext')} ${esc(t('dl'))} MP4</a>
              <button type="button" class="btn sm ig" data-rig="${r.id}">${ic('ig')} ${esc(t('igPost'))}</button>
            ` : ''}
            ${r.run_url ? `<a class="btn sm" href="${esc(r.run_url)}" target="_blank" rel="noopener">${esc(t('run'))}</a>` : ''}
            ${r.status === 'queued' && ed ? `<button type="button" class="btn sm" data-rcancel="${r.id}">${esc(t('cancel'))}</button>` : ''}
          </div>
          ${editorHtml(r, cap, scr, posts, ed)}
          <div class="row">${ed && r.tag ? `<button type="button" class="btn sm" data-cover="${esc(r.tag)}">${esc(t('regenCover'))}</button>` : ''}<button type="button" class="btn sm" data-reel-close>${esc(t('closeEdit'))}</button></div>
          </div>
        </div></div>`;
      }).join('') : `<p class="muted">${esc(t('none'))}</p>`}</div></div>`;

    restoreDrafts(el); bindCollapse(el);
    $$('.reel-portrait', el).forEach((card) => {
      const key = card.dataset.reelkey;
      const row = rows.find((r) => reelKey(r) === key);
      if (!row || !row.url || (card.dataset.rqcard && row.status !== 'ready')) return;
      const host = $('.reel-modal-video', card);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn sm reel-play';
      btn.textContent = '▶ ' + (L() === 'gu' ? 'રીલ જુઓ' : 'Play reel');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const vid = document.createElement('video');
        vid.src = row.url; vid.poster = coverOf(row); vid.controls = true; vid.autoplay = true; vid.playsInline = true;
        vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
        host.replaceChildren(vid);
        vid.play().catch(() => {});
      });
      host.appendChild(btn);
    });
    $$('[data-cover]', el).forEach((b) => (b.onclick = () => regenCover(b.dataset.cover, b, () => panel(el, live))));
    $('#rm-create-btn', el)?.addEventListener('click', () => openCreateFromReels(() => panel(el, live)));
    const byId = Object.fromEntries(packed.map(({ r, posts, heads }) => [String(r.id), Object.assign(r, { _posts: posts, _heads: heads })]));
    const curCapOf = (id) => {
      const card = $(`[data-rqcard="${id}"]`, el);
      const ta = card && $('[data-fcap]', card);
      if (ta) return ta.value.trim();
      const r = byId[String(id)];
      return (r?.caption || defaultCaption(r?.title, r?._heads || [])).trim();
    };
    packed.forEach(({ r, posts }) => {
      const card = $(`[data-rqcard="${r.id}"]`, el);
      if (card) bindEditor(card, byId[String(r.id)], posts, () => panel(el, live));
    });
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
      const r = byId[b.dataset.rig];
      const c = curCapOf(b.dataset.rig);
      if (!c) return toast(t('noCap'), 'err');
      if (openIgReel && closeAllForInstagram()) openIgReel(r?.tag || b.dataset.rig, c, { url: r?.url, poster: r?.poster });
      else toast(t('igStub'), 'info');
    }));
    $$('[data-rcancel]', el).forEach((b) => (b.onclick = async () => { const { error: er } = await sb.from('reel_requests').update({ status: 'cancelled' }).eq('id', b.dataset.rcancel); if (er) return toast(er.message, 'err'); panel(el, live); }));
    if (rows.some((r) => ['queued', 'dispatched', 'rendering'].includes(r.status))) setTimeout(() => { if (live() && el.isConnected) panel(el, live); }, 8000);
  }

  async function gallery(el, live) {
    if (!el) return;
    await loadCampaigns();
    const { data, error } = await sb.from('reels').select('*').order('sort_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false });
    if (error) { el.innerHTML = `<div class="panel empty">${esc(error.message)}</div>`; return; }
    if (!live()) return;
    const rows = data || [];
    const packed = [];
    for (const r of rows) {
      const posts = await resolvePosts(r);
      const heads = await headlinesFor(r, posts);
      packed.push({ r, posts, heads });
    }
    if (!live()) return;
    captureDrafts(el);
    const ed = can.edit();
    el.innerHTML = `<div class="panel" style="margin-bottom:16px"><div class="ph"><h3>${esc(t('gallery'))}</h3><small class="muted">${esc(t('reorderReels'))}</small></div></div>
      <div class="reels reel-manage-list reel-portrait-grid">${packed.map(({ r, posts, heads }, idx) => {
        const cap = r.caption || defaultCaption(r.title || r.tag, heads);
        const scr = r.custom_script || r.script || '';
        const st = r.status || 'approved';
        const cover = coverOf(r);
        const key = reelKey(r);
        const open = openReels.has(key);
        return `<div class="panel reel reel-fold reel-portrait ${open ? 'is-open' : 'is-collapsed'} ${r.hidden || st === 'archived' ? 'dim' : ''}" data-reelcard="${esc(r.tag)}" data-reelkey="${esc(key)}">
          <button type="button" class="btn sm reel-modal-close" data-reel-close aria-label="${esc(t('close'))}">${esc(t('close'))} ×</button>
          <div class="rv reel-card-media" data-url="${esc(r.url || '')}" data-poster="${esc(cover)}">
            <div class="reel-open" data-reel-open role="button" tabindex="0" aria-label="${esc(t('openEdit'))}: ${esc(r.title || r.tag)}">
              ${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" />` : ''}
            </div>
            <div class="reel-modal-video"></div>
          </div>
          <div class="reel-b">
            <b class="gu reel-t reel-card-title">${esc(r.title || r.tag)}</b>
            <small class="muted mono reel-card-date">${esc(reelDate(r.created_at))}</small>
            <div class="reel-editwrap">
            <div class="row"><span class="chip st-${st === 'published' ? 'published' : st === 'draft' ? 'draft' : st === 'archived' ? 'rejected' : 'approved'}">${esc(t(st) || st)}</span>
              <small class="muted mono">${(storyIdsOf(r).length || posts.length)} ${esc(t('stories'))}</small></div>
            <div class="row rq-actions">
              ${ed ? `<button type="button" class="btn sm" data-gup="${esc(r.tag)}" ${idx ? '' : 'disabled'}>↑</button>
                <button type="button" class="btn sm" data-gdn="${esc(r.tag)}" ${idx < packed.length - 1 ? '' : 'disabled'}>↓</button>` : ''}
              <button type="button" class="btn sm" data-gcopy="${esc(r.tag)}">${esc(t('copyCap'))}</button>
              <button type="button" class="btn sm" data-gshare="${esc(r.tag)}">${esc(t('share'))}</button>
              <a class="btn sm" href="${esc(r.url)}" download="${esc(r.tag)}.mp4" target="_blank" rel="noopener">${ic('ext')} MP4</a>
              <button type="button" class="btn sm ig" data-gig="${esc(r.tag)}">${ic('ig')} ${esc(t('igPost'))}</button>
              ${ed && st !== 'approved' ? `<button type="button" class="btn sm ok" data-gst="${esc(r.tag)}" data-v="approved">${esc(t('markReady'))}</button>` : ''}
              ${ed && st !== 'published' ? `<button type="button" class="btn sm" data-gst="${esc(r.tag)}" data-v="published">${esc(t('markPublished'))}</button>` : ''}
              ${ed && st !== 'draft' ? `<button type="button" class="btn sm" data-gst="${esc(r.tag)}" data-v="draft">${esc(t('toDraft'))}</button>` : ''}
              ${ed && st !== 'archived' ? `<button type="button" class="btn sm" data-gst="${esc(r.tag)}" data-v="archived">${esc(t('archive'))}</button>` : ''}
              ${ed && st === 'archived' ? `<button type="button" class="btn sm" data-gst="${esc(r.tag)}" data-v="approved">${esc(t('restore'))}</button>` : ''}
              ${ed ? `<button type="button" class="btn sm" data-hide="${esc(r.tag)}" data-v="${r.hidden ? '0' : '1'}">${esc(r.hidden ? t('show') : t('hide'))}</button>
                <button type="button" class="btn sm danger" data-gdel="${esc(r.tag)}">${esc(t('del'))}</button>` : ''}
            </div>
            ${editorHtml(r, cap, scr, posts, ed)}
            <div class="row">${ed ? `<button type="button" class="btn sm" data-cover="${esc(r.tag)}">${esc(t('regenCover'))}</button>` : ''}<button type="button" class="btn sm" data-reel-close>${esc(t('closeEdit'))}</button></div>
            </div>
          </div></div>`;
      }).join('') || `<div class="empty big">${esc(t('none'))}</div>`}</div>`;

    $$('.reel-portrait', el).forEach((card) => {
      const key = card.dataset.reelkey;
      const row = rows.find((r) => reelKey(r) === key);
      if (!row || !row.url || (card.dataset.rqcard && row.status !== 'ready')) return;
      const host = $('.reel-modal-video', card);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn sm reel-play';
      btn.textContent = '▶ ' + (L() === 'gu' ? 'રીલ જુઓ' : 'Play reel');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const vid = document.createElement('video');
        vid.src = row.url; vid.poster = coverOf(row); vid.controls = true; vid.autoplay = true; vid.playsInline = true;
        vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
        host.replaceChildren(vid);
        vid.play().catch(() => {});
      });
      host.appendChild(btn);
    });
    restoreDrafts(el); bindCollapse(el);
    $$('[data-cover]', el).forEach((b) => (b.onclick = () => regenCover(b.dataset.cover, b, () => gallery(el, live))));
    const byTag = Object.fromEntries(packed.map(({ r, posts, heads }) => [r.tag, Object.assign(r, { _posts: posts, _heads: heads })]));
    packed.forEach(({ r, posts }) => {
      const card = $(`[data-reelcard="${CSS.escape(r.tag)}"]`, el);
      if (card) bindEditor(card, byTag[r.tag], posts, () => gallery(el, live));
    });
    const capOf = (tag) => {
      const card = $(`[data-reelcard="${CSS.escape(tag)}"]`, el);
      return ($('[data-fcap]', card)?.value || byTag[tag]?.caption || defaultCaption(byTag[tag]?.title || tag, byTag[tag]?._heads || [])).trim();
    };
    $$('[data-gcopy]', el).forEach((b) => (b.onclick = async () => { await copyText(capOf(b.dataset.gcopy)); toast('✓ ' + t('copied')); }));
    $$('[data-gshare]', el).forEach((b) => (b.onclick = () => { const r = byTag[b.dataset.gshare]; if (r) shareReel({ title: r.title || r.tag, caption: capOf(r.tag), url: r.url }); }));
    $$('[data-gig]', el).forEach((b) => (b.onclick = async () => {
      const tag = b.dataset.gig; const c = capOf(tag); const r = byTag[tag];
      if (!c) return toast(t('noCap'), 'err');
      if (openIgReel && closeAllForInstagram()) openIgReel(tag, c, { url: r?.url, poster: r?.poster });
      else toast(t('igStub'), 'info');
    }));
    $$('[data-gst]', el).forEach((b) => (b.onclick = async () => {
      const status = b.dataset.v;
      const hidden = status === 'archived';
      const { error: er } = await sb.from('reels').update({ status, hidden }).eq('tag', b.dataset.gst);
      if (er) return toast(er.message, 'err');
      toast('✓ ' + t(status)); gallery(el, live);
    }));
    $$('[data-hide]', el).forEach((b) => b.addEventListener('click', async () => { const { error: er } = await sb.from('reels').update({ hidden: b.dataset.v === '1' }).eq('tag', b.dataset.hide); if (er) return toast(er.message, 'err'); gallery(el, live); }));
    $$('[data-gdel]', el).forEach((b) => (b.onclick = async () => {
      if (!confirm(t('confirmDel'))) return;
      const { error: er } = await sb.from('reels').delete().eq('tag', b.dataset.gdel);
      if (er) return toast(er.message, 'err');
      toast('✓ ' + t('del')); gallery(el, live);
    }));
    const moveReel = async (tag, dir) => {
      const i = packed.findIndex((x) => x.r.tag === tag); const j = i + dir;
      if (i < 0 || j < 0 || j >= packed.length) return;
      const a = packed[i].r, b = packed[j].r;
      const ao = a.sort_order ?? i, bo = b.sort_order ?? j;
      const { error: e1 } = await sb.from('reels').update({ sort_order: bo }).eq('tag', a.tag);
      const { error: e2 } = await sb.from('reels').update({ sort_order: ao }).eq('tag', b.tag);
      if (e1 || e2) return toast((e1 || e2).message, 'err');
      gallery(el, live);
    };
    $$('[data-gup]', el).forEach((b) => (b.onclick = () => moveReel(b.dataset.gup, -1)));
    $$('[data-gdn]', el).forEach((b) => (b.onclick = () => moveReel(b.dataset.gdn, 1)));
  }

  window.addEventListener('hashchange', () => setTimeout(bar, 0));
  return { box, bind, panel, gallery, bar, copyText, shareReel, defaultCaption };
}
