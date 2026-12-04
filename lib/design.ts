/**
 * Frame design switch (safe for client + server).
 *   v3 = "crimson poster" (shard-red background, yellow kicker + white hook, photo in a rounded white frame) — default
 *   v2 = previous AT THIS TIME news card
 * Precedence: ?design=v2|v3 on /api/frame/<id> > workspace setting `design` (admin) > env FRAME_DESIGN / NEXT_PUBLIC_FRAME_DESIGN > 'v3'.
 * Posts with no real photo, mandi cards and carousel slides 2-3 always render as v2 (v3 needs a photo to frame).
 */
export type Design = 'v2' | 'v3';
export const DESIGNS: Design[] = ['v2', 'v3'];
export const normDesign = (d?: string | null): Design | '' => (d === 'v2' || d === 'v3' ? d : '');
export const DEFAULT_DESIGN: Design = (normDesign(process.env.NEXT_PUBLIC_FRAME_DESIGN) || normDesign(process.env.FRAME_DESIGN) || 'v3') as Design;
/** Resolve the design for a render: explicit override, else the workspace setting ('auto' / '' = follow env/default). */
export const designFor = (settings?: { design?: string } | null, override?: string | null): Design =>
  (normDesign(override) || normDesign(settings?.design) || DEFAULT_DESIGN) as Design;
