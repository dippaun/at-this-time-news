'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, X, ArrowUpRight } from 'lucide-react';
import { ThemeToggle } from '@/components/ui/client';
import { BrandMark } from '@/components/portal/brand';
import { cn } from '@/lib/utils';

export const KNAV = [
  { id: 'krushi', gu: 'કૃષિ / મંડી' }, { id: 'gaam', gu: 'ગામડાં' }, { id: 'civic', gu: 'નગરપાલિકા' }, { id: 'crime', gu: 'ક્રાઇમ' },
  { id: 'events', gu: 'ઉત્સવ' }, { id: 'video', gu: 'YouTube' }, { id: 'reels', gu: 'રીલ્સ' },
];

/** "AT THIS TIME – કાલાવડ" header with section anchors and a live ticker of the newest Kalavad headlines. */
export function KalavadHeader({ brand, ticker }: { brand: any; ticker: { id: number; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const path = usePathname();
  useEffect(() => { const f = () => setScrolled(window.scrollY > 8); f(); window.addEventListener('scroll', f, { passive: true }); return () => window.removeEventListener('scroll', f); }, []);
  useEffect(() => setOpen(false), [path]);
  return (
    <header className={cn('sticky top-0 z-40 transition-all', scrolled ? 'glass border-b shadow-soft' : 'bg-background')}>
      <div className="h-1 bg-gradient-to-r from-brand-red via-brand-red to-brand-navy" />
      <div className="container flex h-16 items-center gap-3">
        <Link href="/kalavad/" className="flex shrink-0 items-center gap-2.5" aria-label="AT THIS TIME – કાલાવડ">
          <BrandMark s={brand} compact />
          <span className="gu hidden text-[22px] font-extrabold tracking-tight sm:inline"><span className="text-muted-foreground">–</span> કાલાવડ</span>
          <span className="gu text-[18px] font-extrabold sm:hidden">કાલાવડ</span>
        </Link>
        <nav className="ml-3 hidden items-center gap-0.5 xl:flex">
          {KNAV.map((n) => <Link key={n.id} href={`/kalavad/#${n.id}`} className="gu rounded-lg px-3 py-2 text-[15px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground">{n.gu}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/" className="gu hidden items-center gap-1 rounded-xl border px-3 py-1.5 text-[13px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground sm:inline-flex">મુખ્ય પોર્ટલ <ArrowUpRight className="size-3.5" /></Link>
          <ThemeToggle />
          <button className="inline-flex size-10 items-center justify-center rounded-xl border xl:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X className="size-5" /> : <Menu className="size-5" />}</button>
        </div>
      </div>
      {open ? (
        <div className="border-t xl:hidden"><div className="container grid grid-cols-2 gap-1 py-3">
          {KNAV.map((n) => <Link key={n.id} href={`/kalavad/#${n.id}`} className="gu rounded-xl px-3 py-2.5 font-semibold hover:bg-muted">{n.gu}</Link>)}
          <Link href="/" className="gu rounded-xl px-3 py-2.5 font-semibold text-muted-foreground hover:bg-muted">મુખ્ય પોર્ટલ →</Link>
        </div></div>
      ) : null}
      {ticker.length ? (
        <div className="flex h-9 items-center overflow-hidden border-t bg-foreground text-background">
          <span className="z-10 flex h-full shrink-0 items-center gap-2 bg-brand-red px-3 text-[12px] font-bold tracking-wider text-white"><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-white" /></span><span className="gu">તાજા</span></span>
          <div className="group relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
            <div className="flex w-max animate-ticker gap-10 pl-6 group-hover:[animation-play-state:paused]">
              {[...ticker, ...ticker].map((t, i) => (
                <Link key={i} href={`/kalavad/story/${t.id}/`} className="gu flex items-center gap-10 whitespace-nowrap text-[13px] font-medium text-background/85 hover:text-background">{t.title}<span className="size-1 rounded-full bg-brand-red" /></Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
