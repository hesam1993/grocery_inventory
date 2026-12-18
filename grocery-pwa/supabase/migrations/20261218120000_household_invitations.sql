create table public.household_invitations (
  id uuid primary key default gen_random_uuid(),
  house_id bigint not null references public.households (id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null default (now() + interval '168 hours'),
  revoked_at timestamptz,
  redeemed_at timestamptz
);

alter table public.household_invitations enable row level security;

revoke all on public.household_invitations from public, anon, authenticated;
grant select (id, expires_at) on public.household_invitations to authenticated;

create policy "Owners can read their active invitations"
on public.household_invitations for select to authenticated
using (
  revoked_at is null and redeemed_at is null and expires_at > now()
  and private.is_household_owner(house_id)
);

create index household_invitations_house_id_idx
  on public.household_invitations (house_id);

create function private.create_household_invitation()
returns table (id uuid, token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  household_id bigint;
  invitation_id uuid := gen_random_uuid();
  raw_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select house_id into household_id
  from public.members
  where user_id = auth.uid() and role = 'owner';

  if not found then
    raise exception 'A household owner is required' using errcode = '42501';
  end if;

  insert into public.household_invitations (id, house_id, token_hash)
  values (invitation_id, household_id, sha256(convert_to(raw_token, 'UTF8')));

  return query select invitation_id, raw_token;
end;
$$;

create function private.revoke_household_invitation(p_invitation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.household_invitations
  set revoked_at = clock_timestamp()
  where id = p_invitation_id
    and revoked_at is null and redeemed_at is null and expires_at > clock_timestamp()
    and private.is_household_owner(house_id);

  return found;
end;
$$;

create function private.household_invitation_is_available(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_invitations
    where token_hash = sha256(convert_to(p_token, 'UTF8'))
      and revoked_at is null and redeemed_at is null and expires_at > now()
  );
$$;

create function private.redeem_household_invitation(p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  invitation public.household_invitations%rowtype;
begin
  if not exists (
    select 1 from auth.users
    where id = caller_id and email_confirmed_at is not null
  ) then
    raise exception 'A verified account is required' using errcode = '42501';
  end if;

  select * into invitation
  from public.household_invitations
  where token_hash = sha256(convert_to(p_token, 'UTF8'))
  for update;

  if not found or invitation.revoked_at is not null or invitation.redeemed_at is not null
    or invitation.expires_at <= clock_timestamp() then
    return 'unavailable';
  end if;

  insert into public.members (house_id, user_id, role)
  values (invitation.house_id, caller_id, 'member')
  on conflict (user_id) do nothing;

  if not found then
    return 'already_member';
  end if;

  update public.household_invitations
  set redeemed_at = clock_timestamp()
  where id = invitation.id;

  return 'joined';
end;
$$;

create function public.create_household_invitation()
returns table (id uuid, token text)
language sql security invoker set search_path = ''
as $$ select * from private.create_household_invitation(); $$;

create function public.revoke_household_invitation(p_invitation_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select private.revoke_household_invitation(p_invitation_id); $$;

create function public.household_invitation_is_available(p_token text)
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.household_invitation_is_available(p_token); $$;

create function public.redeem_household_invitation(p_token text)
returns text language sql security invoker set search_path = ''
as $$ select private.redeem_household_invitation(p_token); $$;

revoke execute on function
  private.create_household_invitation(),
  private.revoke_household_invitation(uuid),
  private.household_invitation_is_available(text),
  private.redeem_household_invitation(text),
  public.create_household_invitation(),
  public.revoke_household_invitation(uuid),
  public.household_invitation_is_available(text),
  public.redeem_household_invitation(text)
from public, anon, service_role;

grant execute on function
  private.create_household_invitation(),
  private.revoke_household_invitation(uuid),
  private.household_invitation_is_available(text),
  private.redeem_household_invitation(text),
  public.create_household_invitation(),
  public.revoke_household_invitation(uuid),
  public.household_invitation_is_available(text),
  public.redeem_household_invitation(text)
to authenticated;
