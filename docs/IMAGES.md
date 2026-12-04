# Every post has an image

`lib/imagefix.ts` runs after every pipeline pass (`guaranteeImages`) for every live post and every Kalavad-edition story:

1. **Own photo** – feed image, then og:image / twitter:image / first article image from the full page. Always downloaded to `data/media` (never hotlinked; second try with a browser UA + Referer when a CDN blocks bare clients).
2. **YouTube thumbnail** for video items.
3. **Wikimedia Commons** photo (CC0 / public domain / CC BY(-SA)) when the story is genuinely about Kalavad, Jamnagar, an APMC yard, a crop, a police station... Credit is stored in `items.image_prompt` (`commons: File | author | licence`).
4. **AI image from the story itself** (Gemini, then Pollinations). The prompt is written from the headline + body, never a stock scene. Stories whose current AI image used a stock scene prompt (`isGenericPrompt`) are redone.
5. **Headline card** (`image_src='card'`, rendered by `renderImageCard`) so a post is never imageless. Cards are upgraded to a real image in later runs.

Build-time guard: `scripts/export-static.mjs` asks `/api/assets` (self-repairing manifest) for every frame + image used by the portals **and** the admin panel, writes them into the site, and exits non-zero (no deploy) if any is missing.

Repair run: `gh workflow run pages.yml -f repair=1` (bigger AI budget per run).
