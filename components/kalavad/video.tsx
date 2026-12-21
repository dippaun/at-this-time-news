/* eslint-disable @next/next/no-img-element */
import { imgSrc } from '@/lib/site';

export type Playable = { kind: 'youtube' | 'mp4'; src: string; poster?: string | null; title?: string };

const YT = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/;

export function playableOf(s: { yt?: string; mp4?: string; image_url?: string | null; title?: string }): Playable | null {
  if (s.mp4) return { kind: 'mp4', src: s.mp4, poster: s.image_url, title: s.title };
  if (s.yt) return { kind: 'youtube', src: s.yt, poster: s.image_url, title: s.title };
  return null;
}

export function playableFromUrls(videoUrl?: string | null, kind?: string | null, poster?: string | null, title?: string): Playable | null {
  if (!videoUrl) return null;
  const yt = videoUrl.match(YT)?.[1];
  if (kind === 'youtube' || yt) return yt ? { kind: 'youtube', src: yt, poster, title } : null;
  if (kind === 'mp4' || /\.mp4(\?|$)/i.test(videoUrl) || /\/storage\/v1\/object\/public\//.test(videoUrl)) return { kind: 'mp4', src: videoUrl, poster, title };
  return null;
}

/** Responsive inline player. YouTube uses the privacy-enhanced embed; stored MP4s use HTML5 video. No source credit is rendered. */
export function KalavadPlayer({ play, className = '' }: { play: Playable; className?: string }) {
  if (play.kind === 'youtube') {
    return (
      <div className={`overflow-hidden rounded-2xl border bg-black ${className}`}>
        <iframe
          className="aspect-video w-full"
          src={`https://www.youtube-nocookie.com/embed/${play.src}`}
          title={play.title || 'કાલાવડ વિડિયો સમાચાર'}
          loading="lazy"
          allow="accelerometer; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }
  return (
    <video
      className={`aspect-video w-full rounded-2xl border bg-black ${className}`}
      controls
      playsInline
      preload="metadata"
      poster={imgSrc(play.poster || '') || undefined}
      src={play.src}
    />
  );
}
