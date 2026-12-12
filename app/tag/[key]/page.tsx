/* eslint-disable @next/next/no-img-element */
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, Clock, MapPin } from 'lucide-react';
import { Instagram } from '@/components/ui/icons';
import { keywordFeed, timeAgo } from '@/lib/queries';
import { keywordByKey } from '@/lib/keywords';
import { PortalShell, SectionTitle, portalWorkspace } from '@/components/portal/portal-shell';
import { EmptyState } from '@/components/ui/empty';
import { Badge } from '@/components/ui/badge';
import { SmartImage } from '@/components/ui/client';
import { imgSrc, frameUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ key: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const k = keywordByKey(decodeURIComponent((await params).key));
  return { title: `${k.gu || k.label} · ${k.label} news`, description: `Every public mention of ${k.label}, auto-drafted as Instagram posts.` };
}

/** Keyword (village / place) page: every story that mentions it, with its auto-drafted Instagram post. */
export default async function TagPage({ params }: P) {
  const key = decodeURIComponent((await params).key).toLowerCase();
  const k = keywordByKey(key);
  const ws = portalWorkspace();
  const stories = keywordFeed(ws.id, k.key, 60);
  return (
    <PortalShell>
      <div className="container py-8">
        <div className="mb-8 rounded-3xl border bg-card p-6 shadow-soft md:p-8">
          <div className="flex flex-wrap items-center gap-2"><Badge tone="brand"><MapPin className="mr-1 size-3" />{k.region || 'Keyword watch'}</Badge><Badge tone="info">Auto-drafted</Badge></div>
          <h1 className="gu mt-3 text-4xl font-extrabold tracking-tight md:text-5xl">{k.gu || k.label} <span className="text-muted-foreground">· {k.label}</span></h1>
          <p className="mt-3 max-w-3xl text-sm text-muted-foreground md:text-base">
            Every new public mention of <b>{k.label}</b> found on news sites, YouTube, blogs and social posts is picked up automatically (every 5 minutes), summarised in Gujarati and turned into a branded Instagram post draft.
            Drafts are never published without review. {stories.length} {stories.length === 1 ? 'story' : 'stories'} so far.
          </p>
        </div>
        <SectionTitle kicker="Latest mentions" title={`${k.gu || k.label} સમાચાર`} />
        {stories.length ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {stories.map((s) => (
              <article key={s.id} className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-soft">
                {s.post_id ? <Link href={`/story/${s.id}`}><img src={frameUrl(s.post_id, s.rev, 'post', s.updated_at, 'jasdan')} alt={s.title} className="w-full border-b" loading="lazy" /></Link>
                  : <SmartImage src={imgSrc(s.image_url)} focus={s.focus} label={k.gu || k.label} className="aspect-[16/10] w-full" />}
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {s.via ? <Badge tone="info"><Instagram className="mr-1 size-3" />Draft</Badge> : null}
                    <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground"><Clock className="size-3" />{timeAgo(s.published_at)}</span>
                  </div>
                  <Link href={`/story/${s.id}`} className="gu line-clamp-3 text-[17px] font-bold leading-snug hover:text-primary">{s.title}</Link>
                  <p className="gu line-clamp-3 text-sm text-muted-foreground">{s.summary}</p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-[12px] text-muted-foreground">
                    <span className="truncate">Source: <span className="font-medium text-foreground">{s.publisher}</span></span>
                    <a href={s.link} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-primary">Original <ArrowUpRight className="size-3.5" /></a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : <EmptyState title={`No ${k.label} mentions yet`}>The watcher checks again every 5 minutes; new mentions appear here automatically.</EmptyState>}
      </div>
    </PortalShell>
  );
}
