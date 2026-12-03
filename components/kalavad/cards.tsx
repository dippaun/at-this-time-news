/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { Clock, Play, MapPin } from 'lucide-react';
import { SmartImage } from '@/components/ui/client';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { timeAgo, type KStory } from '@/lib/queries';

export const kHref = (id: number) => `/kalavad/story/${id}/`;
const placeOf = (s: KStory) => s.villages[0]?.gu || s.kplace || 'કાલાવડ';

export function KMeta({ s, light }: { s: KStory; light?: boolean }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]', light ? 'text-white/75' : 'text-muted-foreground')}>
      <span className="font-medium">{s.publisher}</span><span className="opacity-50">•</span>
      <span className="inline-flex items-center gap-1"><Clock className="size-3" />{timeAgo(s.published_at)}</span>
    </div>
  );
}

export function KCard({ s, className }: { s: KStory; className?: string }) {
  return (
    <Link href={kHref(s.id)} className={cn('group flex flex-col overflow-hidden rounded-2xl border bg-card shadow-soft transition duration-300 hover:-translate-y-0.5 hover:shadow-lift', className)}>
      <div className="relative">
        <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[16/10] w-full" />
        {s.yt ? <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white"><Play className="size-3 fill-white" />વીડિયો</span> : null}
        <span className="gu absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-brand-red px-2.5 py-1 text-[12px] font-bold text-white shadow"><MapPin className="size-3" />{placeOf(s)}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="gu line-clamp-3 text-[17px] font-bold leading-snug transition group-hover:text-primary">{s.title}</h3>
        <p className="gu line-clamp-2 text-sm text-muted-foreground">{s.summary}</p>
        <div className="mt-auto flex items-center gap-2 pt-1"><KMeta s={s} />{s.img_src && s.img_src !== 'publisher' ? <Badge className="ml-auto">AI ચિત્ર</Badge> : null}</div>
      </div>
    </Link>
  );
}

export function KLead({ s }: { s: KStory }) {
  return (
    <Link href={kHref(s.id)} className="group relative block overflow-hidden rounded-3xl border bg-card shadow-lift">
      <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[4/5] w-full transition duration-700 group-hover:scale-[1.03] sm:aspect-[16/10]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-5 md:p-8">
        <div className="mb-3 flex flex-wrap gap-2"><Badge className="gu border-white/10 bg-brand-red text-white"><MapPin />{placeOf(s)}</Badge>{s.yt ? <Badge className="border-white/20 bg-white/10 text-white backdrop-blur"><Play />વીડિયો</Badge> : null}</div>
        <h2 className="gu text-balance text-2xl font-extrabold leading-tight text-white md:text-4xl">{s.title}</h2>
        <p className="gu mt-3 line-clamp-2 max-w-3xl text-[15px] text-white/80 md:text-base">{s.summary}</p>
        <div className="mt-4"><KMeta s={s} light /></div>
      </div>
    </Link>
  );
}

export function KCompact({ s }: { s: KStory }) {
  return (
    <Link href={kHref(s.id)} className="group flex gap-3 rounded-2xl p-2 transition hover:bg-muted/70">
      <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[4/3] w-28 shrink-0 rounded-xl md:w-32" />
      <div className="min-w-0 py-0.5">
        <Badge tone="brand" className="gu mb-1.5">{placeOf(s)}</Badge>
        <h3 className="gu line-clamp-3 text-[15px] font-bold leading-snug transition group-hover:text-primary">{s.title}</h3>
        <div className="mt-1.5"><KMeta s={s} /></div>
      </div>
    </Link>
  );
}
