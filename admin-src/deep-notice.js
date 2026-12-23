// Persistent Deep request notices for Kalavad Admin.
// Tracked IDs live in localStorage so a notice survives refresh / tab switches
// until the editor presses OK. Direct Supabase reads stay in main.js.

export const DEEP_NOTICE_KEY = 'att-deep-notices';
export const BUSY_STATUSES = new Set(['queued', 'pending', 'running', 'in_progress']);
export const FAIL_STATUSES = new Set(['failed', 'error']);
export const DONE_STATUSES = new Set(['done', 'failed', 'error']);

const ACK_CAP = 80;

export const isBusyStatus = (status) => BUSY_STATUSES.has(String(status || ''));
export const isFailStatus = (status) => FAIL_STATUSES.has(String(status || ''));
export const isFinishedStatus = (status) => DONE_STATUSES.has(String(status || '')) || (!isBusyStatus(status) && !!status);

export function parseNewsNote(note) {
  const s = String(note || '');
  const m = s.match(/Inserted\s+(\d+)/i);
  const count = m ? Number(m[1]) : null;
  const idm = s.match(/post IDs?:\s*([0-9,\s]*)/i);
  const ids = idm
    ? idm[1].split(',').map((x) => Number(String(x).trim())).filter((n) => Number.isInteger(n) && n > 0)
    : [];
  const none = count === 0 || /no new|none added|Inserted\s+0\b/i.test(s);
  return { count: count == null && none ? 0 : count, ids, none: none || count === 0 };
}

export function emptyStore() {
  return { tracked: {}, acked: [] };
}

export function readStore(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(DEEP_NOTICE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw);
    const tracked = parsed && typeof parsed.tracked === 'object' && parsed.tracked ? parsed.tracked : {};
    const acked = Array.isArray(parsed?.acked) ? parsed.acked.map(String) : [];
    return { tracked, acked };
  } catch {
    return emptyStore();
  }
}

export function writeStore(store, storage = globalThis.localStorage) {
  const acked = [...new Set((store.acked || []).map(String))].slice(-ACK_CAP);
  const tracked = {};
  for (const [id, row] of Object.entries(store.tracked || {})) {
    if (!id || acked.includes(String(id))) continue;
    tracked[id] = row;
  }
  storage?.setItem?.(DEEP_NOTICE_KEY, JSON.stringify({ tracked, acked }));
  return { tracked, acked };
}

export function isAcked(id, store = readStore()) {
  return store.acked.includes(String(id));
}

export function trackRequest(req, storage = globalThis.localStorage) {
  if (!req?.id) return readStore(storage);
  const store = readStore(storage);
  const id = String(req.id);
  if (store.acked.includes(id)) return store;
  store.tracked[id] = { ...(store.tracked[id] || {}), ...req, id };
  return writeStore(store, storage);
}

export function dropRequest(id, storage = globalThis.localStorage) {
  const store = readStore(storage);
  const key = String(id || '');
  if (!key) return store;
  delete store.tracked[key];
  return writeStore(store, storage);
}

export function ackRequest(id, storage = globalThis.localStorage) {
  const store = readStore(storage);
  const key = String(id || '');
  if (!key) return store;
  delete store.tracked[key];
  if (!store.acked.includes(key)) store.acked.push(key);
  return writeStore(store, storage);
}

export function visibleRequests(store = readStore()) {
  return Object.values(store.tracked || {})
    .filter((r) => r?.id && !store.acked.includes(String(r.id)))
    .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
}

export function newsFound(req) {
  if (!req || req.action !== 'fetch_news' || req.status !== 'done') return false;
  if (Number(req.newsCount) > 0) return true;
  const parsed = parseNewsNote(req.result_note);
  return parsed.count > 0;
}

function clipNote(note) {
  return String(note || '').replace(/\s+/g, ' ').trim().slice(0, 220);
}

export function noticeCopy(req, lang = 'gu') {
  const gu = lang === 'gu';
  const busy = isBusyStatus(req?.status);
  const fail = isFailStatus(req?.status);
  const action = req?.action || '';
  const note = clipNote(req?.result_note);
  const parsed = parseNewsNote(req?.result_note);
  const count = Number.isFinite(Number(req?.newsCount)) ? Number(req.newsCount) : parsed.count;
  const headlines = Array.isArray(req?.headlines) ? req.headlines.filter(Boolean).slice(0, 3) : [];

  if (busy) {
    if (action === 'fetch_news') {
      return gu
        ? 'વિનંતી Deep ને મોકલી દેવામાં આવી છે — Deep તાજા કાલાવડ સમાચાર લાવી રહ્યા છે...'
        : 'Request sent to Deep — Deep is fetching the latest Kalavad news...';
    }
    return gu
      ? 'વિનંતી Deep ને મોકલી દેવામાં આવી છે — Deep પોસ્ટ તૈયાર કરી રહ્યા છે, થોડી જ વારમાં અપડેટ થઈ જશે...'
      : 'Request sent to Deep — Deep is preparing the post and it will update shortly...';
  }

  if (fail) {
    const base = gu ? 'Deep વિનંતી પૂરી ન થઈ.' : 'The Deep request did not finish.';
    return note ? `${base} ${note}` : base;
  }

  if (action === 'fetch_news') {
    if (count === 0 || parsed.none) {
      return gu ? 'નવા કાલાવડ સમાચાર મળ્યા નથી.' : 'No new Kalavad news found.';
    }
    if (count > 0) {
      const head = headlines.length ? ` ${headlines.join(' · ')}` : '';
      return gu
        ? `નવા કાલાવડ સમાચાર મળ્યા — ${count} ડ્રાફ્ટ ઉમેરાયા.${head}`
        : `New Kalavad news found — ${count} draft${count === 1 ? '' : 's'} added.${head}`;
    }
    return gu ? 'Deep એ સમાચાર તપાસ પૂરી કરી. ડ્રાફ્ટ યાદી જુઓ.' : 'Deep finished the news check. Review the drafts list.';
  }

  const doneByAction = {
    update_photo: gu ? 'Deep એ ફોટો અપડેટ કરી દીધો.' : 'Deep updated the photo.',
    update_copy: gu ? 'Deep એ લખાણ અપડેટ કરી દીધું.' : 'Deep updated the copy.',
    make_audio_video: gu ? 'Deep એ ઓડિયો અને રીલ તૈયાર કરી દીધાં.' : 'Deep finished the audio and reel.',
    custom: gu ? 'Deep એ પોસ્ટ અપડેટ કરી દીધી.' : 'Deep updated the post.',
    reel_caption: gu ? 'Deep એ કૅપ્શન અપડેટ કરી દીધું.' : 'Deep updated the caption.',
  };
  const base = doneByAction[action] || (gu ? 'Deep એ કામ પૂરું કર્યું.' : 'Deep finished the request.');
  if (!note) return base;
  if (/^https?:\/\//i.test(note) || /->\s*https?:\/\//i.test(note)) return base;
  return `${base} ${note}`;
}

export function noticeTitle(req, lang = 'gu') {
  const gu = lang === 'gu';
  return ({
    update_photo: 'Deep ફોટો બનાવી દે?',
    update_copy: 'Deep લખાણ બનાવી દે?',
    make_audio_video: 'Deep ઓડિયો + રીલ બનાવી દે?',
    custom: 'Deep અપડેટ કરી દે?',
    reel_caption: gu ? 'Deep કૅપ્શન બનાવી દે?' : 'Deep, write the caption?',
    fetch_news: gu ? 'Deep તાજા સમાચાર લાવો' : 'Fetch latest news',
  }[req?.action] || req?.action || 'Deep');
}

export function noticeHtml(req, { lang = 'gu', esc = (s) => String(s ?? '') } = {}) {
  if (!req) return '';
  const busy = isBusyStatus(req.status);
  const ok = req.status === 'done';
  const found = newsFound(req);
  const title = noticeTitle(req, lang);
  const msg = noticeCopy(req, lang);
  const okLabel = lang === 'gu' ? 'ઠીક છે' : 'OK';
  const flag = found ? `<em class="deep-notice-flag">${esc(lang === 'gu' ? 'નવા સમાચાર' : 'New news')}</em>` : '';
  const okBtn = busy ? '' : `<button type="button" class="btn sm deep-notice-ok" data-deep-ok="${esc(req.id)}">${esc(okLabel)}</button>`;
  return `<div class="atur-load deep-notice ${busy ? 'busy' : ok ? 'ok' : 'err'}${found ? ' found' : ''}" data-atur-load="${esc(req.id || '')}" data-deep-notice="${esc(req.id || '')}" role="status" aria-live="polite">
    <span class="atur-spin ${busy ? 'on' : ''}" aria-hidden="true"></span>
    <div class="deep-notice-body"><b>${esc(title)}</b>${flag}<p>${esc(msg)}</p></div>
    ${okBtn}
  </div>`;
}
