# Frame design v3 ("crimson poster") and how to switch templates

v3 follows the look of Gujarati TV news reels: full-bleed brand crimson with a low-poly shard texture, a centred two-line
header (yellow **kicker** ~60 px + extra-bold white **hook** ~110 px), the photo or video in a rounded white-bordered frame,
the AT THIS TIME logo badge top-right inside the frame, a white location tab on the frame edge (only when a place is set,
e.g. Kalavad stories), handle + date at the bottom of the frame. Font: Baloo Bhai 2 ExtraBold (OFL, `public/fonts`).
Gujarati is shaped by Satori (glyph paths), conjuncts are correct. Header text is auto-fitted (never overflows): the
words are measured with resvg, balanced over 1-3 lines and scaled to the width.

| Output | Size | Notes |
|---|---|---|
| Feed post | 1080x1350 (4:5) | header height adapts, frame fills the rest, 20 px margin |
| Carousel | 1080x1350 | slide 1 = v3 cover with a "swipe" chip; slides 2-3 (summary, rates) stay v2 |
| Reel still | 1080x1920 (9:16) | header from y=150, frame y 600-1560, bottom 360 px empty for the Instagram UI |
| Reel video | 1080x1920 MP4 | `lib/reel-v3.ts`: header fixed, photos Ken Burns + crossfade or the story video inside the frame |

## Copy
The Gemini/Claude rewrite returns `kicker` + `hook` with the headline (`lib/summarize.ts`); they are accepted only if they are
the headline's own words in order (`lib/headline.ts: acceptKickerHook`), else `splitHeadline()` splits the headline.
They are stored in `posts.flags` (`kicker`, `hook`, `kh` = headline they belong to; editing the headline falls back to the
algorithmic split). The source is never named.

## Switching
Precedence: `?design=` > workspace setting `design` > env > **v3**.
* Per image: `/api/frame/<id>?design=v2` (also `&format=reel`, `&slide=1`).
* Whole workspace: `POST /api/settings {"design":"v2"|"v3"|"auto"}` (auto = env/default).
* Env: `FRAME_DESIGN=v2` (server) / `NEXT_PUBLIC_FRAME_DESIGN=v2` (also sets static file names `...-v2.jpg`).
* Static export: the design is part of the file name (`<id>-<rev>-<ts>-v3.jpg`), `scripts/export-static.mjs` renders with it.
* Reel MP4: `POST /api/posts/<id>/reel?sec=15&design=v3`.
* Posts without a real photo, and mandi (market-rate) cards, always render as v2.

## Samples
`DATA_DIR=<copy of state dir> node scripts/dev-run.cjs scripts/render-v3-samples.tsx <outDir> <itemId> <itemId>`
(runs the real rewrite + render; use a COPY of the state DB).

## Anchor bulletin (tools/anchor-reel)
`bulletin_compose.py` has a `style` key in its job JSON: `v3` (default via `bulletin.py`, env `BULLETIN_STYLE=v2` keeps the navy studio look).
v3: shard-crimson background, header per story (kicker + hook from `stories[].kicker/hook`, else split from the headline; greeting / outro have their own),
the story photo (Ken Burns, wipes, spoken captions at the top) plays inside the rounded white frame with the fictional anchor standing bottom-right
inside the same frame, logo badge top-right, handle bottom-left, white location tab on the frame edge for Kalavad stories. No ticker / lower third, the bottom 360 px stay empty for the Instagram UI.
