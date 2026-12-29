/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { Clock, Play, MapPin, BadgeCheck, Flame } from 'lucide-react';
import { SmartImage } from '@/components/ui/client';
import { cn } from '@/lib/utils';
import { timeAgo, type KStory } from '@/lib/queries';

export const kHref = (id: number) => `/kalavad/story/${id}/`;
/** Editor-approved in the admin panel (Supabase) -> shown to readers as "verified". */
export const isVerified = (s: { status?: string | null }) => s.status === 'approved' || s.status === 'published';

const SEC_STYLE: Record<string, { pill: string; bar: string; label: string }> = {
  krushi: { pill: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', bar: 'bg-emerald-600', label: 'કૃષિ / મંડી' },
  gaam: { pill: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200', bar: 'bg-indigo-600', label: 'ગામડાં' },
  civic: { pill: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200', bar: 'bg-sky-600', label: 'નગરપાલિકા' },
  crime: { pill: 'bg-red-50 text-[#E31E24] ring-1 ring-red-200', bar: 'bg-[#E31E24]', label: 'ક્રાઇમ' },
  events: { pill: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200', bar: 'bg-amber-500', label: 'ઉત્સવ' },
  general: { pill: 'bg-rose-50 text-[#E31E24] ring-1 ring-rose-200', bar: 'bg-[#E31E24]', label: 'કાલાવડ' },
};

export function sectionStyle(key?: string) {
  return SEC_STYLE[key || 'general'] || SEC_STYLE.general;
}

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

export function KMeta({ s }: { s: KStory; light?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
      <span className="inline-flex items-center gap-1"><Clock className="size-3" />{timeAgo(s.published_at)}</span>
    </div>
  );
}

/** Image-led crisp white editorial story card with distinct section-colored badge. */
export function KCard({ s, className }: { s: KStory; className?: string }) {
  const st = sectionStyle(s.section);
  return (
    <Link href={kHref(s.id)} className={cn('ke-card group flex flex-col overflow-hidden rounded-2xl', className)}>
      <div className="relative overflow-hidden bg-slate-100">
        <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[16/10] w-full transition duration-500 group-hover:scale-[1.04]" />
        <div className={cn('absolute inset-x-0 bottom-0 h-1', st.bar)} />
        {s.yt || s.mp4 ? (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-slate-900/85 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            <Play className="size-3 fill-white" />વીડિયો
          </span>
        ) : null}
        <span className="gu absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-slate-950/85 px-2.5 py-1 text-[11.5px] font-bold text-white shadow-md backdrop-blur">
          <MapPin className="size-3 text-[#ff5a5f]" />{placeOf(s)}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center gap-1.5">
          <span className={cn('gu rounded-full px-2.5 py-0.5 text-[10.5px] font-bold', st.pill)}>{st.label}</span>
          {isVerified(s) ? <Verified /> : null}
        </div>
        <h3 className="gu line-clamp-3 text-[17px] font-extrabold leading-snug text-slate-900 transition group-hover:text-[#E31E24]">{s.title}</h3>
        <p className="gu line-clamp-2 text-[14px] leading-relaxed text-slate-600">{s.summary}</p>
        <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-2.5">
          <KMeta s={s} />
          {s.img_src && s.img_src !== 'publisher' ? (
            <span className="gu ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-500">AI ચિત્ર</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

/** High-contrast Hero Feature Card: bold image on top, crystal-clear dark Gujarati headline & summary on pure white below. */
export function KLead({ s }: { s: KStory }) {
  const st = sectionStyle(s.section);
  return (
    <Link href={kHref(s.id)} className="ke-card group flex flex-col overflow-hidden rounded-3xl">
      <div className="relative overflow-hidden bg-slate-100">
        <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[16/10] w-full transition duration-700 group-hover:scale-[1.03]" />
        <div className="absolute left-4 top-4 flex flex-wrap gap-2">
          <span className="gu inline-flex items-center gap-1 rounded-full bg-[#E31E24] px-3 py-1 text-[12px] font-extrabold text-white shadow-md">
            <Flame className="size-3.5" />મુખ્ય સમાચાર
          </span>
          {s.yt || s.mp4 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/85 px-2.5 py-1 text-[12px] font-semibold text-white backdrop-blur">
              <Play className="size-3.5 fill-white" />વીડિયો
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex flex-1 flex-col bg-white p-5 md:p-6">
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <span className="gu inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-[12px] font-bold text-[#E31E24] ring-1 ring-red-200">
            <MapPin className="size-3" />{placeOf(s)}
          </span>
          <span className={cn('gu rounded-full px-2.5 py-0.5 text-[11.5px] font-bold', st.pill)}>{st.label}</span>
          {isVerified(s) ? <Verified /> : null}
          <span className="ml-auto"><KMeta s={s} /></span>
        </div>
        <h2 className="gu text-balance text-2xl font-extrabold leading-snug text-slate-950 transition group-hover:text-[#E31E24] md:text-3xl">{s.title}</h2>
        <p className="gu mt-2.5 line-clamp-3 text-[15px] leading-relaxed text-slate-600 md:text-[16px]">{s.summary}</p>
      </div>
    </Link>
  );
}

export function KCompact({ s }: { s: KStory }) {
  const st = sectionStyle(s.section);
  return (
    <Link href={kHref(s.id)} className="group flex gap-3.5 rounded-2xl border border-transparent p-2 transition hover:border-slate-200 hover:bg-slate-50">
      <SmartImage src={s.image_url} focus={s.focus} label="કાલાવડ" className="aspect-[4/3] w-28 shrink-0 rounded-xl bg-slate-100 md:w-32" />
      <div className="min-w-0 py-0.5">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <span className={cn('gu rounded-full px-2 py-0.5 text-[10.5px] font-bold', st.pill)}>{placeOf(s)}</span>
          {isVerified(s) ? <Verified /> : null}
        </div>
        <h3 className="gu line-clamp-3 text-[14.5px] font-bold leading-snug text-slate-900 transition group-hover:text-[#E31E24]">{s.title}</h3>
        <div className="mt-1"><KMeta s={s} /></div>
      </div>
    </Link>
  );
}
