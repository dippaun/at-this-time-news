// "Social Media" tab: tracks public social-media accounts + keywords for the Kalavad desk.
// Data (Supabase, RLS): social_accounts, social_keywords, social_items, social_scan_runs. Scans: Edge Function social-media-sync
// ("Scan now" here, plus the GitHub Actions schedule). Public pages only, no login. Source links stay internal to the admin;
// "Make News Draft" queues a social_draft job: the pipeline writes the post as a DRAFT (validator, image chain, photo gate), never publishes.
const PLAT = { instagram: { n: 'Instagram', c: '#C13584' }, youtube: { n: 'YouTube', c: '#FF0000' }, x: { n: 'X', c: '#111' }, facebook: { n: 'Facebook', c: '#1877F2' }, threads: { n: 'Threads', c: '#333' }, web: { n: 'Web', c: '#0369a1' } };
const TX = {
  gu: { title: 'સોશિયલ મીડિયા', sub: 'ટ્રૅક કરેલા એકાઉન્ટ અને કીવર્ડ મુજબ સોશિયલ મીડિયા પરથી મળેલી પોસ્ટ (ફોટો / વીડિયો). અહીંથી કંઈ પ્રકાશિત થતું નથી — "ન્યૂઝ ડ્રાફ્ટ બનાવો" ફક્ત ડ્રાફ્ટ બનાવે છે; સ્રોતનું નામ પોસ્ટમાં આવતું નથી.',
    accounts: 'ટ્રૅક કરેલા એકાઉન્ટ', keywords: 'કીવર્ડ', found: 'મળેલી પોસ્ટ', scan: 'હમણાં સ્કેન કરો', scanning: 'સ્કેન ચાલુ છે… (30–90 સેકન્ડ)', lastScan: 'છેલ્લો સ્કેન', add: 'ઉમેરો', handle: 'ID / લિંક', label: 'નામ', platform: 'પ્લેટફોર્મ',
    on: 'ચાલુ', off: 'બંધ', del: 'કાઢો', edit: 'ફેરફાર', save: 'સાચવો', newW: 'નવો કીવર્ડ', all: 'બધા', status: 'સ્થિતિ', new: 'નવી', drafted: 'ડ્રાફ્ટ બન્યો', dismissed: 'રદ', make: 'ન્યૂઝ ડ્રાફ્ટ બનાવો', dismiss: 'રદ કરો', restore: 'પાછું લાવો', open: 'મૂળ પોસ્ટ',
    score: 'ન્યૂઝ સ્કોર', matched: 'મળેલા શબ્દો', via: { account: 'એકાઉન્ટ', keyword: 'કીવર્ડ સર્ચ' }, none: 'હજુ કોઈ પોસ્ટ નથી — "હમણાં સ્કેન કરો" દબાવો', queued: 'ડ્રાફ્ટ કતારમાં — પાઇપલાઇન આગલા રનમાં ડ્રાફ્ટ બનાવશે', post: 'ડ્રાફ્ટ પોસ્ટ', sort: 'ક્રમ', best: 'શ્રેષ્ઠ ન્યૂઝ પહેલા', newest: 'નવી પહેલા', more: 'વધુ', video: 'વીડિયો', items: 'પોસ્ટ', kalavadOnly: 'ફક્ત કાલાવડ તાલુકા', offTopic: 'કાલાવડ તાલુકા નથી',
    needs: 'લૉગિન જરૂરી', report: 'સ્કેન રિપોર્ટ', delQ: 'આ એકાઉન્ટ કાઢી નાખવું છે?', minScore: 'ઓછામાં ઓછો સ્કોર', srcNote: 'સ્રોત લિંક ફક્ત એડમિન માટે છે' },
  en: { title: 'Social Media', sub: 'Posts (photo / video) found on social media from the tracked accounts and keywords. Nothing is published from here — "Make News Draft" only creates a draft; the source account is never named in the post.',
    accounts: 'Tracked accounts', keywords: 'Keywords', found: 'Found posts', scan: 'Scan now', scanning: 'Scanning… (30–90 s)', lastScan: 'Last scan', add: 'Add', handle: 'ID / link', label: 'Name', platform: 'Platform',
    on: 'On', off: 'Off', del: 'Delete', edit: 'Edit', save: 'Save', newW: 'New keyword', all: 'All', status: 'Status', new: 'New', drafted: 'Draft made', dismissed: 'Dismissed', make: 'Make News Draft', dismiss: 'Dismiss', restore: 'Restore', open: 'Original post',
    score: 'News score', matched: 'Matched', via: { account: 'Account', keyword: 'Keyword search' }, none: 'No posts yet — press "Scan now"', queued: 'Queued — the next pipeline run writes the draft', post: 'Draft post', sort: 'Sort', best: 'Best news first', newest: 'Newest first', more: 'Load more', video: 'Video', items: 'posts', kalavadOnly: 'Kalavad taluka only', offTopic: 'Not Kalavad taluka',
    needs: 'needs login', report: 'Scan report', delQ: 'Delete this account?', minScore: 'Min score', srcNote: 'Source links are internal to the admin' },
};


/** Make Draft: the Edge Function writes the draft post into Supabase at once (our Gujarati wording, the photo, AT THIS TIME MEDIA frame + DB promotion drawn live). */
async function instantDraft(sb, toast, L, kind, id, btn) {
  const gu = L() === 'gu'; if (btn) { btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = gu ? 'ડ્રાફ્ટ બને છે…' : 'Creating draft…'; }
  try {
    const { data, error } = await sb.functions.invoke('social-media-sync', { body: { action: 'make_draft', kind, id } });
    if (error) { let m = error.message; try { const j = await error.context?.json?.(); m = j?.message || j?.error || m; } catch {} throw new Error(m); }
    const go = () => { location.hash = '#/drafts?open=' + data.post_id; };
    toast((gu ? '✓ ડ્રાફ્ટ કતારમાં ઉમેર્યું: #' : '✓ Added to Draft queue: #') + data.post_id, 'ok', { label: gu ? 'ડ્રાફ્ટ ખોલો →' : 'Open in Drafts →', fn: go });
    return data;
  } catch (e) { toast(String(e.message || e), 'err'); if (btn) { btn.disabled = false; btn.textContent = btn.dataset.t; } return null; }
}

export function socialModule({ sb, $, $$, esc, toast, ic, can, L }) {
  const tx = () => TX[L()] || TX.en;
  const f = { platform: '', status: 'new', sort: 'best', min: 0, limit: 48, kalavad: true };
  const hm = (d) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)) + ' IST' : '—');
  const pchip = (p) => '<span class="chip sm-plat" style="background:' + (PLAT[p]?.c || '#555') + '">' + esc(PLAT[p]?.n || p) + '</span>';
  const sel = (id, lbl, opts, cur) => '<label class="rf"><span>' + esc(lbl) + '</span><select id="' + id + '">' + opts.map(([val, t]) => '<option value="' + esc(val) + '"' + (String(val) === String(cur) ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>';
  const profile = (a) => a.url || ({ instagram: 'https://www.instagram.com/', x: 'https://x.com/', facebook: 'https://www.facebook.com/', youtube: 'https://www.youtube.com/@', threads: 'https://www.threads.net/@' }[a.platform] || '') + a.handle;
  const normHandle = (raw) => { let h = String(raw || '').trim(); const m = h.match(/(?:instagram\.com|x\.com|twitter\.com|facebook\.com|youtube\.com|threads\.net)\/(@?[A-Za-z0-9._-]+)/i); if (m) h = m[1]; return h.replace(/^@/, '').replace(/[/?#].*$/, ''); };

  async function render(v) {
    const x = tx();
    const [{ data: accts }, { data: words }, { data: run }, { data: counts }] = await Promise.all([
      sb.from('social_accounts').select('*').order('id'),
      sb.from('social_keywords').select('*').order('id'),
      sb.from('social_scan_runs').select('*').order('id', { ascending: false }).limit(1).maybeSingle(),
      sb.from('social_items').select('status'),
    ]);
    const cnt = { new: 0, drafted: 0, dismissed: 0 }; (counts || []).forEach((r) => { cnt[r.status] = (cnt[r.status] || 0) + 1; });
    const ed = can.edit();
    v.innerHTML = '<div class="panel sm-head"><div class="ph"><h3><small>SM</small>' + esc(x.title) + '</h3>'
      + '<span class="muted">' + esc(x.lastScan) + ': <b>' + esc(hm(run?.started_at)) + '</b>' + (run ? ' · ' + run.found + ' / +' + run.new_items + ' ' + esc(x.new) : '') + '</span>'
      + (ed ? '<button class="btn primary" id="sm-scan">' + ic('refresh') + ' ' + esc(x.scan) + '</button>' : '') + '</div>'
      + '<p class="muted">' + esc(x.sub) + '</p>'
      + '<div class="kpis sm-kpis"><div class="kpi"><small>' + esc(x.accounts) + '</small><b>' + (accts || []).filter((a) => a.active).length + '</b></div><div class="kpi"><small>' + esc(x.keywords) + '</small><b>' + (words || []).filter((w) => w.active).length + '</b></div>'
      + '<div class="kpi"><small>' + esc(x.new) + '</small><b>' + cnt.new + '</b></div><div class="kpi"><small>' + esc(x.drafted) + '</small><b>' + cnt.drafted + '</b></div></div>'
      + '<div id="sm-report">' + reportHtml(run, x) + '</div></div>'
      + '<div class="sm-cols"><section class="panel"><div class="ph"><h3>' + esc(x.accounts) + '</h3></div><div id="sm-accts">' + acctsHtml(accts || [], x, ed) + '</div>'
      + (ed ? '<form id="sm-addacct" class="sm-add">' + sel('sm-plat', x.platform, Object.entries(PLAT).filter(([k]) => k !== 'web').map(([k, p]) => [k, p.n]), 'instagram')
        + '<label class="rf"><span>' + esc(x.handle) + '</span><input id="sm-handle" placeholder="@i_love_kalavad1" required maxlength="200"></label>'
        + '<label class="rf"><span>' + esc(x.label) + '</span><input id="sm-label" maxlength="120"></label><button class="btn primary" type="submit">' + esc(x.add) + '</button></form>' : '') + '</section>'
      + '<section class="panel"><div class="ph"><h3>' + esc(x.keywords) + '</h3></div><div class="sm-words" id="sm-words">' + (words || []).map((w) => '<span class="chip sm-word' + (w.active ? '' : ' off') + '">' + esc(w.word)
        + (ed ? ' <button class="link" data-wtog="' + w.id + '" title="' + esc(w.active ? x.off : x.on) + '">' + (w.active ? '◉' : '○') + '</button><button class="link" data-wdel="' + w.id + '" title="' + esc(x.del) + '">×</button>' : '') + '</span>').join('') + '</div>'
      + (ed ? '<form id="sm-addword" class="sm-add"><label class="rf"><span>' + esc(x.newW) + '</span><input id="sm-word" required minlength="2" maxlength="60" placeholder="ખરેડી"></label><button class="btn" type="submit">' + esc(x.add) + '</button></form>' : '') + '</section></div>'
      + '<div class="toolbar radar-f">' + sel('sf-plat', x.platform, [['', x.all], ...Object.entries(PLAT).map(([k, p]) => [k, p.n])], f.platform)
      + sel('sf-status', x.status, [['', x.all], ['new', x.new], ['drafted', x.drafted], ['dismissed', x.dismissed]], f.status)
      + sel('sf-sort', x.sort, [['best', x.best], ['newest', x.newest]], f.sort)
      + sel('sf-min', x.minScore, [[0, '0+'], [40, '40+'], [60, '60+'], [75, '75+']], f.min)
      + '<label class="rf"><span>' + esc(x.kalavadOnly) + '</span><select id="sf-kal"><option value="1"' + (f.kalavad ? ' selected' : '') + '>' + esc(x.kalavadOnly) + '</option><option value="0"' + (!f.kalavad ? ' selected' : '') + '>' + esc(x.all) + '</option></select></label>'
      + '<span class="muted" id="sf-count"></span><span class="muted">· ' + esc(x.srcNote) + '</span></div>'
      + '<div class="sm-grid" id="sm-grid"></div>';
    bind(v, accts || []);
    await load(v);
  }

  function reportHtml(run, x) {
    const src = run?.report?.sources || []; if (!src.length) return '';
    const ok = (s) => s.status === 'ok';
    return '<details class="sm-rep"><summary>' + esc(x.report) + ' (' + src.filter(ok).length + '/' + src.length + ' OK)</summary><ul>'
      + src.map((s) => '<li>' + pchip(s.platform) + ' <b>' + esc(s.label) + '</b> — ' + (ok(s) ? '✓ ' : '⚠ ') + esc(s.note) + (s.kept != null ? ' · ' + s.kept + ' ' + esc(x.items) : '') + '</li>').join('')
      + '<li class="muted">X / Facebook / Instagram hashtag search: ' + esc(x.needs) + ' (not scraped)</li></ul></details>';
  }

  function acctsHtml(accts, x, ed) {
    if (!accts.length) return '<p class="muted">—</p>';
    return '<div class="sm-acct-list">' + accts.map((a) => '<div class="sm-acct' + (a.active ? '' : ' off') + '" data-acct="' + a.id + '">' + pchip(a.platform)
      + '<div class="sm-acct-b"><b>' + esc(a.label || a.handle) + '</b> <a class="muted" href="' + esc(profile(a)) + '" target="_blank" rel="noopener">@' + esc(a.handle) + '</a>'
      + '<small class="muted">' + (a.last_scan_at ? esc(hm(a.last_scan_at)) + ' · ' + (a.last_status === 'ok' ? '✓ ' + (a.last_found ?? 0) + ' ' + esc(x.items) : '⚠ ' + esc(a.last_status === 'needs_login' ? x.needs : (a.last_error || a.last_status || ''))) : '—') + '</small></div>'
      + (ed ? '<div class="sm-acct-a"><button class="btn sm" data-atog="' + a.id + '">' + esc(a.active ? x.off : x.on) + '</button><button class="btn sm" data-aedit="' + a.id + '">' + esc(x.edit) + '</button><button class="btn sm danger" data-adel="' + a.id + '">' + esc(x.del) + '</button></div>' : '') + '</div>').join('') + '</div>';
  }

  function bind(v, accts) {
    const x = tx();
    $('#sm-scan', v)?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; const t0 = b.innerHTML; b.textContent = x.scanning;
      try {
        const { data, error } = await sb.functions.invoke('social-media-sync', { body: { action: 'scan' } });
        if (error) { let m = error.message; try { const j = await error.context?.json?.(); m = j?.message || j?.error || m; } catch {} throw new Error(m); }
        toast('✓ ' + data.found + ' / +' + data.new_items + ' ' + x.new);
        render(v);
      } catch (err) { toast(String(err.message || err), 'err'); b.disabled = false; b.innerHTML = t0; }
    });
    $('#sm-addacct', v)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const platform = $('#sm-plat', v).value, handle = normHandle($('#sm-handle', v).value), label = $('#sm-label', v).value.trim() || null;
      if (!handle) return;
      const { error } = await sb.from('social_accounts').insert({ platform, handle: platform === 'youtube' ? handle : handle.toLowerCase(), label });
      if (error) return toast(error.message, 'err'); toast('✓ @' + handle); render(v);
    });
    $('#sm-addword', v)?.addEventListener('submit', async (e) => {
      e.preventDefault(); const word = $('#sm-word', v).value.trim(); if (!word) return;
      const { error } = await sb.from('social_keywords').insert({ word });
      if (error) return toast(error.message, 'err'); render(v);
    });
    $$('[data-atog]', v).forEach((b) => b.addEventListener('click', async () => { const a = accts.find((r) => r.id === Number(b.dataset.atog)); const { error } = await sb.from('social_accounts').update({ active: !a.active }).eq('id', a.id); if (error) return toast(error.message, 'err'); render(v); }));
    $$('[data-adel]', v).forEach((b) => b.addEventListener('click', async () => { if (!confirm(x.delQ)) return; const { error } = await sb.from('social_accounts').delete().eq('id', Number(b.dataset.adel)); if (error) return toast(error.message, 'err'); render(v); }));
    $$('[data-aedit]', v).forEach((b) => b.addEventListener('click', () => {
      const a = accts.find((r) => r.id === Number(b.dataset.aedit)); const row = b.closest('.sm-acct'); if (!row) return;
      row.querySelector('.sm-acct-b').innerHTML = '<input class="sm-in" data-k="handle" value="' + esc(a.handle) + '" maxlength="80"><input class="sm-in" data-k="label" value="' + esc(a.label || '') + '" maxlength="120" placeholder="' + esc(x.label) + '">';
      b.textContent = x.save; b.onclick = async (ev) => { ev.stopImmediatePropagation();
        const h = normHandle(row.querySelector('[data-k=handle]').value), lb = row.querySelector('[data-k=label]').value.trim() || null; if (!h) return;
        const { error } = await sb.from('social_accounts').update({ handle: a.platform === 'youtube' ? h : h.toLowerCase(), label: lb }).eq('id', a.id); if (error) return toast(error.message, 'err'); render(v); };
    }, { once: true }));
    $$('[data-wtog]', v).forEach((b) => b.addEventListener('click', async () => { const on = b.textContent === '◉'; const { error } = await sb.from('social_keywords').update({ active: !on }).eq('id', Number(b.dataset.wtog)); if (error) return toast(error.message, 'err'); render(v); }));
    $$('[data-wdel]', v).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('social_keywords').delete().eq('id', Number(b.dataset.wdel)); if (error) return toast(error.message, 'err'); render(v); }));
    [['sf-plat', 'platform'], ['sf-status', 'status'], ['sf-sort', 'sort'], ['sf-min', 'min']].forEach(([id, k]) => $('#' + id, v)?.addEventListener('change', (e) => { f[k] = k === 'min' ? Number(e.target.value) : e.target.value; f.limit = 48; load(v); }));
    $('#sf-kal', v)?.addEventListener('change', (e) => { f.kalavad = e.target.value === '1'; f.limit = 48; load(v); });
  }

  async function load(v) {
    const x = tx(); const grid = $('#sm-grid', v); if (!grid) return;
    let q = sb.from('social_items').select('*, job:jobs!social_items_job_id_fkey(status, result)', { count: 'exact' });
    if (f.platform) q = q.eq('platform', f.platform);
    if (f.status) q = q.eq('status', f.status);
    if (f.min) q = q.gte('news_score', f.min);
    q = f.sort === 'best' ? q.order('news_score', { ascending: false }).order('posted_at', { ascending: false, nullsFirst: false }) : q.order('posted_at', { ascending: false, nullsFirst: false });
    let { data, error, count } = await q.range(0, f.limit - 1);
    if (error && /relationship|job/i.test(error.message)) { // fallback without the job join
      let q2 = sb.from('social_items').select('*', { count: 'exact' }); if (f.platform) q2 = q2.eq('platform', f.platform); if (f.status) q2 = q2.eq('status', f.status); if (f.min) q2 = q2.gte('news_score', f.min);
      ({ data, error, count } = await q2.order(f.sort === 'best' ? 'news_score' : 'posted_at', { ascending: false }).range(0, f.limit - 1));
    }
    if (error) { grid.innerHTML = '<p class="muted">' + esc(error.message) + '</p>'; return; }
    const rows = (data || []).filter((it) => !f.kalavad || isKalavadTaluka(it));
    const c = $('#sf-count', v); if (c) c.textContent = rows.length + ' ' + x.items;
    grid.innerHTML = rows.length ? rows.map((it) => card(it, x)).join('') + ((count || 0) > f.limit ? '<button class="btn" id="sf-more">' + esc(x.more) + '</button>' : '') : '<div class="panel"><p class="muted">' + esc(x.none) + '</p></div>';
    $('#sf-more', v)?.addEventListener('click', () => { f.limit += 48; load(v); });
    $$('[data-make]', grid).forEach((b) => b.addEventListener('click', async () => {
      const d = await instantDraft(sb, toast, L, 'social', Number(b.dataset.make), b); if (d) load(v);
    }));
    $$('[data-dis]', grid).forEach((b) => b.addEventListener('click', async () => {
      const { error } = await sb.from('social_items').update({ status: b.dataset.to }).eq('id', Number(b.dataset.dis)); if (error) return toast(error.message, 'err'); load(v);
    }));
  }

  function ytId(u) { const m = String(u || '').match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/); return m ? m[1] : ''; }
  function isKalavadTaluka(it) {
    if (String(it.news_reason || '').startsWith('Kalavad filter:')) return false;
    const t = String(it.caption || '').toLowerCase();
    if (/(કાલાવડ|kalavad|kalawad)\s*(રોડ|road)/i.test(it.caption || '') && !/તાલુકા|taluka|નગરપાલિકા|યાર્ડ|નિકાવા|ખરેડી/.test(it.caption || '')) return false;
    return /કાલાવડ|કાલાવાડ|kalavad|kalawad|નિકાવા|ખરેડી|મોટા વડાળા|નાગપુર|ખંઢેરા|હરીપર|છતર|મોટી વાવડી|નાની વાવડી/.test(t) || (it.matched_keywords || []).some((k) => /કાલાવડ|kalavad|kalawad|નિકાવા/i.test(k));
  }
  function videoHtml(it, img) {
    const yt = it.platform === 'youtube' ? (ytId(it.permalink) || ytId(it.media_url) || ytId(it.stored_video_url) || it.external_id) : '';
    if (yt && /^[\w-]{11}$/.test(yt)) return '<iframe class="sm-video" src="https://www.youtube-nocookie.com/embed/' + yt + '" title="video" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    const mp4 = it.stored_video_url || (it.media_type === 'video' && /^https:\/\//.test(it.media_url || '') ? it.media_url : '');
    if (mp4) return '<video class="sm-video" controls playsinline preload="metadata" poster="' + esc(img || '') + '" src="' + esc(mp4) + '"></video>';
    return img ? '<img loading="lazy" src="' + esc(img) + '" alt="">' : '<div class="sm-noimg">—</div>';
  }

  function card(it, x) {
    const img = it.stored_media_url || it.thumb_url; const isVid = it.media_type === 'video' || it.platform === 'youtube';
    const score = Math.max(0, Math.min(100, it.news_score || 0)); const col = score >= 75 ? '#16a34a' : score >= 50 ? '#f59e0b' : '#9ca3af';
    const cap = String(it.caption || '').trim(); const pm = it.job?.result && /post #(\d+)/.exec(it.job.result);
    const ed = can.edit(); const local = isKalavadTaluka(it);
    return '<article class="panel sm-card"><div class="sm-media">' + videoHtml(it, img)
      + (!isVid && it.media_type === 'carousel' ? '<span class="sm-play">❐</span>' : '') + pchip(it.platform) + '</div>'
      + '<div class="sm-b"><div class="sm-meta"><b>@' + esc(it.handle || it.author || '') + '</b><span class="muted">' + esc(hm(it.posted_at || it.first_seen_at)) + ' · ' + esc(x.via[it.found_via] || it.found_via) + '</span></div>'
      + '<p class="sm-cap">' + esc(cap.slice(0, 260)) + (cap.length > 260 ? '…' : '') + '</p>'
      + '<div class="sm-score" title="' + esc(it.news_reason || '') + '"><small>' + esc(x.score) + ' <b>' + score + '</b></small><i style="width:' + score + '%;background:' + col + '"></i></div>'
      + (!local ? '<span class="chip">' + esc(x.offTopic) + '</span>' : '')
      + (it.news_reason ? '<small class="muted sm-why">' + esc(it.news_reason) + '</small>' : '')
      + ((it.matched_keywords || []).length ? '<div class="sm-kw">' + it.matched_keywords.map((k) => '<span class="chip">' + esc(k) + '</span>').join('') + '</div>' : '')
      + '<div class="lc-act"><a class="btn sm" href="' + esc(it.permalink) + '" target="_blank" rel="noopener">' + esc(x.open) + ' ↗</a>'
      + (it.status === 'drafted' ? '<span class="chip st-converted">' + esc(x.drafted) + (it.post_id ? '' : pm ? ' · ' + esc(x.post) + ' #' + pm[1] : it.job?.status === 'queued' ? ' · …' : '') + '</span>' : '')
      + (it.post_id ? '<a class="btn sm primary" href="#/drafts?open=' + it.post_id + '">' + esc(L() === 'gu' ? 'ડ્રાફ્ટ ખોલો →' : 'Open in Drafts →') + '</a>' : '')
      + (ed && it.status === 'new' ? '<button class="btn sm" data-dis="' + it.id + '" data-to="dismissed">' + esc(x.dismiss) + '</button>' + (local ? '<button class="btn sm primary" data-make="' + it.id + '">' + esc(x.make) + '</button>' : '') : '')
      + (ed && it.status === 'dismissed' ? '<button class="btn sm" data-dis="' + it.id + '" data-to="new">' + esc(x.restore) + '</button>' : '') + '</div></div></article>';
  }

  return { render };
}
