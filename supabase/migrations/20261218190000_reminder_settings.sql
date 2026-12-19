create table private.reminder_households (
  house_id bigint primary key references public.households(id) on delete cascade,
  time_zone text not null
);

create table private.reminder_subscriptions (
  membership_id bigint primary key references public.members(id) on delete cascade,
  consent_id uuid not null unique default gen_random_uuid(),
  email text not null,
  last_eligibility jsonb not null default '{}'::jsonb
);

create function private.clear_reminder_consent_on_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.reminder_subscriptions as subscription
  using public.members as membership
  where subscription.membership_id = membership.id and membership.user_id = new.id;
  return null;
end;
$$;

revoke execute on function private.clear_reminder_consent_on_email_change()
from public, anon, authenticated, service_role;

create trigger clear_reminder_consent_on_email_change
after update of email, email_confirmed_at on auth.users
for each row
when (
  lower(old.email) is distinct from lower(new.email) or
  (old.email_confirmed_at is not null and new.email_confirmed_at is null)
)
execute function private.clear_reminder_consent_on_email_change();

create function public.reminder_settings(p_membership_id bigint)
returns table (time_zone text, subscribed boolean, verified_email text)
language sql
stable
security definer
set search_path = ''
as $$
  select household.time_zone,
         coalesce(subscription.email = lower(account.email), false),
         lower(account.email)
  from public.members as membership
  left join auth.users as account
    on account.id = membership.user_id and account.email_confirmed_at is not null
  left join private.reminder_households as household on household.house_id = membership.house_id
  left join private.reminder_subscriptions as subscription on subscription.membership_id = membership.id
  where membership.id = p_membership_id and membership.user_id = auth.uid();
$$;

create function public.set_reminder_time_zone(p_membership_id bigint, p_time_zone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  household_id bigint;
begin
  select membership.house_id into household_id
  from public.members as membership
  where membership.id = p_membership_id
    and membership.user_id = auth.uid()
    and membership.role = 'owner'
  for update;

  if not found then return 'not_allowed'; end if;

  if not exists (
    select 1 from pg_catalog.pg_timezone_names as zone
    where zone.name = p_time_zone and (zone.name = 'UTC' or position('/' in zone.name) > 0)
  ) then
    return 'invalid_time_zone';
  end if;

  insert into private.reminder_households (house_id, time_zone)
  values (household_id, p_time_zone)
  on conflict (house_id) do update set time_zone = excluded.time_zone;

  return 'saved';
end;
$$;

create function public.set_reminder_consent(p_membership_id bigint, p_enabled boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  household_id bigint;
  verified_email text;
begin
  select membership.house_id into household_id
  from public.members as membership
  where membership.id = p_membership_id and membership.user_id = auth.uid()
  for update;

  if not found or p_enabled is null then return 'not_allowed'; end if;

  if not p_enabled then
    delete from private.reminder_subscriptions where membership_id = p_membership_id;
    return 'saved';
  end if;

  if not exists (select 1 from private.reminder_households where house_id = household_id) then
    return 'time_zone_required';
  end if;

  select lower(email) into verified_email
  from auth.users
  where id = auth.uid() and email_confirmed_at is not null
  for share;

  if verified_email is null or verified_email = '' then return 'email_required'; end if;

  insert into private.reminder_subscriptions as subscription (membership_id, email)
  values (p_membership_id, verified_email)
  on conflict (membership_id) do update
  set email = excluded.email, consent_id = excluded.consent_id, last_eligibility = '{}'::jsonb
  where subscription.email is distinct from excluded.email;

  return 'saved';
end;
$$;

create function public.unsubscribe_reminder_digest(p_consent_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.reminder_subscriptions where consent_id = p_consent_id;
$$;

revoke execute on function public.reminder_settings(bigint),
  public.set_reminder_time_zone(bigint, text), public.set_reminder_consent(bigint, boolean),
  public.unsubscribe_reminder_digest(uuid) from public, anon, authenticated, service_role;

grant execute on function public.reminder_settings(bigint),
  public.set_reminder_time_zone(bigint, text), public.set_reminder_consent(bigint, boolean)
to authenticated;
grant execute on function public.unsubscribe_reminder_digest(uuid) to anon;
