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
