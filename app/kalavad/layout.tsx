import type { Metadata } from 'next';

// Every /kalavad/ page is the AT THIS TIME KALAVAD edition (tab titles, link previews).
export const metadata: Metadata = {
  title: { default: 'AT THIS TIME KALAVAD', template: '%s · AT THIS TIME KALAVAD' },
  openGraph: { siteName: 'AT THIS TIME KALAVAD', locale: 'gu_IN' },
  applicationName: 'AT THIS TIME KALAVAD',
};

export default function KalavadLayout({ children }: { children: React.ReactNode }) {
  return children;
}
