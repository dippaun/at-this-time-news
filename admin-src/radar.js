// "Google Location Traffic" tab (find by Google location traffic): Kalavad local radar leads.
// Data: local_leads / local_radar_runs (Supabase, RLS: members read, editors change status). Written daily by .github/workflows/local-radar.yml.
// Map: Leaflet + OpenStreetMap tiles (no Google key in the browser). Source links stay internal to the admin; nothing here publishes.
// "Create draft" queues a lead_draft job: the pipeline writes the post through its normal path (validator, image chain, photo gate) as a draft only.
const TYPES = ['news', 'official', 'alert', 'video', 'place_new', 'place_closed', 'place_reopened', 'place_trending'];
const TX = {
  gu: { title: 'Google Location Traffic', sub: 'Google લોકેશન ટ્રાફિક — કાલાવડ શહેર અને તાલુકાના ગામોના સ્થળ ફેરફાર અને સ્થાનિક સમાચાર લીડ', type: 'પ્રકાર', village: 'ગામ', status: 'સ્થિતિ', from: 'થી', to: 'સુધી', all: 'બધા',
    place_new: 'નવું સ્થળ', place_closed: 'બંધ સ્થળ', place_reopened: 'ફરી શરૂ', place_trending: 'અચાનક વધુ રિવ્યૂ', news: 'સમાચાર', video: 'વીડિયો', alert: 'સત્તાવાર ચેતવણી', official: 'સરકારી સ્રોત',
    new: 'નવી', approved: 'મંજૂર', dismissed: 'રદ', converted: 'ડ્રાફ્ટ બન્યો', approve: 'મંજૂર', dismiss: 'રદ કરો', draft: 'ડ્રાફ્ટ બનાવો', source: 'સ્રોત', map: 'નકશો', score: 'સ્કોર',
    lastRun: 'છેલ્લો સ્કેન', calls: 'Google API કૉલ', none: 'કોઈ લીડ નથી', drafted: 'ડ્રાફ્ટ કતારમાં મોકલ્યું — પાઇપલાઇન આગલા રનમાં ડ્રાફ્ટ બનાવશે', more: 'વધુ', reviews: 'તાજા રિવ્યૂ', noPublish: 'અહીંથી કંઈ પ્રકાશિત થતું નથી; ડ્રાફ્ટ નિયમો લાગુ રહે છે.', baseline: 'બેઝલાઇન બતાવો', baselineChip: 'બેઝલાઇન (પહેલા સ્કેનમાં જ બંધ, તારીખ અજાણ)', shown: 'લીડ' },
  en: { title: 'Google Location Traffic', sub: 'Find by Google location traffic — place changes and local news leads from Kalavad town and taluka villages', type: 'Type', village: 'Village', status: 'Status', from: 'From', to: 'To', all: 'All',
    place_new: 'New place', place_closed: 'Closed place', place_reopened: 'Reopened', place_trending: 'Review spike', news: 'News', video: 'Video', alert: 'Official alert', official: 'Official (government)',
    new: 'New', approved: 'Approved', dismissed: 'Dismissed', converted: 'Draft created', approve: 'Approve', dismiss: 'Dismiss', draft: 'Create draft', source: 'Source', map: 'Map', score: 'Score',
    lastRun: 'Last scan', calls: 'Google API calls', none: 'No leads', drafted: 'Sent to the draft pipeline — the next pipeline run writes the draft', more: 'Load more', reviews: 'Latest reviews', noPublish: 'Nothing is published from here; the normal draft rules apply.', baseline: 'Show baseline', baselineChip: 'Baseline (already closed at first scan, date unknown)', shown: 'leads' },
};
let leafletP = null;
function loadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  return (leafletP ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = () => res(window.L); s.onerror = rej; document.head.appendChild(s);
  }));
}
const plain = (h) => { const d = document.createElement('div'); d.innerHTML = String(h || '').replace(/<[^>]*>?/g, ' '); return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
const COLORS = { place_new: '#16a34a', place_closed: '#dc2626', place_reopened: '#0ea5e9', place_trending: '#f59e0b', news: '#7c3aed', video: '#db2777', alert: '#b91c1c', official: '#0369a1' };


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

export function radarModule({ sb, $, $$, esc, toast, ic, can, L }) {
  const tx = () => TX[L()] || TX.en;
  const f = { type: '', village: '', status: 'new', from: '', to: '', baseline: false, limit: 60 };
  // news first, then alerts / videos / place changes; within that by score, then newest
  const RANK = { news: 0, official: 1, alert: 2, video: 3 };
  const ts = (l) => new Date(l.published_at || l.detected_at).getTime() || 0;
  const sortRows = (rows) => rows.sort((a, b) => (RANK[a.type] ?? 3) - (RANK[b.type] ?? 3) || b.score - a.score || ts(b) - ts(a));
  let map = null, layer = null;
  const hm = (d) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)) + ' IST' : '—');

  async function render(v) {
    const x = tx();
    const [{ data: run }, { data: vills }] = await Promise.all([
      sb.from('local_radar_runs').select('id, started_at, finished_at, google_enabled, calls, counts').neq('trigger', 'official-watch').order('id', { ascending: false }).limit(1).maybeSingle(),
      sb.from('local_leads').select('village').not('village', 'is', null).limit(2000),
    ]);
    const villages = [...new Set((vills || []).map((r) => r.village))].sort();
    const c = run?.calls || {};
    v.innerHTML = '<div class="panel radar-head"><div class="ph"><h3><small>GL</small>' + esc(x.title) + '</h3>' +
      '<span class="muted">' + esc(x.lastRun) + ': <b>' + esc(hm(run?.started_at)) + '</b>' + (run ? ' · ' + esc(x.calls) + ': <b>' + (Number(c.nearby || 0) + Number(c.details || 0)) + '</b>' + (run.google_enabled ? '' : ' (Google off)') : '') + '</span></div>' +
      '<p class="muted">' + esc(x.sub) + '. ' + esc(x.noPublish) + '</p></div>' +
      '<div class="toolbar radar-f">' +
      sel('rf-type', x.type, [['', x.all], ...TYPES.map((t) => [t, x[t]])], f.type) +
      sel('rf-village', x.village, [['', x.all], ...villages.map((n) => [n, n])], f.village) +
      sel('rf-status', x.status, [['', x.all], ...['new', 'approved', 'converted', 'dismissed'].map((s) => [s, x[s]])], f.status) +
      '<label class="rf"><span>' + esc(x.from) + '</span><input type="date" id="rf-from" value="' + esc(f.from) + '"></label>' +
      '<label class="rf"><span>' + esc(x.to) + '</span><input type="date" id="rf-to" value="' + esc(f.to) + '"></label>' +
      '<label class="rf rf-check"><span>' + esc(x.baseline) + '</span><input type="checkbox" id="rf-baseline"' + (f.baseline ? ' checked' : '') + '></label><span class="muted" id="rf-count"></span></div>' +
      '<div class="radar-grid"><div id="radar-list" class="radar-list"></div><div class="panel radar-mapw"><div id="radar-map" style="height:460px;border-radius:12px"></div></div></div>';
    $('#rf-baseline', v).addEventListener('change', (e) => { f.baseline = e.target.checked; f.limit = 60; load(v); });
    [['rf-type', 'type'], ['rf-village', 'village'], ['rf-status', 'status'], ['rf-from', 'from'], ['rf-to', 'to']].forEach(([id, k]) => $('#' + id, v).addEventListener('change', (e) => { f[k] = e.target.value; f.limit = 60; load(v); }));
    map = null;
    await load(v);
  }
  const sel = (id, lbl, opts, cur) => '<label class="rf"><span>' + esc(lbl) + '</span><select id="' + id + '">' + opts.map(([val, t]) => '<option value="' + esc(val) + '"' + (val === cur ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>';

  async function load(v) {
    if (!v || !v.isConnected) return; // view left (e.g. "Open in Drafts" clicked) before the refresh ran
    const x = tx();
    let q = sb.from('local_leads').select('*').order('score', { ascending: false }).order('detected_at', { ascending: false }).limit(2000);
    if (!f.baseline) q = q.eq('baseline', false);
    if (f.type) q = q.eq('type', f.type);
    if (f.village) q = q.eq('village', f.village);
    if (f.status) q = q.eq('status', f.status);
    if (f.from) q = q.gte('detected_at', f.from + 'T00:00:00+05:30');
    if (f.to) q = q.lte('detected_at', f.to + 'T23:59:59+05:30');
    const { data, error } = await q;
    const list = $('#radar-list', v); if (!list) return;
    if (error) { list.innerHTML = '<p class="muted">' + esc(error.message) + '</p>'; return; }
    const all = sortRows(data || []); const rows = all.slice(0, f.limit);
    const cnt = $('#rf-count', v); if (cnt) cnt.textContent = all.length + ' ' + x.shown;
    list.innerHTML = rows.length ? rows.map((l) => card(l, x)).join('') + (all.length > f.limit ? '<button class="btn" id="rf-more">' + esc(x.more) + '</button>' : '') : '<div class="panel"><p class="muted">' + esc(x.none) + '</p></div>';
    $('#rf-more', v)?.addEventListener('click', () => { f.limit += 60; load(v); });
    $$('[data-act]', list).forEach((b) => b.addEventListener('click', () => act(v, b.dataset.act, Number(b.dataset.id))));
    $$('[data-focus]', list).forEach((b) => b.addEventListener('click', () => { const l = rows.find((r) => r.id === Number(b.dataset.focus)); if (l?.lat && map) map.setView([l.lat, l.lng], 14); }));
    drawMap(rows).catch(() => { const m = $('#radar-map', v); if (m) m.innerHTML = '<p class="muted" style="padding:16px">Map could not load.</p>'; });
  }

  function card(l, x) {
    const rv = (l.meta?.reviews || []).filter((r) => r.text).slice(0, 2);
    return '<div class="panel lead-card" data-lead="' + l.id + '"><div class="lc-top"><span class="chip" style="background:' + (COLORS[l.type] || '#555') + ';color:#fff">' + esc(x[l.type] || l.type) + '</span>' +
      '<span class="muted">' + esc(l.village || '') + ' · ' + esc(hm(l.detected_at)) + '</span><span class="chip">' + esc(x.score) + ' ' + l.score + '</span><span class="chip st-' + esc(l.status) + '">' + esc(x[l.status] || l.status) + '</span>' + (l.baseline ? '<span class="chip st-baseline">' + esc(x.baselineChip) + '</span>' : '') + '</div>' +
      '<h4 class="lc-title">' + esc(l.title) + '</h4>' + (l.summary ? '<p class="muted lc-sum">' + esc(plain(l.summary).slice(0, 280)) + '</p>' : '') +
      (rv.length ? '<div class="lc-rv"><small>' + esc(x.reviews) + ' (Google)</small>' + rv.map((r) => '<blockquote>“' + esc(r.text.slice(0, 200)) + '” <small>— ' + (r.author_uri ? '<a href="' + esc(r.author_uri) + '" target="_blank" rel="noopener">' + esc(r.author) + '</a>' : esc(r.author)) + ', ' + esc(r.when) + '</small></blockquote>').join('') + '</div>' : '') +
      '<div class="lc-act">' + (l.source_url ? '<a class="btn sm" href="' + esc(l.source_url) + '" target="_blank" rel="noopener">' + esc(x.source) + (l.source_name ? ': ' + esc(l.source_name) : '') + '</a>' : '') +
      (l.maps_url && l.maps_url !== l.source_url ? '<a class="btn sm" href="' + esc(l.maps_url) + '" target="_blank" rel="noopener">Google Maps</a>' : '') +
      (l.lat ? '<button class="btn sm" data-focus="' + l.id + '">' + esc(x.map) + '</button>' : '') +
      (l.post_id ? '<a class="btn sm primary" href="#/drafts?open=' + l.post_id + '">' + esc(L() === 'gu' ? 'ડ્રાફ્ટ ખોલો →' : 'Open in Drafts →') + '</a>' : '') +
      (can.edit() && l.status !== 'converted' ? (l.status !== 'approved' ? '<button class="btn sm" data-act="approve" data-id="' + l.id + '">' + esc(x.approve) + '</button>' : '') +
        (l.status !== 'dismissed' ? '<button class="btn sm" data-act="dismiss" data-id="' + l.id + '">' + esc(x.dismiss) + '</button>' : '') +
        '<button class="btn sm primary" data-act="draft" data-id="' + l.id + '">' + esc(x.draft) + '</button>' : '') + '</div></div>';
  }

  async function act(v, a, id) {
    if (!can.edit()) return;
    const x = tx();
    if (a === 'draft') {
      const d = await instantDraft(sb, toast, L, 'lead', id, document.querySelector('[data-act="draft"][data-id="' + id + '"]'));
      if (!d) return;
    } else {
      const { error } = await sb.from('local_leads').update({ status: a === 'approve' ? 'approved' : 'dismissed' }).eq('id', id);
      if (error) return toast(error.message, 'err');
      toast(a === 'approve' ? x.approved : x.dismissed);
    }
    load(v);
  }

  async function drawMap(rows) {
    const Lf = await loadLeaflet();
    const el = document.getElementById('radar-map'); if (!el) return;
    if (!map || map.getContainer() !== el) {
      map = Lf.map(el, { scrollWheelZoom: false }).setView([22.2082, 70.3807], 11);
      Lf.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
      layer = Lf.layerGroup().addTo(map);
    }
    layer.clearLayers();
    const x = tx();
    for (const l of rows) if (l.lat && l.lng) Lf.circleMarker([l.lat, l.lng], { radius: 7, color: COLORS[l.type] || '#555', fillOpacity: 0.8, weight: 2 }).bindPopup('<b>' + esc(x[l.type] || l.type) + '</b><br>' + esc(l.title.slice(0, 120))).addTo(layer);
  }
  return { render };
}
