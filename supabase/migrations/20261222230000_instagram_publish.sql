-- Kalavad Instagram Graph API publish receipts.
-- Written only by the instagram-publish Edge Function (service / direct DB).
-- Browsers may read the columns through existing table-level SELECT grants; they cannot UPDATE them.
-- Built-in Atur જીરુ (id 7) is not touched.

alter table public.posts
  add column if not exists ig_media_id text,
  add column if not exists ig_published_at timestamptz;

alter table public.reels
  add column if not exists ig_media_id text,
  add column if not exists ig_published_at timestamptz;

comment on column public.posts.ig_media_id is 'Instagram Graph API media id after a confirmed live publish. Null until then.';
comment on column public.posts.ig_published_at is 'When this post was published to Instagram via instagram-publish.';
comment on column public.reels.ig_media_id is 'Instagram Graph API media id after a confirmed live publish. Null until then.';
comment on column public.reels.ig_published_at is 'When this reel was published to Instagram via instagram-publish.';

create index if not exists posts_ig_published_idx on public.posts (ig_published_at desc) where ig_media_id is not null;
create index if not exists reels_ig_published_idx on public.reels (ig_published_at desc) where ig_media_id is not null;

-- Keep ig_* columns off the editor UPDATE grant lists (posts/reels already use column-scoped writes).
revoke update (ig_media_id, ig_published_at) on public.posts from authenticated, anon, public;
revoke update (ig_media_id, ig_published_at) on public.reels from authenticated, anon, public;
