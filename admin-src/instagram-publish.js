// Manual Instagram Graph publish for Kalavad Admin.
// Opens a confirmation modal, calls instagram-publish, and never uploads unless the editor
// ticks the consent box. Live Meta calls also require the Edge Function secrets + confirm_live.
const HANDLE = '@atthistime_kalavad';

export function instagramPublish({ sb, $, esc, toast, ic, can, L, supabaseUrl, publishableKey }) {
  const tx = () => (L() === 'gu' ? GU : EN);
  const GU = {
    title: 'Instagram પર અપલોડ', locked: 'લૉક / ડ્રાય-રન', live: 'લાઇવ તૈયાર',
    lead: 'કંઈ પણ આપમેળે અપલોડ થતું નથી. પુષ્ટિ પછી જ આ ફંક્શન કૉલ થાય છે.',
    check: 'હું પુષ્ટિ કરું છું કે આ @atthistime_kalavad પર અપલોડ કરવું છે',
    copy: 'કૅપ્શન કૉપિ', copied: 'કૅપ્શન કૉપિ થયું', dry: 'ડ્રાય-રન ટેસ્ટ', publish: 'Instagram પર પ્રકાશિત કરો',
    close: 'બંધ', missing: 'લાઇવ માટે આ Supabase secrets જોઈએ', needEdit: 'આ માટે એડિટર કે એડમિન રોલ જોઈએ',
    needSave: 'પહેલા પોસ્ટ સેવ કરો, પછી Instagram પર અપલોડ કરો', emptyCap: 'કૅપ્શન ખાલી છે',
    dryOk: 'ડ્રાય-રન: Meta ને કોઈ કૉલ નથી. પેલોડ તૈયાર છે.', liveOk: 'Instagram પર પ્રકાશિત થયું',
    already: 'આ પહેલેથી Instagram પર પ્રકાશિત છે', working: 'તપાસ ચાલુ છે…', slide1: 'સ્લાઇડ 1', slide2: 'સ્લાઇડ 2',
    reel: 'રીલ વીડિયો', caption: 'કૅપ્શન', setup: 'સેટઅપ ચેકલિસ્ટ',
  };
  const EN = {
    title: 'Upload to Instagram', locked: 'Locked / Dry-Run', live: 'Live Ready',
    lead: 'Nothing uploads automatically. This function runs only after you confirm.',
    check: 'I confirm I want to upload this to @atthistime_kalavad',
    copy: 'Copy Caption', copied: 'Caption copied', dry: 'Run dry-run test', publish: 'Publish to Instagram',
    close: 'Close', missing: 'Live publishing needs these Supabase secrets', needEdit: 'Needs the editor or admin role',
    needSave: 'Save the post first, then upload to Instagram', emptyCap: 'Caption is empty',
    dryOk: 'Dry-run: no Meta API call. Payload is ready.', liveOk: 'Published to Instagram',
    already: 'Already published to Instagram', working: 'Checking…', slide1: 'Slide 1', slide2: 'Slide 2',
    reel: 'Reel video', caption: 'Caption', setup: 'Setup checklist',
  };

  async function copyText(str) {
    try { await navigator.clipboard.writeText(str); return true; } catch {
      const ta = document.createElement('textarea'); ta.value = str; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    }
  }

  async function call(body) {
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

  function close() {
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

  async function open(opts) {
    const x = tx();
    if (!can.edit()) return toast(x.needEdit, 'err');
    const caption = String(opts.caption || '').trim();
    if (!caption) return toast(x.emptyCap, 'err');
    const root = host();
    document.body.classList.add('noscroll');
    root.innerHTML = `<div class="ov igm-ov" data-ig-close></div><div class="igm" role="dialog" aria-modal="true" aria-labelledby="igm-title">
      <button type="button" class="x" data-ig-close aria-label="${esc(x.close)}">${ic('x')}</button>
      <div class="igm-h"><h2 id="igm-title">${ic('ig')} ${esc(x.title)}</h2><span class="chip st-draft" id="igm-badge">${esc(x.locked)}</span></div>
      <p class="muted">${esc(x.lead)}</p>
      <div id="igm-status" class="igm-status"><span class="muted">${esc(x.working)}</span></div>
      <div id="igm-media">${mediaHtml(opts.preview || {}, x)}</div>
      <label class="igm-cap"><span class="lt">${esc(x.caption)}</span><textarea id="igm-caption" rows="7" class="gu" readonly>${esc(caption)}</textarea></label>
      <div class="row"><button type="button" class="btn sm" id="igm-copy">${esc(x.copy)}</button></div>
      <label class="igm-check"><input type="checkbox" id="igm-ok"> <span>${esc(x.check)}</span></label>
      <div class="row igm-act"><button type="button" class="btn" data-ig-close>${esc(x.close)}</button>
        <button type="button" class="btn ig" id="igm-go" disabled>${esc(x.dry)}</button></div>
      <p class="muted small" id="igm-msg"></p>
    </div>`;

    root.querySelectorAll('[data-ig-close]').forEach((b) => b.addEventListener('click', close));
    $('#igm-copy', root)?.addEventListener('click', async () => { await copyText(caption); toast('✓ ' + x.copied); });
    const box = $('#igm-ok', root); const go = $('#igm-go', root);
    box?.addEventListener('change', () => { if (go) go.disabled = !box.checked; });

    let status = { configured: false, missing: ['INSTAGRAM_IG_USER_ID', 'INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_LIVE_ENABLED=true'] };
    try { status = await call({ action: 'status' }); } catch (e) {
      const st = $('#igm-status', root); if (st) st.innerHTML = `<p class="err">${esc(e.message || e)}</p>`;
    }
    paintStatus(root, status, x);
    if (go) go.textContent = status.configured ? x.publish : x.dry;

    go?.addEventListener('click', async () => {
      if (!box?.checked) return;
      go.disabled = true; const prev = go.textContent; go.textContent = x.working;
      const msg = $('#igm-msg', root);
      try {
        const live = !!status.configured;
        const body = opts.kind === 'reel'
          ? { action: 'publish_reel', reel_id: opts.reelId, confirm_live: live }
          : { action: 'publish_post', post_id: opts.postId, confirm_live: live };
        const j = await call(body);
        if (j.mode === 'live') {
          if (msg) msg.textContent = j.already_published ? x.already : ('✓ ' + x.liveOk + (j.ig_media_id ? ' · ' + j.ig_media_id : ''));
          toast('✓ ' + (j.already_published ? x.already : x.liveOk));
        } else {
          if (msg) msg.textContent = x.dryOk;
          toast(x.dryOk, 'info');
          paintStatus(root, j, x);
          const media = $('#igm-media', root); if (media && j.payload_preview) media.innerHTML = mediaHtml(j.payload_preview, x);
          const cap = $('#igm-caption', root); if (cap && j.payload_preview?.caption) cap.value = j.payload_preview.caption;
        }
      } catch (e) { if (msg) msg.textContent = e.message || String(e); toast(e.message || e, 'err'); }
      go.disabled = !box.checked; go.textContent = prev;
    });
  }

  function paintStatus(root, status, x) {
    const badge = $('#igm-badge', root); const box = $('#igm-status', root); if (!box) return;
    const live = !!status.configured;
    if (badge) { badge.textContent = live ? `${x.live} (${HANDLE})` : x.locked; badge.className = 'chip ' + (live ? 'st-approved' : 'st-draft'); }
    const missing = status.missing || [];
    box.innerHTML = live
      ? `<p class="igm-ready">${esc(x.live)} <b>${esc(HANDLE)}</b> · Graph ${esc(status.graph_version || 'v21.0')}</p>`
      : `<p><b>${esc(x.locked)}</b> — ${esc(x.missing)}</p><ul class="igm-miss">${['INSTAGRAM_IG_USER_ID', 'INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_LIVE_ENABLED=true'].map((k) => `<li class="${missing.includes(k) ? 'no' : 'yes'}">${missing.includes(k) ? '○' : '●'} <code>${esc(k)}</code></li>`).join('')}</ul>`;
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

  return { open, openPost, openReel, close, isOpen, call };
}
