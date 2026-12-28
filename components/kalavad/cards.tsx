/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { Clock, Play, MapPin, BadgeCheck } from 'lucide-react';
import { SmartImage } from '@/components/ui/client';
import { cn } from '@/lib/utils';
import { timeAgo, type KStory } from '@/lib/queries';

export const kHref = (id: number) => `/kalavad/story/${id}/`;
/** Editor-approved in the admin panel (Supabase) -> shown to readers as "verified". */
export const isVerified = (s: { status?: string | null }) => s.status === 'approved' || s.status === 'published';
export function Verified({ light }: { light?: boolean }) {
  return (
    <span
      data-verified="1"
      className={cn(
        'gu inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold',
        light ? 'bg-emerald-500/90 text-white' : 'k-neon-emerald',
      )}
    >
      <BadgeCheck className="size-3" />ચકાસેલ
    </span>
  );
}
const placeOf = (s: KStory) => s.villages[0]?.gu || s.kplace || 'કાલાવડ';

export function KMeta({ s }: { s: KStory; light?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-400">
      <span className="inline-flex items-center gap-1"><Clock className="size-3" />{timeAgo(s.published_at)}</span>
    </div>
  );
}

export function KCard({ s, className }: { s: KStory; className?: string }) {
  return (
    <Link href={kHref(s.id)} className={cn('k-glass-card group flex flex-col rounded-[22px]', className)}>
      <div className="relative z-10 flex h-full flex-col">
        <div className="relative">
          <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[16/10] w-full" />
          {s.yt || s.mp4 ? <span className="k-neon-cyan absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold backdrop-blur"><Play className="size-3 fill-current" />વીડિયો</span> : null}
          <span className="gu k-neon-violet absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold backdrop-blur"><MapPin className="size-3" />{placeOf(s)}</span>
        </div>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <h3 className="gu line-clamp-3 text-[16.5px] font-bold leading-snug text-white transition group-hover:text-cyan-200">{s.title}</h3>
          <p className="gu line-clamp-2 text-sm text-slate-400">{s.summary}</p>
          <div className="mt-auto flex items-center gap-2 pt-1"><KMeta s={s} />{isVerified(s) ? <Verified /> : null}</div>
        </div>
      </div>
    </Link>
  );
}

export function KCompact({ s }: { s: KStory }) {
  return (
    <Link href={kHref(s.id)} className="group flex gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 transition hover:border-white/20 hover:bg-white/[0.07]">
      <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[4/3] w-28 shrink-0 rounded-xl md:w-32" />
      <div className="min-w-0 py-0.5">
        <div className="mb-1.5 flex items-center gap-1.5"><span className="gu k-neon-violet rounded-full px-2 py-0.5 text-[10.5px] font-bold">{placeOf(s)}</span>{isVerified(s) ? <Verified /> : null}</div>
        <h3 className="gu line-clamp-3 text-[14.5px] font-bold leading-snug text-slate-100 transition group-hover:text-cyan-300">{s.title}</h3>
        <div className="mt-1.5"><KMeta s={s} /></div>
      </div>
    </Link>
  );
}
