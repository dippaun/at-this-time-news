// Promotion (પ્રમોશન) in the post draft editor + "પ્રમોશન" badge on draft cards.
// Every Kalavad post carries the DEFAULT promotion (built-in Atur unless another default is chosen in Jaherat). An editor can pick another
// campaign or "No promotion" for one post. State lives in Supabase only: public.post_promotions (editor choice) + public.ad_placements
// (counted slot) + ad_campaigns.is_default. RPCs: post_promotion(post) reads, set_post_promo(post, 'default' | 'none' | '<id>') writes.
// The pick is shown at once: onBand(bandUrl | null) re-renders slide 1 in the editor with the same template the pipeline uses.
export function promoModule({ sb, $, $$, esc, toast, ic, can, L }) {
  const T = {
    gu: { title: 'પ્રમોશન', en: 'Promotion', badge: 'પ્રમોશન', left: 'પોસ્ટ બાકી', def: 'ડિફોલ્ટ', builtin: 'બિલ્ટ-ઇન', none: 'પ્રમોશન નહીં',
      hint: 'પસંદ કરેલું પ્રમોશન તરત જ ડાબી બાજુના પોસ્ટર પ્રિવ્યૂમાં દેખાશે અને Supabase DBમાં સેવ થશે. પાઇપલાઇન આગામી સાયકલમાં (લગભગ 5–20 મિનિટ) આ જ પોસ્ટર બનાવશે. આ પોસ્ટમાંથી બનતી રીલ પર પણ આ જ પ્રમોશન આવશે.',
      saved: 'પ્રમોશન સેવ થયું — પ્રિવ્યૂ અપડેટ થયો', failed: 'પ્રમોશન બદલી શકાયું નહીં', full: 'આ જાહેરાતના પોસ્ટ સ્લોટ પૂરા થઈ ગયા છે',
      noActive: 'જાહેરાત ચાલુ નથી', onlyDraft: 'પ્રમોશન ફક્ત ડ્રાફ્ટ કે તૈયાર પોસ્ટ પર બદલી શકાય', noDefault: 'કોઈ ડિફોલ્ટ પ્રમોશન નથી' },
    en: { title: 'Promotion', en: 'પ્રમોશન', badge: 'Promotion', left: 'posts left', def: 'Default', builtin: 'Built-in', none: 'No promotion',
      hint: 'The promotion you pick shows at once in the poster preview on the left and is saved in the Supabase DB. The pipeline renders the same poster on its next cycle (about 5–20 min). Reels built from this post carry the same promotion.',
      saved: 'Promotion saved — preview updated', failed: 'Could not change the promotion', full: 'This campaign has no post slots remaining',
      noActive: 'Campaign is not active', onlyDraft: 'Promotion can be changed on drafts and ready posts only', noDefault: 'No default promotion' },
  };
  const t = (k) => (T[L()] || T.gu)[k] ?? k;
  let onIds = new Set();

  /** Draft list: which posts carry a campaign the editor picked (non-default placements). */
  async function loadBadges(ids) {
    onIds = new Set();
    if (!ids?.length) return;
    const { data } = await sb.from('ad_placements').select('target').eq('kind', 'post').neq('status', 'released').in('target', ids.map(String));
    (data || []).forEach((r) => onIds.add(Number(r.target)));
  }
  const badge = (p) => (onIds.has(Number(p.id)) ? '<span class="promo-badge" title="' + esc(t('title')) + '">' + ic('ads') + ' ' + esc(t('badge')) + '</span>' : '');
  const panel = (p) => (/^mandi/.test(p.template || '') ? '' : '<div class="promo-box mbox" id="promo-box" data-post="' + p.id + '"><div class="ai-h"><span class="ai-t">' + ic('ads') + ' ' + esc(t('title')) + ' <small class="mut">· ' + esc(t('en')) + '</small></span></div><div class="promo-b"><span class="ai-spin"></span></div></div>');

  // Live band per post (public.post_bands): every Kalavad card draws Slide 1 / 2 in the browser with exactly this band, so a promotion change
  // (default switched, campaign deleted, per-post pick) shows on every card at the next render, no static export needed.
  const bands = new Map(); let dfltBand = null;
  async function loadBands(ids) {
    const want = [...new Set((ids || []).map(Number).filter(Boolean))]; if (!want.length) return;
    const { data, error } = await sb.rpc('post_bands', { p_ids: want }); if (error) throw error;
    dfltBand = data?.default || null; want.forEach((id) => bands.set(id, (data?.bands || {})[String(id)] ?? null));
  }
  /** undefined = not loaded yet; null = no promotion; string = band URL */
  const bandFor = (id) => (bands.has(Number(id)) ? bands.get(Number(id)) : undefined);
  const setBand = (id, b) => bands.set(Number(id), b || null);
  async function state(id) { const { data, error } = await sb.rpc('post_promotion', { p_post: id }); if (error) throw error; return data; }
  /** The band the post's poster carries for a state from post_promotion(). */
  const bandOf = (s) => (s && s.choice !== 'none' ? s.band_url || null : null);

  function paint(box, p, s, onBand) {
    const ed = can.edit() && ['draft', 'approved'].includes(p.status);
    const camps = s.campaigns || [], dflt = s.default || null;
    const cur = s.choice === 'none' ? 'none' : s.choice === 'campaign' ? String(s.campaign_id) : 'default';
    const opt = (val, title, sub, img, extra = '') => '<label class="promo-opt' + (cur === val ? ' on' : '') + '" data-v="' + esc(val) + '"><input type="radio" name="promo-pick" value="' + esc(val) + '" ' + (cur === val ? 'checked' : '') + ' ' + (ed ? '' : 'disabled') + '>'
      + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<span class="promo-noimg">' + ic('x') + '</span>') + '<span class="promo-tx"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>' + extra + '</label>';
    let html = '<div class="promo-list">';
    if (dflt) html += opt('default', dflt.advertiser, t('def') + (dflt.is_builtin ? ' · ' + t('builtin') : ''), dflt.band_post_url, '<span class="chip promo-chip">' + esc(t('def')) + '</span>');
    camps.filter((c) => !dflt || c.id !== dflt.id).forEach((c) => { html += opt(String(c.id), c.advertiser, c.posts_left + ' ' + t('left'), c.band_post_url); });
    html += opt('none', t('none'), dflt ? '' : t('noDefault'), null) + '</div>';
    $('.promo-b', box).innerHTML = html;
    onBand?.(bandOf(s), s);
    $$('input[name=promo-pick]', box).forEach((r) => r.addEventListener('change', async () => {
      const v = r.value; if (v === cur) return;
      $$('.promo-opt', box).forEach((x) => x.classList.toggle('on', x.dataset.v === v));
      // instant preview with the picked band, then persist in the DB
      const pick = v === 'none' ? null : v === 'default' ? dflt?.band_post_url : camps.find((c) => String(c.id) === v)?.band_post_url;
      onBand?.(pick || null, null);
      $$('input', box).forEach((x) => (x.disabled = true));
      try {
        const { data, error } = await sb.rpc('set_post_promo', { p_post: p.id, p_choice: v });
        if (error) throw error;
        if (data.choice === 'campaign') onIds.add(p.id); else onIds.delete(p.id);
        setBand(p.id, bandOf(data));
        document.querySelectorAll('.pcard[data-id="' + p.id + '"] .pimg').forEach((im) => { im.querySelector('.promo-badge')?.remove(); im.insertAdjacentHTML('beforeend', badge(p)); });
        toast('✓ ' + t('saved'), 'ok');
        paint(box, p, data, onBand);
      } catch (e) {
        const m = String(e.message || '');
        toast(t('failed') + ': ' + (/no post slots/.test(m) ? t('full') : /not active/.test(m) ? t('noActive') : /drafts and ready/.test(m) ? t('onlyDraft') : m), 'err');
        try { paint(box, p, await state(p.id), onBand); } catch { /* keep */ }
      }
    }));
  }

  async function mount(p, onBand) {
    const box = $('#promo-box'); if (!box) { onBand?.(null, null, true); return; }
    box.insertAdjacentHTML('beforeend', '<p class="fnote promo-hint">' + esc(t('hint')) + '</p>');
    try { paint(box, p, await state(p.id), onBand); } catch (e) { $('.promo-b', box).innerHTML = '<span class="mut">' + esc(e.message || '') + '</span>'; }
  }
  return { loadBadges, badge, panel, mount, state, bandOf, loadBands, bandFor, setBand };
}
