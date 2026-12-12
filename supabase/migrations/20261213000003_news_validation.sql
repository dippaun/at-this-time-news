-- News validation analyzer: verdict + reasons per post (written by the pipeline, overridable by an editor via "Approve anyway").
-- validation = {"v":1,"ok":false,"reasons":["no_photo","no_body","promo","no_photo_basis","watermark"],"detail":{...},"at":ms,"auto":true,"override":true?}
alter table public.posts add column if not exists validation jsonb;
create index if not exists posts_validation_rejected_idx on public.posts (created_at desc)
  where status = 'rejected' and validation is not null and (validation->>'ok') = 'false' and (validation->>'override') is null;
-- editors set validation.override together with status='draft' (the posts_human_edit trigger bumps admin_version so the pipeline pulls it)
grant update (validation) on public.posts to authenticated;
