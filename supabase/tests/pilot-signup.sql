begin;
insert into private.pilot_signup_emails(email) values ('allowed@example.test');
set local role supabase_auth_admin;
do $$
declare
  provider text;
  event jsonb;
begin
  foreach provider in array array['google', 'email'] loop
    event := jsonb_build_object('user',jsonb_build_object('app_metadata',jsonb_build_object('provider', provider)));
    assert public.check_pilot_signup(event) ? 'error', 'missing email';
    assert public.check_pilot_signup(jsonb_set(event, '{user,email}', '"other@example.test"')) ? 'error', 'outside pilot';
    assert public.check_pilot_signup(jsonb_set(event, '{user,email}', '"Allowed@example.test"')) = '{}'::jsonb, 'approved';
  end loop;
end;
$$;
rollback;
