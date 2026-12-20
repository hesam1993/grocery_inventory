alter table public.products
  add column archived_at timestamptz;

create function private.change_product_archive(
  p_household_id bigint, p_product_id bigint, p_operation text,
  p_expected_version text, p_expected_unit text, p_request_id uuid,
  p_count text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  count_on_hand numeric := p_count::numeric;
  payload jsonb := jsonb_build_array('product_archive', p_household_id, p_product_id,
    p_operation, p_expected_version, p_expected_unit, count_on_hand);
  result text := case when p_operation = 'archive' then 'archived' else 'restored' end;
  prior_result text;
  product public.products%rowtype;
begin
  prior_result := private.stock_request_result(p_household_id, p_request_id, payload);
  if prior_result is not null then
    return prior_result;
  end if;

  select * into product
  from public.products
  where id = p_product_id and house_id = p_household_id
  for no key update;

  if not found then
    raise exception 'This product is unavailable' using errcode = '42501';
  end if;

  if p_operation is null or p_operation not in ('archive', 'restore')
    or (p_operation = 'archive' and count_on_hand is not null)
    or (p_operation = 'restore' and count_on_hand is null) then
    raise exception 'Invalid product archive request' using errcode = '22023';
  end if;

  if product.stock_version::text is distinct from p_expected_version
    or product.unit is distinct from p_expected_unit
    or (product.archived_at is null) <> (p_operation = 'archive') then
    raise exception 'The product changed. Review it before changing its archive status'
      using errcode = 'P1901';
  end if;

  if p_operation = 'restore' then
    perform private.validate_stock_amount(count_on_hand, product.unit);
  end if;

  update public.products
  set archived_at = case when p_operation = 'archive' then clock_timestamp() end,
      stock_version = stock_version + 1
  where id = product.id;

  if p_operation = 'restore' and count_on_hand <> product.quantity then
    perform private.write_stock_change(product.id, product.quantity, count_on_hand, 'correction');
  end if;

  insert into private.stock_requests (actor_id, request_id, payload, result)
  values (auth.uid(), p_request_id, payload, result);
  return result;
end;
$$;

create function public.change_product_archive(
  p_household_id bigint, p_product_id bigint, p_operation text,
  p_expected_version text, p_expected_unit text, p_request_id uuid,
  p_count text default null
)
returns text
language sql security invoker set search_path = ''
as $$ select private.change_product_archive($1, $2, $3, $4, $5, $6, $7); $$;

revoke execute on function
  private.change_product_archive(bigint, bigint, text, text, text, uuid, text),
  public.change_product_archive(bigint, bigint, text, text, text, uuid, text)
from public, anon, service_role;

grant execute on function
  private.change_product_archive(bigint, bigint, text, text, text, uuid, text),
  public.change_product_archive(bigint, bigint, text, text, text, uuid, text)
to authenticated;

create or replace function private.record_stock_movement(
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

  if product.archived_at is not null then
    raise exception 'Restore the product before recording stock' using errcode = 'P1902';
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

create function private.reject_archived_product_settings_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.archived_at is not null then
    raise exception 'Restore the product before editing settings' using errcode = 'P1902';
  end if;

  return new;
end;
$$;

revoke execute on function private.reject_archived_product_settings_edit()
from public, anon, authenticated, service_role;

create trigger products_reject_archived_settings_edit
before update of name, category_id, unit, min_quantity, target_quantity on public.products
for each row execute function private.reject_archived_product_settings_edit();
