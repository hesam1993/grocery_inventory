alter table public.members
  add constraint members_user_id_unique unique (user_id);

create function private.create_household(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  household_name text := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  household_id bigint;
begin
  if not exists (
    select 1
    from auth.users
    where id = caller_id and email_confirmed_at is not null
  ) then
    raise exception 'A verified account is required' using errcode = '42501';
  end if;

  if household_name is null or char_length(household_name) not between 1 and 100 then
    raise exception 'Household name must be between 1 and 100 characters' using errcode = '22023';
  end if;

  insert into public.households (name)
  values (household_name)
  returning id into household_id;

  insert into public.members (house_id, user_id, role)
  values (household_id, caller_id, 'owner');
end;
$$;

create function public.create_household(p_name text)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.create_household(p_name);
$$;

revoke execute on function private.create_household(text) from public, anon, service_role;
revoke execute on function public.create_household(text) from public, anon, service_role;
grant execute on function private.create_household(text) to authenticated;
grant execute on function public.create_household(text) to authenticated;
