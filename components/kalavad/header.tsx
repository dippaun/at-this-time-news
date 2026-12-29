'use client';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, X, ArrowUpRight } from 'lucide-react';
import { BASE } from '@/lib/site';
import { KNAV } from './nav';

const ATM_LOGO = `${BASE}/brand/atm-logo.png`;

/** Tight, bright editorial "AT THIS TIME MEDIA | KALAVAD" header with official logo and live ticker. */
export function KalavadHeader({ brand, ticker }: { brand: any; ticker: { id: number; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);

  return (
    <header className="ke-header sticky top-0 z-40">
      <div className="h-1 bg-gradient-to-r from-[#E31E24] via-[#E31E24] to-[#1b2957]" />
      <div className="container flex h-14 items-center gap-3">
        <Link href="/kalavad/" className="flex shrink-0 items-center gap-2" aria-label="AT THIS TIME KALAVAD">
          <img src={ATM_LOGO} alt="AT THIS TIME MEDIA" className="h-6 w-auto object-contain sm:h-7" />
          <span className="rounded-md bg-[#E31E24] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-white shadow-sm">
            {brand.brandTag || 'KALAVAD'}
          </span>
        </Link>
        <nav className="ml-3 hidden items-center gap-0.5 xl:flex">
          {KNAV.map((n) => (
            <Link
              key={n.id}
              href={`/kalavad/#${n.id}`}
              className="gu rounded-lg px-2.5 py-1.5 text-[14px] font-semibold text-slate-600 transition hover:bg-red-50 hover:text-[#E31E24]"
            >
              {n.gu}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link
            href="/"
            className="gu hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[12.5px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 sm:inline-flex"
          >
            મુખ્ય પોર્ટલ <ArrowUpRight className="size-3.5" />
          </Link>
          <button
            className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 xl:hidden"
            onClick={() => setOpen(!open)}
            aria-label="Menu"
          >
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-slate-200 bg-white xl:hidden">
          <div className="container grid grid-cols-2 gap-1.5 py-3">
            {KNAV.map((n) => (
              <Link key={n.id} href={`/kalavad/#${n.id}`} className="gu rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-red-50 hover:text-[#E31E24]">
                {n.gu}
              </Link>
            ))}
            <Link href="/" className="gu rounded-xl px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">
              મુખ્ય પોર્ટલ →
            </Link>
          </div>
        </div>
      ) : null}

      {ticker.length ? (
        <div className="flex h-8 items-center overflow-hidden border-t border-slate-200/80 bg-[#111c3a] text-white">
          <span className="z-10 flex h-full shrink-0 items-center gap-1.5 bg-[#E31E24] px-3 text-[11.5px] font-bold tracking-wider text-white">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-white" />
            </span>
            <span className="gu">તાજા</span>
          </span>
          <div className="group relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
            <div className="flex w-max animate-ticker gap-10 pl-6 group-hover:[animation-play-state:paused]">
              {[...ticker, ...ticker].map((t, i) => (
                <Link key={i} href={`/kalavad/story/${t.id}/`} className="gu flex items-center gap-10 whitespace-nowrap text-[12.5px] font-medium text-white/90 transition hover:text-white">
                  {t.title}
                  <span className="size-1.5 rounded-full bg-[#E31E24]" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
