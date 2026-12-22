# Every post has an image

`lib/imagefix.ts` runs after every pipeline pass (`guaranteeImages`) for every live post and every Kalavad-edition story:

1. **Own photo** – feed image, then og:image / twitter:image / first article image from the full page. Always downloaded to `data/media` (never hotlinked; second try with a browser UA + Referer when a CDN blocks bare clients).
2. **YouTube thumbnail** for video items.
3. **Wikimedia Commons** photo (CC0 / public domain / CC BY(-SA)) when the story is genuinely about Kalavad, Jamnagar, an APMC yard, a crop, a police station... Credit is stored in `items.image_prompt` (`commons: File | author | licence`).
4. **Indian / rural Gujarat photo** when the article has no usable local photo: stock search is translated to English and ALWAYS anchored to rural Gujarat / India (`Indian farmer`, `Gujarat village`, `Indian weather heat sun` — never generic `temperature` / `thermometer`). Western / US / Fahrenheit / foreign-signage stock is rejected. If no Indian-context stock photo matches, an explicit rural Gujarat AI photo is generated when Flux/Gemini is enabled; otherwise the branded frame is used. Never a random Western stock image.
5. **Headline card** (`image_src='card'`, rendered by `renderImageCard`) so a post is never imageless. Cards are upgraded to a real image in later runs.

Build-time guard: `scripts/export-static.mjs` asks `/api/assets` (self-repairing manifest) for every frame + image used by the portals **and** the admin panel, writes them into the site, and exits non-zero (no deploy) if any is missing.

Repair run: `gh workflow run pages.yml -f repair=1` (bigger AI budget per run).
