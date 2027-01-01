-- Keep the matrix in OPERATIONS.md in sync with application RPC grants.
do $$
declare
  api text[];
  anonymous_api text[];
begin
  assert exists (
    select from pg_roles where rolname = 'authenticator'
      and 'pgrst.db_pre_request=private.enforce_household_session' = any(rolconfig)
  ), 'missing Data API session enforcement';
  assert not exists (
    select from pg_class where relnamespace = 'public'::regnamespace
      and relkind in ('r', 'p') and not relrowsecurity
  ), 'public table without RLS';
  assert (select 'security_invoker=true' = any(reloptions)
          from pg_class where oid = 'public.shopping_list'::regclass),
    'Shopping list must use caller policies';
  assert not has_column_privilege('authenticated','public.products','quantity','UPDATE');
  assert not has_table_privilege('authenticated','public.stock_history','INSERT');

  select array_agg(proname::text order by proname)
           filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE')),
         array_agg(proname::text order by proname)
           filter (where has_function_privilege('anon', p.oid, 'EXECUTE'))
    into api, anonymous_api
  from pg_proc p
  where pronamespace = 'public'::regnamespace
    and not exists (select from pg_depend where classid = 'pg_proc'::regclass
                    and objid = p.oid and deptype = 'e');
  assert anonymous_api = array['household_invitation_is_available','unsubscribe_reminder_digest'],
    'review anonymous RPCs';
  assert api = array[
    'change_household_membership','change_product_archive','create_household',
    'create_household_invitation','create_product_with_stock','dismiss_pantry_action',
    'edit_product_with_stock','household_activity','household_invitation_is_available',
    'household_session_is_valid','latest_pantry_action','list_household_members',
    'record_stock_movement','redeem_household_invitation','reminder_settings',
    'revoke_household_invitation','save_product','set_reminder_consent',
    'set_reminder_time_zone','undo_pantry_action'
  ], 'review authenticated RPCs: ' || array_to_string(api, ', ');
end;
$$;
