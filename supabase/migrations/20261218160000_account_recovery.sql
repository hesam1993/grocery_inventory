-- Auth issues indistinguishable OTP JWTs for signup and recovery. Only the
-- server's successful signup-confirmation flow can approve an OTP session.
create table private.confirmed_signup_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade
);

create function public.approve_signup_session(p_session_id uuid, p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.confirmed_signup_sessions (session_id)
  select session.id
  from auth.sessions as session
  join auth.users as account on account.id = session.user_id
  where session.id = p_session_id and session.user_id = p_user_id
    and account.email_confirmed_at is not null
  on conflict do nothing;
$$;

revoke execute on function public.approve_signup_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_signup_session(uuid, uuid) to service_role;

create function private.has_household_session()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.sessions as session
    join auth.users as account on account.id = session.user_id
    where session.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and session.user_id = auth.uid()
      and account.email_confirmed_at is not null
      and (session.not_after is null or session.not_after > now())
      and (
        auth.jwt() -> 'amr' @> '[{"method":"password"}]'::jsonb
        or exists (
          select 1 from private.confirmed_signup_sessions
          where session_id = session.id
        )
      )
  );
$$;

revoke execute on function private.has_household_session() from public, anon, service_role;
grant execute on function private.has_household_session() to authenticated;

create function private.enforce_household_session()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if not private.has_household_session() then
      raise insufficient_privilege using message = 'A current sign-in is required';
    end if;
  end if;
end;
$$;

-- Check all Data API entry points, including RPCs that run as their definer.
revoke execute on function private.enforce_household_session() from public;
grant usage on schema private to service_role;
grant execute on function private.enforce_household_session() to anon, authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'private.enforce_household_session';
notify pgrst, 'reload config';

create function public.household_session_is_valid()
returns boolean
language sql stable security invoker set search_path = ''
as $$ select private.has_household_session(); $$;

revoke execute on function public.household_session_is_valid() from public, anon, service_role;
grant execute on function public.household_session_is_valid() to authenticated;

create table private.account_email_limits (
  kind text not null,
  address_hash bytea not null,
  next_request_at timestamptz not null,
  primary key (kind, address_hash)
);

create index account_email_limits_expiry_idx on private.account_email_limits (next_request_at);

create table private.password_reset_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  token_hash text not null unique,
  credential_fingerprint bytea not null,
  expires_at timestamptz not null
);

create function public.allow_account_email(
  p_email text, p_kind text, p_reset_hash text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  address text := lower(btrim(p_email));
begin
  if address is null or p_kind is null or p_kind not in ('confirmation', 'recovery')
    or (p_kind = 'recovery' and (p_reset_hash is null or p_reset_hash !~ '^[a-f0-9]{64}$')) then
    return false;
  end if;

  delete from private.account_email_limits where next_request_at <= now();

  insert into private.account_email_limits (kind, address_hash, next_request_at)
  values (p_kind, sha256(convert_to(address, 'UTF8')), now() + interval '1 minute')
  on conflict do nothing;

  if not found then
    return false;
  end if;

  if p_kind = 'confirmation' then
    return exists (
      select 1 from auth.users as account
      where lower(account.email) = address and account.email_confirmed_at is null
        and account.deleted_at is null
        and (account.banned_until is null or account.banned_until <= now())
    );
  end if;

  insert into private.password_reset_links
    (user_id, email, token_hash, credential_fingerprint, expires_at)
  select account.id, account.email, p_reset_hash,
         sha256(convert_to(coalesce(account.encrypted_password, ''), 'UTF8')),
         now() + interval '1 hour'
  from auth.users as account
  where lower(account.email) = address and account.email_confirmed_at is not null
    and account.deleted_at is null
    and (account.banned_until is null or account.banned_until <= now())
  on conflict (user_id) do update
  set email = excluded.email, token_hash = excluded.token_hash,
      credential_fingerprint = excluded.credential_fingerprint, expires_at = excluded.expires_at;

  return found;
end;
$$;

create function public.consume_password_reset(p_token_hash text)
returns table (user_id uuid, email text)
language sql
security definer
set search_path = ''
as $$
  delete from private.password_reset_links as link
  using auth.users as account
  where link.token_hash = p_token_hash
    and link.expires_at > now()
    and account.id = link.user_id and account.email = link.email
    and account.email_confirmed_at is not null and account.deleted_at is null
    and (account.banned_until is null or account.banned_until <= now())
    -- A password change invalidates every link issued against the previous credential.
    and link.credential_fingerprint = sha256(convert_to(coalesce(account.encrypted_password, ''), 'UTF8'))
  returning link.user_id, link.email;
$$;

revoke execute on function public.allow_account_email(text, text, text),
  public.consume_password_reset(text) from public, anon, authenticated;
grant execute on function public.allow_account_email(text, text, text),
  public.consume_password_reset(text) to service_role;
