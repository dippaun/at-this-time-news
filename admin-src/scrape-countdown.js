// Live auto-scrape countdown for the Kalavad Admin top bar.
// Cadence: .github/workflows/pages.yml `*/5 * * * *` plus the keep-alive chain (~5 min, 24h IST).
// That pipeline is more frequent than a 30-minute daytime window, so the pill follows the 5-minute loop.
const TZ = 'Asia/Calcutta';
export const SCRAPE_EVERY_MIN = 5;

const pad = (n) => String(n).padStart(2, '0');

const istParts = (d = new Date()) => Object.fromEntries(
  new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]),
);

/** Instant for an IST wall-clock time. IST is UTC+05:30 with no DST. */
const istWallToDate = (y, mo, d, h, mi, s = 0) => new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - 5.5 * 3600e3);

export function nextScrapeAt(now = new Date()) {
  const p = istParts(now);
  const minute = +p.minute;
  const second = +p.second;
  const ms = now.getMilliseconds();
  const hourNow = +p.hour === 24 ? 0 : +p.hour;
  const mod = minute % SCRAPE_EVERY_MIN;
  let addMin = (SCRAPE_EVERY_MIN - mod) % SCRAPE_EVERY_MIN;
  // Exact slot (HH:M0:00.000): scrape is due now. Otherwise roll forward to the next 5-minute IST mark.
  if (addMin === 0 && (second > 0 || ms > 0)) addMin = SCRAPE_EVERY_MIN;
  if (addMin === 0) return new Date(now.getTime() - ms);
  const slotMin = minute + addMin;
  const hourBump = Math.floor(slotMin / 60);
  const nextMin = slotMin % 60;
  let hour = hourNow + hourBump;
  let day = +p.day, month = +p.month, year = +p.year;
  if (hour >= 24) {
    hour -= 24;
    const noon = istWallToDate(year, month, day, 12, 0, 0);
    const nextDay = istParts(new Date(noon.getTime() + 24 * 3600e3));
    year = +nextDay.year; month = +nextDay.month; day = +nextDay.day;
  }
  return istWallToDate(year, month, day, hour, nextMin, 0);
}

export function remainParts(target, now = new Date()) {
  const total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  return { total, h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

export function formatRemain(parts) {
  return parts.h > 0 ? `${pad(parts.h)}:${pad(parts.m)}:${pad(parts.s)}` : `${pad(parts.m)}:${pad(parts.s)}`;
}

export function formatIst(d) {
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(d)) + ' IST';
}

const newestIso = (...vals) => {
  const t = vals.filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => Number.isFinite(n));
  return t.length ? new Date(Math.max(...t)).toISOString() : null;
};

/** Last scan time from Supabase tables the admin can read directly (no intermediate server). */
export async function fetchLastScan(sb) {
  const [stories, social, jobs, runs] = await Promise.all([
    sb.from('stories').select('fetched_at,published_at,synced_at').eq('kalavad', true).order('fetched_at', { ascending: false, nullsFirst: false }).limit(1),
    sb.from('social_scan_runs').select('finished_at,started_at').order('started_at', { ascending: false }).limit(1),
    sb.from('jobs').select('done_at,created_at').order('created_at', { ascending: false }).limit(1),
    sb.from('discovery_runs').select('finished_at,started_at').order('started_at', { ascending: false }).limit(1),
  ]);
  const story = stories.data?.[0];
  const scan = social.data?.[0];
  const job = jobs.data?.[0];
  const run = runs.data?.[0];
  return newestIso(
    story?.fetched_at, story?.published_at, story?.synced_at,
    scan?.finished_at, scan?.started_at,
    job?.done_at, job?.created_at,
    run?.finished_at, run?.started_at,
  );
}

export function scrapeCountdownCopy(lang, remain, nextAt, lastScan) {
  const gu = lang === 'gu';
  const prefix = gu ? 'આગામી સ્કેન' : 'Next scrape';
  const due = remain.total <= 0;
  const clock = due ? (gu ? 'હમણાં' : 'now') : formatRemain(remain);
  const nextLine = gu ? `આગામી સ્કેન: ${formatIst(nextAt)}` : `Next scrape: ${formatIst(nextAt)}`;
  const lastLine = lastScan
    ? (gu ? `છેલ્લું સ્કેન: ${formatIst(lastScan)}` : `Last scan: ${formatIst(lastScan)}`)
    : (gu ? 'છેલ્લું સ્કેન: હજુ નથી' : 'Last scan: none yet');
  const cadence = gu ? 'દર 5 મિનિટે · IST' : 'Every 5 min · IST';
  return { prefix, clock, due, title: `${nextLine}\n${lastLine}\n${cadence}` };
}

export function scrapePillHTML(lang) {
  const copy = scrapeCountdownCopy(lang, remainParts(nextScrapeAt()), nextScrapeAt(), null);
  const title = copy.title.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<div class="scrape-cd" id="scrape-cd" title="${title}"><i class="dot-live g" aria-hidden="true"></i><small>${copy.prefix}</small><span id="scrape-cd-t">${copy.clock}</span></div>`;
}

export function paintScrapePill(root, lang, lastScan) {
  const el = root?.querySelector?.('#scrape-cd') || (typeof document !== 'undefined' ? document.getElementById('scrape-cd') : null);
  if (!el) return;
  const now = new Date();
  const nextAt = nextScrapeAt(now);
  const copy = scrapeCountdownCopy(lang, remainParts(nextAt, now), nextAt, lastScan);
  const small = el.querySelector('small');
  const clock = el.querySelector('#scrape-cd-t');
  if (small) small.textContent = copy.prefix;
  if (clock) clock.textContent = copy.clock;
  el.title = copy.title;
  el.classList.toggle('due', copy.due);
  el.setAttribute('aria-label', `${copy.prefix} ${copy.clock}`);
}
