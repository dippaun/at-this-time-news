// Live-data status bar: Refetch button + "last updated", newest story / last scraper run, and the "no new news" / "scraper down" popup.
// Data: stories.fetched_at (first time the pipeline saw a story), discovery_runs (one row per discovery run), sync_runs (every push), app_settings.pipeline.noNewsMinutes.
const DEFAULT_MIN = 30, SCRAPER_DOWN_MIN = 20, SNOOZE_MS = 15 * 60e3;
const TX = {
  gu: { refetch: 'રિફ્રેશ', refetching: 'લાવી રહ્યા છીએ…', upd: 'છેલ્લે અપડેટ', story: 'નવીનતમ સમાચાર મળ્યા', run: 'સ્ક્રેપર રન', ago: 'પહેલાં', none: 'હજુ નથી', newN: 'નવા', ok: 'ચાલુ', down: 'બંધ?',
    noNews: (m) => 'છેલ્લી ' + m + ' મિનિટમાં કોઈ નવા સમાચાર નથી', noNewsEn: (m) => 'No new news updated in the last ' + m + ' minutes',
    lastStory: 'છેલ્લો સમાચાર', lastRun: 'છેલ્લો સ્ક્રેપર રન', scraperOk: 'સ્ક્રેપર ચાલુ છે — નવા સમાચાર આવતાં જ દેખાશે', dis: 'સમજ્યો (15 મિનિટ છુપાવો)', again: 'હમણાં રિફ્રેશ',
    downT: 'સ્ક્રેપર બંધ લાગે છે', downB: (m) => 'છેલ્લો રન ' + m + ' મિનિટ પહેલાં હતો. લાઇવ ડેટા આવતો નથી.', downBar: 'સ્ક્રેપર બંધ લાગે છે — લાઇવ ડેટા નથી',
    runs: 'ડિસ્કવરી રન', time: 'સમય', status: 'સ્થિતિ', fetched: 'મળ્યા', newS: 'નવા સમાચાર', newK: 'કાલાવડ', posts: 'પોસ્ટ', gap: 'ગાળો', cad: 'સરેરાશ ગાળો', min: 'મિનિટ', noRuns: 'હજુ કોઈ રન નોંધાયો નથી', thr: 'કોઈ નવા સમાચાર નહીં તો ચેતવણી (મિનિટ)' },
  en: { refetch: 'Refetch', refetching: 'Fetching…', upd: 'Last updated', story: 'Newest story fetched', run: 'Scraper run', ago: 'ago', none: 'none yet', newN: 'new', ok: 'running', down: 'down?',
    noNews: (m) => 'No new news in the last ' + m + ' minutes', noNewsEn: (m) => 'No new news updated (last ' + m + ' min)',
    lastStory: 'Last story', lastRun: 'Last scraper run', scraperOk: 'The scraper is running — new stories appear as soon as they arrive', dis: 'Got it (hide 15 min)', again: 'Refetch now',
    downT: 'Scraper looks down', downB: (m) => 'The last run was ' + m + ' min ago. Live data is not coming in.', downBar: 'Scraper looks down — no live data',
    runs: 'Discovery runs', time: 'Time', status: 'Status', fetched: 'Fetched', newS: 'New stories', newK: 'Kalavad', posts: 'Posts', gap: 'Gap', cad: 'Average gap', min: 'min', noRuns: 'No run recorded yet', thr: 'Warn when no new news for (minutes)' },
};
const hms = (d) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(d)) + ' IST' : '—');
const hm = (d) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)) + ' IST' : '—');
const minsAgo = (d) => (d ? Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000)) : null);
const human = (m) => (m === null ? '—' : m < 1 ? '<1m' : m < 90 ? m + 'm' : m < 2880 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd');

export function liveModule({ sb, $, $$, esc, ic, L, onRefetch, timers }) {
  const tx = () => TX[L()] || TX.en;
  const st = { story: null, run: null, sync: null, thr: DEFAULT_MIN, thrAt: 0, busy: false, updated: null, snoozeUntil: 0, lastKey: '' };

  const barHTML = () => {
    const x = tx();
    return '<div class="livebar" id="livebar"><button class="btn sm" id="lv-refetch" type="button" title="' + esc(x.refetch) + '">' + ic('refresh') + '<span>' + esc(x.refetch) + '</span></button>' +
      '<div class="lv-i"><small>' + esc(x.upd) + '</small><b id="lv-upd">—</b></div>' +
      '<div class="lv-i"><small>' + esc(x.story) + '</small><b id="lv-story">—</b></div>' +
      '<div class="lv-i"><small>' + esc(x.run) + '</small><b id="lv-run">—</b></div>' +
      '<div class="lv-warn" id="lv-warn" hidden></div></div>';
  };

  async function threshold(force) {
    if (!force && Date.now() - st.thrAt < 30000) return st.thr;
    const { data } = await sb.from('app_settings').select('value').eq('key', 'pipeline').maybeSingle();
    const v = Number(data?.value?.noNewsMinutes);
    st.thr = v >= 1 && v <= 10080 ? v : DEFAULT_MIN; st.thrAt = Date.now(); return st.thr;
  }

  async function load(force) {
    const [a, b, c] = await Promise.all([
      sb.from('stories').select('id,title,fetched_at,published_at').eq('kalavad', true).order('fetched_at', { ascending: false }).limit(1),
      sb.from('discovery_runs').select('id,started_at,finished_at,status,new_stories,new_kalavad,new_posts').order('started_at', { ascending: false }).limit(1),
      sb.from('sync_runs').select('at').order('at', { ascending: false }).limit(1),
    ]);
    st.story = a.data?.[0] || null; st.run = b.data?.[0] || null; st.sync = c.data?.[0]?.at || null;
    await threshold(force);
  }

  const lastActivity = () => { const t = [st.run?.finished_at, st.run?.started_at, st.sync].filter(Boolean).map((d) => new Date(d).getTime()); return t.length ? new Date(Math.max(...t)).toISOString() : null; };

  function paint() {
    const x = tx(); if (!$('#livebar')) return;
    const sm = minsAgo(st.story?.fetched_at), rm = minsAgo(lastActivity());
    const down = rm !== null && rm > SCRAPER_DOWN_MIN;
    $('#lv-upd').textContent = hms(st.updated);
    $('#lv-story').innerHTML = st.story ? '<i class="dot-live ' + (sm !== null && sm <= st.thr ? 'g' : 'a') + '"></i>' + esc(hm(st.story.fetched_at)) + ' <em>(' + esc(human(sm)) + ' ' + esc(x.ago) + ')</em>' : esc(x.none);
    $('#lv-story').title = st.story?.title || '';
    $('#lv-run').innerHTML = rm === null ? esc(x.none) : '<i class="dot-live ' + (down ? '' : 'g') + '"></i>' + esc(hms(lastActivity())) + ' <em>(' + esc(human(rm)) + ' ' + esc(x.ago) + (st.run ? ' · +' + (st.run.new_kalavad || 0) + ' ' + esc(x.newN) : '') + ') · ' + esc(down ? x.down : x.ok) + '</em>';
    const w = $('#lv-warn'); w.hidden = !down; w.textContent = down ? '⚠ ' + x.downBar : '';
    document.body.classList.toggle('scraper-down', down);
  }

  function popup(kind, html) {
    $('#lv-pop')?.remove();
    const x = tx(); const el = document.createElement('div'); el.id = 'lv-pop'; el.className = 'lv-pop ' + kind; el.setAttribute('role', 'alertdialog');
    el.innerHTML = '<div class="lv-card"><div class="lv-ic">' + (kind === 'red' ? '⚠' : 'ℹ') + '</div>' + html + '<div class="lv-act"><button class="btn" id="lv-dis" type="button">' + esc(x.dis) + '</button><button class="btn primary" id="lv-again" type="button">' + ic('refresh') + ' ' + esc(x.again) + '</button></div></div>';
    document.body.appendChild(el);
    $('#lv-dis', el).addEventListener('click', () => { st.snoozeUntil = Date.now() + SNOOZE_MS; el.remove(); });
    $('#lv-again', el).addEventListener('click', () => { el.remove(); refetch(); });
  }

  function alerts() {
    const x = tx(), sm = minsAgo(st.story?.fetched_at), rm = minsAgo(lastActivity());
    const down = rm !== null && rm > SCRAPER_DOWN_MIN, quiet = sm !== null && sm > st.thr;
    const key = down ? 'down' : quiet ? 'quiet' : '';
    if (!key) { $('#lv-pop')?.remove(); st.lastKey = ''; return; }
    if (Date.now() < st.snoozeUntil && st.lastKey === key) return;      // dismissed: stay quiet for 15 min
    if ($('#lv-pop') && st.lastKey === key) return;
    st.lastKey = key; st.snoozeUntil = 0;
    if (down) popup('red', '<h3>' + esc(x.downT) + '</h3><p>' + esc(x.downB(rm)) + '</p><dl><dt>' + esc(x.lastRun) + '</dt><dd>' + esc(hms(lastActivity())) + '</dd><dt>' + esc(x.lastStory) + '</dt><dd>' + esc(hm(st.story?.fetched_at)) + '</dd></dl>');
    else popup('amber', '<h3>' + esc(x.noNews(st.thr)) + '</h3><p>' + esc(x.noNewsEn(st.thr)) + '</p><dl><dt>' + esc(x.lastStory) + '</dt><dd>' + esc(hm(st.story?.fetched_at)) + ' (' + esc(human(sm)) + ' ' + esc(x.ago) + ')</dd><dt>' + esc(x.lastRun) + '</dt><dd>' + esc(hms(lastActivity())) + ' (' + esc(human(rm)) + ' ' + esc(x.ago) + ')</dd></dl><p class="lv-ok">' + esc(x.scraperOk) + '</p>');
  }

  async function check(force) { try { await load(force); st.updated = new Date().toISOString(); paint(); alerts(); } catch (e) { console.warn('live check', e); } }
  async function refetch() {
    if (st.busy) return; st.busy = true; const b = $('#lv-refetch'); b?.classList.add('spin'); if (b) { b.disabled = true; $('span', b).textContent = tx().refetching; }
    try { await Promise.allSettled([onRefetch(), check(true)]); } finally { st.busy = false; const b2 = $('#lv-refetch'); if (b2) { b2.classList.remove('spin'); b2.disabled = false; $('span', b2).textContent = tx().refetch; } paint(); }
  }
  function mount() {
    $('#lv-refetch')?.addEventListener('click', () => refetch());
    check(true); timers.push(setInterval(() => check(false), 60000));
    window.addEventListener('att-live-recheck', () => check(true));
  }

  /** Watcher tab: one row per discovery run (time, status, new stories) + the real cadence. */
  async function discoveryPanel(v, live) {
    const { data } = await sb.from('discovery_runs').select('*').order('started_at', { ascending: false }).limit(24); if (!live()) return;
    const x = tx(), R = data || []; $('#disc', v)?.remove();
    const gaps = R.slice(0, -1).map((r, i) => (new Date(r.started_at) - new Date(R[i + 1].started_at)) / 60000);
    const avg = gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null;
    const rows = R.map((r, i) => '<tr><td>' + esc(hms(r.started_at)) + '</td><td><span class="chip ' + (r.status === 'ok' ? 'st-approved' : 'st-rejected') + '">' + esc(r.status) + '</span></td><td>' + esc(r.fetched) + '</td><td>' + esc(r.new_stories) + '</td><td>' + esc(r.new_kalavad) + '</td><td>' + esc(r.new_posts) + '</td><td>' + (gaps[i] != null ? Math.round(gaps[i]) + ' ' + esc(x.min) : '') + '</td><td>' + (r.gh_run ? '<a class="link" target="_blank" rel="noopener" href="https://github.com/dippaun/at-this-time-news/actions/runs/' + esc(r.gh_run) + '">#' + esc(r.gh_run) + '</a>' : '') + '</td></tr>').join('');
    const el = document.createElement('div'); el.id = 'disc'; el.className = 'panel brk';
    el.innerHTML = '<div class="ph"><h3><small>00</small>' + esc(x.runs) + '</h3><span class="muted small">' + (avg !== null ? esc(x.cad) + ': ' + avg + ' ' + esc(x.min) : '') + '</span></div>' +
      (R.length ? '<div class="tblwrap"><table class="tbl"><thead><tr><th>' + esc(x.time) + '</th><th>' + esc(x.status) + '</th><th>' + esc(x.fetched) + '</th><th>' + esc(x.newS) + '</th><th>' + esc(x.newK) + '</th><th>' + esc(x.posts) + '</th><th>' + esc(x.gap) + '</th><th>GitHub</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty">' + esc(x.noRuns) + '</div>');
    v.prepend(el);
  }
  const thresholdField = (value, dis) => '<label><span class="lt">' + esc(tx().thr) + '</span><input name="noNewsMinutes" type="number" min="1" max="10080" value="' + esc(value ?? DEFAULT_MIN) + '" ' + (dis || '') + '></label>';
  return { barHTML, mount, check, refetch, discoveryPanel, thresholdField };
}
