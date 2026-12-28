import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { Instagram } from '@/components/ui/icons';
import { portalWorkspace } from '@/components/portal/portal-shell';
import { kalavadStories } from '@/lib/queries';
import { KalavadHeader } from './header';
import { KNAV } from './nav';

export function KalavadShell({ children }: { children: React.ReactNode }) {
  const ws = portalWorkspace();
  const s = ws.settings;
  const brand = { brandName: s.brandName, brandTag: s.brandTag, logoUrl: s.logoUrl, handle: s.handle };
  const ticker = kalavadStories(ws.id, 12).map((x) => ({ id: x.id, title: x.title }));
  return (
    <div className="kalavad-glass-root flex min-h-screen flex-col">
      <div className="k-orbs" aria-hidden="true">
        <div className="k-orb k-orb-violet" />
        <div className="k-orb k-orb-cyan" />
        <div className="k-orb k-orb-magenta" />
        <div className="k-orb k-orb-indigo" />
      </div>
      <div className="relative z-10 flex min-h-screen flex-col">
        <KalavadHeader brand={brand} ticker={ticker} />
        <main className="flex-1">{children}</main>
        <footer className="mt-16 border-t border-white/10 bg-black/25 backdrop-blur-xl">
          <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-3">
            <div className="md:col-span-2">
              <div className="flex items-center gap-2.5">
                <span className="text-base font-extrabold tracking-tight text-white">AT THIS TIME KALAVAD</span>
                <span className="k-neon-violet rounded-full px-2 py-0.5 text-[10px] font-bold">AT THIS TIME MEDIA</span>
              </div>
              <p className="gu mt-3 max-w-xl text-sm text-slate-400">
                કાલાવડ શહેર, તાલુકાના ગામડાં, માર્કેટિંગ યાર્ડ, નગરપાલિકા અને પોલીસના સમાચાર — દર ૫ મિનિટે આપોઆપ અપડેટ.
              </p>
              <div className="mt-4 flex flex-wrap gap-4 text-sm text-slate-300">
                <span className="gu inline-flex items-center gap-1.5"><MapPin className="size-4 text-fuchsia-400" />કાલાવડ, જામનગર</span>
                <span className="inline-flex items-center gap-1.5"><Instagram className="size-4 text-pink-400" />{s.handle || '@at_this_time_kalavad'}</span>
              </div>
            </div>
            <div>
              <div className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Sections</div>
              <ul className="gu grid grid-cols-2 gap-2 text-sm text-slate-300">
                {KNAV.map((n) => (
                  <li key={n.id}><Link href={`/kalavad/#${n.id}`} className="hover:text-cyan-300">{n.gu}</Link></li>
                ))}
                <li><Link href="/" className="text-cyan-300 hover:underline">મુખ્ય પોર્ટલ</Link></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-white/10 py-4 text-center text-[12px] text-slate-500">© AT THIS TIME KALAVAD · કાલાવડ આવૃત્તિ</div>
        </footer>
      </div>
    </div>
  );
}
