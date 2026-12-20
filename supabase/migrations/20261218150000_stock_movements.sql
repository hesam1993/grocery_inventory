alter table public.products
  add column stock_version bigint not null default 0;

alter table public.stock_history
  add column actor_name text,
  drop constraint stock_history_user_id_fkey,
  add constraint stock_history_user_id_fkey foreign key (user_id)
    references public.users(id) on delete set null;

update public.stock_history as history
set actor_name = actor.name
from public.users as actor
where actor.id = history.user_id;

create index stock_history_product_id_id_idx on public.stock_history (product_id, id);

create table private.stock_requests (
  actor_id uuid not null,
  request_id uuid not null,
  payload jsonb not null,
  result text not null,
  primary key (actor_id, request_id)
);

revoke all on private.stock_requests from public, anon, authenticated, service_role;

create function private.stock_request_result(
  household_id bigint, request_id uuid, request_payload jsonb
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  saved private.stock_requests%rowtype;
begin
  perform 1 from public.members
  where house_id = household_id and user_id = actor
  for key share;

  if not found then
    raise exception 'A household membership is required' using errcode = '42501';
  end if;

  if request_id is null then
    raise exception 'A stock request ID is required' using errcode = '22023';
  end if;

  -- Serialize duplicate requests even when their first transaction has not inserted a receipt.
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':' || request_id::text, 0));

  select * into saved from private.stock_requests as receipt
  where receipt.actor_id = actor and receipt.request_id = stock_request_result.request_id;

  if found and saved.payload <> request_payload then
    raise exception 'This request ID was already used for a different submission' using errcode = 'P1801';
  end if;

  return saved.result;
end;
$$;

create function private.validate_stock_amount(amount numeric, unit text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if amount is null or amount < 0 or amount >= 'Infinity'::numeric
    or amount <> trunc(amount, case when unit = 'each' then 0 else 3 end) then
    raise exception 'Invalid stock amount for this unit' using errcode = '22023';
  end if;
end;
$$;

create function private.write_stock_change(
  product_id bigint, previous_quantity numeric, next_quantity numeric, movement_type text
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.products
  set quantity = next_quantity, stock_version = stock_version + 1
  where id = product_id;

  insert into public.stock_history
    (product_id, old_quantity, new_quantity, movement_type, user_id, actor_name, created_at)
  select write_stock_change.product_id, previous_quantity, next_quantity, write_stock_change.movement_type,
         actor.id, actor.name, clock_timestamp()
  from public.users as actor
  where actor.id = auth.uid();

  if not found then
    raise exception 'A user profile is required' using errcode = '42501';
  end if;
end;
$$;

create function private.create_product_with_stock(
  p_household_id bigint, p_name text, p_category_id bigint, p_unit text,
  p_replenish boolean, p_opening_quantity text, p_request_id uuid,
  p_minimum text default null, p_target text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  opening_quantity numeric := p_opening_quantity::numeric;
  payload jsonb := jsonb_build_array('create_product', p_household_id, p_name, p_category_id,
    p_unit, p_replenish, opening_quantity, p_minimum, p_target);
  prior_result text;
  product_id bigint;
begin
  prior_result := private.stock_request_result(p_household_id, p_request_id, payload);
  if prior_result is not null then
    return prior_result::bigint;
  end if;

  perform private.validate_stock_amount(opening_quantity, p_unit);
  product_id := private.save_product(p_household_id, p_name, p_category_id, p_unit,
    p_replenish, p_minimum, p_target);

  if opening_quantity > 0 then
    perform private.write_stock_change(product_id, 0, opening_quantity, 'opening');
  end if;

  insert into private.stock_requests (actor_id, request_id, payload, result)
  values (auth.uid(), p_request_id, payload, product_id::text);
  return product_id;
end;
$$;

create function public.create_product_with_stock(
  p_household_id bigint, p_name text, p_category_id bigint, p_unit text,
  p_replenish boolean, p_opening_quantity text, p_request_id uuid,
  p_minimum text default null, p_target text default null
)
returns bigint
language sql security invoker set search_path = ''
as $$ select private.create_product_with_stock($1, $2, $3, $4, $5, $6, $7, $8, $9); $$;

revoke execute on function
  private.stock_request_result(bigint, uuid, jsonb),
  private.validate_stock_amount(numeric, text),
  private.write_stock_change(bigint, numeric, numeric, text)
from public, anon, authenticated, service_role;

revoke execute on function
  private.create_product_with_stock(bigint, text, bigint, text, boolean, text, uuid, text, text),
  public.create_product_with_stock(bigint, text, bigint, text, boolean, text, uuid, text, text)
from public, anon, service_role;

grant execute on function
  private.create_product_with_stock(bigint, text, bigint, text, boolean, text, uuid, text, text),
  public.create_product_with_stock(bigint, text, bigint, text, boolean, text, uuid, text, text)
to authenticated;

create function private.record_stock_movement(
  p_household_id bigint, p_product_id bigint, p_movement_type text, p_amount text,
  p_expected_unit text, p_request_id uuid, p_expected_version text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  amount numeric := p_amount::numeric;
  payload jsonb := jsonb_build_array('stock_movement', p_household_id, p_product_id,
    p_movement_type, amount, p_expected_unit, p_expected_version);
  prior_result text;
  product public.products%rowtype;
  next_quantity numeric;
begin
  prior_result := private.stock_request_result(p_household_id, p_request_id, payload);
  if prior_result is not null then
    return prior_result;
  end if;

  select * into product from public.products
  where id = p_product_id and house_id = p_household_id
  for no key update;

  if not found then
    raise exception 'This product is unavailable' using errcode = '42501';
  end if;

  if product.unit is distinct from p_expected_unit then
    raise exception 'The stock unit changed' using errcode = 'P1702';
  end if;

  perform private.validate_stock_amount(amount, product.unit);

  if p_movement_type is null or p_movement_type not in ('consume', 'restock', 'correction')
    or (p_movement_type <> 'correction' and amount = 0) then
    raise exception 'Invalid stock movement' using errcode = '22023';
  end if;

  if p_movement_type = 'correction' and product.stock_version::text is distinct from p_expected_version then
    raise exception 'The stock changed since you last reviewed it'
      using errcode = 'P1803', detail = product.quantity::text;
  end if;

  next_quantity := case p_movement_type
    when 'consume' then product.quantity - amount
    when 'restock' then product.quantity + amount
    when 'correction' then amount
  end;

  if next_quantity < 0 then
    raise exception 'There is insufficient stock'
      using errcode = 'P1802', detail = product.quantity::text;
  end if;

  if next_quantity <> product.quantity then
    perform private.write_stock_change(product.id, product.quantity, next_quantity, p_movement_type);
  end if;
  insert into private.stock_requests (actor_id, request_id, payload, result)
  values (auth.uid(), p_request_id, payload, next_quantity::text);
  return next_quantity::text;
end;
$$;

create function public.record_stock_movement(
  p_household_id bigint, p_product_id bigint, p_movement_type text, p_amount text,
  p_expected_unit text, p_request_id uuid, p_expected_version text default null
)
returns text
language sql security invoker set search_path = ''
as $$ select private.record_stock_movement($1, $2, $3, $4, $5, $6, $7); $$;

revoke execute on function
  private.record_stock_movement(bigint, bigint, text, text, text, uuid, text),
  public.record_stock_movement(bigint, bigint, text, text, text, uuid, text)
from public, anon, service_role;

grant execute on function
  private.record_stock_movement(bigint, bigint, text, text, text, uuid, text),
  public.record_stock_movement(bigint, bigint, text, text, text, uuid, text)
to authenticated;
