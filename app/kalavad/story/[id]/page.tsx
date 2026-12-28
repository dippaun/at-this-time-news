/* eslint-disable @next/next/no-img-element */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Clock, MapPin, Download } from 'lucide-react';
import { storyById, storyMedia, kalavadStories, fmtTime, timeAgo } from '@/lib/queries';
import { sectionOf, SECTIONS } from '@/lib/kalavad';
import { KalavadShell } from '@/components/kalavad/shell';
import { KCompact, Verified, isVerified } from '@/components/kalavad/cards';
import { KalavadPlayer, playableFromUrls } from '@/components/kalavad/video';
import { ShareBar } from '@/components/portal/share';
import { SmartImage } from '@/components/ui/client';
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
  const s = { ...raw, title: sanitizeHeadline(raw.title), summary: sanitizePosterText(raw.summary), publisher: '', source_name: null };
  const m = storyMedia(s.id);
  const sec = sectionOf(`${s.title} ${s.summary}`);
  const slides = s.post_id ? slidesForPost(postWithItem(s.post_id)) : 1;
  const related = kalavadStories(s.ws_id, 12).filter((x) => x.id !== s.id).slice(0, 4);
  const paras = s.summary.split(/(?<=[.!?।])\s+/).reduce<string[]>((a, x, i) => { if (i % 2 === 0) a.push(x); else a[a.length - 1] += ' ' + x; return a; }, []);
  const place = sec.villages[0]?.gu || m.place || 'કાલાવડ';
  const hideLink = String(s.link || '').startsWith('kalavad-draft:');
  const ytIds = Array.from(new Set([(hideLink ? '' : s.link.match(YT)?.[1]), ...m.videos.map((v) => v.match(YT)?.[1])].filter(Boolean) as string[])).slice(0, 2);
  const mp4s = m.videos.filter((v) => /\.mp4(\?|$)/i.test(v) || /\/storage\/v1\/object\/public\/.+\.mp4/i.test(v)).slice(0, 2);
  const gallery = m.images.filter((u) => u !== s.image_url).slice(0, 4);
  const secLabel = SECTIONS.find((x) => x.key === sec.section)?.gu;
  return (
    <KalavadShell>
      <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
        <article className="k-glass min-w-0 rounded-[26px] p-5 sm:p-8 lg:col-span-8">
          <Link href="/kalavad/" className="gu mb-6 inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm text-slate-300 transition hover:bg-white/[0.1] hover:text-white">
            <ArrowLeft className="size-4" /> કાલાવડ સમાચાર
          </Link>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="gu k-neon-magenta inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold"><MapPin className="size-3.5" />{place}</span>
            {secLabel ? <span className="gu k-neon-violet rounded-full px-3 py-1 text-xs font-bold">{secLabel}</span> : null}
            {s.post_id ? <span className="gu k-neon-cyan rounded-full px-3 py-1 text-xs font-bold">AI સારાંશ</span> : null}
            {isVerified(s) ? <Verified /> : null}
          </div>
          <h1 className="gu text-balance text-2xl font-extrabold leading-[1.28] tracking-tight text-white md:text-[40px]">{s.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-white/10 py-3 text-sm text-slate-400">
            <span className="inline-flex items-center gap-1"><Clock className="size-3.5 text-violet-300" />{fmtTime(s.published_at)}</span>
            <span className="opacity-40">•</span>
            <span>{timeAgo(s.published_at)}</span>
            <div className="ml-auto"><ShareBar title={s.title} /></div>
          </div>
          {ytIds.length || mp4s.length ? null : <SmartImage src={s.image_url} label="કાલાવડ" className="mt-6 aspect-[16/9] w-full rounded-2xl border border-white/10" />}
          {ytIds.map((id) => <div key={id} className="mt-6"><KalavadPlayer play={{ kind: 'youtube', src: id, poster: s.image_url, title: s.title }} /></div>)}
          {mp4s.map((u) => { const play = playableFromUrls(u, 'mp4', s.image_url, s.title); return play ? <div key={u} className="mt-6"><KalavadPlayer play={play} /></div> : null; })}
          <div className="gu mt-8 space-y-5 text-[17.5px] leading-[1.88] text-slate-200">{paras.map((p, i) => <p key={i} className={i === 0 ? 'text-[19px] font-medium text-white' : ''}>{p}</p>)}</div>
          {gallery.length ? <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">{gallery.map((u) => <SmartImage key={u} src={u} label="કાલાવડ" className="aspect-[4/3] w-full rounded-xl border border-white/10" />)}</div> : null}
          <p className="gu mt-8 border-t border-white/10 pt-4 text-xs text-slate-400">AT THIS TIME KALAVAD · કાલાવડ તાલુકાના સમાચાર</p>
        </article>
        <aside className="space-y-6 lg:col-span-4">
          {s.post_id ? (
            <div className="k-glass overflow-hidden rounded-[26px]">
              <div className="gu border-b border-white/10 px-5 py-3.5 text-[12px] font-bold uppercase tracking-[0.12em] text-violet-300">ઇન્સ્ટાગ્રામ પોસ્ટ ડ્રાફ્ટ</div>
              <img src={frameUrl(s.post_id, s.rev, 'post', s.updated_at)} alt={s.title} className="w-full" />
              {slides > 1 ? (
                <div className="grid grid-cols-2 gap-2.5 p-4">
                  {(['s4'] as const).map((k) => (
                    <a key={k} href={frameUrl(s.post_id!, s.rev, k, s.updated_at)} target="_blank" rel="noopener noreferrer" className="overflow-hidden rounded-xl border border-white/15">
                      <img src={frameUrl(s.post_id!, s.rev, k, s.updated_at)} alt="Slide 2" className="w-full" loading="lazy" />
                    </a>
                  ))}
                </div>
              ) : null}
              <div className="flex gap-2.5 p-4">
                <a href={frameUrl(s.post_id, s.rev, 'download', s.updated_at)} download className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-bold text-white transition hover:bg-white/[0.14]"><Download className="size-3.5" />Image</a>
                <a href={frameUrl(s.post_id, s.rev, 'reel', s.updated_at)} target="_blank" rel="noopener noreferrer" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-3 py-2 text-xs font-bold text-white shadow-lg shadow-violet-500/20">Reel 9:16</a>
              </div>
            </div>
          ) : null}
          {related.length ? (
            <div className="k-glass rounded-[26px] p-5">
              <div className="gu mb-3 text-[12px] font-bold uppercase tracking-[0.14em] text-cyan-300">વધુ કાલાવડ સમાચાર</div>
              <div className="space-y-3">{related.map((x) => <KCompact key={x.id} s={x} />)}</div>
            </div>
          ) : null}
        </aside>
      </div>
    </KalavadShell>
  );
}
