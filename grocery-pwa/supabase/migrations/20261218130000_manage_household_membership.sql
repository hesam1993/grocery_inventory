revoke insert, update, delete, truncate on public.members from anon, authenticated;

create function private.list_household_members()
returns table (membership_id bigint, name text, role text, is_self boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select member.id, profile.name::text, member.role::text, member.user_id = viewer.user_id
  from public.members as viewer
  join public.members as member on member.house_id = viewer.house_id
  join public.users as profile on profile.id = member.user_id
  where viewer.user_id = auth.uid()
  order by profile.name, member.id;
$$;

create function private.change_household_membership(p_membership_id bigint, p_change text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  household_id bigint;
  caller public.members%rowtype;
  target public.members%rowtype;
begin
  select house_id into household_id
  from public.members
  where user_id = caller_id;

  if not found or p_change is null
    or p_change not in ('promote', 'remove', 'leave', 'step_down') then
    return 'not_allowed';
  end if;

  -- Serialize membership changes for this household, then recheck permissions
  -- and remaining owners against the state committed by the previous writer.
  perform 1 from public.households where id = household_id for no key update;

  select * into caller
  from public.members
  where user_id = caller_id and house_id = household_id;

  select * into target
  from public.members
  where id = p_membership_id and house_id = household_id;

  if caller.id is null or target.id is null then
    return 'not_allowed';
  end if;

  if p_change in ('promote', 'remove') then
    if caller.role <> 'owner' or target.role <> 'member' then
      return 'not_allowed';
    end if;
  else
    if caller.id <> target.id or (p_change = 'step_down' and caller.role <> 'owner') then
      return 'not_allowed';
    end if;

    if caller.role = 'owner' and not exists (
      select 1 from public.members
      where house_id = household_id and role = 'owner' and id <> caller.id
    ) then
      return 'last_owner';
    end if;
  end if;

  case p_change
    when 'promote' then
      update public.members set role = 'owner' where id = target.id;
    when 'step_down' then
      update public.members set role = 'member' where id = target.id;
    else
      delete from public.members where id = target.id;
  end case;

  return 'changed';
end;
$$;

create function public.list_household_members()
returns table (membership_id bigint, name text, role text, is_self boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_household_members(); $$;

create function public.change_household_membership(p_membership_id bigint, p_change text)
returns text
language sql security invoker set search_path = ''
as $$ select private.change_household_membership(p_membership_id, p_change); $$;

revoke execute on function
  private.list_household_members(),
  private.change_household_membership(bigint, text),
  public.list_household_members(),
  public.change_household_membership(bigint, text)
from public, anon, service_role;

grant execute on function
  private.list_household_members(),
  private.change_household_membership(bigint, text),
  public.list_household_members(),
  public.change_household_membership(bigint, text)
to authenticated;
