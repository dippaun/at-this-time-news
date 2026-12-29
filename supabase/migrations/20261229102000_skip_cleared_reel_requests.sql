create or replace function private.skip_cleared_reel_request()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.tag is not null and exists (select 1 from private.cleared_reels c where c.tag = new.tag) then
    return null;
  end if;
  return new;
end;
$function$;
revoke all on function private.skip_cleared_reel_request() from public;
drop trigger if exists reel_requests_skip_cleared on public.reel_requests;
create trigger reel_requests_skip_cleared before insert on public.reel_requests
for each row execute function private.skip_cleared_reel_request();
