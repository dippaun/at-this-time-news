# Kalavad admin panel (permanent)

**URL:** https://dippaun.github.io/at-this-time-news/kalavad/admin/ (also `/admin/`)

- Static client app (`admin-src/` → built into `public/admin/app.js`, `cd admin-src && npm ci && npm run build`).
- Supabase project `at-this-time-kalavad` (ref `ieuvqiuzqyqfiiayafqo`, ap-south-1, free tier). Browser uses only the publishable key; every permission is enforced by Postgres RLS (`supabase/migrations/`).
- Roles live in `public.profiles.role` (not user-editable): **viewer** reads everything; **editor** approves/rejects drafts, edits headline/summary/caption/hashtags, queues frame/text regeneration, hides reels; **admin** also manages users, villages/keywords, sources and settings and can mark posts published.
- Public sign-up is blocked by a trigger on `auth.users`; only admins create users (Users page → `admin-users` Edge Function).

## Sync (every 5-minute pages.yml cycle)
1. `lib/remote.ts remotePull` → `pipeline-sync` Edge Function (`x-sync-secret` = repo secret `KALAVAD_SYNC_SECRET`; only its SHA-256 is stored in `private.sync_secret`).
   Applies human edits (status draft→pending, approved, rejected, published; headline/summary/caption/hashtags; frame re-render), queued jobs, villages/keywords (`data/remote-config.json`), settings, source toggles. Writes `changed.flag` so the site redeploys.
2. Pipeline runs as before.
3. `remotePush` upserts stories, drafts (frame + carousel URLs), reels, mandi rates, sources. Unapplied human edits are never overwritten (`admin_version > admin_synced_version`).

Rejected drafts disappear from the portal; approved/published ones show a “✓ ચકાસેલ” (verified) badge.
Instagram publishing remains a demo stub: “Ready to post” = approved.

## Rotate the sync secret
`S=$(openssl rand -hex 32); printf %s "$S" | gh secret set KALAVAD_SYNC_SECRET -R dippaun/at-this-time-news` and store `sha256(S)` in `private.sync_secret` (SQL editor). Never commit it.

## Reels from selected posts (Make reel)
1. **Draft queue** → tick the box on each post card (editors/admins) → the bar shows **“N selected · Make reel”** → choose the order (↑/↓, remove), optional title → **Send to the reel maker**.
2. That inserts a row in `public.reel_requests` (RLS: editors/admins insert `post_ids, title`; members read; the requester or an admin can cancel while queued; max 8 posts, max 3 open requests per user; audited).
3. The **reel-requests** watcher workflow (`.github/workflows/reel-requests.yml`, one light job that polls every 20 s and re-queues itself; kill switch: repo variable `REEL_WATCH=off`) claims it through the `reel-requests` Edge Function (same shared secret as pipeline-sync) and dispatches `anchor-reel.yml` with `request_id`, the story ids in the chosen order and a `kalavad-reel-req<id>-<ts>` tag.
4. `anchor-reel.yml` renders exactly those stories (`BULLETIN_EXACT=1`: no backfill/reordering; a story is only skipped if it has no photo or no fact-checkable sentence), reports `rendering` → `ready` (MP4 + poster release URLs, duration) or `failed`, and publishes the GitHub Release. Ready reels are also inserted into `public.reels`.
5. **Reels** page: live status card per request (queued → starting → rendering → ready, polls every 8 s), inline player, Download MP4 and the run log link. Typical time: 1 min to start + 15–30 min to render.

## Ads (જાહેરાત)
- **Menu:** sidebar, mobile tab bar and Ctrl+K → `#/ads`. Admins and editors create, edit, pause and delete; viewers can only read.
- **Campaign fields:** advertiser, an optional text/phone line, a poster (stored in the Supabase Storage bucket `ads`), a post count and a reel count, optional start and end dates, active or paused, and a demo flag.
- **Footer bands:** the admin paints two PNG bands from the poster and uploads them. The poster is fit as *contain* inside a blurred, branded box and is never distorted. The pipeline pastes exactly these bands, so the preview is exact.
  - Post (1080x1350): a 1080x170 band at y=1180. The v3 photo frame ends at y=1164, so nothing is covered.
  - Reel (1080x1920): a 1080x230 band at y=1600, below the reporter frame and name strip. On reels, y 1600–1830 is reserved for this band.
- **Counting:**
  - Tables `ad_campaigns` and `ad_placements` (unique per post or reel tag), and the view `ad_campaign_stats`. Remaining = target − placed.
  - Posts: each pages cycle calls the `ads-sync` Edge Function (`claim_posts`) for the newest unpublished Kalavad posts. Campaigns rotate fairly, ordered by done/target. Each post gets at most one ad. Calls are idempotent, run under an advisory lock, and stop at the target. A rejected post gives its slot back.
  - Reels: `anchor-reel.yml` runs with a `tag`: `scripts/ad-reel.mjs claim` reserves the slot and overlays the band after composing, and `confirm ok` counts it after the release is published. A failed run releases the slot. (The compose step also has an optional `job.footer` hook; Ads does not use it, so the band is never drawn twice.)
- **Change image:** applies only to future placements; existing posts and reels keep the version they got (`creative_rev`).
- **Delete:** removes the campaign and its records. Unpublished drafts drop the band on the next cycle.
- **Kill switch:** `ADS_DISABLED=1` in the pages env.
