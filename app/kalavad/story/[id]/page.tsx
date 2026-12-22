/* eslint-disable @next/next/no-img-element */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowUpRight, Clock, MapPin, Download } from 'lucide-react';
import { storyById, storyMedia, kalavadStories, fmtTime, timeAgo } from '@/lib/queries';
import { sectionOf, SECTIONS } from '@/lib/kalavad';
import { KalavadShell } from '@/components/kalavad/shell';
import { KCompact, Verified, isVerified } from '@/components/kalavad/cards';
import { ShareBar } from '@/components/portal/share';
import { SmartImage } from '@/components/ui/client';
import { Badge } from '@/components/ui/badge';
import { buttonClass } from '@/components/ui/button';
import { imgSrc, frameUrl } from '@/lib/site';
import { postWithItem, slidesForPost } from '@/lib/pipeline';
import { sanitizeHeadline, sanitizePosterText } from '@/lib/gujarati-text';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ id: string }> };
const YT = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const s = storyById(Number((await params).id));
  return s ? { title: `${sanitizeHeadline(s.title)} · કાલાવડ`, description: sanitizePosterText(s.summary).slice(0, 160), openGraph: { images: s.image_url ? [imgSrc(s.image_url)!] : [] } } : {};
}

export default async function KalavadStory({ params }: P) {
  const raw = storyById(Number((await params).id));
  if (!raw || raw.tag !== 'kalavad') notFound();
  const s = { ...raw, title: sanitizeHeadline(raw.title), summary: sanitizePosterText(raw.summary) };
  const m = storyMedia(s.id);
  const sec = sectionOf(`${s.title} ${s.summary}`);
  const slides = s.post_id ? slidesForPost(postWithItem(s.post_id)) : 1;
  const related = kalavadStories(s.ws_id, 12).filter((x) => x.id !== s.id).slice(0, 4);
  const paras = s.summary.split(/(?<=[.!?।])\s+/).reduce<string[]>((a, x, i) => { if (i % 2 === 0) a.push(x); else a[a.length - 1] += ' ' + x; return a; }, []);
  const place = sec.villages[0]?.gu || m.place || 'કાલાવડ';
  const ytIds = Array.from(new Set([s.link.match(YT)?.[1], ...m.videos.map((v) => v.match(YT)?.[1])].filter(Boolean) as string[])).slice(0, 2);
  const mp4s = m.videos.filter((v) => /\.mp4(\?|$)/i.test(v)).slice(0, 2);
  const gallery = m.images.filter((u) => u !== s.image_url).slice(0, 4);
  const secLabel = SECTIONS.find((x) => x.key === sec.section)?.gu;
  return (
    <KalavadShell>
      <div className="container grid gap-10 py-8 lg:grid-cols-12">
        <article className="min-w-0 lg:col-span-8">
          <Link href="/kalavad/" className="gu mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"><ArrowLeft className="size-4" /> કાલાવડ સમાચાર</Link>
          <div className="mb-4 flex flex-wrap items-center gap-2"><Badge className="gu border-transparent bg-brand-red text-white"><MapPin />{place}</Badge>{secLabel ? <Badge className="gu">{secLabel}</Badge> : null}{s.post_id ? <Badge tone="info" className="gu">AI સારાંશ</Badge> : null}{isVerified(s) ? <Verified /> : null}</div>
          <h1 className="gu text-balance text-3xl font-extrabold leading-[1.25] tracking-tight md:text-[44px]">{s.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{s.publisher}</span><span className="opacity-40">•</span>
            <span className="inline-flex items-center gap-1"><Clock className="size-3.5" />{fmtTime(s.published_at)}</span><span className="opacity-40">•</span><span>{timeAgo(s.published_at)}</span>
            <div className="ml-auto"><ShareBar title={s.title} /></div>
          </div>
          <SmartImage src={s.image_url} label="કાલાવડ" className="mt-6 aspect-[16/9] w-full rounded-3xl border" />
          {ytIds.map((id) => <div key={id} className="mt-6 overflow-hidden rounded-3xl border bg-black"><iframe className="aspect-video w-full" src={`https://www.youtube-nocookie.com/embed/${id}`} title="YouTube" loading="lazy" allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen /></div>)}
          {mp4s.map((u) => <video key={u} controls playsInline preload="none" src={u} className="mt-6 w-full rounded-3xl border bg-black" />)}
          <div className="gu mt-8 space-y-5 text-[18px] leading-[1.85] text-foreground/90">{paras.map((p, i) => <p key={i} className={i === 0 ? 'text-[20px] font-medium text-foreground' : ''}>{p}</p>)}</div>
          {gallery.length ? <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">{gallery.map((u) => <SmartImage key={u} src={u} label="કાલાવડ" className="aspect-[4/3] w-full rounded-xl border" />)}</div> : null}
          <div className="mt-8 flex flex-col gap-4 rounded-3xl border bg-muted/40 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div><div className="text-[12px] font-medium uppercase tracking-[0.12em] text-muted-foreground">મૂળ અહેવાલ · Original report</div><div className="font-semibold">{s.publisher}</div></div>
            <a href={s.link} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'md')}>સંપૂર્ણ સમાચાર વાંચો <ArrowUpRight /></a>
          </div>
        </article>
        <aside className="space-y-8 lg:col-span-4">
          {s.post_id ? (
            <div className="overflow-hidden rounded-3xl border bg-card shadow-soft">
              <div className="gu border-b px-4 py-3 text-[12px] font-bold uppercase tracking-[0.12em] text-muted-foreground">ઇન્સ્ટાગ્રામ પોસ્ટ ડ્રાફ્ટ</div>
              <img src={frameUrl(s.post_id, s.rev, 'post', s.updated_at)} alt={s.title} className="w-full" />
              {slides > 1 ? <div className="grid grid-cols-3 gap-2 p-3">{(['s4'] as const).map((k) => <a key={k} href={frameUrl(s.post_id!, s.rev, k, s.updated_at)} target="_blank"><img src={frameUrl(s.post_id!, s.rev, k, s.updated_at)} alt="" className="w-full rounded-lg border" loading="lazy" /></a>)}</div> : null}
              <div className="flex gap-2 p-4"><a href={frameUrl(s.post_id, s.rev, 'download', s.updated_at)} download className={buttonClass('outline', 'sm', 'flex-1')}><Download />Image</a><a href={frameUrl(s.post_id, s.rev, 'reel', s.updated_at)} target="_blank" className={buttonClass('outline', 'sm', 'flex-1')}>Reel 9:16</a></div>
            </div>
          ) : null}
          {related.length ? <div><div className="gu mb-2 px-2 text-[12px] font-bold uppercase tracking-[0.14em] text-muted-foreground">વધુ કાલાવડ સમાચાર</div>{related.map((x) => <KCompact key={x.id} s={x} />)}</div> : null}
        </aside>
      </div>
    </KalavadShell>
  );
}
