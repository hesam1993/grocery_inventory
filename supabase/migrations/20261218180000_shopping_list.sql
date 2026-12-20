create view public.shopping_list
with (security_invoker = true)
as
select
  product.id,
  product.house_id,
  product.name,
  product.unit,
  category.name as category,
  trim_scale(product.quantity)::text as quantity,
  trim_scale(product.target_quantity - product.quantity)::text as suggested_quantity
from public.products as product
join public.categories as category on category.id = product.category_id
where product.archived_at is null
  and (
    product.quantity <= product.min_quantity
    or (product.min_quantity is null and product.quantity = 0)
  );

revoke all on public.shopping_list from public, anon, authenticated;
grant select on public.shopping_list to authenticated;
