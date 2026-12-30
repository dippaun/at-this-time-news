// News Validation Analyzer UI helpers: the "no basic news content" tab, reason chips and the manual "Approve anyway" override.
// The pipeline stores posts.validation = {ok, reasons[], detail{}, override?}; failed stories arrive as status='rejected' + validation.ok=false.
export const REASONS = {
  no_photo: ['અસલી ફોટો નથી (માત્ર ટેક્સ્ટ કાર્ડ)', 'No real source photo'],
  no_body: ['સમાચારનો મુદ્દો/વિગત નથી', 'No real news body (who/what/where/when)'],
  promo: ['જાહેરાત / પ્રમોશન / સ્પામ', 'Promotion / ad / spam'],
  no_photo_basis: ['ફોટો વાર્તા સાથે મેળ ખાતો નથી', 'Photo has no basis in the story'],
  watermark: ['ફોટોમાં વોટરમાર્ક / લોગો', 'Watermark or logo on the photo'],
};
export const isNC = (p) => p?.status === 'rejected' && p.validation && p.validation.ok === false && !p.validation.override;
/** Filter a posts query for one drafts-view tab. 'nocontent' = validator rejects (no override); 'rejected' = human rejects only. */
export const freshSinceIso = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString();
/** Working lists (Draft, Ready, No content, Rejected, All) only show news from the last 24 hours (story.published_at).
 *  The Posted tab is the Instagram record and keeps every posted item, even after 24 hours. */
export function tabFilter(q, s, since = freshSinceIso()) {
  if (s === 'nocontent') return q.eq('status', 'rejected').eq('validation->>ok', 'false').is('validation->>override', null).is('ig_media_id', null).is('ig_published_at', null).gte('story.published_at', since);
  if (s === 'rejected') return q.eq('status', 'rejected').or('validation.is.null,validation->>ok.neq.false,validation->>override.eq.true').is('ig_media_id', null).is('ig_published_at', null).gte('story.published_at', since);
  if (s === 'all-recent') return q.gte('story.published_at', since);
  if (s === 'all') return q.or(`story.published_at.gte.${since},status.eq.published,ig_media_id.not.is.null,ig_published_at.not.is.null`);
  // Instagram publish state lives in the DB: a post with ig_media_id / ig_published_at is published even if an older
  // writer left status='approved'. Published tab includes those; Draft / Ready never show them.
  if (s === 'published') return q.or('status.eq.published,ig_media_id.not.is.null,ig_published_at.not.is.null');
  if (s === 'draft' || s === 'approved') return q.eq('status', s).is('ig_media_id', null).is('ig_published_at', null).gte('story.published_at', since);
  return s === 'all' ? q : q.eq('status', s);
}
export function validationModule({ sb, esc, ic, toast, L }) {
  const lang = () => (L() === 'gu' ? 0 : 1);
  const chips = (p) => ((p.validation?.reasons) || []).map((r) => `<span class="chip st-rejected" title="${esc((p.validation.detail || {})[r] || '')}">${esc((REASONS[r] || [r, r])[lang()])}</span>`).join('');
  const label = () => (lang() ? 'Approve anyway' : 'તો પણ મંજૂર કરો');
  return {
    chips,
    /** reason chips + the Approve-anyway button for a card or the editor sheet */
    box: (p, cls = '', btn = true) => (isNC(p) ? `<div class="vbox ${cls}"><div class="vchips">${chips(p)}</div>${btn ? `<button type="button" class="btn ok sm" data-anyway="${p.id}">${ic('check')} ${esc(label())}</button>` : ''}</div>` : ''),
    note: (p) => (isNC(p) ? `<p class="vnote">${esc(lang() ? 'News validator: this story did not pass the basic news-content check, so it is kept out of the drafts queue, posters and reels. Approve anyway to move it to drafts.' : 'ન્યૂઝ વેલિડેટર: આ સ્ટોરીમાં પાયાનું ન્યૂઝ કન્ટેન્ટ મળ્યું નથી, એટલે ડ્રાફ્ટ, પોસ્ટર કે રીલમાં જશે નહીં. “તો પણ મંજૂર કરો” દબાવો તો ડ્રાફ્ટમાં જશે.')}</p>` : ''),
    async approveAnyway(id, p) {
      const validation = { ...(p.validation || {}), override: true, override_at: new Date().toISOString() };
      const { data, error } = await sb.from('posts').update({ status: 'draft', validation }).eq('id', id).select('id');
      if (error) { toast(error.message, 'err'); return false; }
      if (!data?.length) { toast(lang() ? 'Editor role needed' : 'એડિટર પરવાનગી જોઈએ', 'err'); return false; }
      toast('✓ ' + (lang() ? 'Moved to drafts' : 'ડ્રાફ્ટમાં ખસેડ્યું')); return true;
    },
  };
}
