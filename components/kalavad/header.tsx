'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, X, ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { KNAV } from './nav';

/** "AT THIS TIME | KALAVAD" 2027 Bento Glass header for story pages. */
export function KalavadHeader({ brand, ticker }: { brand: any; ticker: { id: number; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);

  return (
    <header className="k-glass-strong sticky top-0 z-40 border-b border-white/10">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
        <Link href="/kalavad/" className="flex shrink-0 items-center gap-2.5" aria-label="AT THIS TIME KALAVAD">
          <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 text-xs font-black text-white shadow-md shadow-violet-500/30">
            AT
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[14px] font-extrabold tracking-tight text-white">AT THIS TIME</span>
            <span className="rounded-md bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-200 ring-1 ring-violet-400/30">
              {brand.brandTag || 'KALAVAD'}
            </span>
          </div>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 xl:flex">
          {KNAV.map((n) => (
            <Link
              key={n.id}
              href={`/kalavad/#${n.id}`}
              className="gu rounded-xl px-3 py-1.5 text-[13.5px] font-semibold text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              {n.gu}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link
            href="/"
            className="gu hidden items-center gap-1 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[12.5px] font-semibold text-slate-300 transition hover:bg-white/[0.1] hover:text-white sm:inline-flex"
          >
            મુખ્ય પોર્ટલ <ArrowUpRight className="size-3.5" />
          </Link>
          <button
            className="inline-flex size-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-200 xl:hidden"
            onClick={() => setOpen(!open)}
            aria-label="Menu"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-white/10 xl:hidden">
          <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-1.5 px-4 py-3">
            {KNAV.map((n) => (
              <Link key={n.id} href={`/kalavad/#${n.id}`} className="gu rounded-xl bg-white/[0.04] px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/[0.1]">
                {n.gu}
              </Link>
            ))}
            <Link href="/" className="gu rounded-xl bg-white/[0.04] px-3 py-2 text-sm font-semibold text-cyan-300 hover:bg-white/[0.1]">
              મુખ્ય પોર્ટલ →
            </Link>
          </div>
        </div>
      ) : null}

      {ticker.length ? (
        <div className="k-ticker-wrap flex h-9 items-center overflow-hidden border-t border-white/10 bg-black/35">
          <span className="gu z-10 flex h-full shrink-0 items-center gap-2 bg-gradient-to-r from-rose-500/90 to-fuchsia-600/90 px-3 text-[11.5px] font-bold text-white">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-white" />
            </span>
            તાજા
          </span>
          <div className="relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
            <div className="k-ticker-track items-center gap-10 pl-6">
              {[...ticker, ...ticker].map((t, i) => (
                <Link
                  key={i}
                  href={`/kalavad/story/${t.id}/`}
                  className={cn('gu flex items-center gap-10 whitespace-nowrap text-[13px] font-medium text-slate-200 hover:text-cyan-300')}
                >
                  {t.title}
                  <span className="size-1 rounded-full bg-fuchsia-400" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
