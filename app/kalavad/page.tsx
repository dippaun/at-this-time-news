/* eslint-disable @next/next/no-img-element */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Sprout, Play, Film, MapPin, Radio, RefreshCw } from 'lucide-react';
import { latestRates } from '@/lib/db';
import { kalavadStories, kalavadVideoStories, fmtTime, timeAgo, type KStory } from '@/lib/queries';
import { kalavadReels } from '@/lib/reels';
import { SECTIONS } from '@/lib/kalavad';
import { portalWorkspace } from '@/components/portal/portal-shell';
import { KalavadShell } from '@/components/kalavad/shell';
import { KCard, KLead, KCompact, kHref, sectionStyle } from '@/components/kalavad/cards';
import { KalavadPlayer, playableOf } from '@/components/kalavad/video';
import { KalavadPublishedVideos } from '@/components/kalavad/video-feed';
import { KNAV } from '@/components/kalavad/nav';
import { EmptyState } from '@/components/ui/empty';
import { frameUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: { absolute: 'AT THIS TIME KALAVAD' },
  description: 'કાલાવડ શહેર અને તાલુકાના ગામડાંના સમાચાર: કૃષિ/યાર્ડ, નગરપાલિકા, ક્રાઇમ, ઉત્સવ, વીડિયો અને રીલ્સ. દર ૫ મિનિટે અપડેટ.',
};
const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');

function EditorialHeading({ id, kicker, title, accent = 'bg-[#E31E24]', pill = 'bg-red-50 text-[#E31E24]' }: { id?: string; kicker: string; title: string; accent?: string; pill?: string }) {
  return (
    <div id={id} className="mb-5 flex scroll-mt-24 items-end justify-between gap-4 border-b border-slate-200 pb-3">
      <div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.12em] ${pill}`}>
          <span className={`size-1.5 rounded-full ${accent}`} />
          {kicker}
        </span>
        <h2 className="gu mt-1.5 text-2xl font-extrabold tracking-tight text-slate-950 md:text-3xl">{title}</h2>
      </div>
    </div>
  );
}

function Grid({ items, empty }: { items: KStory[]; empty: string }) {
  return items.length ? (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((s) => <KCard key={s.id} s={s} />)}
    </div>
  ) : (
    <EmptyState title={empty} className="py-8"><span className="gu">નવા સમાચાર આવતાં જ અહીં આપોઆપ દેખાશે.</span></EmptyState>
  );
}

/** Kalavad-only mandi block: real Agmarknet rates for "Kalawad APMC", or an honest "unavailable". Never fabricated. */
function KalavadMandi({ ws }: { ws: number }) {
  const r0 = latestRates(ws, 'કાલાવડ');
  const r = r0 && r0.yard === 'કાલાવડ' ? r0 : null;
  return (
    <div id="mandi" className="ke-section-band overflow-hidden rounded-3xl">
      <div className="relative overflow-hidden bg-gradient-to-r from-[#111c3a] to-[#1b2957] p-5 text-white">
        <div className="absolute -right-8 -top-10 size-36 rounded-full border-[22px] border-white/5" />
        <div className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.14em] text-emerald-300"><Sprout className="size-3.5" /> APMC બજાર ભાવ</div>
        <div className="gu mt-1 text-xl font-extrabold">કાલાવડ માર્કેટિંગ યાર્ડ</div>
        <div className="gu mt-1 text-[12px] text-white/75">{r ? `${r.date.split('-').reverse().join('/')} · ₹ / ${r.unit}` : 'સત્તાવાર ભાવ ઉપલબ્ધ નથી'}</div>
      </div>
      {r ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <th className="gu px-5 py-2.5 text-left font-semibold">જણસી</th>
              <th className="gu px-2 py-2.5 text-right font-semibold">નીચો</th>
              <th className="gu px-5 py-2.5 text-right font-semibold">ઊંચો</th>
            </tr>
          </thead>
          <tbody>
            {r.rows.slice(0, 10).map((x) => (
              <tr key={x.commodity} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                <td className="gu px-5 py-2.5 font-semibold text-slate-900">{x.commodity}</td>
                <td className="px-2 py-2.5 text-right tabular-nums text-slate-500">{fmt(x.min)}</td>
                <td className="px-5 py-2.5 text-right font-bold tabular-nums text-emerald-700">{fmt(x.max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="gu p-6 text-sm leading-relaxed text-slate-600">
          કાલાવડ યાર્ડના તાજા સત્તાવાર ભાવ હાલ પ્રકાશિત થયા નથી, તેથી અહીં કોઈ ભાવ બતાવવામાં આવતા નથી. અમે ખોટા કે અંદાજિત ભાવ ક્યારેય બતાવતા નથી — ભાવ આવતા જ આપોઆપ દેખાશે.
        </div>
      )}
      <div className="border-t border-slate-100 bg-slate-50 px-5 py-2.5 text-[11px] leading-relaxed text-slate-500">
        {r ? (
          <><span className="gu">ભાવ ₹ / {r.unit} (ક્વિન્ટલ ભાવ ÷ ૫)</span><br />Source: {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{r.source}</a> : r.source}</>
        ) : (
          <>Source: <a href="https://agmarknet.gov.in" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Agmarknet (Kalawad APMC)</a></>
        )}
      </div>
    </div>
  );
}

export default function KalavadPage() {
  const ws = portalWorkspace();
  const stories = kalavadStories(ws.id, 200);
  const lead = stories.find((s) => !s.yt && (!s.img_src || s.img_src === 'publisher')) || stories[0];
  const rest = stories.filter((s) => s.id !== lead?.id);
  const side = rest.slice(0, 3);
  const used = new Set([lead?.id, ...side.map((s) => s.id)]);
  const sec = (key: string) => stories.filter((s) => s.section === key);
  const general = stories.filter((s) => s.section === 'general' && !used.has(s.id));
  const videos = kalavadVideoStories(ws.id, 12);
  const reels = kalavadReels(6);
  const villages = Array.from(new Map(stories.flatMap((s) => s.villages).map((v) => [v.gu, v])).values());
  const now = fmtTime(Date.now());

  return (
    <KalavadShell>
      <div className="container py-6 md:py-8">
        {/* Masthead & Hero */}
        <section>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="gu inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-[11.5px] font-bold text-[#E31E24] ring-1 ring-red-200"><MapPin className="size-3" />કાલાવડ · જામનગર</span>
                <span className="gu inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-bold text-emerald-700 ring-1 ring-emerald-200"><Radio className="size-3" />દર ૫ મિનિટે અપડેટ</span>
              </div>
              <h1 className="gu mt-2 text-3xl font-extrabold tracking-tight text-slate-950 md:text-5xl">કાલાવડ <span className="text-[#E31E24]">સમાચાર</span></h1>
            </div>
            <div className="text-right text-xs text-slate-500">
              <div className="inline-flex items-center gap-1.5 font-medium"><RefreshCw className="size-3" />{now}</div>
              <div className="gu mt-0.5"><strong className="text-slate-900">{stories.length}</strong> સમાચાર{stories[0] ? ` · છેલ્લો ${timeAgo(stories[0].published_at)}` : ''}</div>
            </div>
          </div>

          {lead ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-8"><KLead s={lead} /></div>
              <div className="ke-section-band flex flex-col justify-between rounded-3xl p-4 lg:col-span-4">
                <div>
                  <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="gu text-sm font-extrabold text-slate-900">તાજા હેડલાઇન્સ</span>
                    <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#E31E24]">LIVE</span>
                  </div>
                  <div className="space-y-1.5">{side.map((s) => <KCompact key={s.id} s={s} />)}</div>
                </div>
                {villages.length ? (
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="gu mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">તાલુકાના ગામડાં</div>
                    <div className="flex flex-wrap gap-1.5">
                      {villages.slice(0, 8).map((v) => (
                        <a key={v.gu} href="#gaam" className="gu rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-slate-700 transition hover:border-[#E31E24] hover:bg-red-50 hover:text-[#E31E24]">
                          {v.gu}
                        </a>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <EmptyState title="કાલાવડ સમાચાર લોડ થઈ રહ્યા છે" className="py-12" />
          )}

          {/* Quick Section Jump Pills */}
          <div className="scrollbar-none mt-5 flex gap-2 overflow-x-auto pb-1">
            {KNAV.map((n) => {
              const st = sectionStyle(n.id);
              return (
                <a key={n.id} href={`#${n.id}`} className={`gu shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-bold transition hover:brightness-95 ${st.pill}`}>
                  {n.gu}
                </a>
              );
            })}
          </div>
        </section>

        {/* Visible Reels Showcase Band right near the top! */}
        <section id="reels" className="mt-10 scroll-mt-24 rounded-3xl border border-rose-200/70 bg-gradient-to-br from-rose-50/75 via-white to-amber-50/40 p-5 shadow-sm md:p-7">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E31E24] px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white">
                <Film className="size-3" /> Reels · 9:16
              </span>
              <h2 className="gu mt-1.5 text-2xl font-extrabold text-slate-950 md:text-3xl">કાલાવડ રીલ્સ — એન્કર બુલેટિન</h2>
            </div>
            <span className="gu text-xs font-semibold text-slate-500">{reels.length} તાજા બુલેટિન રીલ્સ</span>
          </div>
          {reels.length ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {reels.slice(0, 4).map((r) => (
                <figure key={r.tag} className="ke-card overflow-hidden rounded-2xl">
                  <video controls playsInline preload="none" poster={r.poster || undefined} src={r.url} className="aspect-[9/16] w-full bg-slate-950 object-cover" />
                  <figcaption className="gu p-3.5 text-[13px]">
                    <div className="font-bold text-slate-900">{r.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{r.story_ids.length} સમાચાર · {timeAgo(r.created_at)}</div>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <EmptyState title="રીલ્સ ટૂંક સમયમાં" icon={<Film />} className="py-8">
              <span className="gu">દર ૪–૫ નવા સમાચારનું એક એન્કર બુલેટિન રીલ આપોઆપ બનશે અને અહીં દેખાશે.</span>
            </EmptyState>
          )}
        </section>

        {/* Krushi + APMC Mandi */}
        <section className="mt-12 grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <EditorialHeading id="krushi" kicker="Agriculture" title="કૃષિ અને માર્કેટિંગ યાર્ડ" accent="bg-emerald-600" pill="bg-emerald-50 text-emerald-700" />
            <Grid items={sec('krushi').slice(0, 6)} empty="કૃષિ સમાચાર ટૂંક સમયમાં" />
          </div>
          <div className="lg:col-span-4"><KalavadMandi ws={ws.id} /></div>
        </section>

        {/* Remaining Colored Editorial Sections */}
        {SECTIONS.filter((x) => x.key !== 'krushi').map((s) => {
          const items = sec(s.key).slice(0, 6);
          const st = sectionStyle(s.key);
          return (
            <section key={s.key} className="mt-14">
              <EditorialHeading id={s.key} kicker={s.en} title={s.gu} accent={st.bar} pill={st.pill} />
              <Grid items={items} empty={`${s.gu} સમાચાર ટૂંક સમયમાં`} />
            </section>
          );
        })}

        {/* General Kalavad Stories */}
        {general.length ? (
          <section className="mt-14">
            <EditorialHeading kicker="Kalavad" title="વધુ કાલાવડ સમાચાર" accent="bg-[#1b2957]" pill="bg-slate-100 text-slate-700" />
            <Grid items={general.slice(0, 9)} empty="વધુ સમાચાર ટૂંક સમયમાં" />
          </section>
        ) : null}

        {/* Video News + Live Supabase Published Videos */}
        <section className="mt-14">
          <EditorialHeading id="video" kicker="Video News" title="કાલાવડ વિડિયો સમાચાર" accent="bg-violet-600" pill="bg-violet-50 text-violet-700" />
          {videos.length ? (
            <div className="grid gap-6 sm:grid-cols-2">
              {videos.slice(0, 4).map((v) => {
                const play = playableOf(v);
                return play ? (
                  <article key={v.id} className="ke-card overflow-hidden rounded-2xl">
                    <KalavadPlayer play={play} className="rounded-none border-0" />
                    <div className="p-4">
                      <Link href={kHref(v.id)} className="gu text-[17px] font-bold leading-snug text-slate-900 hover:text-[#E31E24]">{v.title}</Link>
                      <div className="mt-1.5 text-xs text-slate-500">{timeAgo(v.published_at)}</div>
                    </div>
                  </article>
                ) : null;
              })}
            </div>
          ) : null}
          <KalavadPublishedVideos />
        </section>

        {/* Instagram Post Drafts */}
        {stories.length ? (
          <section className="mt-14">
            <EditorialHeading kicker="Instagram" title="ઇન્સ્ટાગ્રામ પોસ્ટ ડ્રાફ્ટ" accent="bg-pink-600" pill="bg-pink-50 text-pink-700" />
            <div className="flex gap-4 overflow-x-auto pb-3">
              {stories.slice(0, 10).map((s) => (
                <Link key={s.id} href={kHref(s.id)} className="ke-card w-56 shrink-0 overflow-hidden rounded-2xl">
                  <img src={frameUrl(s.post_id!, s.rev, 'post', s.updated_at)} alt={s.title} className="w-full" loading="lazy" />
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </KalavadShell>
  );
}
