# Photo quality gate

Every candidate image for a story (publisher photo, Wikimedia Commons, free AI image) goes through `lib/photogate.ts` before it may be used.
Chain order is unchanged: publisher photo -> Wikimedia Commons -> story-specific AI image (Gemini if quota, else free Flux) -> branded text card.
No YouTube thumbnails, no "symbolic image" label, no paid calls.

| check | rule | why |
|---|---|---|
| size | scale needed to COVER the v3 poster photo window (1030x910) must be <= 1.6x (about >= 640x570 px; a 1080px short side is 1.0x) | the poster upscales smaller photos and they look smeared |
| sharpness (real photos) | variance of the Laplacian of the display-scale picture >= 3 | tuned on 548 stored publisher photos; below 3 = visibly mushy (e.g. 1000x1000 blur at 1.6); portraits/bokeh sit at 3.5-6 |
| sharpness (AI images) | >= 7 | tuned on 475 stored Flux images (median 8.6): below ~7 faces/scenes are smeared (post 3096 = 6.2, rejected) |
| relevance (AI only) | the story must have a depictable subject: a story-specific prompt, or a crop/market/court/road/school... keyword in headline+body; boilerplate descriptions (YouTube etc.) are ignored | post 3096's prompt was built from the YouTube boilerplate, so Flux drew two random girls |

A failing candidate falls through to the next source; if nothing passes the story gets the clean branded headline card.
Stored Kalavad images of the last GATE_SWEEP_DAYS (14) days are re-checked by `guaranteeImages` (runs every export); failures are swapped and the poster re-renders.
Admin-chosen images and cards are exempt. Verdicts are cached in the `image_gate` table.
Pollinations now caps output (~0.55 MP), so Flux requests ask for the poster's aspect (1152x1024 -> ~814x724, 1.27x).
