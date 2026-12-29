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
        'gu inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold',
        light ? 'bg-emerald-500 text-white shadow-sm' : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
      )}
    >
      <BadgeCheck className="size-3" />ચકાસેલ
    </span>
  );
}
const placeOf = (s: KStory) => s.villages[0]?.gu || s.kplace || 'કાલાવડ';

export function KMeta({ s, light }: { s: KStory; light?: boolean }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]', light ? 'text-white/85' : 'text-slate-500')}>
      <span className="inline-flex items-center gap-1"><Clock className="size-3" />{timeAgo(s.published_at)}</span>
    </div>
  );
}

export function KCard({ s, className }: { s: KStory; className?: string }) {
  return (
    <Link href={kHref(s.id)} className={cn('ke-card group flex flex-col overflow-hidden rounded-2xl', className)}>
      <div className="relative overflow-hidden bg-slate-100">
        <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[16/10] w-full transition duration-500 group-hover:scale-[1.04]" />
        {s.yt || s.mp4 ? (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            <Play className="size-3 fill-white" />વીડિયો
          </span>
        ) : null}
        <span className="gu absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-[#E31E24] px-2.5 py-1 text-[11.5px] font-bold text-white shadow-md">
          <MapPin className="size-3" />{placeOf(s)}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="gu line-clamp-3 text-[17px] font-bold leading-snug text-slate-900 transition group-hover:text-[#E31E24]">{s.title}</h3>
        <p className="gu line-clamp-2 text-[14px] leading-relaxed text-slate-600">{s.summary}</p>
        <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-2.5">
          <KMeta s={s} />
          {isVerified(s) ? <Verified /> : null}
          {s.img_src && s.img_src !== 'publisher' ? (
            <span className="gu ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-500">AI ચિત્ર</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

export function KLead({ s }: { s: KStory }) {
  return (
    <Link href={kHref(s.id)} className="ke-card group relative block overflow-hidden rounded-3xl">
      <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[4/5] w-full transition duration-700 group-hover:scale-[1.03] sm:aspect-[16/10]" />
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/42 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-5 md:p-8">
        <div className="mb-3 flex flex-wrap gap-2">
          <span className="gu inline-flex items-center gap-1 rounded-full bg-[#E31E24] px-3 py-1 text-[12px] font-bold text-white shadow">
            <MapPin className="size-3.5" />{placeOf(s)}
          </span>
          {s.yt || s.mp4 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-semibold text-white backdrop-blur">
              <Play className="size-3.5 fill-white" />વીડિયો
            </span>
          ) : null}
          {isVerified(s) ? <Verified light /> : null}
        </div>
        <h2 className="gu text-balance text-2xl font-extrabold leading-tight text-white md:text-4xl">{s.title}</h2>
        <p className="gu mt-3 line-clamp-2 max-w-3xl text-[15px] text-white/85 md:text-base">{s.summary}</p>
        <div className="mt-4"><KMeta s={s} light /></div>
      </div>
    </Link>
  );
}

export function KCompact({ s }: { s: KStory }) {
  return (
    <Link href={kHref(s.id)} className="group flex gap-3.5 rounded-2xl border border-transparent p-2.5 transition hover:border-slate-200 hover:bg-slate-50">
      <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[4/3] w-28 shrink-0 rounded-xl bg-slate-100 md:w-32" />
      <div className="min-w-0 py-0.5">
        <div className="mb-1.5 flex items-center gap-1.5">
          <span className="gu rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-[#E31E24]">{placeOf(s)}</span>
          {isVerified(s) ? <Verified /> : null}
        </div>
        <h3 className="gu line-clamp-3 text-[15px] font-bold leading-snug text-slate-900 transition group-hover:text-[#E31E24]">{s.title}</h3>
        <div className="mt-1.5"><KMeta s={s} /></div>
      </div>
    </Link>
  );
}
