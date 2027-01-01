-- Isolate the pre-request function from HTTP, PostgREST and the query it protects.
begin;
do $$
declare
  account uuid := gen_random_uuid();
  sid uuid := gen_random_uuid();
  started timestamptz;
  first_ms numeric;
begin
  insert into auth.users(id, email, email_confirmed_at)
    values (account, 'profile@example.test', now());
  insert into auth.sessions(id, user_id) values (sid, account);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', account, 'session_id', sid, 'amr', '[{"method":"password"}]'::jsonb
  )::text, true);
  set local role authenticated;
  started := clock_timestamp();
  perform private.enforce_household_session();
  first_ms := 1000 * extract(epoch from clock_timestamp() - started);
  started := clock_timestamp();
  for i in 1..1000 loop
    perform private.enforce_household_session();
  end loop;
  raise notice 'enforce_household_session first ms %, mean of 1000 repeats ms %',
    first_ms, extract(epoch from clock_timestamp() - started);
end;
$$;
rollback;
