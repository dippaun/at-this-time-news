/**
 * Instagram publishing adapter — STUB (out of scope for the demo).
 *
 * Roadmap (Instagram Graph API, Business/Creator account linked to a Facebook Page):
 *  1. POST /{ig-user-id}/media  { image_url, caption }          -> creation_id
 *     (Reels: media_type=REELS, video_url; Carousels: children[])
 *  2. POST /{ig-user-id}/media_publish { creation_id }          -> media id
 *  Requires a Meta app with instagram_content_publish permission (App Review), a long-lived token,
 *  and a publicly reachable PNG URL (our /api/frame/:id endpoint). Limit: ~50 API posts / 24h.
 */
export type CarouselPlan = { media_type: 'CAROUSEL'; children: { image_url: string; slide: 1 | 2; role: 'photo' | 'detail' }[]; caption: string };
export type PublishResult = { ok: false; reason: string; plan?: CarouselPlan } | { ok: true; mediaId: string };

/** The 2-slide carousel we would publish: slide 1 = photo poster, slide 2 = detailed content card. */
export function carouselPlan(postId: number, caption = '', base = process.env.PUBLIC_BASE_URL || ''): CarouselPlan {
  return { media_type: 'CAROUSEL', caption, children: [
    { image_url: `${base}/api/frame/${postId}?slide=1`, slide: 1, role: 'photo' },
    { image_url: `${base}/api/frame/${postId}?slide=4`, slide: 2, role: 'detail' },
  ] };
}

/** STUB: returns the 2-slide carousel plan but never calls the Graph API. */
export async function publishToInstagram(postId: number, caption = ''): Promise<PublishResult> {
  return { ok: false, reason: 'Instagram publishing is coming soon (Meta app review pending).', plan: carouselPlan(postId, caption) };
}
