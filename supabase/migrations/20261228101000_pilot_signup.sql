-- Enable this Before User Created hook only during restricted registration.
create table private.pilot_signup_emails (
  email text primary key check (email = lower(btrim(email)) and email <> '')
);
revoke all on private.pilot_signup_emails from public, anon, authenticated, service_role;
grant usage on schema private to supabase_auth_admin;
grant select on private.pilot_signup_emails to supabase_auth_admin;

create function public.check_pilot_signup(event jsonb)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select case when exists (
    select 1 from private.pilot_signup_emails
    where email = lower(event #>> '{user,email}')
  ) then '{}'::jsonb
  else '{"error":{"http_code":403,"message":"Registration is currently closed."}}'::jsonb end;
$$;

revoke all on function public.check_pilot_signup(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.check_pilot_signup(jsonb) to supabase_auth_admin;
