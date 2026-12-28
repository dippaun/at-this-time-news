import type { Metadata } from 'next';
import { latestRates } from '@/lib/db';
import { kalavadStories, kalavadVideoStories, fmtTime, timeAgo, type KStory } from '@/lib/queries';
import { kalavadReels } from '@/lib/reels';
import { SECTIONS } from '@/lib/kalavad';
import { portalWorkspace } from '@/components/portal/portal-shell';
import { frameUrl, imgSrc } from '@/lib/site';
import { postWithItem, slidesForPost } from '@/lib/pipeline';
import { KalavadBentoPortal, type PortalStory, type PortalReel, type PortalMandi } from '@/components/kalavad/portal-client';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: { absolute: 'AT THIS TIME KALAVAD' },
  description: 'કાલાવડ શહેર અને તાલુકાના ગામડાંના સમાચાર: કૃષિ/યાર્ડ, નગરપાલિકા, ક્રાઇમ, ઉત્સવ, વીડિયો અને રીલ્સ. દર ૫ મિનિટે અપડેટ.',
};

const secLabelMap = new Map<string, string>(SECTIONS.map((s) => [s.key, s.gu]));

function toPortalStory(s: KStory): PortalStory {
  const slides = s.post_id ? slidesForPost(postWithItem(s.post_id)) : 1;
  return {
    id: s.id,
    title: s.title,
    summary: s.summary,
    image_url: imgSrc(s.image_url) || null,
    focus: s.focus || null,
    section: s.section || 'general',
    sectionGu: secLabelMap.get(s.section) || 'કાલાવડ સમાચાર',
    place: s.villages[0]?.gu || s.kplace || 'કાલાવડ',
    villages: s.villages || [],
    published_at: s.published_at,
    timeAgo: timeAgo(s.published_at),
    fmtTime: fmtTime(s.published_at),
    status: s.status || null,
    img_src: s.img_src || null,
    yt: s.yt || null,
    mp4: s.mp4 || null,
    post_id: s.post_id || null,
    postUrl: s.post_id ? frameUrl(s.post_id, s.rev, 'post', s.updated_at) : null,
    s4Url: s.post_id && slides > 1 ? frameUrl(s.post_id, s.rev, 's4', s.updated_at) : null,
    reelUrl: s.post_id ? frameUrl(s.post_id, s.rev, 'reel', s.updated_at) : null,
    downloadUrl: s.post_id ? frameUrl(s.post_id, s.rev, 'download', s.updated_at) : null,
    hasSlide2: slides > 1,
  };
}

export default function KalavadPage() {
  const ws = portalWorkspace();
  const s = ws.settings;
  const rawStories = kalavadStories(ws.id, 200);
  const stories = rawStories.map(toPortalStory);
  const videos = kalavadVideoStories(ws.id, 12).map(toPortalStory);
  const reels: PortalReel[] = kalavadReels(8).map((r) => ({
    tag: r.tag,
    url: r.url,
    poster: r.poster || '',
    story_ids: r.story_ids,
    title: r.title,
    timeAgo: timeAgo(r.created_at),
  }));
  const villages = Array.from(new Map(rawStories.flatMap((x) => x.villages).map((v) => [v.gu, v])).values());

  const r0 = latestRates(ws.id, 'કાલાવડ');
  const mandi: PortalMandi =
    r0 && r0.yard === 'કાલાવડ'
      ? { date: r0.date, unit: r0.unit, source: r0.source, sourceUrl: r0.sourceUrl, rows: r0.rows }
      : null;

  return (
    <KalavadBentoPortal
      stories={stories}
      videos={videos}
      reels={reels}
      villages={villages}
      mandi={mandi}
      brand={{
        brandName: s.brandName || 'AT THIS TIME',
        brandTag: s.brandTag || 'KALAVAD',
        logoUrl: s.logoUrl,
        handle: s.handle || '@at_this_time_kalavad',
      }}
      now={fmtTime(Date.now())}
    />
  );
}
