'use client';
import { useEffect, useState } from 'react';
import { KalavadPlayer, playableFromUrls, type Playable } from './video';

const SUPABASE_URL = 'https://ieuvqiuzqyqfiiayafqo.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_hRulDCaEc1J9Xwly0dbDxg_Ji_aM8ZB';

type Row = { id: number; headline: string; summary: string; location: string; published_at: string; video_url: string; video_kind: string; poster: string | null };

/** Approved / published Kalavad video posts from Supabase. Source handles and permalinks are never requested or shown. */
export function KalavadPublishedVideos() {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let live = true;
    fetch(SUPABASE_URL + '/rest/v1/rpc/kalavad_public_video_news', {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: 'Bearer ' + SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ p_limit: 24 }),
    }).then((r) => r.ok ? r.json() : []).then((j) => { if (live) setRows(Array.isArray(j) ? j : []); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!rows.length) return null;
  return (
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      {rows.map((r) => {
        const play: Playable | null = playableFromUrls(r.video_url, r.video_kind, r.poster, r.headline);
        if (!play) return null;
        return (
          <article key={r.id} className="k-glass-card overflow-hidden rounded-[22px]">
            <div className="relative z-10">
              <KalavadPlayer play={play} className="rounded-none border-0" />
              <div className="space-y-2 p-4">
                <div className="gu k-neon-cyan inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold">{r.location || 'કાલાવડ'}</div>
                <h3 className="gu text-[16.5px] font-bold leading-snug text-white">{r.headline}</h3>
                <p className="gu line-clamp-3 text-sm text-slate-300">{r.summary}</p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
