-- Exercise the same RPC as the app, with simulated Auth claims and disposable rows.
begin;
do $$
declare
  account uuid := gen_random_uuid();
  sid uuid := gen_random_uuid();
  claims jsonb := jsonb_build_object('sub', account, 'session_id', sid);
begin
  insert into auth.users(id, email, email_confirmed_at)
    values (account, 'google@example.test', now());
  insert into auth.sessions(id, user_id) values (sid, account);
  perform set_config('request.jwt.claims', (claims || '{"amr":[{"method":"oauth"}]}')::text, true);
  assert not public.household_session_is_valid(), 'missing Google identity';
  insert into auth.identities(user_id, provider_id, provider, identity_data)
    values (account, account::text, 'google', '{"email":"google@example.test","email_verified":true}');
  set local role authenticated;
  assert public.household_session_is_valid(), 'linked Google session';
  perform private.enforce_household_session();
  perform public.create_household('Google household');
  assert (select count(*) from public.households) = 1, 'own household only';
  perform set_config('request.jwt.claims', (claims || '{"amr":[{"method":"otp"}]}')::text, true);
  assert not public.household_session_is_valid(), 'recovery cannot inherit Google access';
  perform set_config('request.jwt.claims', (claims || '{"amr":[{"method":"oauth"}]}')::text, true);
  reset role;
  update auth.users set email_confirmed_at = null where id = account;
  assert not public.household_session_is_valid(), 'unconfirmed account';
  update auth.users set email_confirmed_at = now() where id = account;
  update auth.sessions set not_after = now() where id = sid;
  assert not public.household_session_is_valid(), 'expired session';
  delete from auth.sessions where id = sid;
  assert not public.household_session_is_valid(), 'revoked session';
end;
$$;
rollback;
