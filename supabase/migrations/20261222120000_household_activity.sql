-- Keep the product identity as displayed at the time of each change.
-- Stock history remains the source of movement amounts and attribution.
create table private.product_activity (
  id bigint generated always as identity primary key,
  house_id bigint not null references public.households(id) on delete cascade,
  product_id bigint not null references public.products(id) on delete cascade,
  product_name text not null,
  previous_name text,
  previous_unit text,
  previous_category text,
  category text,
  previous_minimum numeric,
  minimum numeric,
  previous_target numeric,
  target numeric,
  unit text not null,
  kind text not null,
  actor_name text,
  occurred_at timestamptz not null default clock_timestamp(),
  movement_id bigint unique references public.stock_history(id) on delete cascade
);
revoke all on private.product_activity from public, anon, authenticated, service_role;
create index product_activity_feed on private.product_activity(house_id, id desc);
create index product_activity_product on private.product_activity(product_id);

create function private.log_product_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  change_kind text;
begin
  if tg_op = 'INSERT' then
    change_kind := 'added';
  elsif old.archived_at is distinct from new.archived_at then
    change_kind := case when new.archived_at is null then 'restore' else 'archive' end;
  elsif (old.name, old.unit, old.category_id, old.min_quantity, old.target_quantity)
    is distinct from (new.name, new.unit, new.category_id, new.min_quantity, new.target_quantity) then
    change_kind := 'edit';
  else
    return new;
  end if;

  insert into private.product_activity
    (house_id, product_id, product_name, previous_name, unit, previous_unit, kind, actor_name,
     previous_category, category, previous_minimum, minimum, previous_target, target)
  values (
    new.house_id, new.id, new.name, nullif(old.name, new.name), new.unit, nullif(old.unit, new.unit),
    change_kind, (select name from public.users where id = auth.uid()),
    case when old.category_id <> new.category_id then
      (select name from public.categories where id = old.category_id) end,
    case when old.category_id <> new.category_id then
      (select name from public.categories where id = new.category_id) end,
    old.min_quantity, new.min_quantity, old.target_quantity, new.target_quantity
  );
  return new;
end;
$$;

create function private.log_movement_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Creation and its optional opening movement are one addition in the feed.
  if new.movement_type = 'opening' then
    update private.product_activity set movement_id = new.id
    where product_id = new.product_id and kind = 'added' and movement_id is null;
    if found then return new; end if;
  end if;
  insert into private.product_activity
    (house_id, product_id, product_name, unit, kind, occurred_at, movement_id)
  select house_id, id, name, unit, new.movement_type, new.created_at, new.id
  from public.products where id = new.product_id;
  return new;
end;
$$;

do $$
begin
  -- Block writes until the triggers take over from the historical import.
  lock table public.products, public.stock_history in share row exclusive mode;

  -- Only movements have reliable timestamps before this migration. The current
  -- name is the earliest available snapshot for these existing records.
  insert into private.product_activity
    (house_id, product_id, product_name, unit, kind, occurred_at, movement_id)
  select p.house_id, p.id, p.name, p.unit,
         case when h.movement_type = 'opening' then 'added' else h.movement_type end,
         h.created_at, h.id
  from public.stock_history h join public.products p on p.id = h.product_id
  order by h.created_at, h.id;

  create trigger record_product_activity
  after insert or update of name, unit, category_id, min_quantity, target_quantity, archived_at
  on public.products for each row execute function private.log_product_activity();

  create trigger record_movement_activity after insert on public.stock_history
  for each row execute function private.log_movement_activity();
end;
$$;

revoke execute on function private.log_product_activity(), private.log_movement_activity()
from public, anon, authenticated, service_role;

-- A monotonic cursor keeps equal timestamps and subsequent inserts off older pages.
create function public.household_activity(
  p_household_id bigint, p_before bigint default null, p_limit integer default 26
)
returns table (
  id bigint, product_id bigint, product_name text, previous_name text, unit text,
  kind text, old_quantity text, new_quantity text, actor_name text,
  occurred_at timestamptz, this_session boolean,
  previous_unit text, previous_category text, category text,
  previous_minimum text, minimum text, previous_target text, target text
)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.product_id, a.product_name, a.previous_name, a.unit, a.kind,
         trim_scale(h.old_quantity)::text, trim_scale(h.new_quantity)::text,
         coalesce(h.actor_name, a.actor_name), a.occurred_at, a.occurred_at >= s.created_at,
         a.previous_unit, a.previous_category, a.category,
         trim_scale(a.previous_minimum)::text, trim_scale(a.minimum)::text,
         trim_scale(a.previous_target)::text, trim_scale(a.target)::text
  from private.product_activity a
  join auth.sessions s on s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid()
  left join public.stock_history h on h.id = a.movement_id
  where a.house_id = p_household_id and private.is_household_member(p_household_id)
    and private.has_household_session()
    and (p_before is null or a.id < p_before)
  order by a.id desc
  limit least(101, greatest(1, p_limit));
$$;

revoke execute on function public.household_activity(bigint,bigint,integer) from public, anon, service_role;
grant execute on function public.household_activity(bigint,bigint,integer) to authenticated;
