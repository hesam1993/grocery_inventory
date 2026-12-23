-- Only the newest action survives. Losing membership deletes the snapshot,
-- and a new sign-in cannot reuse a token from a previous session.
create table private.pantry_actions (
  membership_id bigint primary key references public.members(id) on delete cascade,
  session_id uuid not null,
  token uuid not null default gen_random_uuid(),
  transaction_id xid8 not null default pg_current_xact_id(),
  kind text not null,
  status text not null default 'ready',
  prior public.products,
  saved public.products not null
);
revoke all on private.pantry_actions from public, anon, authenticated, service_role;

-- A creation with opening stock or a settings edit with a correction makes
-- two writes in one transaction. Keep the first before-image and final version.
create function private.capture_pantry_action()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  member_id bigint;
  action_kind text;
  outcome text := 'ready';
begin
  select id into member_id from public.members
  where user_id = auth.uid() and house_id = new.house_id;
  if not found then return new; end if;

  -- A second write can turn an unchanged settings save into a count
  -- correction. Neither an archive/restore nor Undo itself offers a redo.
  update private.pantry_actions set saved = new, status = 'ready'
  where membership_id = member_id and transaction_id = pg_current_xact_id()
    and (saved).id = new.id and status in ('ready', 'unchanged');
  if found then return new; end if;

  if exists (select from private.pantry_actions where membership_id = member_id
    and transaction_id = pg_current_xact_id() and status in ('undone', 'inactive')) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    action_kind := 'add';
  elsif new.archived_at is distinct from old.archived_at then
    action_kind := 'archive';
    outcome := 'inactive';
  elsif new.stock_version = old.stock_version then
    action_kind := 'edit';
    outcome := 'unchanged';
  elsif old.quantity <> new.quantity then
    action_kind := 'movement';
  else
    action_kind := 'edit';
  end if;

  insert into private.pantry_actions (membership_id, session_id, kind, status, prior, saved)
  values (member_id, (auth.jwt() ->> 'session_id')::uuid, action_kind, outcome, old, new)
  on conflict (membership_id) do update set
    session_id = excluded.session_id, token = excluded.token, transaction_id = excluded.transaction_id,
    kind = excluded.kind, prior = excluded.prior, saved = excluded.saved, status = excluded.status;
  return new;
end;
$$;

create trigger capture_pantry_action after insert or update of
  name, category_id, unit, min_quantity, target_quantity, quantity, archived_at on public.products
for each row execute function private.capture_pantry_action();

create function public.latest_pantry_action(p_household_id bigint)
returns table (token uuid, kind text, status text, product_name text, old_quantity text,
               new_quantity text, unit text, previous_name text, previous_unit text,
               category text, minimum text, target text, thresholds_changed boolean)
language sql stable security definer set search_path = ''
as $$
  select a.token, a.kind, a.status, (a.saved).name, trim_scale((a.prior).quantity)::text,
         trim_scale((a.saved).quantity)::text, (a.saved).unit,
         nullif((a.prior).name, (a.saved).name), nullif((a.prior).unit, (a.saved).unit),
         c.name, trim_scale((a.saved).min_quantity)::text, trim_scale((a.saved).target_quantity)::text,
         ((a.prior).min_quantity, (a.prior).target_quantity) is distinct from
         ((a.saved).min_quantity, (a.saved).target_quantity)
  from private.pantry_actions a join public.members m on m.id = a.membership_id
  left join public.categories c on c.id = (a.saved).category_id and c.id <> (a.prior).category_id
  where a.status <> 'inactive' and m.house_id = p_household_id and m.user_id = auth.uid()
    and a.session_id = (auth.jwt() ->> 'session_id')::uuid and private.has_household_session();
$$;

create function public.undo_pantry_action(p_household_id bigint, p_token uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  member_id bigint;
  target_id bigint;
  action private.pantry_actions%rowtype;
  product public.products%rowtype;
  original public.products%rowtype;
  amount numeric;
begin
  if not private.has_household_session() then return 'unavailable'; end if;
  select id into member_id from public.members
  where user_id = auth.uid() and house_id = p_household_id for key share;
  if not found then return 'unavailable'; end if;

  -- Use the same lock order as a save (product, then member's action).
  select (saved).id into target_id from private.pantry_actions
  where membership_id = member_id and token = p_token
    and session_id = (auth.jwt() ->> 'session_id')::uuid;
  if not found then return 'unavailable'; end if;

  select * into product from public.products
  where id = target_id and house_id = p_household_id for no key update;
  if not found then return 'unavailable'; end if;
  select * into action from private.pantry_actions
  where membership_id = member_id and token = p_token for update;
  if not found then return 'unavailable'; end if;
  if action.status <> 'ready' then return action.status; end if;

  if product.stock_version <> (action.saved).stock_version or product.archived_at is not null then
    update private.pantry_actions set status = 'stale' where membership_id = member_id;
    return 'stale';
  end if;

  -- The marker and all compensating writes commit together. Replaying a lost
  -- response returns 'undone' without creating another movement or redo token.
  update private.pantry_actions set status = 'undone', transaction_id = pg_current_xact_id()
  where membership_id = member_id;
  original := action.prior;
  amount := case when action.kind = 'add' then 0 else original.quantity end;
  if product.quantity <> amount then
    perform private.write_stock_change(product.id, product.quantity, amount, 'undo');
  end if;
  if action.kind = 'add' then
    update public.products set archived_at = clock_timestamp(), stock_version = stock_version + 1
    where id = product.id;
  elsif action.kind = 'edit' then
    update public.products set name = original.name, category_id = original.category_id,
      unit = original.unit, min_quantity = original.min_quantity, target_quantity = original.target_quantity
    where id = product.id;
  end if;
  return 'undone';
end;
$$;

create function public.dismiss_pantry_action(p_household_id bigint, p_token uuid)
returns void language sql security definer set search_path = ''
as $$
  delete from private.pantry_actions a using public.members m
  where a.membership_id = m.id and m.house_id = p_household_id and m.user_id = auth.uid()
    and a.token = p_token and a.session_id = (auth.jwt() ->> 'session_id')::uuid
    and private.has_household_session();
$$;

create function private.label_pantry_reversal()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select from private.pantry_actions a join public.members m on m.id = a.membership_id
    where m.user_id = auth.uid() and (a.saved).id = new.product_id
      and a.status = 'undone' and a.transaction_id = pg_current_xact_id()) then
    new.kind := case when new.kind = 'archive' then 'undo_add' else 'undo_edit' end;
  end if;
  return new;
end;
$$;

create trigger label_pantry_reversal before insert on private.product_activity
for each row when (new.kind in ('archive','edit')) execute function private.label_pantry_reversal();

revoke execute on function private.capture_pantry_action(), private.label_pantry_reversal(),
  public.latest_pantry_action(bigint), public.undo_pantry_action(bigint,uuid),
  public.dismiss_pantry_action(bigint,uuid) from public, anon, authenticated, service_role;
grant execute on function public.latest_pantry_action(bigint), public.undo_pantry_action(bigint,uuid),
  public.dismiss_pantry_action(bigint,uuid) to authenticated;

-- An edit may change an unused unit and record the first count together.
-- Preserve the unit of both movements even after restoring the old settings.
create or replace function private.lock_product_stock_unit()
returns trigger language plpgsql set search_path = ''
as $$
begin
  update public.products set unit_locked = true
  where id = new.product_id and not unit_locked;
  select unit into new.unit from public.products where id = new.product_id;
  return new;
end;
$$;

alter table public.stock_history add column unit text;
update public.stock_history h set unit = p.unit from public.products p where p.id = h.product_id;
alter table public.stock_history alter column unit set not null;

create or replace function private.keep_locked_stock_unit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.unit_locked and (new.unit is distinct from old.unit or not new.unit_locked) then
    -- Only the compensating transaction may return to the exact original
    -- unit at zero. Never unlock a product with recorded history.
    if new.unit_locked and old.quantity = 0 and exists (
      select from private.pantry_actions a join public.members m on m.id = a.membership_id
      where m.user_id = auth.uid() and a.transaction_id = pg_current_xact_id()
        and a.status = 'undone' and (a.saved).id = old.id
        and not (a.prior).unit_locked and (a.prior).unit = new.unit
    ) then return new; end if;
    raise exception 'The stock unit is locked' using errcode = 'P1701';
  end if;
  return new;
end;
$$;
