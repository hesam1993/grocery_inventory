create or replace function private.has_household_session()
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
        -- Google is the only enabled OAuth provider. Linked password accounts
        -- can retain "email" as primary provider, including after a Google login.
        or (
          auth.jwt() -> 'amr' @> '[{"method":"oauth"}]'::jsonb
          and exists (
            select 1 from auth.identities as identity
            where identity.user_id = account.id and identity.provider = 'google'
              and identity.email = lower(account.email)
              and identity.identity_data ->> 'email_verified' = 'true'
          )
        )
        or exists (
          select 1 from private.confirmed_signup_sessions
          where session_id = session.id
        )
      )
  );
$$;
