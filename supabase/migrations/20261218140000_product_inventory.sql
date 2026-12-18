insert into public.categories (name)
values ('Fruit & vegetables'), ('Meat & seafood'), ('Dairy & eggs'),
       ('Bread & bakery'), ('Pantry'), ('Frozen'), ('Drinks'), ('Other')
on conflict (name) do nothing;

alter table public.products
  alter column quantity set default 0,
  alter column min_quantity drop not null,
  alter column target_quantity drop not null,
  drop constraint products_valid_stock_thresholds,
  add column unit_locked boolean not null default false,
  add constraint products_name_not_blank check (name ~ '[^[:space:]]'),
  add constraint products_stock_unit check (unit in ('each', 'g', 'kg', 'mL', 'L')),
  add constraint products_quantity_precision check (
    quantity < 'Infinity'::numeric
    and quantity = trunc(quantity, case when unit = 'each' then 0 else 3 end)
  ),
  add constraint products_valid_stock_thresholds check (
    (min_quantity is null and target_quantity is null)
    or (
      min_quantity is not null and target_quantity is not null
      and target_quantity > min_quantity and target_quantity < 'Infinity'::numeric
      and min_quantity = trunc(min_quantity, case when unit = 'each' then 0 else 3 end)
      and target_quantity = trunc(target_quantity, case when unit = 'each' then 0 else 3 end)
    )
  );

update public.products as product
set unit_locked = true
where exists (
  select 1 from public.stock_history where product_id = product.id
);

create function private.lock_product_stock_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Updating the product serializes the first stock movement with unit edits.
  update public.products
  set unit_locked = true
  where id = new.product_id and not unit_locked;

  return new;
end;
$$;

create function private.keep_locked_stock_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.unit_locked and (new.unit is distinct from old.unit or not new.unit_locked) then
    raise exception 'The stock unit is locked' using errcode = 'P1701';
  end if;

  return new;
end;
$$;

create trigger stock_history_lock_product_unit
before insert on public.stock_history
for each row execute function private.lock_product_stock_unit();

create trigger products_keep_locked_stock_unit
before update of unit, unit_locked on public.products
for each row execute function private.keep_locked_stock_unit();

create function private.save_product(
  p_household_id bigint,
  p_name text,
  p_category_id bigint,
  p_unit text,
  p_replenish boolean,
  p_minimum text default null,
  p_target text default null,
  p_product_id bigint default null,
  p_expected_unit text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  product_id bigint;
  current_unit text;
  product_name text := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  perform 1 from public.members
  where house_id = p_household_id and user_id = auth.uid()
  for key share;

  if not found then
    raise exception 'A household membership is required' using errcode = '42501';
  end if;

  if p_replenish is null
    or (p_replenish and (p_minimum is null or p_target is null))
    or (not p_replenish and (p_minimum is not null or p_target is not null)) then
    raise exception 'Minimum and target must be set together' using errcode = '22023';
  end if;

  if p_product_id is null then
    insert into public.products (house_id, name, category_id, unit, min_quantity, target_quantity)
    values (p_household_id, product_name, p_category_id, p_unit, p_minimum::numeric, p_target::numeric)
    returning id into product_id;

    return product_id;
  end if;

  select id, unit into product_id, current_unit
  from public.products
  where id = p_product_id and house_id = p_household_id
  for no key update;

  if not found then
    raise exception 'This product is unavailable' using errcode = '42501';
  end if;

  if current_unit is distinct from p_expected_unit then
    raise exception 'The stock unit changed' using errcode = 'P1702';
  end if;

  update public.products
  set name = product_name, category_id = p_category_id, unit = p_unit,
      min_quantity = p_minimum::numeric, target_quantity = p_target::numeric
  where id = product_id;

  return product_id;
end;
$$;

create function public.save_product(
  p_household_id bigint,
  p_name text,
  p_category_id bigint,
  p_unit text,
  p_replenish boolean,
  p_minimum text default null,
  p_target text default null,
  p_product_id bigint default null,
  p_expected_unit text default null
)
returns bigint
language sql security invoker set search_path = ''
as $$ select private.save_product($1, $2, $3, $4, $5, $6, $7, $8, $9); $$;

revoke execute on function
  private.lock_product_stock_unit(),
  private.keep_locked_stock_unit()
from public, anon, authenticated, service_role;

revoke execute on function
  private.save_product(bigint, text, bigint, text, boolean, text, text, bigint, text),
  public.save_product(bigint, text, bigint, text, boolean, text, text, bigint, text)
from public, anon, service_role;

grant execute on function
  private.save_product(bigint, text, bigint, text, boolean, text, text, bigint, text),
  public.save_product(bigint, text, bigint, text, boolean, text, text, bigint, text)
to authenticated;
