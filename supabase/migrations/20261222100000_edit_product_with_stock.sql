-- An edit form snapshots both settings and stock. Invalidate it even when
-- another writer only changed settings through the original save_product RPC.
create function private.version_product_settings()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.stock_version := old.stock_version + 1;
  return new;
end;
$$;

revoke execute on function private.version_product_settings() from public, anon, authenticated, service_role;

create trigger version_product_settings
before update of name, category_id, unit, min_quantity, target_quantity on public.products
for each row when (
  (old.name, old.category_id, old.unit, old.min_quantity, old.target_quantity)
  is distinct from (new.name, new.category_id, new.unit, new.min_quantity, new.target_quantity)
)
execute function private.version_product_settings();

create function private.edit_product_with_stock(
  p_household_id bigint, p_product_id bigint, p_name text, p_category_id bigint,
  p_unit text, p_expected_unit text, p_expected_version text, p_quantity text,
  p_replenish boolean, p_request_id uuid, p_minimum text default null, p_target text default null
)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  counted numeric := p_quantity::numeric;
  payload jsonb := jsonb_build_array('edit_product', p_household_id, p_product_id, p_name,
    p_category_id, p_unit, p_expected_unit, p_expected_version, counted, p_replenish, p_minimum, p_target);
  prior_result text;
  product public.products%rowtype;
begin
  prior_result := private.stock_request_result(p_household_id, p_request_id, payload);
  if prior_result is not null then
    return prior_result::bigint;
  end if;

  select * into product from public.products
  where id = p_product_id and house_id = p_household_id for no key update;
  if not found then
    raise exception 'This product is unavailable' using errcode = '42501';
  end if;
  if product.archived_at is not null then
    raise exception 'Restore the product before editing' using errcode = 'P1902';
  end if;
  if product.stock_version::text is distinct from p_expected_version then
    raise exception 'The product changed since you reviewed it' using errcode = 'P1803';
  end if;

  perform private.validate_stock_amount(counted, p_unit);
  perform private.save_product(p_household_id, p_name, p_category_id, p_unit,
    p_replenish, p_minimum, p_target, p_product_id, p_expected_unit);
  if counted <> product.quantity then
    perform private.write_stock_change(product.id, product.quantity, counted, 'correction');
  end if;

  insert into private.stock_requests (actor_id, request_id, payload, result)
  values (auth.uid(), p_request_id, payload, product.id::text);
  return product.id;
end;
$$;

create function public.edit_product_with_stock(
  p_household_id bigint, p_product_id bigint, p_name text, p_category_id bigint,
  p_unit text, p_expected_unit text, p_expected_version text, p_quantity text,
  p_replenish boolean, p_request_id uuid, p_minimum text default null, p_target text default null
)
returns bigint language sql security invoker set search_path = ''
as $$ select private.edit_product_with_stock($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12); $$;

revoke execute on function
  private.edit_product_with_stock(bigint,bigint,text,bigint,text,text,text,text,boolean,uuid,text,text),
  public.edit_product_with_stock(bigint,bigint,text,bigint,text,text,text,text,boolean,uuid,text,text)
from public, anon, service_role;
grant execute on function
  private.edit_product_with_stock(bigint,bigint,text,bigint,text,text,text,text,boolean,uuid,text,text),
  public.edit_product_with_stock(bigint,bigint,text,bigint,text,text,text,text,boolean,uuid,text,text)
to authenticated;
