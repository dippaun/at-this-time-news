# Kalavad admin panel (permanent)

**URL:** https://dippaun.github.io/at-this-time-news/kalavad/admin/ (also `/admin/`)

- Static client app (`admin-src/` → built into `public/admin/app.js`, `cd admin-src && npm ci && npm run build`).
- Supabase project `at-this-time-kalavad` (ref `ieuvqiuzqyqfiiayafqo`, ap-south-1, free tier). Browser uses only the publishable key; every permission is enforced by Postgres RLS (`supabase/migrations/`).
- Roles live in `public.profiles.role` (not user-editable): **viewer** reads everything; **editor** approves/rejects drafts, edits headline/summary/caption/hashtags, queues frame/text regeneration, hides reels, and creates their own posts from **નવી પોસ્ટ બનાવો**; **admin** also manages users, villages/keywords, sources and settings and can mark posts published.
- Public sign-up is blocked by a trigger on `auth.users`; only admins create users (Users page → `admin-users` Edge Function).
- Post editor **Post layout**: switch Slide 1 between 1 / 2 / 3 / 4 photos. Each slot can be uploaded, remade with Deep (`media-ai`), swapped, and cropped (focus + zoom). Stored in `posts.poster_layout`; the admin live preview and the pipeline ATM renderer both paint the collage.

## Sync (every 5-minute pages.yml cycle)
1. `lib/remote.ts remotePull` → `pipeline-sync` Edge Function (`x-sync-secret` = repo secret `KALAVAD_SYNC_SECRET`; only its SHA-256 is stored in `private.sync_secret`).
   Applies human edits (status draft→pending, approved, rejected, published; headline/summary/caption/hashtags; frame re-render), queued jobs, villages/keywords (`data/remote-config.json`), settings, source toggles. Writes `changed.flag` so the site redeploys.
2. Pipeline runs as before.
3. `remotePush` upserts stories, drafts (frame + carousel URLs), reels, mandi rates, sources. Unapplied human edits are never overwritten (`admin_version > admin_synced_version`).

Rejected drafts disappear from the portal; approved/published ones show a “✓ ચકાસેલ” (verified) badge.

## Instagram publishing (manual, locked by default)
Kalavad Admin talks only to the `instagram-publish` Edge Function (`verify_jwt: false`; the function checks the signed-in editor/admin JWT). Official Meta Graph API only: `https://graph.facebook.com/v21.0`. Nothing is posted from cron, the pipeline, or GitHub Actions.

**Upload to Instagram** on Posts, Create Post, and Reels opens a confirmation modal. The editor must tick *I confirm I want to upload this to @atthistime_kalavad*. Until live secrets are set, the function stays in **Locked / Dry-Run** and returns a payload preview with no outbound Meta call.

Live publishing requires **all** of:
1. The request sends `{ confirm_live: true }` after that checkbox.
2. These three Supabase Edge Function secrets:
   - `INSTAGRAM_IG_USER_ID` — Instagram professional account id for `@atthistime_kalavad`
   - `INSTAGRAM_ACCESS_TOKEN` — long-lived Graph API token with `instagram_content_publish`
   - `INSTAGRAM_LIVE_ENABLED=true`

If any secret is missing, or `confirm_live` is not true, the function stays dry-run. Deploy with JWT verification off at the gateway, matching `caption-ai`. Never commit tokens, passwords, or Instagram login credentials.

## Rotate the sync secret
`S=$(openssl rand -hex 32); printf %s "$S" | gh secret set KALAVAD_SYNC_SECRET -R dippaun/at-this-time-news` and store `sha256(S)` in `private.sync_secret` (SQL editor). Never commit it.

## Reels from selected posts (Make reel)
1. **Draft queue** → tick the box on each post card (editors/admins) → the bar shows **“N selected · Make reel”** → choose the order (↑/↓, remove), optional title → **Send to the reel maker**.
2. That inserts a row in `public.reel_requests` (RLS: editors/admins insert `post_ids, title`; members read; the requester or an admin can cancel while queued; max 8 posts, max 3 open requests per user; audited).
3. The **reel-requests** watcher workflow (`.github/workflows/reel-requests.yml`, one light job that polls every 20 s and re-queues itself; kill switch: repo variable `REEL_WATCH=off`) claims it through the `reel-requests` Edge Function (same shared secret as pipeline-sync) and dispatches `anchor-reel.yml` with `request_id`, the story ids in the chosen order and a `kalavad-reel-req<id>-<ts>` tag.
4. `anchor-reel.yml` hydrates the selected stories from `reel-requests` `get_bundle` into the local SQLite snapshot (so live-fetched Supabase-only ids such as `5000000xxx` resolve), then renders exactly those stories (`BULLETIN_EXACT=1`: no backfill/reordering). Missing photos fall back to the post frame / Slide 1 / a branded card. Reports `rendering` → `ready` (MP4 + poster release URLs, duration) or `failed`, and publishes the GitHub Release. Ready reels are also inserted into `public.reels`. Redeploy the `reel-requests` Edge Function after changing `get_bundle`.
5. **Reels** page: live status card per request (queued → starting → rendering → ready, polls every 8 s), inline player, Download MP4 and the run log link. Typical time: 1 min to start + 15–30 min to render. Each reel (request and finished gallery row) has the same management controls as a post: reorder stories, edit caption and Gujarati voiceover script, pick the ad campaign (default Atur જીરુ), Deep recreate buttons, Draft / Ready / Published / Archive / Delete, and **Upload to Instagram** (confirmation modal; dry-run until live secrets are set). Edits persist on `public.reels` / `public.reel_requests`.

## Ads (જાહેરાત)
- **Menu:** sidebar, mobile tab bar and Ctrl+K → `#/ads`. Admins and editors create, edit, pause and delete; viewers can only read.
- **Campaign fields:** advertiser, an optional text/phone line, a poster (stored in the Supabase Storage bucket `ads`), a post count and a reel count, optional start and end dates, active or paused, and a demo flag.
- **Footer bands:** the admin asks for the exact Atur banner size (**1080×270, 4:1**). After the image is chosen, a crop frame locked to that ratio lets the editor drag and zoom, then exports a crisp 1080×270 PNG. The uploaded banner is painted full-bleed, edge to edge, with no split text card. The pipeline pastes exactly these bands, so the preview is exact.
  - Post (1080x1350): a 1080x270 band at the bottom of Slide 1 and Slide 2.
  - Reel (1080x1920): a 1080x270 band at y=1600.
- **Counting:**
  - Tables `ad_campaigns` and `ad_placements` (unique per post or reel tag), and the view `ad_campaign_stats`. Remaining = target − placed.
  - Posts: each pages cycle calls the `ads-sync` Edge Function (`claim_posts`) for the newest unpublished Kalavad posts. Campaigns rotate fairly, ordered by done/target. Each post gets at most one ad. Calls are idempotent, run under an advisory lock, and stop at the target. A rejected post gives its slot back.
  - Reels: `anchor-reel.yml` runs with a `tag`: `scripts/ad-reel.mjs claim` reserves the slot and overlays the band after composing, and `confirm ok` counts it after the release is published. A failed run releases the slot. (The compose step also has an optional `job.footer` hook; Ads does not use it, so the band is never drawn twice.)
- **Change image:** applies only to future placements; existing posts and reels keep the version they got (`creative_rev`).
- **Delete:** removes the campaign and its records. Unpublished drafts drop the band on the next cycle.
- **Kill switch:** `ADS_DISABLED=1` in the pages env.

## Create Post (નવી પોસ્ટ બનાવો)
- **Menu:** sidebar, mobile tab bar and Ctrl+K → `#/create` (editors and admins).
- Pick **1 Image**, **2 Images** or **3 Images**, upload each slot to Storage `post-media`, then write headline, optional village/location, Slide 2 body, caption and the promo band (default **Atur જીરુ**, id 7).
- Live Slide 1 uses the chosen 1/2/3 photo layout, headline, swipe cue and bottom promo band. Slide 2 (`વિગતવાર સમાચાર`) stays the usual detail card and updates from the body as you type.
- **Save as Draft** or **Publish As-Is** stores the copy as written (`admin_create_custom_post` / `admin_save_custom_post`, ids ≥ 5e9). Download Slide 1 & 2. **Upload to Instagram** saves first if needed, then opens the same confirmation modal as other posts. Approved custom posts are imported onto the Kalavad portal on the next cycle.

## Live data, Refetch and the scraper cadence

- **Live bar (every tab):** *Refetch / રિફ્રેશ* re-pulls the open tab, the draft badge and the ticker from Supabase in place (no page reload, scroll kept). It shows *Last updated* (IST), the **newest Kalavad story's fetch time** (`stories.fetched_at` = first time the pipeline saw it) and the **last scraper run** (newest of `discovery_runs` / `sync_runs`). Dashboard and Watcher also refresh themselves every 60 s; the bar checks every 60 s on all tabs.
- **No-news popup:** if no new Kalavad story was fetched for `app_settings.pipeline.noNewsMinutes` (default 30; Settings → Pipeline, admin only) the admin shows an amber popup "છેલ્લી 30 મિનિટમાં કોઈ નવા સમાચાર નથી / No new news updated" with the last story time and the last scraper run. If the scraper itself has not run for 20 min the popup is **red** ("Scraper looks down") and the bar turns red, so "no news" and "scraper down" are distinguishable. Dismissing hides it for 15 min.
- **Watcher tab → Discovery runs:** one row per run (`public.discovery_runs`: time, status, fetched, new stories, new Kalavad, new posts, gap, GitHub run link) and the real average gap. Rows are written by `pipeline-sync` action `run_log` at the end of every pipeline run.
- **Cadence:** `.github/workflows/pages.yml` is split into `discover` (restore state, fetch, summarise, sync to Supabase, save state; ~3 min; the only writer of the state on the `data` branch; its own concurrency group `pages-discover`), `export` (static crawl + deploy; own queue `pages-export`; read-only; skipped unless something changed since the live `build.json` `stateAt`, the hourly pass, a push, or deferred frames) and `chain` (queues the next discover 5 min after this one started). Backups: the `*/5` schedule and `discover-watchdog.yml` (every ~10 min, restarts the loop when no run started for 12 min). Kill switch: repo variable `PAGES_LOOP=off`.
- **Top-bar countdown:** the header pill beside the IST clock ticks every second to the next 5-minute IST auto-scrape (`pages.yml`). Hover for the next scheduled IST time and the last scan time read from Supabase (`discovery_runs` / `stories` / `social_scan_runs` / `jobs`).
