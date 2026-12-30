import { decodeNewsText } from '../lib/html-entities.mjs';
// Manual Instagram upload for Kalavad Admin, published by the GitHub Actions Instagram uploader.
// Opens a confirmation modal. Only after the editor ticks the consent box and clicks Publish does Admin record a
// confirmed request (RPC public.ig_request_publish -> public.ig_publish_requests). The GitHub worker publishes it with
// the GitHub secrets and writes back queued / publishing / published / failed. The browser never holds Instagram tokens.
// Readiness comes from public.ig_uploader_status, written only by the GitHub worker.

const ERR = {
  gu: {
    protected_promo: 'આ પ્રોમો Instagram પર પ્રકાશિત કરી શકાતો નથી',
    already_published: 'આ પહેલેથી Instagram પર પ્રકાશિત છે',
    post_not_approved: 'પહેલા પોસ્ટ મંજૂર કરો',
    post_inactive: 'આ પોસ્ટ નિષ્ક્રિય છે',
    post_not_found: 'પોસ્ટ મળી નથી',
    reel_not_found: 'રીલ મળી નથી',
    reel_has_no_video: 'રીલનો વીડિયો ઉપલબ્ધ નથી',
    confirmation_required: 'પહેલા પુષ્ટિ બૉક્સ પસંદ કરો',
    caption_empty: 'કૅપ્શન ખાલી છે',
    editors_only: 'આ માટે એડિટર કે એડમિન રોલ જોઈએ',
  },
  en: {
    protected_promo: 'This promo cannot be published to Instagram',
    already_published: 'Already published to Instagram',
    post_not_approved: 'Approve the post first',
    post_inactive: 'This post is inactive',
    post_not_found: 'Post not found',
    reel_not_found: 'Reel not found',
    reel_has_no_video: 'The reel has no video',
    confirmation_required: 'Tick the confirmation box first',
    caption_empty: 'Caption is empty',
    editors_only: 'Needs the editor or admin role',
  },
};

export function instagramPublish({ sb, $, esc, toast, ic, can, L, supabaseUrl, publishableKey }) {
  const tx = () => (L() === 'gu' ? GU : EN);
  const GU = {
    title: 'Instagram પર અપલોડ', locked: 'કનેક્ટ નથી', live: 'લાઇવ', blocked: 'Meta બ્લૉક', stale: 'વર્કર સંપર્ક જૂનો',
    lead: 'કંઈ પણ આપમેળે અપલોડ થતું નથી. પુષ્ટિ પછી જ વિનંતી નોંધાય છે અને GitHub અપલોડર તેને પ્રકાશિત કરે છે.',
    check: (acct) => `હું પુષ્ટિ કરું છું કે આ ${acct} પર અપલોડ કરવું છે`,
    acctIg: 'Instagram',
    copy: 'કૅપ્શન કૉપિ', copied: 'કૅપ્શન કૉપિ થયું', dry: 'ડ્રાય-રન ટેસ્ટ', publish: 'Instagram પર પ્રકાશિત કરો',
    close: 'બંધ', needEdit: 'આ માટે એડિટર કે એડમિન રોલ જોઈએ',
    needSave: 'પહેલા પોસ્ટ સેવ કરો, પછી Instagram પર અપલોડ કરો', emptyCap: 'કૅપ્શન ખાલી છે',
    dryOk: 'ડ્રાય-રન: કંઈ નોંધાયું નથી અને Meta ને કોઈ કૉલ નથી.', liveOk: 'Instagram પર પ્રકાશિત થયું',
    already: 'આ પહેલેથી Instagram પર પ્રકાશિત છે', working: 'તપાસ ચાલુ છે…', slide1: 'સ્લાઇડ 1', slide2: 'સ્લાઇડ 2',
    reel: 'રીલ વીડિયો', caption: 'કૅપ્શન',
    connected: 'GitHub Instagram અપલોડર કનેક્ટેડ છે', notConnected: 'GitHub Instagram અપલોડર હજુ કનેક્ટેડ નથી',
    metaBlocked: 'Meta એ છેલ્લી તપાસમાં ભૂલ આપી', checked: 'છેલ્લી તપાસ', never: 'હજુ તપાસ થઈ નથી',
    queued: 'કતારમાં છે — GitHub અપલોડર ટૂંક સમયમાં શરૂ કરશે', publishing: 'GitHub અપલોડર પ્રકાશિત કરી રહ્યું છે…',
    failed: 'પ્રકાશિત થયું નથી', cancelled: 'વિનંતી રદ થઈ', dup: 'આ માટે વિનંતી પહેલેથી કતારમાં છે',
    staleNote: 'GitHub વર્કરે 6 કલાકથી સ્થિતિ નોંધી નથી',
  };
  const EN = {
    title: 'Upload to Instagram', locked: 'Not connected', live: 'Live', blocked: 'Meta blocked', stale: 'Worker check stale',
    lead: 'Nothing uploads automatically. Only after you confirm is a request recorded, and the GitHub uploader publishes it.',
    check: (acct) => `I confirm I want to upload this to ${acct}`,
    acctIg: 'Instagram',
    copy: 'Copy Caption', copied: 'Caption copied', dry: 'Run dry-run test', publish: 'Publish to Instagram',
    close: 'Close', needEdit: 'Needs the editor or admin role',
    needSave: 'Save the post first, then upload to Instagram', emptyCap: 'Caption is empty',
    dryOk: 'Dry-run: nothing was recorded and no Meta API call was made.', liveOk: 'Published to Instagram',
    already: 'Already published to Instagram', working: 'Checking…', slide1: 'Slide 1', slide2: 'Slide 2',
    reel: 'Reel video', caption: 'Caption',
    connected: 'GitHub Instagram uploader is connected', notConnected: 'GitHub Instagram uploader is not connected yet',
    metaBlocked: 'Meta returned an error on the last check', checked: 'Last checked', never: 'Not checked yet',
    queued: 'Queued — the GitHub uploader will start shortly', publishing: 'The GitHub uploader is publishing…',
    failed: 'Not published', cancelled: 'Request cancelled', dup: 'A request for this is already queued',
    staleNote: 'The GitHub worker has not reported status for 6 hours',
  };

  const acct = (st) => (st?.username ? '@' + String(st.username).replace(/^@/, '') : tx().acctIg);
  const fmtTime = (iso) => { try { return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' }) + ' IST'; } catch { return ''; } };

  async function copyText(str) {
    try { await navigator.clipboard.writeText(str); return true; } catch {
      const ta = document.createElement('textarea'); ta.value = str; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    }
  }

  /** Readiness of the GitHub uploader (non-secret). */
  async function status() {
    const { data, error } = await sb.from('ig_uploader_status').select('*').eq('id', 1).maybeSingle();
    if (error) throw new Error(error.message);
    const st = data || {};
    const checked = st.last_checked ? Date.parse(st.last_checked) : 0;
    const fresh = checked > 0 && Date.now() - checked < 6 * 3600 * 1000;
    const connected = !!st.connected && fresh;
    return { ...st, connected, github_connected: !!st.connected, stale: !!st.connected && !fresh, configured: connected, blocked: st.meta_ok === false };
  }

  async function call(body) {
    // Kept for the settings panel: { action: 'status' } reads the GitHub uploader readiness.
    if (!body || body.action === 'status') return status();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) throw Object.assign(new Error('signin'), { code: 401 });
    const r = await fetch(`${supabaseUrl}/functions/v1/instagram-publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}`, apikey: publishableKey },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { code: r.status, body: j });
    return j;
  }

  function host() {
    let el = document.getElementById('ig-modal');
    if (!el) { el = document.createElement('div'); el.id = 'ig-modal'; document.body.appendChild(el); }
    return el;
  }

  let pollTimer = null;
  function close() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    const el = document.getElementById('ig-modal');
    if (el) el.innerHTML = '';
    if (!document.querySelector('#modal .sheet')) document.body.classList.remove('noscroll');
  }

  function isOpen() { return !!document.querySelector('#ig-modal .igm'); }

  function mediaHtml(preview, x) {
    if (preview?.kind === 'reel' || preview?.video_url) {
      return `<div class="igm-media">${preview.video_url ? `<video src="${esc(preview.video_url)}" poster="${esc(preview.poster || '')}" controls playsinline preload="metadata"></video>` : '<div class="igm-ph">—</div>'}<small>${esc(x.reel)}</small></div>`;
    }
    const imgs = preview?.image_urls || [preview?.slide1, preview?.slide2].filter(Boolean);
    return `<div class="igm-slides">${imgs.map((u, i) => `<figure><img src="${esc(u)}" alt=""><figcaption>${esc(i ? x.slide2 : x.slide1)}</figcaption></figure>`).join('') || '<div class="igm-ph">—</div>'}</div>`;
  }

  async function targetState(opts) {
    try {
      if (opts.kind === 'reel') {
        const { data } = await sb.from('reels').select('tag, ig_media_id, ig_published_at').eq('tag', String(opts.reelId)).maybeSingle();
        const { data: reqs } = await sb.from('ig_publish_requests').select('*').eq('kind', 'reel').eq('reel_tag', String(opts.reelId)).order('created_at', { ascending: false }).limit(1);
        return { published: !!(data?.ig_media_id || data?.ig_published_at), ig_media_id: data?.ig_media_id || null, last: reqs?.[0] || null };
      }
      const { data } = await sb.from('posts').select('id, status, ig_media_id, ig_published_at').eq('id', opts.postId).maybeSingle();
      const { data: reqs } = await sb.from('ig_publish_requests').select('*').eq('kind', 'post').eq('post_id', opts.postId).order('created_at', { ascending: false }).limit(1);
      return { published: !!(data?.ig_media_id || data?.ig_published_at), ig_media_id: data?.ig_media_id || null, postStatus: data?.status, last: reqs?.[0] || null };
    } catch { return { published: false, last: null }; }
  }

  function requestHtml(r, x) {
    if (!r) return '';
    if (r.status === 'queued') return `<p class="igm-req" data-state="queued">⏳ ${esc(x.queued)}</p>`;
    if (r.status === 'publishing') return `<p class="igm-req" data-state="publishing">⏳ ${esc(x.publishing)}</p>`;
    if (r.status === 'published') return `<p class="igm-ready" data-state="published">✓ ${esc(x.liveOk)}${r.ig_media_id ? ' · ' + esc(r.ig_media_id) : ''}${r.permalink ? ` · <a href="${esc(r.permalink)}" target="_blank" rel="noopener">Instagram</a>` : ''}</p>`;
    if (r.status === 'failed') return `<p class="err" data-state="failed"><b>${esc(x.failed)}</b>${r.error ? ' — ' + esc(r.error) : ''}</p>`;
    if (r.status === 'cancelled') return `<p class="muted" data-state="cancelled">${esc(x.cancelled)}</p>`;
    return '';
  }

  async function poll(root, id, x, tries = 0) {
    if (!isOpen()) return;
    const { data: r } = await sb.from('ig_publish_requests').select('*').eq('id', id).maybeSingle();
    const box = $('#igm-req', root);
    if (box && r) box.innerHTML = requestHtml(r, x);
    if (r && ['published', 'failed', 'cancelled'].includes(r.status)) {
      if (r.status === 'published') toast('✓ ' + x.liveOk);
      if (r.status === 'failed') { toast(x.failed + (r.error ? ': ' + r.error : ''), 'err'); try { paintStatus(root, await status(), x); } catch { /* keep */ } }
      return;
    }
    if (tries < 120) pollTimer = setTimeout(() => poll(root, id, x, tries + 1), 5000);
  }

  async function open(opts) {
    const x = tx();
    if (!can.edit()) return toast(x.needEdit, 'err');
    const caption = String(opts.caption || '').trim();
    if (!caption) return toast(x.emptyCap, 'err');
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    const root = host();
    document.body.classList.add('noscroll');
    root.innerHTML = `<div class="ov igm-ov" data-ig-close></div><div class="igm" role="dialog" aria-modal="true" aria-labelledby="igm-title">
      <button type="button" class="x" data-ig-close aria-label="${esc(x.close)}">${ic('x')}</button>
      <div class="igm-h"><h2 id="igm-title">${ic('ig')} ${esc(x.title)}</h2><span class="chip st-draft" id="igm-badge">${esc(x.working)}</span></div>
      <p class="muted">${esc(x.lead)}</p>
      <div id="igm-status" class="igm-status"><span class="muted">${esc(x.working)}</span></div>
      <div id="igm-req"></div>
      <div id="igm-media">${mediaHtml(opts.preview || {}, x)}</div>
      <label class="igm-cap"><span class="lt">${esc(x.caption)}</span><textarea id="igm-caption" rows="7" class="gu" readonly>${esc(caption)}</textarea></label>
      <div class="row"><button type="button" class="btn sm" id="igm-copy">${esc(x.copy)}</button></div>
      <label class="igm-check"><input type="checkbox" id="igm-ok"> <span id="igm-check-label">${esc(x.check(x.acctIg))}</span></label>
      <div class="row igm-act"><button type="button" class="btn" data-ig-close>${esc(x.close)}</button>
        <button type="button" class="btn ig" id="igm-go" disabled>${esc(x.dry)}</button></div>
      <p class="muted small" id="igm-msg"></p>
    </div>`;

    root.querySelectorAll('[data-ig-close]').forEach((b) => b.addEventListener('click', close));
    if (opts.kind !== 'reel') {
      const media = $('#igm-media', root);
      const warn = () => {
        if (!media || media.querySelector('.igm-rerender')) return;
        const note = document.createElement('p');
        note.className = 'muted small igm-rerender';
        note.textContent = L() === 'gu'
          ? 'એક સ્લાઇડનું પ્રીવ્યૂ ઉપલબ્ધ નથી. અપલોડર પ્રકાશિત કરતા પહેલા બંને સ્લાઇડ ફરીથી બનાવશે; બંને તૈયાર નહીં હોય તો કંઈ પણ Instagram પર પ્રકાશિત થશે નહીં.'
          : 'A slide preview is unavailable. The uploader will render both slides again before publishing. If either slide cannot be rendered, nothing will be published to Instagram.';
        media.appendChild(note);
      };
      const images = media ? [...media.querySelectorAll('img')] : [];
      if (images.length < 2) warn();
      images.forEach((im) => { im.addEventListener('error', warn); if (im.complete && im.getAttribute('src') && im.naturalWidth === 0) warn(); });
    }
    $('#igm-copy', root)?.addEventListener('click', async () => { await copyText(caption); toast('✓ ' + x.copied); });
    const box = $('#igm-ok', root); const go = $('#igm-go', root);
    box?.addEventListener('change', () => { if (go && !go.dataset.locked) go.disabled = !box.checked; });

    let st = { connected: false };
    try { st = await status(); } catch (e) {
      const s = $('#igm-status', root); if (s) s.innerHTML = `<p class="err">${esc(e.message || e)}</p>`;
    }
    paintStatus(root, st, x);
    const lbl = $('#igm-check-label', root); if (lbl) lbl.textContent = x.check(acct(st));

    const ts = await targetState(opts);
    const reqBox = $('#igm-req', root);
    if (ts.published) {
      if (reqBox) reqBox.innerHTML = `<p class="igm-ready" data-state="published">✓ ${esc(x.already)}${ts.ig_media_id ? ' · ' + esc(ts.ig_media_id) : ''}</p>`;
      if (go) { go.dataset.locked = '1'; go.disabled = true; }
      if (box) box.disabled = true;
      return;
    }
    if (ts.last && ['queued', 'publishing'].includes(ts.last.status)) {
      if (reqBox) reqBox.innerHTML = requestHtml(ts.last, x);
      if (go) { go.dataset.locked = '1'; go.disabled = true; }
      poll(root, ts.last.id, x);
      return;
    }
    if (ts.last && ts.last.status === 'failed' && reqBox) reqBox.innerHTML = requestHtml(ts.last, x);

    if (go) go.textContent = st.connected ? x.publish : x.dry;

    go?.addEventListener('click', async () => {
      if (!box?.checked || go.dataset.locked) return;
      go.disabled = true; const prev = go.textContent; go.textContent = x.working;
      const msg = $('#igm-msg', root);
      try {
        if (!st.connected) {
          // Not connected: dry-run only, through the Edge Function, which records nothing.
          const body = opts.kind === 'reel'
            ? { action: 'publish_reel', reel_id: opts.reelId, confirm_live: false }
            : { action: 'publish_post', post_id: opts.postId, confirm_live: false };
          await call(body);
          if (msg) msg.textContent = x.dryOk;
          toast(x.dryOk, 'info');
          go.disabled = !box.checked; go.textContent = prev;
          return;
        }
        const confirmedCaption = decodeNewsText($('#igm-caption', root)?.value || caption);
        const { data: j, error } = await sb.rpc('ig_request_publish', {
          p_kind: opts.kind === 'reel' ? 'reel' : 'post',
          p_post_id: opts.kind === 'reel' ? null : Number(opts.postId),
          p_reel_tag: opts.kind === 'reel' ? String(opts.reelId) : null,
          p_caption: confirmedCaption,
          p_confirmed: box.checked === true,
        });
        if (error) throw new Error(error.message);
        if (!j?.ok) {
          const m = (L() === 'gu' ? ERR.gu : ERR.en)[j?.error] || j?.error || 'error';
          if (msg) msg.textContent = m;
          toast(m, 'err');
          go.disabled = !box.checked; go.textContent = prev;
          return;
        }
        const r = j.request;
        if (reqBox) reqBox.innerHTML = requestHtml(r || { status: 'queued' }, x);
        if (msg) msg.textContent = j.duplicate ? x.dup : '';
        toast(j.duplicate ? x.dup : x.queued, 'info');
        go.dataset.locked = '1'; go.disabled = true; go.textContent = prev;
        if (r?.id) poll(root, r.id, x);
      } catch (e) { if (msg) msg.textContent = e.message || String(e); toast(e.message || e, 'err'); go.disabled = !box.checked; go.textContent = prev; }
    });
  }

  function paintStatus(root, st, x) {
    const badge = $('#igm-badge', root); const box = $('#igm-status', root); if (!box) return;
    const a = acct(st);
    let label = x.locked; let cls = 'st-draft';
    if (st.connected && st.blocked) { label = x.blocked; cls = 'st-rejected'; }
    else if (st.connected) { label = st.username ? `${x.live} (${a})` : x.live; cls = 'st-approved'; }
    else if (st.stale) { label = x.stale; }
    if (badge) { badge.textContent = label; badge.className = 'chip ' + cls; }
    const when = st.last_checked ? `${esc(x.checked)}: ${esc(fmtTime(st.last_checked))}` : esc(x.never);
    let html = st.connected
      ? `<p class="igm-ready">${esc(x.connected)}${st.username ? ' · <b>' + esc(a) + '</b>' : ''} · ${when}</p>`
      : `<p><b>${esc(x.locked)}</b> — ${esc(x.notConnected)}${st.stale ? ' · ' + esc(x.staleNote) : ''} · ${when}</p>`;
    if (st.blocked && st.last_meta_error) {
      html += `<p class="err" data-state="meta-error"><b>${esc(x.metaBlocked)}:</b> ${esc(st.last_meta_error)}${st.last_meta_error_at ? ' · ' + esc(fmtTime(st.last_meta_error_at)) : ''}</p>`;
    }
    box.innerHTML = html;
  }

  async function openPost(postId, caption) {
    const x = tx();
    if (!postId) return toast(x.needSave, 'err');
    let preview = { caption };
    try {
      const { data } = await sb.from('posts').select('id, caption, hashtags, frame_url, slides').eq('id', postId).maybeSingle();
      if (data) {
        const slide1 = data.frame_url;
        const slides = Array.isArray(data.slides) ? data.slides : [];
        const slide2 = slides.find((u) => u && u !== slide1) || (slide1 ? slide1.replace(/(-v\d+)\.jpe?g$/i, '$1-s4.jpg') : null);
        preview = { kind: slide2 && slide2 !== slide1 ? 'carousel' : 'image', caption: caption || data.caption, image_urls: [slide1, slide2].filter((u, i, a) => u && a.indexOf(u) === i), slide1, slide2 };
      }
    } catch { /* preview falls back to caption only */ }
    return open({ kind: 'post', postId, caption: caption || preview.caption, preview });
  }

  async function openReel(reelId, caption, extra = {}) {
    return open({ kind: 'reel', reelId, caption, preview: { kind: 'reel', video_url: extra.url, poster: extra.poster, caption } });
  }

  return { open, openPost, openReel, close, isOpen, call, status };
}
