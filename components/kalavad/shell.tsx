/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { Instagram } from '@/components/ui/icons';
import { portalWorkspace } from '@/components/portal/portal-shell';
import { kalavadStories } from '@/lib/queries';
import { BASE } from '@/lib/site';
import { KalavadHeader } from './header';
import { KNAV } from './nav';

export function KalavadShell({ children }: { children: React.ReactNode }) {
  const ws = portalWorkspace();
  const s = ws.settings;
  const brand = { brandName: s.brandName, brandTag: s.brandTag, logoUrl: s.logoUrl, handle: s.handle };
  const ticker = kalavadStories(ws.id, 12).map((x) => ({ id: x.id, title: x.title }));
  return (
    <div className="kalavad-editorial-root flex min-h-screen flex-col">
      <KalavadHeader brand={brand} ticker={ticker} />
      <main className="flex-1">{children}</main>
      <footer className="mt-20 border-t border-slate-200 bg-white">
        <div className="container grid gap-8 py-10 md:grid-cols-3">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2.5">
              <img src={`${BASE}/brand/atm-logo.png`} alt="AT THIS TIME MEDIA" className="h-7 w-auto object-contain" />
              <span className="rounded-md bg-[#E31E24] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                {brand.brandTag || 'KALAVAD'}
              </span>
            </div>
            <p className="gu mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
              કાલાવડ શહેર, તાલુકાના ગામડાં, માર્કેટિંગ યાર્ડ, નગરપાલિકા અને પોલીસના સમાચાર — દર ૫ મિનિટે આપોઆપ અપડેટ. દરેક સમાચાર પૂરેપૂરો વાંચીને તથ્યો સાથે ટૂંકમાં લખાય છે.
            </p>
            <div className="mt-4 flex flex-wrap gap-4 text-sm text-slate-700">
              <span className="gu inline-flex items-center gap-1.5 font-medium"><MapPin className="size-4 text-[#E31E24]" />કાલાવડ, જામનગર</span>
              <span className="inline-flex items-center gap-1.5 font-medium"><Instagram className="size-4 text-pink-600" />{s.handle || '@at_this_time_kalavad'}</span>
            </div>
          </div>
          <div>
            <div className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Sections</div>
            <ul className="gu grid grid-cols-2 gap-2 text-sm text-slate-600">
              {KNAV.map((n) => (
                <li key={n.id}><Link href={`/kalavad/#${n.id}`} className="transition hover:text-[#E31E24]">{n.gu}</Link></li>
              ))}
              <li><Link href="/" className="font-semibold text-[#1b2957] hover:text-[#E31E24]">મુખ્ય પોર્ટલ</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-100 py-4 text-center text-[12px] text-slate-500">© AT THIS TIME KALAVAD · કાલાવડ આવૃત્તિ</div>
      </footer>
    </div>
  );
}
