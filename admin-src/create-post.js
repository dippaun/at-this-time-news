import { decodeNewsText, decodeHtmlEntities } from '../lib/html-entities.mjs';
// Create Post (નવી પોસ્ટ બનાવો): editors write a Kalavad post from scratch.
// Pick 1 / 2 / 3 photos, upload each slot to post-media, preview Slide 1 + Slide 2 live, then save as draft or publish as-is.
const PF_URL = new URL('poster-frame.js?v=pf11', import.meta.url).href;

export function createPostModule({ sb, $, $$, esc, toast, ic, can, L, loadPhotoSafe, openIg }) {
  const T = {
    gu: {
      title: 'નવી પોસ્ટ બનાવો', lead: 'તમારી પોતાની પોસ્ટ બનાવો — ફોટો અપલોડ કરો, લખાણ લખો, અને સામાન્ય પોસ્ટ જેવી જ સ્લાઇડ 1 અને વિગતવાર સમાચાર જુઓ.',
      pick: 'કેટલા ફોટોની પોસ્ટ બનાવવી છે?', one: '1 ફોટો', two: '2 ફોટો', three: '3 ફોટો',
      oneH: 'એક ફોટો પોસ્ટર', twoH: 'બે ફોટો સાથે', threeH: 'ત્રણ ફોટો કોલાજ',
      slot: 'ફોટો', upload: 'ફોટો અપલોડ કરો', change: 'ફોટો બદલો', headline: 'હેડલાઇન', location: 'ગામ / સ્થળ', locPh: 'કાલાવડ',
      body: 'વિગતવાર સમાચાર (સ્લાઇડ 2)', caption: 'કૅપ્શન', hashtags: 'હેશટૅગ', promo: 'જાહેરાત / પ્રમોશન બેન્ડ',
      def: 'ડિફોલ્ટ · Atur જીરુ', none: 'પ્રમોશન નહીં', preview: 'લાઇવ પોસ્ટર', slide1: '① ફોટો પોસ્ટર', slide2: '② વિગતવાર સમાચાર',
      draft: 'ડ્રાફ્ટમાં સેવ', publish: 'જેમ છે તેમ પ્રકાશિત કરો', dl1: 'સ્લાઇડ 1 ડાઉનલોડ', dl2: 'સ્લાઇડ 2 ડાઉનલોડ', ig: 'Instagram પર અપલોડ',
      needEdit: 'આ માટે એડિટર કે એડમિન રોલ જોઈએ', needHead: 'હેડલાઇન લખો', needBody: 'વિગતવાર સમાચાર લખો', needPhoto: 'પસંદ કરેલા બધા ફોટો અપલોડ કરો',
      uploading: 'અપલોડ થઈ રહ્યું છે…', saved: 'ડ્રાફ્ટ સેવ થયો', published: 'પોસ્ટ મંજૂર · આગામી સાયકલમાં પોર્ટલ પર',
      igStub: 'પહેલા પોસ્ટ સેવ કરો, પછી પુષ્ટિ મોડલમાં Instagram અપલોડ કરો.',
      openDraft: 'ડ્રાફ્ટ કતારમાં જુઓ', asIs: 'લખાણ જેમ છે તેમ જ પોસ્ટ થશે — AI તેને બદલશે નહીં.',
      mBad: 'ફોટો ઓછામાં ઓછો 400×240 હોવો જોઈએ', mBig: 'ફાઇલ ખૂબ મોટી (મહત્તમ 50MB)', mType: 'માત્ર JPG/PNG/WebP ફોટો',
    },
    en: {
      title: 'Create Post', lead: 'Make your own post — upload photos, write the copy, and preview Slide 1 and the detailed story exactly like a usual post.',
      pick: 'How many photos should this post use?', one: '1 Image', two: '2 Images', three: '3 Images',
      oneH: 'Single photo poster', twoH: 'Two photos side by side', threeH: 'Three-photo collage',
      slot: 'Image', upload: 'Upload photo', change: 'Change photo', headline: 'Headline', location: 'Village / location', locPh: 'Kalavad',
      body: 'Detailed story (Slide 2)', caption: 'Caption', hashtags: 'Hashtags', promo: 'Ad / promo band',
      def: 'Default · Atur જીરુ', none: 'No promotion', preview: 'Live poster', slide1: '① photo poster', slide2: '② detailed story',
      draft: 'Save as Draft', publish: 'Publish As-Is', dl1: 'Download Slide 1', dl2: 'Download Slide 2', ig: 'Upload to Instagram',
      needEdit: 'Needs the editor or admin role', needHead: 'Write a headline', needBody: 'Write the detailed story', needPhoto: 'Upload every chosen photo slot',
      uploading: 'Uploading…', saved: 'Draft saved', published: 'Post approved · goes to the portal on the next cycle',
      igStub: 'Save the post first, then confirm in the Instagram upload modal.',
      openDraft: 'Open in Drafts', asIs: 'The copy is posted as written — AI will not rewrite it.',
      mBad: 'Image must be at least 400×240', mBig: 'File too large (max 50 MB)', mType: 'Only JPG/PNG/WebP photos',
    },
  };
  const t = (k) => (T[L()] || T.gu)[k] ?? k;
  const blank = () => ({ count: 0, slots: [null, null, null], headline: '', location: '', body: '', caption: '', hashtags: '', promo: 'default', postId: null, storyId: null, status: null });
  let st = blank();
  let camps = [];
  let previewTimer = 0;
  let slide1Url = '';
  let slide2Url = '';
  let slide1Blob = null;
  let slide2Blob = null;

  const imgDims = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res(null); im.src = src; });
  const okDims = (d) => !!d && d.w >= 400 && d.h >= 240 && d.w / d.h >= 0.55 && d.w / d.h <= 2.4;
  async function putMedia(path, blob, type) {
    const { error } = await sb.storage.from('post-media').upload(path, blob, { contentType: type, upsert: false });
    if (error) throw error;
    return sb.storage.from('post-media').getPublicUrl(path).data.publicUrl;
  }
  const bandUrl = () => {
    if (st.promo === 'none') return null;
    if (st.promo === 'default') return camps.find((c) => c.is_default)?.band_post_url || camps.find((c) => Number(c.id) === 7)?.band_post_url || null;
    return camps.find((c) => String(c.id) === String(st.promo))?.band_post_url || null;
  };
  const photosReady = () => st.count > 0 && st.slots.slice(0, st.count).every((s) => s?.url);
  const tagsOf = () => decodeHtmlEntities(st.hashtags).split(/\s+/).filter(Boolean).map((h) => (h.startsWith('#') ? h : '#' + h));

  async function loadCamps() {
    const { data } = await sb.from('ad_campaigns').select('id, advertiser, band_post_url, is_default, status').eq('status', 'active').order('id');
    camps = data || [];
  }

  async function composeSlides() {
    const m = await import(/* @vite-ignore */ PF_URL);
    const photos = [];
    for (const s of st.slots.slice(0, st.count || 1)) {
      if (!s?.url) continue;
      const im = await loadPhotoSafe(s.url);
      if (im) photos.push(im);
    }
    const loc = st.location.trim() || 'કાલાવડ';
    const when = new Date().toISOString();
    const band = bandUrl();
    slide1Blob = await m.composeAtm({ photos, photo: photos[0] || null, photoCount: st.count || photos.length || 1, headline: st.headline || (L() === 'gu' ? 'હેડલાઇન અહીં દેખાશે' : 'Headline appears here'), location: loc, publishedAt: when, bandUrl: band, handle: '@at_this_time_kalavad' });
    slide2Blob = await m.composeAtmDetail({ headline: st.headline || (L() === 'gu' ? 'હેડલાઇન અહીં દેખાશે' : 'Headline appears here'), summary: st.body, body: st.body, keywords: loc ? [loc] : [], tag: loc, location: loc, publishedAt: when, bandUrl: band, handle: '@at_this_time_kalavad' });
    if (slide1Url) URL.revokeObjectURL(slide1Url);
    if (slide2Url) URL.revokeObjectURL(slide2Url);
    slide1Url = URL.createObjectURL(slide1Blob);
    slide2Url = URL.createObjectURL(slide2Blob);
    return { slide1Url, slide2Url };
  }

  function paintPreview(root) {
    const a = $('#cp-s1', root), b = $('#cp-s2', root);
    if (a && slide1Url) a.src = slide1Url;
    if (b && slide2Url) b.src = slide2Url;
  }

  function schedulePreview(root) {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      try { await composeSlides(); paintPreview(root); } catch (e) { console.warn('create preview', e); }
    }, 280);
  }

  function downloadBlob(blob, name) {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function uploadSlot(root, idx, file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(t('mType'));
    if (file.size > 50 * 1024 * 1024) throw new Error(t('mBig'));
    const local = URL.createObjectURL(file);
    const d = await imgDims(local);
    if (!okDims(d)) { URL.revokeObjectURL(local); throw new Error(t('mBad')); }
    const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
    const url = await putMedia(`up/custom-${Date.now().toString(36)}-${idx + 1}.${ext}`, file, file.type);
    if (st.slots[idx]?.local) URL.revokeObjectURL(st.slots[idx].local);
    st.slots[idx] = { url, local };
    schedulePreview(root);
    renderSlots(root);
  }

  function renderSlots(root) {
    const box = $('#cp-slots', root); if (!box) return;
    box.innerHTML = Array.from({ length: st.count }, (_, i) => {
      const s = st.slots[i];
      return `<label class="cp-slot${s ? ' has' : ''}"><input type="file" accept="image/jpeg,image/png,image/webp" data-slot="${i}" hidden>
        ${s ? `<img src="${esc(s.local || s.url)}" alt="">` : `<span>${ic('image')}</span>`}
        <b>${esc(t('slot'))} ${i + 1}</b><small>${esc(s ? t('change') : t('upload'))}</small></label>`;
    }).join('');
    $$('input[data-slot]', box).forEach((inp) => inp.addEventListener('change', async (ev) => {
      const f = ev.target.files?.[0]; ev.target.value = ''; if (!f) return;
      const lab = inp.closest('.cp-slot'); lab?.classList.add('busy');
      try { await uploadSlot(root, Number(inp.dataset.slot), f); } catch (e) { toast(e.message || e, 'err'); }
      lab?.classList.remove('busy');
    }));
  }

  function promoHtml() {
    const opt = (val, title, img) => `<label class="promo-opt${st.promo === val ? ' on' : ''}" data-v="${esc(val)}"><input type="radio" name="cp-promo" value="${esc(val)}" ${st.promo === val ? 'checked' : ''}>
      ${img ? `<img src="${esc(img)}" alt="">` : `<span class="promo-noimg">${ic('x')}</span>`}<span class="promo-tx"><b>${esc(title)}</b></span></label>`;
    const dflt = camps.find((c) => c.is_default) || camps.find((c) => Number(c.id) === 7);
    let html = '<div class="promo-list">';
    html += opt('default', dflt ? `${dflt.advertiser} · ${t('def')}` : t('def'), dflt?.band_post_url);
    camps.filter((c) => !dflt || c.id !== dflt.id).forEach((c) => { html += opt(String(c.id), c.advertiser, c.band_post_url); });
    html += opt('none', t('none'), null) + '</div>';
    return html;
  }

  function editorHtml() {
    return `<div class="cp-grid">
      <div class="stack">
        <div class="panel"><div class="ph"><h3>${esc(t('title'))}</h3></div>
          <p class="muted">${esc(t('asIs'))}</p>
          <div class="cp-slots" id="cp-slots"></div>
          <label><span class="lt">${esc(t('headline'))}</span><textarea id="cp-hl" rows="2" class="gu big">${esc(st.headline)}</textarea></label>
          <label><span class="lt">${esc(t('location'))}</span><input id="cp-loc" class="gu" value="${esc(st.location)}" placeholder="${esc(t('locPh'))}"></label>
          <label><span class="lt">${esc(t('body'))}</span><textarea id="cp-body" rows="8" class="gu">${esc(st.body)}</textarea></label>
          <label><span class="lt">${esc(t('caption'))}</span><textarea id="cp-cap" rows="6" class="gu">${esc(st.caption)}</textarea></label>
          <label><span class="lt">${esc(t('hashtags'))}</span><input id="cp-tags" value="${esc(st.hashtags)}" placeholder="#કાલાવડ #AtThisTime"></label>
        </div>
        <div class="panel promo-box"><div class="ph"><h3>${esc(t('promo'))}</h3></div><div id="cp-promo">${promoHtml()}</div></div>
        <div class="actions cp-actions">
          <button type="button" class="btn" id="cp-draft">${esc(t('draft'))}</button>
          <button type="button" class="btn primary" id="cp-pub">${esc(t('publish'))}</button>
          <button type="button" class="btn" id="cp-dl1">${esc(t('dl1'))}</button>
          <button type="button" class="btn" id="cp-dl2">${esc(t('dl2'))}</button>
          <button type="button" class="btn ig" id="cp-ig">${ic('ig')} ${esc(t('ig'))}</button>
        </div>
        <p class="muted small" id="cp-msg"></p>
      </div>
      <div class="panel cp-preview"><div class="ph"><h3>${esc(t('preview'))}</h3></div>
        <div class="slides-legend">${esc(t('slide1'))} · ${esc(t('slide2'))}</div>
        <div class="cp-slides"><figure><img id="cp-s1" alt="slide 1"><figcaption>${esc(t('slide1'))}</figcaption></figure>
          <figure><img id="cp-s2" alt="slide 2"><figcaption>${esc(t('slide2'))}</figcaption></figure></div>
      </div>
    </div>`;
  }

  function pickerHtml() {
    const card = (n, title, hint) => `<button type="button" class="cp-pick" data-n="${n}"><b>${esc(title)}</b><small>${esc(hint)}</small><span class="cp-pick-n">${n}</span></button>`;
    return `<div class="panel brk"><div class="ph"><h3>${esc(t('pick'))}</h3></div>
      <p class="muted">${esc(t('lead'))}</p>
      <div class="cp-picks">${card(1, t('one'), t('oneH'))}${card(2, t('two'), t('twoH'))}${card(3, t('three'), t('threeH'))}</div></div>`;
  }

  function bindEditor(root) {
    renderSlots(root);
    const sync = () => {
      st.headline = $('#cp-hl', root).value; st.location = $('#cp-loc', root).value; st.body = $('#cp-body', root).value;
      st.caption = $('#cp-cap', root).value; st.hashtags = $('#cp-tags', root).value; schedulePreview(root);
    };
    ['#cp-hl', '#cp-loc', '#cp-body', '#cp-cap', '#cp-tags'].forEach((s) => $(s, root)?.addEventListener('input', sync));
    $$('input[name=cp-promo]', root).forEach((r) => r.addEventListener('change', () => {
      st.promo = r.value; $$('.promo-opt', root).forEach((x) => x.classList.toggle('on', x.dataset.v === st.promo)); schedulePreview(root);
    }));
    const save = async (status) => {
      if (!can.edit()) { toast(t('needEdit'), 'err'); return false; }
      if (!st.headline.trim()) { toast(t('needHead'), 'err'); return false; }
      if (!st.body.trim()) { toast(t('needBody'), 'err'); return false; }
      if (!photosReady()) { toast(t('needPhoto'), 'err'); return false; }
      const btns = $$('.cp-actions .btn', root); btns.forEach((b) => (b.disabled = true));
      let ok = false;
      try {
        await composeSlides(); paintPreview(root);
        const stamp = Date.now().toString(36);
        const frame = await putMedia(`slides/custom-${stamp}-s1.jpg`, slide1Blob, 'image/jpeg');
        const s2 = await putMedia(`slides/custom-${stamp}-s2.jpg`, slide2Blob, 'image/jpeg');
        const images = st.slots.slice(0, st.count).map((s) => s.url);
        const payload = {
          p_headline: decodeNewsText(st.headline, { collapse: true }), p_body: decodeNewsText(st.body), p_caption: decodeNewsText(st.caption), p_location: decodeNewsText(st.location, { collapse: true }),
          p_images: images, p_count: st.count, p_status: status, p_hashtags: tagsOf(), p_frame_url: frame, p_slide2_url: s2, p_promo: st.promo,
        };
        const rpc = st.postId ? 'admin_save_custom_post' : 'admin_create_custom_post';
        const args = st.postId ? { p_post_id: st.postId, ...payload } : payload;
        const { data, error } = await sb.rpc(rpc, args);
        if (error) throw error;
        st.postId = data.post_id; st.storyId = data.story_id; st.status = data.status;
        const msg = status === 'approved' ? t('published') : t('saved');
        toast('✓ ' + msg);
        const el = $('#cp-msg', root); if (el) el.innerHTML = `✓ ${esc(msg)} · <a class="link" href="#/drafts?open=${data.post_id}">${esc(t('openDraft'))} →</a>`;
        ok = true;
      } catch (e) { toast(e.message || e, 'err'); }
      btns.forEach((b) => (b.disabled = false));
      return ok;
    };
    $('#cp-draft', root)?.addEventListener('click', () => save('draft'));
    $('#cp-pub', root)?.addEventListener('click', () => save('approved'));
    $('#cp-dl1', root)?.addEventListener('click', async () => { if (!slide1Blob) await composeSlides(); downloadBlob(slide1Blob, 'kalavad-slide-1.jpg'); });
    $('#cp-dl2', root)?.addEventListener('click', async () => { if (!slide2Blob) await composeSlides(); downloadBlob(slide2Blob, 'kalavad-slide-2.jpg'); });
    $('#cp-ig', root)?.addEventListener('click', async () => {
      const saved = await save(st.status === 'approved' ? 'approved' : 'draft');
      if (!saved || !st.postId) return;
      const cap = [st.caption.trim(), tagsOf().join(' ')].filter(Boolean).join('\n\n');
      if (openIg) openIg(st.postId, cap || st.caption);
      else toast(t('igStub'), 'info');
    });
    schedulePreview(root);
  }

  async function render(v) {
    if (!can.edit()) { v.innerHTML = `<div class="panel empty">${esc(t('needEdit'))}</div>`; return; }
    await loadCamps().catch(() => { camps = []; });
    const draw = () => {
      v.innerHTML = st.count ? editorHtml() : pickerHtml();
      if (!st.count) {
        $$('.cp-pick', v).forEach((b) => b.addEventListener('click', () => { st.count = Number(b.dataset.n); draw(); }));
        return;
      }
      bindEditor(v);
    };
    draw();
  }

  return { render };
}
