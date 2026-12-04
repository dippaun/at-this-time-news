-- Admin-created users: GoTrue's admin createUser applies app_metadata AFTER the insert, so the sign-up guard also
-- accepts emails an admin pre-authorised (short-lived allowlist written only by the admin-users Edge Function).
create table private.signup_allowlist (
  email text primary key,
  role text not null check (role in ('admin','editor','viewer')),
  display_name text,
  expires_at timestamptz not null default now() + interval '2 minutes'
);
revoke all on private.signup_allowlist from public, anon, authenticated;

create or replace function private.block_public_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data->>'created_by', '') = 'admin-panel'
     or exists (select 1 from private.signup_allowlist a where a.email = lower(new.email) and a.expires_at > now()) then
    return new;
  end if;
  raise exception 'Sign-ups are disabled. Ask an admin to create your account.';
end $$;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a record; r text; n text;
begin
  select * into a from private.signup_allowlist where email = lower(new.email);
  r := coalesce(a.role, new.raw_app_meta_data->>'role', 'viewer');
  if r not in ('admin','editor','viewer') then r := 'viewer'; end if;
  n := coalesce(a.display_name, new.raw_app_meta_data->>'display_name', split_part(new.email, '@', 1));
  insert into public.profiles (id, email, display_name, role) values (new.id, new.email, n, r) on conflict (id) do nothing;
  delete from private.signup_allowlist where email = lower(new.email);
  return new;
end $$;

create or replace function private.config_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if (select auth.uid()) is null then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'app_settings' and tg_op <> 'DELETE' then new.updated_by := (select auth.uid()); new.updated_at := now(); end if;
  perform private.audit(tg_table_name || '.' || lower(tg_op), tg_table_name, coalesce(j->>'key', j->>'id'), j);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.block_public_signup(), private.handle_new_user(), private.config_audit() from public, anon, authenticated;
