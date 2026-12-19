create function private.on_shopping_list(p_quantity numeric, p_minimum numeric, p_archived_at timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_archived_at is null and (
    p_quantity <= p_minimum or (p_minimum is null and p_quantity = 0)
  );
$$;

revoke execute on function private.on_shopping_list(numeric, numeric, timestamptz)
from public, anon, service_role;
grant execute on function private.on_shopping_list(numeric, numeric, timestamptz) to authenticated;

create or replace view public.shopping_list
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
where private.on_shopping_list(product.quantity, product.min_quantity, product.archived_at);

create table private.reminder_eligibility (
  product_id bigint primary key references public.products(id) on delete cascade,
  house_id bigint not null references public.households(id) on delete cascade,
  activation_id uuid not null default gen_random_uuid()
);

create index reminder_eligibility_house_idx on private.reminder_eligibility (house_id);

create function private.track_reminder_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.on_shopping_list(new.quantity, new.min_quantity, new.archived_at) then
    insert into private.reminder_eligibility as existing (product_id, house_id)
    values (new.id, new.house_id)
    on conflict (product_id) do update
    set house_id = excluded.house_id, activation_id = excluded.activation_id
    where existing.house_id <> excluded.house_id;
  else
    delete from private.reminder_eligibility where product_id = new.id;
  end if;
  return null;
end;
$$;

revoke execute on function private.track_reminder_eligibility() from public, anon, authenticated, service_role;

create trigger track_reminder_eligibility
after insert or update of quantity, min_quantity, archived_at, house_id on public.products
for each row execute function private.track_reminder_eligibility();

insert into private.reminder_eligibility (product_id, house_id)
select id, house_id from public.shopping_list;

create table private.reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  membership_id bigint not null,
  house_id bigint not null,
  user_id uuid not null,
  consent_id uuid not null,
  recipient_email text not null,
  local_date date not null,
  time_zone text not null,
  eligibility jsonb not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'failed', 'skipped')),
  attempts integer not null default 0,
  attempt_id uuid,
  attempt_started_at timestamptz,
  next_attempt_at timestamptz not null,
  lease_until timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  provider_id text,
  outcome text,
  acceptance_uncertain boolean not null default false,
  unique (house_id, user_id, local_date)
);

create index reminder_deliveries_pending_idx on private.reminder_deliveries (next_attempt_at)
where status = 'pending';

create index reminder_deliveries_uncertain_idx on private.reminder_deliveries (house_id, user_id, recipient_email)
where acceptance_uncertain;

create view private.reminder_recipients as
select membership.id as membership_id,
       membership.house_id,
       membership.user_id,
       subscription.consent_id,
       subscription.email,
       subscription.last_eligibility,
       household.time_zone,
       eligible.items,
       eligible.item_count
from private.reminder_subscriptions as subscription
join public.members as membership on membership.id = subscription.membership_id
join private.reminder_households as household on household.house_id = membership.house_id
join auth.users as account on account.id = membership.user_id
  and account.email_confirmed_at is not null and lower(account.email) = subscription.email
cross join lateral (
  select coalesce(jsonb_object_agg(product_id, activation_id), '{}'::jsonb) as items,
         count(*) as item_count
  from private.reminder_eligibility
  where house_id = membership.house_id
) as eligible;

revoke all on private.reminder_households, private.reminder_subscriptions, private.reminder_eligibility,
  private.reminder_deliveries, private.reminder_recipients from public, anon, authenticated, service_role;

create function private.reminder_message(
  p_recipient private.reminder_recipients,
  p_sender text,
  p_app_origin text
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'from', p_sender,
    'to', jsonb_build_array(p_recipient.email),
    'subject', 'Your grocery shopping list',
    'text', format(
      E'%s %s on your grocery shopping list.\n\nView shopping list: %s/shopping-list\n\nUnsubscribe: %s/reminders/unsubscribe?token=%s',
      p_recipient.item_count, case when p_recipient.item_count = 1 then 'item is' else 'items are' end,
      p_app_origin, p_app_origin, p_recipient.consent_id
    )
  );
$$;

revoke execute on function private.reminder_message(private.reminder_recipients, text, text)
from public, anon, authenticated, service_role;

create function public.claim_reminder_digest(
  p_sender text,
  p_app_origin text,
  p_allowed_recipients text[] default null,
  p_now timestamptz default clock_timestamp()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  delivery private.reminder_deliveries;
  recipient private.reminder_recipients;
  local_day date;
  attempt uuid := gen_random_uuid();
begin
  select pending.* into delivery
  from private.reminder_deliveries as pending
  where pending.status = 'pending'
    and (pending.next_attempt_at <= p_now or pending.expires_at <= p_now)
    and (pending.lease_until is null or pending.lease_until <= p_now)
  order by pending.next_attempt_at, pending.id
  limit 1
  for update skip locked;

  if found then
    update private.reminder_deliveries
    set attempt_id = attempt, attempt_started_at = null, updated_at = p_now,
        acceptance_uncertain = acceptance_uncertain or attempt_started_at is not null,
        lease_until = p_now + interval '2 minutes'
    where id = delivery.id
    returning * into delivery;
  else
    select candidate.* into recipient
    from private.reminder_recipients as candidate
    cross join lateral (select p_now at time zone candidate.time_zone as wall_time) as local
    where local.wall_time::time >= time '18:00' and local.wall_time::time < time '19:00'
      and (p_allowed_recipients is null or candidate.email = any(p_allowed_recipients))
      and exists (
        select 1 from jsonb_each_text(candidate.items) as item
        where candidate.last_eligibility ->> item.key is distinct from item.value
          and not exists (
            select 1 from private.reminder_deliveries as uncertain
            where uncertain.house_id = candidate.house_id and uncertain.user_id = candidate.user_id
              and uncertain.acceptance_uncertain
              and uncertain.recipient_email = candidate.email
              and uncertain.eligibility ->> item.key = item.value
          )
      )
      and not exists (
        select 1 from private.reminder_deliveries as existing
        where existing.house_id = candidate.house_id and existing.user_id = candidate.user_id
          and existing.local_date = local.wall_time::date
      )
    order by candidate.house_id, candidate.membership_id
    limit 1;

    if not found then return null; end if;
    local_day := (p_now at time zone recipient.time_zone)::date;

    insert into private.reminder_deliveries (
      membership_id, house_id, user_id, consent_id, recipient_email, local_date, time_zone,
      eligibility, payload, attempt_id, next_attempt_at, lease_until, expires_at, created_at, updated_at
    ) values (
      recipient.membership_id, recipient.house_id, recipient.user_id, recipient.consent_id, recipient.email,
      local_day, recipient.time_zone, recipient.items,
      private.reminder_message(recipient, p_sender, p_app_origin),
      attempt, p_now, p_now + interval '2 minutes',
      (local_day + 1)::timestamp at time zone recipient.time_zone, p_now, p_now
    )
    on conflict (house_id, user_id, local_date) do nothing
    returning * into delivery;

    if not found then return jsonb_build_object('status', 'skipped'); end if;
  end if;

  return jsonb_build_object('status', 'claimed', 'id', delivery.id, 'attemptId', delivery.attempt_id);
end;
$$;

create function public.authorize_reminder_digest(
  p_id uuid,
  p_attempt_id uuid,
  p_sender text,
  p_app_origin text,
  p_allowed_recipients text[] default null,
  p_now timestamptz default clock_timestamp()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  delivery private.reminder_deliveries;
  recipient private.reminder_recipients;
begin
  select * into delivery from private.reminder_deliveries
  where id = p_id and status = 'pending' and attempt_id = p_attempt_id
    and attempt_started_at is null and lease_until > p_now
  for update;

  if not found then return null; end if;

  select * into recipient from private.reminder_recipients
  where membership_id = delivery.membership_id and consent_id = delivery.consent_id;

  if p_now >= delivery.expires_at or not found
    or recipient.time_zone <> delivery.time_zone
    or (p_allowed_recipients is not null and not (recipient.email = any(p_allowed_recipients)))
    or recipient.last_eligibility @> recipient.items
    or recipient.items <> delivery.eligibility
    or private.reminder_message(recipient, p_sender, p_app_origin) <> delivery.payload
  then
    update private.reminder_deliveries
    set status = 'skipped', updated_at = p_now, lease_until = null, attempt_id = null,
        outcome = case when p_now >= expires_at then 'day_expired' else 'stale_delivery' end
    where id = delivery.id;
    return null;
  end if;

  update private.reminder_deliveries
  set attempts = attempts + 1, updated_at = p_now, attempt_started_at = p_now,
      lease_until = p_now + interval '2 minutes'
  where id = delivery.id
  returning * into delivery;

  return jsonb_build_object(
    'idempotencyKey', 'grocery-reminder/' || delivery.id,
    'expiresAt', delivery.expires_at,
    'leaseUntil', delivery.lease_until,
    'payload', delivery.payload
  );
end;
$$;

create function public.finish_reminder_digest(
  p_id uuid,
  p_attempt_id uuid,
  p_result text,
  p_outcome text,
  p_provider_id text default null,
  p_acceptance_uncertain boolean default false,
  p_now timestamptz default clock_timestamp()
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  delivery private.reminder_deliveries;
begin
  if p_result is null or p_result not in ('accepted', 'retry', 'failed', 'skipped')
    or (p_result = 'accepted' and nullif(p_provider_id, '') is null)
  then
    raise invalid_parameter_value using message = 'Invalid reminder result';
  end if;

  update private.reminder_deliveries
  set status = case when p_result = 'retry' then
          case when p_now < expires_at then 'pending' else 'skipped' end
        else p_result end,
      outcome = p_outcome, updated_at = p_now, lease_until = null, attempt_id = null,
      attempt_started_at = null,
      acceptance_uncertain = p_result <> 'accepted'
        and (acceptance_uncertain or coalesce(p_acceptance_uncertain, false)),
      provider_id = case when p_result = 'accepted' then p_provider_id end,
      next_attempt_at = least(expires_at, p_now + interval '5 minutes')
  where id = p_id and status = 'pending' and attempt_id = p_attempt_id
    and attempt_started_at is not null
  returning * into delivery;

  if not found then return false; end if;

  if p_result = 'accepted' then
    update private.reminder_subscriptions
    set last_eligibility = delivery.eligibility
    where membership_id = delivery.membership_id and consent_id = delivery.consent_id;
  end if;

  return true;
end;
$$;

revoke execute on function public.claim_reminder_digest(text, text, text[], timestamptz),
  public.authorize_reminder_digest(uuid, uuid, text, text, text[], timestamptz),
  public.finish_reminder_digest(uuid, uuid, text, text, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_reminder_digest(text, text, text[], timestamptz),
  public.authorize_reminder_digest(uuid, uuid, text, text, text[], timestamptz),
  public.finish_reminder_digest(uuid, uuid, text, text, text, boolean, timestamptz) to service_role;
