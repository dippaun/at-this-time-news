import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { Instagram } from '@/components/ui/icons';
import { BrandMark } from '@/components/portal/brand';
import { portalWorkspace } from '@/components/portal/portal-shell';
import { kalavadStories } from '@/lib/queries';
import { KalavadHeader } from './header';
import { KNAV } from './nav';

export function KalavadShell({ children }: { children: React.ReactNode }) {
  const ws = portalWorkspace(); const s = ws.settings;
  const brand = { brandName: s.brandName, brandTag: s.brandTag, logoUrl: s.logoUrl, handle: s.handle };
  const ticker = kalavadStories(ws.id, 12).map((x) => ({ id: x.id, title: x.title }));
  return (
    <div className="flex min-h-screen flex-col">
      <KalavadHeader brand={brand} ticker={ticker} />
      <main className="flex-1">{children}</main>
      <footer className="mt-20 border-t bg-muted/30">
        <div className="container grid gap-8 py-10 md:grid-cols-3">
          <div className="md:col-span-2">
            <div className="flex items-center gap-3"><BrandMark s={brand} compact /><span className="gu text-xl font-extrabold">– કાલાવડ</span></div>
            <p className="gu mt-4 max-w-xl text-sm text-muted-foreground">કાલાવડ શહેર, તાલુકાના ગામડાં, માર્કેટિંગ યાર્ડ, નગરપાલિકા અને પોલીસના સમાચાર — દર ૫ મિનિટે આપોઆપ અપડેટ. દરેક સમાચાર પૂરેપૂરો વાંચીને તથ્યો સાથે ટૂંકમાં લખાય છે; ઇન્સ્ટાગ્રામ પોસ્ટ ડ્રાફ્ટ સમીક્ષા વગર પ્રકાશિત થતા નથી.</p>
            <div className="mt-4 flex flex-wrap gap-4 text-sm"><span className="gu inline-flex items-center gap-1.5"><MapPin className="size-4 text-brand-red" />કાલાવડ, જામનગર</span><span className="inline-flex items-center gap-1.5"><Instagram className="size-4 text-pink-500" />{s.handle}</span></div>
          </div>
          <div>
            <div className="mb-3 text-[12px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Sections</div>
            <ul className="gu grid grid-cols-2 gap-2 text-sm">{KNAV.map((n) => <li key={n.id}><Link href={`/kalavad/#${n.id}`} className="hover:text-primary">{n.gu}</Link></li>)}<li><Link href="/" className="hover:text-primary">મુખ્ય પોર્ટલ</Link></li></ul>
          </div>
        </div>
        <div className="border-t py-4 text-center text-[12px] text-muted-foreground">© AT THIS TIME MEDIA · કાલાવડ આવૃત્તિ</div>
      </footer>
    </div>
  );
}
