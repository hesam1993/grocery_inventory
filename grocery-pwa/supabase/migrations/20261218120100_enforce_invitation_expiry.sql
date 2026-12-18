alter table public.household_invitations
  add constraint household_invitations_redeemed_before_expiry
  check (redeemed_at < expires_at);

-- A bearer can check availability before signing in. The lookup discloses
-- only whether the opaque token is usable and performs no writes.
grant usage on schema private to anon;
grant execute on function
  private.household_invitation_is_available(text),
  public.household_invitation_is_available(text)
to anon;
