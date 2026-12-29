// "Google Location Traffic" tab (find by Google location traffic): Kalavad local radar leads.
// Data: local_leads / local_radar_runs (Supabase, RLS: members read, editors change status). Written daily by .github/workflows/local-radar.yml.
// Map: Leaflet + OpenStreetMap tiles (no Google key in the browser). Source links stay internal to the admin; nothing here publishes.
// "Create draft" queues a lead_draft job: the pipeline writes the post through its normal path (validator, image chain, photo gate) as a draft only.
import areaConfig from '../config/kalavad-areas.json';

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
const AREA_NAMES = Object.fromEntries(areaConfig.areas.map((a) => [a.en.trim().toLowerCase(), a.gu]));
const MAP_COLORS = { place_new: '#34d399', place_closed: '#fb7185', place_reopened: '#22d3ee', place_trending: '#fbbf24', news: '#a78bfa', video: '#f472b6', alert: '#ff6b5e', official: '#60a5fa' };
let leafletP = null;

function loadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  return (leafletP ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = () => res(window.L); s.onerror = (e) => { leafletP = null; s.remove(); rej(e); }; document.head.appendChild(s);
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
  let map = null, layer = null, lastFilterKey = '';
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
      '<div class="radar-grid rm-grid"><div id="radar-list" class="radar-list"></div><div class="panel radar-mapw rm-panel">' +
      '<div class="rm-head"><div class="rm-heading"><span class="rm-heading-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="m12 12 6-6"/></svg></span><div><h3>' + esc(tr('કાલાવડ તાલુકાનો સ્થાનિક પ્રવૃત્તિ નકશો', 'Kalavad taluka activity map')) + '</h3><p>' + esc(tr('સ્થાનિક સમાચાર અને સ્થળોની લીડ · સંગ્રહિત ડેટા', 'Local news and place leads · stored data')) + '</p></div></div>' +
      '<div class="rm-actions"><button type="button" id="rm-drag" aria-pressed="false">' + esc(tr('✥ નકશો ખસેડો', '✥ Move map')) + '</button><button type="button" id="rm-reset">' + esc(tr('આખો નકશો', 'Entire map')) + '</button></div></div>' +
      '<div class="rm-body"><div class="rm-main"><div class="rm-stage"><div id="radar-map"></div><div class="rm-texture" aria-hidden="true"></div></div><p class="rm-mobile-hint">' + esc(tr('પેજ સ્ક્રોલ કરવા ઉપર-નીચે સ્વાઇપ કરો. નકશો ખસેડવા «નકશો ખસેડો» દબાવો.', 'Swipe up or down to scroll the page. Tap Move map to pan.')) + '</p><div id="radar-legend" class="rm-legend"></div></div>' +
      '<aside id="radar-top" class="rm-side" aria-label="' + esc(tr('સૌથી વધુ સક્રિય સ્થળો', 'Top active locations')) + '"></aside></div></div></div>';
    $('#rf-baseline', v).addEventListener('change', (e) => { f.baseline = e.target.checked; f.limit = 60; load(v); });
    [['rf-type', 'type'], ['rf-village', 'village'], ['rf-status', 'status'], ['rf-from', 'from'], ['rf-to', 'to']].forEach(([id, k]) => $('#' + id, v).addEventListener('change', (e) => { f[k] = e.target.value; f.limit = 60; load(v); }));
    cancelFlight();
    if (mapObserver) { mapObserver.disconnect(); mapObserver = null; }
    if (map) map.remove();
    map = null; layer = null; fitted = false; lastFilterKey = '';
    selectedLocation = null; hoveredLocation = null; showAllLocations = false;
    await load(v);
  }
  const sel = (id, lbl, opts, cur) => '<label class="rf"><span>' + esc(lbl) + '</span><select id="' + id + '">' + opts.map(([val, t]) => '<option value="' + esc(val) + '"' + (val === cur ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>';

  async function load(v) {
    if (!v || !v.isConnected) return;
    const seq = ++loadSeq; // view left (e.g. "Open in Drafts" clicked) before the refresh ran
    const x = tx();
    let q = sb.from('local_leads').select('*').order('score', { ascending: false }).order('detected_at', { ascending: false }).limit(2000);
    if (!f.baseline) q = q.eq('baseline', false);
    if (f.type) q = q.eq('type', f.type);
    if (f.village) q = q.eq('village', f.village);
    if (f.status) q = q.eq('status', f.status);
    if (f.from) q = q.gte('detected_at', f.from + 'T00:00:00+05:30');
    if (f.to) q = q.lte('detected_at', f.to + 'T23:59:59+05:30');
    const { data, error } = await q;
    if (seq !== loadSeq || !v.isConnected) return;
    const list = $('#radar-list', v); if (!list) return;
    if (error) { list.innerHTML = '<p class="muted">' + esc(error.message) + '</p>'; clearMapData(error.message); return; }
    const all = sortRows(data || []); const rows = all.slice(0, f.limit);
    const cnt = $('#rf-count', v); if (cnt) cnt.textContent = all.length + ' ' + x.shown;
    list.innerHTML = rows.length ? rows.map((l) => card(l, x)).join('') + (all.length > f.limit ? '<button class="btn" id="rf-more">' + esc(x.more) + '</button>' : '') : '<div class="panel"><p class="muted">' + esc(x.none) + '</p></div>';
    $('#rf-more', v)?.addEventListener('click', () => { f.limit += 60; load(v); });
    $$('[data-act]', list).forEach((b) => b.addEventListener('click', () => act(v, b.dataset.act, Number(b.dataset.id))));
    $$('[data-focus]', list).forEach((b) => b.addEventListener('click', () => { const l = rows.find((r) => r.id === Number(b.dataset.focus)); const point = l && leadPoints.get(l.id);
    if (point && map) {
      flyToPoint(point, l);
      map.getContainer().scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    } }));
    drawMap(all, v, seq).catch(() => {
      if (seq !== loadSeq) return;
      const m = $('#radar-map', v);
      if (m) m.textContent = tr('નકશો લોડ થઈ શક્યો નથી.', 'Map could not load.');
    });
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

  let mapObserver = null, points = [], locations = [], leadPoints = new Map();
  let selectedLocation = null, hoveredLocation = null, currentRows = [];
  let loadSeq = 0, flightSeq = 0, flightCancel = null, fitted = false;
  const tr = (gu, en) => (L() === 'gu' ? gu : en);
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobileMap = () => window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;
  const validPoint = (l) => l.lat != null && l.lng != null && l.lat !== '' && l.lng !== '' && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng)) && Number(l.lat) !== 0 && Number(l.lng) !== 0 && Math.abs(Number(l.lat)) <= 90 && Math.abs(Number(l.lng)) <= 180;
  const placeName = (name) => {
    if (!name) return tr('સ્થળનું નામ નથી', 'Unnamed location');
    const gu = AREA_NAMES[String(name).trim().toLowerCase()];
    return L() === 'gu' && gu ? gu : String(name);
  };
  const locationKey = (l) => l.village ? 'v:' + String(l.village).trim().toLowerCase() : 'p:' + Number(l.lat) + ',' + Number(l.lng);
  const dominantType = (rows) => {
    const counts = new Map();
    rows.forEach((l) => counts.set(l.type, (counts.get(l.type) || 0) + 1));
    let best = rows[0]?.type || '', n = 0;
    counts.forEach((c, t) => { if (c > n) { best = t; n = c; } });
    return best;
  };
  const neon = (t) => MAP_COLORS[t] || '#94a3b8';
  const pointSize = (n) => n >= 7 ? 36 : n >= 4 ? 30 : n >= 2 ? 24 : 16;
  const safeUrl = (u) => { try { const a = new URL(u, location.href); return a.protocol === 'https:' || a.protocol === 'http:' ? a.href : ''; } catch { return ''; } };

  function syncHighlight() {
    const active = hoveredLocation ?? selectedLocation;
    points.forEach((p) => {
      const on = active != null && p.location === active;
      const el = p.marker.getElement();
      if (el) { el.classList.toggle('is-active', on); el.classList.toggle('is-dimmed', active != null && !on); }
      p.marker.setZIndexOffset(on ? 1000 : p.rows.length);
    });
    document.querySelectorAll('#radar-top [data-rm-loc]').forEach((b) => {
      const loc = locations[Number(b.dataset.rmLoc)];
      const on = !!loc && active === loc.key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(!!loc && selectedLocation === loc.key));
    });
  }

  function cancelFlight() {
    flightSeq++;
    if (flightCancel) { const c = flightCancel; flightCancel = null; c(); }
  }

  function flyToPoint(p, lead = null, wholeLocation = false) {
    if (!map || !p) return;
    cancelFlight();
    selectedLocation = p.location; hoveredLocation = null;
    points.forEach((q) => q.marker.closeTooltip());
    map.closePopup();
    if (lead) p.marker.setPopupContent(popupHTML(p, lead));
    else p.marker.setPopupContent(popupHTML(p, null, wholeLocation));
    const index = locations.findIndex((l) => l.key === p.location);
    if (index >= 8 && !showAllLocations) { showAllLocations = true; renderTop(); }
    syncHighlight();
    const side = document.getElementById('radar-top');
    const active = side?.querySelector('.rm-location.is-active');
    const scroller = side?.querySelector('.rm-locations');
    if (active && scroller && scroller.scrollHeight > scroller.clientHeight) {
      const a = active.getBoundingClientRect(), s = scroller.getBoundingClientRect();
      if (a.top < s.top) scroller.scrollTop -= s.top - a.top;
      else if (a.bottom > s.bottom) scroller.scrollTop += a.bottom - s.bottom;
    }
    const m = map, token = flightSeq;
    map.invalidateSize({ pan: false });
    const zoom = 14;
    if (reducedMotion()) { m.setView([p.lat, p.lng], zoom, { animate: false }); p.marker.openPopup(); return; }
    let timer;
    const cleanup = () => { clearTimeout(timer); m.off('moveend', finish); };
    const finish = () => {
      cleanup();
      if (token !== flightSeq || map !== m || !points.includes(p)) return;
      flightCancel = null;
      p.marker.openPopup();
    };
    flightCancel = cleanup;
    timer = setTimeout(() => {
      if (token === flightSeq && map === m && points.includes(p)) finish();
    }, 1400);
    m.flyTo([p.lat, p.lng], zoom, { duration: 0.9, easeLinearity: 0.25 });
    m.on('moveend', finish);
  }

  function popupHTML(p, lead = null, wholeLocation = false) {
    const x = tx();
    const loc = wholeLocation ? locations.find((l) => l.key === p.location) : null;
    const rows = loc ? loc.rows : lead ? [lead, ...p.rows.filter((l) => l.id !== lead.id)] : p.rows;
    return '<div class="rm-popup-body"><div class="rm-pop-head"><div><small>' + esc(tr('કાલાવડ તાલુકો', 'Kalavad taluka')) + '</small><strong>' + esc(placeName(p.rows[0].village)) + '</strong></div><span class="rm-count">' + rows.length + ' ' + esc(tr('લીડ', rows.length === 1 ? 'lead' : 'leads')) + '</span></div>' +
      rows.map((l) => {
        const src = safeUrl(l.source_url || '');
        return '<article class="rm-pop-item"><div class="rm-pop-type" style="--c:' + neon(l.type) + '"><i></i>' + esc(x[l.type] || l.type) + '<span>' + esc(x[l.status] || l.status || '') + '</span></div>' +
          '<b>' + esc(String(l.title || '').slice(0, 180)) + '</b><div class="rm-pop-meta">' + esc(hm(l.published_at || l.detected_at)) + ' · ' + esc(x.score) + ' ' + esc(l.score ?? 0) + '</div>' +
          (l.source_url && src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener">' + esc(x.source) + (l.source_name ? ': ' + esc(l.source_name) : '') + ' ↗</a>' : '') + '</article>';
      }).join('') + '</div>';
  }

  let showAllLocations = false;
  function renderTop() {
    const side = document.getElementById('radar-top'); if (!side) return;
    const mapped = locations.reduce((n, l) => n + l.rows.length, 0);
    const max = locations[0]?.rows.length || 1;
    const shown = showAllLocations ? locations : locations.slice(0, 8);
    const old = side.querySelector('.rm-locations')?.scrollTop || 0;
    side.innerHTML = '<div class="rm-side-head"><div><small>KALAVAD · LOCAL RADAR</small><h3>' + esc(tr('સૌથી વધુ સક્રિય સ્થળો', 'Top active locations')) + '</h3><p>' + esc(tr('હાલના ફિલ્ટરમાં લીડની સંખ્યા પ્રમાણે', 'Ranked by number of leads in current filters')) + '</p></div></div>' +
      '<div class="rm-summary"><div><b>' + mapped + '</b><span>' + esc(tr('નકશા પરની લીડ', 'Mapped leads')) + '</span></div><div><b>' + locations.length + '</b><span>' + esc(tr('સ્થળો', 'Locations')) + '</span></div></div>' +
      '<div class="rm-locations">' + (shown.length ? shown.map((loc, i) => {
        const c = neon(loc.type), x = tx();
        return '<button type="button" class="rm-location" data-rm-loc="' + i + '" style="--c:' + c + ';--delay:' + Math.min(i, 8) * 45 + 'ms" aria-pressed="false">' +
          '<span class="rm-rank">' + String(i + 1).padStart(2, '0') + '</span><span class="rm-loc-main"><span class="rm-loc-line"><b>' + esc(placeName(loc.name)) + '</b><span>' + loc.rows.length + ' ' + esc(tr('લીડ', loc.rows.length === 1 ? 'lead' : 'leads')) + '</span></span>' +
          '<span class="rm-bar"><i style="width:' + (loc.rows.length / max * 100).toFixed(1) + '%"></i></span>' +
          '<span class="rm-loc-sub"><i></i>' + esc(x[loc.type] || loc.type) + '<span>' + esc(Math.round(loc.rows.length / mapped * 100)) + '%</span></span></span></button>';
      }).join('') : '<p class="rm-empty">' + esc(tr('આ ફિલ્ટરમાં નકશા પર બતાવવા માટે કોઈ સ્થળ નથી.', 'No mapped locations match these filters.')) + '</p>') + '</div>' +
      (locations.length > 8 ? '<button type="button" class="rm-more" data-rm-more>' + esc(showAllLocations ? tr('ઓછા બતાવો', 'Show fewer') : tr('બધા ' + locations.length + ' સ્થળો બતાવો', 'Show all ' + locations.length + ' locations')) + '</button>' : '') +
      '<p class="rm-side-note">' + esc(tr('સ્થળ પસંદ કરો અને નકશા પર તેની વિગતો જુઓ.', 'Select a location to see its details on the map.')) +
      (currentRows.length > mapped ? ' ' + esc(tr((currentRows.length - mapped) + ' લીડના સ્થળાંક ઉપલબ્ધ નથી.', (currentRows.length - mapped) + ' leads have no coordinates.')) : '') + '</p>';
    const scroller = side.querySelector('.rm-locations'); if (scroller) scroller.scrollTop = old;
    side.querySelector('[data-rm-more]')?.addEventListener('click', () => { showAllLocations = !showAllLocations; hoveredLocation = null; renderTop(); syncHighlight(); });
    side.querySelectorAll('[data-rm-loc]').forEach((b) => {
      const loc = locations[Number(b.dataset.rmLoc)];
      b.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') { hoveredLocation = loc.key; syncHighlight(); } });
      b.addEventListener('pointerleave', () => { hoveredLocation = null; syncHighlight(); });
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) { hoveredLocation = loc.key; syncHighlight(); } });
      b.addEventListener('blur', () => { hoveredLocation = null; syncHighlight(); });
      b.addEventListener('click', () => {
        const ps = points.filter((p) => p.location === loc.key).sort((a, b) => b.rows.length - a.rows.length || ts(b.rows[0]) - ts(a.rows[0]));
        if (!ps.length || !map) return;
        flyToPoint(ps[0], null, true);
        if (mobileMap()) {
          const rect = map.getContainer().getBoundingClientRect();
          if (rect.top < 70 || rect.bottom > window.innerHeight) map.getContainer().scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        }
      });
    });
    syncHighlight();
  }

  function renderLegend() {
    const el = document.getElementById('radar-legend'); if (!el) return;
    const x = tx();
    const counts = new Map();
    currentRows.filter(validPoint).forEach((l) => counts.set(l.type, (counts.get(l.type) || 0) + 1));
    const types = [...TYPES, ...[...counts.keys()].filter((t) => !TYPES.includes(t))];
    el.innerHTML = '<div class="rm-legend-colors"><div class="rm-legend-title">' + esc(tr('માર્કરનો રંગ: લીડનો પ્રકાર', 'Marker color: lead type')) + '</div><div class="rm-legend-items">' +
      types.filter((t) => counts.has(t)).map((t) => '<span style="--c:' + neon(t) + '"><i></i>' + esc(x[t] || t) + ' <b>' + counts.get(t) + '</b></span>').join('') +
      '<details class="rm-all-colors"><summary>' + esc(tr('બધા રંગ', 'All colors')) + '</summary><div>' + TYPES.map((t) => '<span style="--c:' + neon(t) + '"><i></i>' + esc(x[t] || t) + ' <b>' + (counts.get(t) || 0) + '</b></span>').join('') + '</div></details></div></div>' +
      '<div class="rm-legend-size"><div class="rm-legend-title">' + esc(tr('માર્કરનું કદ: તે જ બિંદુ પરની લીડ', 'Marker size: leads at the same point')) + '</div><div>' +
      [[1, '1'], [2, '2–3'], [4, '4–6'], [7, '7+']].map(([n, label]) => '<span><i style="--s:' + Math.round(pointSize(n) * 0.62) + 'px"></i>' + label + '</span>').join('') +
      '</div></div><p class="rm-legend-note">' + esc(tr('એક જ બિંદુ પર અલગ પ્રકારની લીડ હોય તો વધુ સંખ્યાવાળા પ્રકારનો રંગ દેખાય છે. બાજુની યાદીમાં પ્રગતિ પટ્ટી સૌથી વધુ લીડવાળા સ્થળ સાથે સરખામણી કરે છે.', 'Mixed markers use the most frequent type. Side-panel bars compare each location with the location that has the most leads.')) + '</p>';
  }

  function resetMapView(animate = true) {
    if (!map) return;
    cancelFlight(); map.closePopup();
    selectedLocation = null; hoveredLocation = null; syncHighlight();
    const motion = animate && !reducedMotion();
    map.invalidateSize({ pan: false });
    if (!points.length) {
      if (motion) map.flyTo([22.2082, 70.3807], 11, { duration: 0.8 });
      else map.setView([22.2082, 70.3807], 11, { animate: false });
      return;
    }
    const bounds = window.L.latLngBounds(points.map((p) => [p.lat, p.lng]));
    bounds.extend([22.2082, 70.3807]);
    const opts = { paddingTopLeft: [36, 48], paddingBottomRight: [36, 44], maxZoom: 13 };
    if (motion) map.flyToBounds(bounds, { ...opts, duration: 0.85 });
    else map.fitBounds(bounds, { ...opts, animate: false });
  }

  function clearMapData(message = '') {
    cancelFlight();
    if (map) map.closePopup();
    layer?.clearLayers();
    points = []; locations = []; leadPoints = new Map(); currentRows = [];
    selectedLocation = null; hoveredLocation = null;
    renderTop(); renderLegend();
    if (message) {
      const side = document.getElementById('radar-top');
      const empty = side?.querySelector('.rm-empty');
      if (empty) empty.textContent = message;
    }
  }

  async function drawMap(rows, v, seq) {
    const Lf = await loadLeaflet();
    if (seq !== loadSeq || !v.isConnected) return;
    const el = $('#radar-map', v); if (!el) return;
    if (!map || map.getContainer() !== el) {
      if (mapObserver) mapObserver.disconnect();
      if (map) { cancelFlight(); map.remove(); }
      layer = null;
      const touch = mobileMap();
      map = Lf.map(el, {
        scrollWheelZoom: false, zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5,
        zoomAnimation: !reducedMotion(), fadeAnimation: !reducedMotion(), markerZoomAnimation: !reducedMotion(),
        inertia: !reducedMotion(), inertiaDeceleration: 2600, dragging: !touch, touchZoom: true,
        doubleClickZoom: true, keyboard: true, minZoom: 7, maxZoom: 18
      }).setView([22.2082, 70.3807], 11);
      Lf.control.zoom({ position: 'topright', zoomInTitle: tr('મોટું કરો', 'Zoom in'), zoomOutTitle: tr('નાનું કરો', 'Zoom out') }).addTo(map);
      Lf.control.scale({ position: 'bottomleft', imperial: false, metric: true, maxWidth: 90 }).addTo(map);
      Lf.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18, className: 'rm-dark-tile',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
      }).addTo(map);
      layer = Lf.layerGroup().addTo(map);
      fitted = false;
      const thisMap = map;
      map.on('click', () => { selectedLocation = null; hoveredLocation = null; syncHighlight(); });
      map.on('dragstart', () => cancelFlight());
      map.on('popupopen', () => el.classList.add('rm-has-popup'));
      map.on('popupclose', () => el.classList.remove('rm-has-popup'));
      el.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        if (reducedMotion()) thisMap.setZoomAround(thisMap.mouseEventToContainerPoint(e), thisMap.getZoom() + (e.deltaY < 0 ? 0.5 : -0.5), { animate: false });
        else thisMap.setZoomAround(thisMap.mouseEventToContainerPoint(e), thisMap.getZoom() + (e.deltaY < 0 ? 0.5 : -0.5));
      }, { passive: false });
      const reset = $('#rm-reset', v);
      reset?.addEventListener('click', () => resetMapView(true));
      const toggle = $('#rm-drag', v);
      const setDragging = (on) => {
        if (on) thisMap.dragging.enable(); else thisMap.dragging.disable();
        el.classList.toggle('rm-scroll-page', !on);
        if (toggle) {
          toggle.setAttribute('aria-pressed', String(on));
          toggle.textContent = on ? tr('✓ નકશો ખસેડવું ચાલુ', '✓ Map dragging on') : tr('✥ નકશો ખસેડો', '✥ Move map');
        }
      };
      setDragging(!touch);
      toggle?.addEventListener('click', () => setDragging(!thisMap.dragging.enabled()));
      let previousTouch = touch;
      if (window.ResizeObserver) {
        mapObserver = new ResizeObserver(() => {
          if (!el.isConnected) { mapObserver?.disconnect(); return; }
          thisMap.invalidateSize({ pan: false });
          const nowTouch = mobileMap();
          if (nowTouch !== previousTouch) { previousTouch = nowTouch; setDragging(!nowTouch); }
        });
        mapObserver.observe(el);
      }
    }
    cancelFlight();
    map.closePopup();
    layer.clearLayers();
    points = []; locations = []; leadPoints = new Map();
    currentRows = rows;
    const pointMap = new Map(), locMap = new Map();
    for (const l of rows) {
      if (!validPoint(l)) continue;
      const lat = Number(l.lat), lng = Number(l.lng), lk = locationKey(l);
      const pk = lat + ',' + lng + '|' + lk;
      if (!pointMap.has(pk)) pointMap.set(pk, { lat, lng, location: lk, rows: [] });
      const p = pointMap.get(pk); p.rows.push(l); leadPoints.set(l.id, p);
      if (!locMap.has(lk)) locMap.set(lk, { key: lk, name: l.village || '', rows: [] });
      locMap.get(lk).rows.push(l);
    }
    points = [...pointMap.values()];
    locations = [...locMap.values()].map((l) => ({ ...l, type: dominantType(l.rows), score: l.rows.reduce((n, r) => n + (Number(r.score) || 0), 0), latest: Math.max(...l.rows.map(ts)) }));
    locations.sort((a, b) => b.rows.length - a.rows.length || b.score - a.score || b.latest - a.latest || a.name.localeCompare(b.name));
    if (!locMap.has(selectedLocation)) selectedLocation = null;
    hoveredLocation = null;
    const x = tx();
    points.forEach((p, i) => {
      const type = dominantType(p.rows), size = pointSize(p.rows.length);
      const icon = Lf.divIcon({
        className: 'rm-marker',
        html: '<span class="rm-halo" aria-hidden="true"></span><span class="rm-ring" aria-hidden="true"></span><span class="rm-ring rm-ring-2" aria-hidden="true"></span><span class="rm-core">' + (p.rows.length > 1 ? esc(p.rows.length) : '') + '</span>',
        iconSize: [44, 44], iconAnchor: [22, 22], popupAnchor: [0, -size / 2 - 2], tooltipAnchor: [0, -size / 2 - 5]
      });
      const marker = Lf.marker([p.lat, p.lng], { icon, keyboard: true, riseOnHover: true, zIndexOffset: p.rows.length });
      marker.bindPopup(popupHTML(p), {
        className: 'rm-popup', maxWidth: Math.min(310, Math.max(220, el.clientWidth - 55)), minWidth: Math.min(220, Math.max(180, el.clientWidth - 90)),
        maxHeight: Math.max(140, Math.min(245, el.clientHeight - 125)), autoPanPaddingTopLeft: [12, 16], autoPanPaddingBottomRight: [12, 32], closeButton: true
      });
      if (!mobileMap()) marker.bindTooltip('<div class="rm-tip"><b>' + esc(placeName(p.rows[0].village)) + '</b><span style="--c:' + neon(type) + '"><i></i>' + esc(x[type] || type) + ' · ' + p.rows.length + ' ' + esc(tr('લીડ', p.rows.length === 1 ? 'lead' : 'leads')) + '</span><p>' + esc(String(p.rows[0].title || '').slice(0, 110)) + '</p></div>', { className: 'rm-tooltip', direction: 'top', opacity: 1 });
      marker.addTo(layer);
      const node = marker.getElement();
      if (node) {
        node.style.setProperty('--c', neon(type));
        node.style.setProperty('--s', size + 'px');
        node.style.setProperty('--delay', (-((i * 0.37) % 2.8)).toFixed(2) + 's');
        node.setAttribute('aria-label', placeName(p.rows[0].village) + ' — ' + p.rows.length + ' ' + tr('લીડ', 'leads'));
        node.setAttribute('role', 'button');
      }
      p.marker = marker;
      marker.on('mouseover', () => { if (!mobileMap()) { hoveredLocation = p.location; if (marker.isPopupOpen()) marker.closeTooltip(); syncHighlight(); } });
      marker.on('mouseout', () => { hoveredLocation = null; syncHighlight(); });
      marker.on('popupopen', () => {
        marker.closeTooltip();
        selectedLocation = p.location; syncHighlight();
        const close = marker.getPopup()?.getElement()?.querySelector('.leaflet-popup-close-button');
        if (close) { close.setAttribute('aria-label', tr('બંધ કરો', 'Close popup')); close.setAttribute('title', tr('બંધ કરો', 'Close popup')); }
        const side = $('#radar-top', v);
        let li = locations.findIndex((l) => l.key === p.location);
        if (li >= 8 && !showAllLocations) { showAllLocations = true; renderTop(); }
        const active = side?.querySelector('[data-rm-loc="' + li + '"]');
        const scroller = side?.querySelector('.rm-locations');
        if (active && scroller && scroller.scrollHeight > scroller.clientHeight) {
          const a = active.getBoundingClientRect(), s = scroller.getBoundingClientRect();
          if (a.top < s.top) scroller.scrollTop -= s.top - a.top;
          else if (a.bottom > s.bottom) scroller.scrollTop += a.bottom - s.bottom;
        }
      });
      marker.on('click', () => {
        flyToPoint(p);
      });
      marker.on('popupclose', () => { marker.setPopupContent(popupHTML(p)); });
    });
    renderTop(); renderLegend(); syncHighlight();
    const filterKey = JSON.stringify([f.type, f.village, f.status, f.from, f.to, f.baseline]);
    if (!fitted || filterKey !== lastFilterKey) resetMapView(fitted);
    fitted = true; lastFilterKey = filterKey;
  }
  return { render };
}
