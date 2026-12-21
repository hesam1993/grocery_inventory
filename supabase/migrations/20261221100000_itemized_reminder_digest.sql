-- Rebuild the same ordered list at reservation and authorization. A change to
-- any displayed detail invalidates the stored payload, even at the same count.
create or replace function private.reminder_message(
  p_recipient private.reminder_recipients,
  p_sender text,
  p_app_origin text
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with products as (
    select id, regexp_replace(name, '[[:space:][:cntrl:]]+', ' ', 'g') as label,
           quantity, suggested_quantity, quantity = '0' as empty_stock,
           case when unit = 'each' then '' else ' ' || unit end as suffix
    from public.shopping_list
    where house_id = p_recipient.house_id
  ), sections as (
    select empty_stock,
           case when empty_stock then 'Out of stock' else 'Running low' end || E'\n' ||
           string_agg(
             '- ' || label ||
             case
               when not empty_stock then ' — ' || quantity || suffix || ' remaining'
               when suggested_quantity is not null then ' — Buy ' || suggested_quantity || suffix
               else ''
             end,
             E'\n' order by lower(label), id
           ) as body
    from products
    group by empty_stock
  )
  select jsonb_build_object(
    'from', p_sender,
    'to', jsonb_build_array(p_recipient.email),
    'subject', format('You have %s %s to restock', p_recipient.item_count,
                      case when p_recipient.item_count = 1 then 'item' else 'items' end),
    'text', format(
      E'%s %s on your grocery shopping list.\n\n%s\n\nView shopping list: %s/shopping-list\n\nUnsubscribe: %s/reminders/unsubscribe?token=%s',
      p_recipient.item_count, case when p_recipient.item_count = 1 then 'item is' else 'items are' end,
      string_agg(body, E'\n\n' order by empty_stock desc),
      p_app_origin, p_app_origin, p_recipient.consent_id
    )
  )
  from sections;
$$;
