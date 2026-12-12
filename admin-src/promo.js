// Include promotion (પ્રમોશન ઉમેરો) in the post draft editor + "પ્રમોશન" badge on draft cards.
// State lives in Supabase: public.post_promotions (editor choice) + public.ad_placements (the counted ad slot).
// RPCs: post_promotion(post) reads, set_post_promotion(post, on, campaign) claims / releases the slot (editors only).
export function promoModule({ sb, $, $$, esc, toast, ic, can, L }) {
  const T = {
    gu: { title: 'પ્રમોશન ઉમેરો', en: 'Include promotion', badge: 'પ્રમોશન', pick: 'જાહેરાત', left: 'પોસ્ટ બાકી', reelsLeft: 'રીલ બાકી',
      hint: 'ચાલુ કરો તો આ પોસ્ટના પોસ્ટર પર અને આ પોસ્ટમાંથી બનતી રીલ (પસંદ કરેલી રીલ અને દૈનિક બુલેટિન) પર જાહેરાતનું ફૂટર આવશે. બંધ કરો તો જાહેરાત નીકળી જશે અને સ્લોટ પાછો મળશે.',
      on: 'પ્રમોશન ઉમેરાયું — આગામી સાયકલમાં (લગભગ 5–20 મિનિટ) પોસ્ટર પર ફૂટર આવશે', off: 'પ્રમોશન કાઢ્યું — સ્લોટ પાછો આપ્યો, આગામી સાયકલમાં પોસ્ટર ફરી બનશે',
      pending: '⏳ ફૂટર પાઇપલાઇનની આગામી સાયકલમાં પોસ્ટર પર મુકાશે / નીકળશે', none: 'કોઈ ચાલુ જાહેરાત નથી', full: 'આ જાહેરાતના પોસ્ટ સ્લોટ પૂરા થઈ ગયા છે',
      noActive: 'જાહેરાત ચાલુ નથી', onlyDraft: 'પ્રમોશન ફક્ત ડ્રાફ્ટ કે તૈયાર પોસ્ટ પર ઉમેરી શકાય', failed: 'પ્રમોશન બદલી શકાયું નહીં' },
    en: { title: 'Include promotion', en: 'પ્રમોશન ઉમેરો', badge: 'પ્રમોશન', pick: 'Campaign', left: 'posts left', reelsLeft: 'reels left',
      hint: 'When on, the ad footer goes on this post\'s poster and on reels built from it (custom reels and the daily bulletin). Turning it off removes the ad and gives the slot back.',
      on: 'Promotion included — the footer appears on the poster after the next cycle (about 5–20 min)', off: 'Promotion removed — slot returned, the poster is rebuilt on the next cycle',
      pending: '⏳ the footer is added to / removed from the poster on the pipeline\'s next cycle', none: 'No active campaign', full: 'This campaign has no post slots remaining',
      noActive: 'Campaign is not active', onlyDraft: 'Promotion can be added to drafts and ready posts only', failed: 'Could not change the promotion' },
  };
  const t = (k) => (T[L()] || T.gu)[k] ?? k;
  let onIds = new Set();

  /** Draft list: which posts carry an ad right now (placed post placements). */
  async function loadBadges(ids) {
    onIds = new Set();
    if (!ids?.length) return;
    const { data } = await sb.from('ad_placements').select('target').eq('kind', 'post').neq('status', 'released').in('target', ids.map(String));
    (data || []).forEach((r) => onIds.add(Number(r.target)));
  }
  const badge = (p) => (onIds.has(Number(p.id)) ? '<span class="promo-badge" title="' + esc(t('title')) + '">' + ic('ads') + ' ' + esc(t('badge')) + '</span>' : '');

  const panel = (p) => (/^mandi/.test(p.template || '') ? '' : '<div class="promo-box mbox" id="promo-box" data-post="' + p.id + '"><div class="ai-h"><span class="ai-t">' + ic('ads') + ' ' + esc(t('title')) + ' <small class="mut">· ' + esc(t('en')) + '</small></span></div><div class="promo-b"><span class="ai-spin"></span></div></div>');

  async function state(id) { const { data, error } = await sb.rpc('post_promotion', { p_post: id }); if (error) throw error; return data; }

  function paint(box, p, s) {
    const ed = can.edit() && ['draft', 'approved'].includes(p.status);
    const camps = (s.campaigns || []);
    const cur = s.campaign_id || null;
    const def = cur || (camps.find((c) => c.posts_left > 0) || camps[0])?.id || null;
    const opts = camps.map((c) => '<option value="' + c.id + '" ' + (c.id === def ? 'selected' : '') + '>' + esc(c.advertiser) + ' · ' + c.posts_left + ' ' + esc(t('left')) + ' · ' + c.reels_left + ' ' + esc(t('reelsLeft')) + '</option>').join('');
    $('.promo-b', box).innerHTML = '<label class="switch promo-sw"><input type="checkbox" id="promo-on" ' + (s.on ? 'checked' : '') + ' ' + (ed && (camps.length || s.on) ? '' : 'disabled') + '><span></span><b>' + esc(t('title')) + '</b></label>'
      + (camps.length > 1 ? '<label class="promo-pick"><span class="lt">' + esc(t('pick')) + '</span><select id="promo-camp" ' + (ed ? '' : 'disabled') + '>' + opts + '</select></label>'
        : camps.length === 1 ? '<span class="chip">' + esc(camps[0].advertiser) + ' · ' + camps[0].posts_left + ' ' + esc(t('left')) + '</span>' : '<span class="chip">' + esc(t('none')) + '</span>')
      + (s.on ? '<span class="chip promo-chip">' + ic('ads') + ' ' + esc(t('badge')) + (s.advertiser ? ' · ' + esc(s.advertiser) : '') + '</span>' : '');
    const st = $('#promo-s', box);
    if (st) { st.hidden = !s.on; st.innerHTML = s.on ? '<span class="mut">' + esc(t('pending')) + '</span>' : ''; }
    const sel = $('#promo-camp', box), sw = $('#promo-on', box);
    const run = async (on, camp) => {
      $$('input, select', box).forEach((x) => (x.disabled = true));
      try {
        const { data, error } = await sb.rpc('set_post_promotion', { p_post: p.id, p_on: on, p_campaign: camp ?? null });
        if (error) throw error;
        if (on) onIds.add(p.id); else onIds.delete(p.id);
        document.querySelectorAll('.pcard[data-id="' + p.id + '"] .pimg').forEach((im) => { im.querySelector('.promo-badge')?.remove(); if (on) im.insertAdjacentHTML('beforeend', badge(p)); });
        toast('✓ ' + t(on ? 'on' : 'off'), 'ok');
        paint(box, p, data);
      } catch (e) {
        const m = String(e.message || '');
        toast(t('failed') + ': ' + (/no post slots/.test(m) ? t('full') : /not active/.test(m) ? t('noActive') : /no active campaign/.test(m) ? t('none') : /drafts and ready/.test(m) ? t('onlyDraft') : m), 'err');
        try { paint(box, p, await state(p.id)); } catch { if (sw) sw.checked = !on; }
      }
    };
    sw?.addEventListener('change', () => run(sw.checked, sw.checked ? (sel ? Number(sel.value) : def) : null));
    // changing the campaign while on = move the promotion to that campaign
    sel?.addEventListener('change', () => { if (sw.checked && Number(sel.value) !== cur) run(true, Number(sel.value)); });
  }

  async function mount(p) {
    const box = $('#promo-box'); if (!box) return;
    box.insertAdjacentHTML('beforeend', '<div class="ai-s" id="promo-s" hidden></div><p class="fnote promo-hint">' + esc(t('hint')) + '</p>');
    try { paint(box, p, await state(p.id)); } catch (e) { $('.promo-b', box).innerHTML = '<span class="mut">' + esc(e.message || '') + '</span>'; }
  }
  return { loadBadges, badge, panel, mount };
}
