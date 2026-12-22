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
  -- Keep the receipt independent of the balance at the time of a retry.
  is_step boolean := p_amount = 'step';
  amount numeric := case when not is_step then p_amount::numeric end;
  payload jsonb := jsonb_build_array(
    case when is_step then 'stock_step' else 'stock_movement' end, p_household_id, p_product_id,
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

  -- Resolve a tap only after locking the latest product balance.
  if is_step then
    if p_movement_type = 'correction' then
      raise exception 'A count correction requires an amount' using errcode = '22023';
    end if;
    amount := case when product.unit in ('g', 'mL') then 50 else 1 end;
    if p_movement_type = 'consume' and product.quantity > 0 then
      amount := least(amount, product.quantity);
    end if;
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

  if is_step then
    next_quantity := trim_scale(next_quantity);
  end if;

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
