-- Rich captions: full source text for the AI writer, structured caption parts, and a per-user rate-limit log for the caption-ai Edge Function.
alter table public.stories add column if not exists body text not null default '';
alter table public.posts add column if not exists caption_parts jsonb;
comment on column public.posts.caption_parts is 'Structured caption {hook, body[], points[], cta, hashtags[], mode, model, edited} written by the pipeline; posts.caption is the full composed text.';

create table if not exists private.ai_calls (
  id bigserial primary key,
  user_id uuid not null,
  mode text not null,
  at timestamptz not null default now()
);
create index if not exists ai_calls_user_at_idx on private.ai_calls (user_id, at desc);
alter table private.ai_calls enable row level security;   -- no policies: only the Edge Function (service connection) touches it
revoke all on private.ai_calls from anon, authenticated;
revoke all on sequence private.ai_calls_id_seq from anon, authenticated;
