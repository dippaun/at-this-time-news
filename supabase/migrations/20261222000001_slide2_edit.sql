-- Kalavad admin: custom Slide 2 ("વિગતવાર સમાચાર") copy.
-- posts.slide2 = { kicker, headline, points[], chips[], footer } written by editors.
-- NULL / missing keeps the previous derived points + keyword chips (backward compatible).
alter table public.posts add column if not exists slide2 jsonb;
comment on column public.posts.slide2 is 'Optional custom Slide 2 copy {kicker, headline, points[], chips[], footer}. Null = derive from summary/caption as before.';
grant update (slide2) on public.posts to authenticated;

-- a Slide 2 edit is a human edit: bump admin_version so the pipeline pulls it, re-renders, and audits it
create or replace function private.posts_human_edit()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare ch jsonb := '{}';
begin
  if (select auth.uid()) is null then return new; end if;   -- pipeline (direct DB) writes are not human edits
  if new.status is distinct from old.status then ch := ch || jsonb_build_object('status', jsonb_build_array(old.status, new.status)); end if;
  if new.headline is distinct from old.headline then ch := ch || jsonb_build_object('headline', new.headline); end if;
  if new.summary is distinct from old.summary then ch := ch || jsonb_build_object('summary', true); end if;
  if new.caption is distinct from old.caption then ch := ch || jsonb_build_object('caption', true); end if;
  if new.hashtags is distinct from old.hashtags then ch := ch || jsonb_build_object('hashtags', true); end if;
  if new.slide2 is distinct from old.slide2 then ch := ch || jsonb_build_object('slide2', true); end if;
  if new.media_override is distinct from old.media_override then
    ch := ch || jsonb_build_object('media', coalesce(new.media_override->>'source', 'reverted'));
    if new.media_override is not null then new.media_override := new.media_override || jsonb_build_object('by', (select auth.uid()), 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')); end if;
  end if;
  if ch = '{}'::jsonb then return new; end if;
  new.admin_version := old.admin_version + 1;
  new.edited_by := (select auth.uid());
  new.edited_at := now();
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_by := (select auth.uid()); new.approved_at := now();
  end if;
  perform private.audit(case when ch ? 'status' then 'post.' || new.status when ch ? 'media' then 'post.media' else 'post.edit' end, 'post', new.id::text, ch);
  return new;
end $function$;
