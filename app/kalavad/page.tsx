/* eslint-disable @next/next/no-img-element */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Sprout, Play, Film, MapPin, Radio, RefreshCw } from 'lucide-react';
import { latestRates } from '@/lib/db';
import { kalavadStories, kalavadVideoStories, fmtTime, timeAgo, type KStory } from '@/lib/queries';
import { kalavadReels } from '@/lib/reels';
import { SECTIONS } from '@/lib/kalavad';
import { portalWorkspace, SectionTitle } from '@/components/portal/portal-shell';
import { KalavadShell } from '@/components/kalavad/shell';
import { KCard, KLead, KCompact, kHref } from '@/components/kalavad/cards';
import { KalavadPlayer, playableOf } from '@/components/kalavad/video';
import { KalavadPublishedVideos } from '@/components/kalavad/video-feed';
import { KNAV } from '@/components/kalavad/nav';
import { SmartImage } from '@/components/ui/client';
import { EmptyState } from '@/components/ui/empty';
import { Badge } from '@/components/ui/badge';
import { frameUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: { absolute: 'AT THIS TIME KALAVAD' }, description: 'કાલાવડ શહેર અને તાલુકાના ગામડાંના સમાચાર: કૃષિ/યાર્ડ, નગરપાલિકા, ક્રાઇમ, ઉત્સવ, વીડિયો અને રીલ્સ. દર ૫ મિનિટે અપડેટ.' };
const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');

function Grid({ items, empty }: { items: KStory[]; empty: string }) {
  return items.length ? <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">{items.map((s) => <KCard key={s.id} s={s} />)}</div>
    : <EmptyState title={empty} className="py-8"><span className="gu">નવા સમાચાર આવતાં જ અહીં આપોઆપ દેખાશે.</span></EmptyState>;
}

/** Kalavad-only mandi block: real Agmarknet rates for "Kalawad APMC", or an honest "unavailable". Never fabricated. */
function KalavadMandi({ ws }: { ws: number }) {
  const r0 = latestRates(ws, 'કાલાવડ');
  const r = r0 && r0.yard === 'કાલાવડ' ? r0 : null;
  return (
    <div id="mandi" className="ke-section-band overflow-hidden rounded-3xl">
      <div className="relative overflow-hidden bg-gradient-to-r from-[#111c3a] to-[#1b2957] p-5 text-white">
        <div className="absolute -right-8 -top-10 size-36 rounded-full border-[22px] border-white/5" />
        <div className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.14em] text-white/60"><Sprout className="size-3.5" /> APMC બજાર ભાવ</div>
        <div className="gu mt-1 text-xl font-extrabold">કાલાવડ માર્કેટિંગ યાર્ડ</div>
        <div className="gu mt-1 text-[12px] text-white/70">{r ? `${r.date.split('-').reverse().join('/')} · ₹ / ${r.unit}` : 'સત્તાવાર ભાવ ઉપલબ્ધ નથી'}</div>
      </div>
      {r ? (
        <table className="w-full text-sm">
          <thead><tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground"><th className="gu px-5 py-2.5 text-left font-medium">જણસી</th><th className="gu px-2 py-2.5 text-right font-medium">નીચો</th><th className="gu px-5 py-2.5 text-right font-medium">ઊંચો</th></tr></thead>
          <tbody>{r.rows.slice(0, 10).map((x) => (
            <tr key={x.commodity} className="border-b last:border-0 hover:bg-muted/50"><td className="gu px-5 py-2.5 font-semibold">{x.commodity}</td><td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">{fmt(x.min)}</td><td className="px-5 py-2.5 text-right font-semibold tabular-nums">{fmt(x.max)}</td></tr>
          ))}</tbody>
        </table>
      ) : <div className="gu p-6 text-sm leading-relaxed text-muted-foreground">કાલાવડ યાર્ડના તાજા સત્તાવાર ભાવ હાલ પ્રકાશિત થયા નથી, તેથી અહીં કોઈ ભાવ બતાવવામાં આવતા નથી. અમે ખોટા કે અંદાજિત ભાવ ક્યારેય બતાવતા નથી — ભાવ આવતા જ આપોઆપ દેખાશે.</div>}
      <div className="border-t bg-muted/40 px-5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
        {r ? <><span className="gu">ભાવ ₹ / {r.unit} (ક્વિન્ટલ ભાવ ÷ ૫)</span><br />Source: {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{r.source}</a> : r.source}</>
          : <>Source: <a href="https://agmarknet.gov.in" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Agmarknet (Kalawad APMC)</a></>}
      </div>
    </div>
  );
}

export default function KalavadPage() {
  const ws = portalWorkspace();
  const all = kalavadStories(ws.id, 200);
  const stories = all;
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
      <div className="container py-8">
        {/* Hero */}
        <section>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2"><Badge tone="brand"><MapPin />કાલાવડ · જામનગર</Badge><Badge tone="success"><Radio />દર ૫ મિનિટે અપડેટ</Badge></div>
              <h1 className="gu mt-3 text-4xl font-extrabold tracking-tight md:text-6xl">કાલાવડ <span className="text-brand-red">સમાચાર</span></h1>
              <p className="gu mt-2 max-w-2xl text-muted-foreground">કાલાવડ શહેર, તાલુકાના ગામડાં, માર્કેટિંગ યાર્ડ, નગરપાલિકા અને પોલીસના જ સમાચાર — બીજું કંઈ નહીં.</p>
            </div>
            <div className="text-right text-[13px] text-muted-foreground"><div className="inline-flex items-center gap-1.5"><RefreshCw className="size-3.5" />{now}</div><div className="gu mt-1"><b className="text-foreground">{stories.length}</b> સમાચાર{stories[0] ? ` · છેલ્લો ${timeAgo(stories[0].published_at)}` : ''}</div></div>
          </div>
          {lead ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-8"><KLead s={lead} /></div>
              <div className="flex flex-col gap-1 lg:col-span-4">
                <div className="gu mb-1 px-2 text-[12px] font-bold uppercase tracking-[0.14em] text-muted-foreground">તાજા સમાચાર</div>
                {side.map((s) => <KCompact key={s.id} s={s} />)}
              </div>
            </div>
          ) : <EmptyState title="હાલ કોઈ સમાચાર નથી"><span className="gu">કાલાવડના નવા સમાચાર મળતાં જ અહીં દેખાશે.</span></EmptyState>}
          <div className="mt-6 flex flex-wrap gap-2">{KNAV.map((n) => <Link key={n.id} href={`#${n.id}`} className="gu rounded-full border bg-card px-4 py-1.5 text-[14px] font-semibold shadow-soft transition hover:border-primary/40 hover:text-primary">{n.gu}</Link>)}</div>
        </section>

        {/* Krushi / Mandi */}
        <section className="mt-16">
          <SectionTitle id="krushi" kicker="Krushi & Mandi" title="કૃષિ અને માર્કેટિંગ યાર્ડ" tone="agri" />
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-4"><KalavadMandi ws={ws.id} /></div>
            <div className="lg:col-span-8">{sec('krushi').length ? <div className="grid gap-6 sm:grid-cols-2">{sec('krushi').slice(0, 4).map((s) => <KCard key={s.id} s={s} />)}</div> : <EmptyState title="યાર્ડ/ખેતીના નવા સમાચાર નથી" className="h-full py-10"><span className="gu">કાલાવડ યાર્ડ અને ખેતી અંગેના સમાચાર આવતાં અહીં દેખાશે.</span></EmptyState>}</div>
          </div>
        </section>

        {/* Gaam */}
        <section className="mt-16">
          <SectionTitle id="gaam" kicker="Villages" title="ગામડાં" />
          {villages.length ? <div className="mb-5 flex flex-wrap gap-2">{villages.map((v) => <Badge key={v.gu} tone="outline" className="gu px-3 py-1 text-[13px]"><MapPin />{v.gu}</Badge>)}</div> : null}
          <Grid items={sec('gaam')} empty="ગામડાંના નવા સમાચાર નથી" />
        </section>

        {/* Civic / crime / events */}
        <section className="mt-16"><SectionTitle id="civic" kicker="Civic" title={SECTIONS[1].gu} /><Grid items={sec('civic')} empty="નગરપાલિકા/તંત્રના નવા સમાચાર નથી" /></section>
        <section className="mt-16"><SectionTitle id="crime" kicker="Crime & Police" title={SECTIONS[3].gu} /><Grid items={sec('crime')} empty="ક્રાઇમના નવા સમાચાર નથી" /></section>
        <section className="mt-16"><SectionTitle id="events" kicker="Events & Religion" title={SECTIONS[4].gu} /><Grid items={sec('events')} empty="ઉત્સવ/ધર્મના નવા સમાચાર નથી" /></section>
        {general.length ? <section className="mt-16"><SectionTitle kicker="More" title="અન્ય સમાચાર" /><Grid items={general} empty="" /></section> : null}

        {/* Video news: pipeline Kalavad videos + approved social video posts */}
        <section className="mt-16">
          <SectionTitle id="video" kicker="Video News" title="વિડિયો સમાચાર" />
          {videos.length ? (
            <div className="grid gap-6 sm:grid-cols-2">
              {videos.slice(0, 8).map((s) => {
                const play = playableOf(s);
                return (
                  <article key={s.id} className="overflow-hidden rounded-2xl border bg-card shadow-soft">
                    {play ? <KalavadPlayer play={play} className="rounded-none border-0" /> : <Link href={kHref(s.id)}><SmartImage src={s.image_url} label="કાલાવડ" className="aspect-video w-full" /></Link>}
                    <div className="space-y-2 p-4">
                      <Link href={kHref(s.id)} className="gu line-clamp-2 text-[16px] font-bold leading-snug hover:text-primary">{s.title}</Link>
                      <p className="gu line-clamp-2 text-sm text-muted-foreground">{s.summary}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : <EmptyState title="હાલ કોઈ વિડિયો સમાચાર નથી" icon={<Play />} className="py-8"><span className="gu">કાલાવડ તાલુકાના વિડિયો સમાચાર મંજૂર થતાં અહીં ચાલશે.</span></EmptyState>}
          <KalavadPublishedVideos />
        </section>

        {/* Reels */}
        <section className="mt-16">
          <SectionTitle id="reels" kicker="Reels" title="કાલાવડ રીલ્સ — એન્કર બુલેટિન" />
          {reels.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {reels.map((r) => (
                <figure key={r.tag} className="ke-card overflow-hidden rounded-2xl">
                  <video controls playsInline preload="none" poster={r.poster || undefined} src={r.url} className="aspect-[9/16] w-full bg-black object-cover" />
                  <figcaption className="gu p-3 text-[13px]"><div className="font-bold">{r.title}</div><div className="text-muted-foreground">{r.story_ids.length} સમાચાર · {timeAgo(r.created_at)}</div></figcaption>
                </figure>
              ))}
            </div>
          ) : <EmptyState title="રીલ્સ ટૂંક સમયમાં" icon={<Film />} className="py-8"><span className="gu">દર ૪–૫ નવા સમાચારનું એક એન્કર બુલેટિન રીલ આપોઆપ બનશે અને અહીં દેખાશે.</span></EmptyState>}
        </section>

        {/* Instagram drafts */}
        {stories.length ? (
          <section className="mt-16">
            <SectionTitle kicker="Instagram" title="ઇન્સ્ટાગ્રામ પોસ્ટ ડ્રાફ્ટ" />
            <div className="flex gap-4 overflow-x-auto pb-3">
              {stories.slice(0, 10).map((s) => (
                <Link key={s.id} href={kHref(s.id)} className="w-60 shrink-0"><img src={frameUrl(s.post_id!, s.rev, 'post', s.updated_at)} alt={s.title} className="w-full rounded-xl border shadow-soft" loading="lazy" /></Link>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </KalavadShell>
  );
}
