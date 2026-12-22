-- Editors can persist an optional custom anchor script (and mandi_endcard / title) when they queue a reel.
grant insert (post_ids, title, mandi_endcard, custom_script) on public.reel_requests to authenticated;
