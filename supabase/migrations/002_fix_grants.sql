-- =============================================================================
-- Migration: 002_fix_grants.sql
-- Purpose: Apply strict least-privilege PostgreSQL grants for the 8 UniformOps
--          tables, sequence, and functions ONLY (never touches unrelated tables
--          such as public.blog), and install service_role-only
--          public.verify_system_schema() for /setup diagnostics.
--
-- Does NOT drop, recreate, alter, or delete any table or data.
-- Does NOT disable RLS or modify existing RLS policies.
-- Safe to run multiple times (idempotent).
-- =============================================================================

-- 1. Schema usage (required for PostgREST to resolve public.* objects)
grant usage on schema public to authenticated, service_role;

-- 2. Revoke any accidental table/sequence privileges from anon on UniformOps tables
revoke all privileges on table
  public.profiles,
  public.colleges,
  public.agent_colleges,
  public.products,
  public.college_products,
  public.inventory,
  public.stock_movements,
  public.sales
from anon;

revoke all privileges on sequence public.sale_txn_seq from anon;

-- 3. Service role (server-only API routes: /api/setup/admin, /api/admin/agents)
--    Explicitly scoped to UniformOps tables only (never ALL TABLES IN SCHEMA).
grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, delete on table public.agent_colleges to service_role;

grant select on table
  public.colleges,
  public.products,
  public.college_products,
  public.inventory,
  public.stock_movements,
  public.sales
to service_role;

grant usage, select on sequence public.sale_txn_seq to service_role;

-- 4. Authenticated role (strictly enforced by existing RLS policies on every table)
grant select, insert, update, delete on table
  public.profiles,
  public.colleges,
  public.agent_colleges,
  public.products,
  public.college_products,
  public.inventory
to authenticated;

grant select, insert on table public.stock_movements to authenticated;
revoke update, delete on table public.stock_movements from authenticated;

-- Sales writes are restricted exclusively to public.record_sale() RPC
revoke insert, update, delete on table public.sales from authenticated;
grant select on table public.sales to authenticated;

grant usage, select on sequence public.sale_txn_seq to authenticated;

-- 5. Function execution privileges (revoke default PUBLIC/anon access first)
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_active_user() from public, anon;
revoke execute on function public.agent_has_college(uuid) from public, anon;
revoke execute on function public.record_sale(uuid, uuid, uuid, text, integer, numeric, text) from public, anon;
revoke execute on function public.adjust_stock(uuid, uuid, text, integer, text, text, boolean) from public, anon;
revoke execute on function public.configure_college_product(uuid, uuid, numeric, boolean, text[], integer, boolean, jsonb) from public, anon;
revoke execute on function public.delete_college_safe(uuid) from public, anon;
revoke execute on function public.delete_product_safe(uuid) from public, anon;

grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_active_user() to authenticated, service_role;
grant execute on function public.agent_has_college(uuid) to authenticated, service_role;
grant execute on function public.record_sale(uuid, uuid, uuid, text, integer, numeric, text) to authenticated, service_role;
grant execute on function public.adjust_stock(uuid, uuid, text, integer, text, text, boolean) to authenticated, service_role;
grant execute on function public.configure_college_product(uuid, uuid, numeric, boolean, text[], integer, boolean, jsonb) to authenticated, service_role;
grant execute on function public.delete_college_safe(uuid) to authenticated, service_role;
grant execute on function public.delete_product_safe(uuid) to authenticated, service_role;

-- 6. Read-only Schema, Privileges, RLS, Policies, Functions & Triggers verification RPC
--    Restricted strictly to service_role (never callable by anon or authenticated users).
create or replace function public.verify_system_schema()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $$
declare
  v_expected_tables text[] := array[
    'profiles',
    'colleges',
    'agent_colleges',
    'products',
    'college_products',
    'inventory',
    'stock_movements',
    'sales'
  ];
  v_expected_policies jsonb := jsonb_build_array(
    jsonb_build_object('table', 'profiles', 'policy', 'profiles_select_self_or_admin'),
    jsonb_build_object('table', 'profiles', 'policy', 'profiles_admin_insert'),
    jsonb_build_object('table', 'profiles', 'policy', 'profiles_admin_update'),
    jsonb_build_object('table', 'profiles', 'policy', 'profiles_admin_delete'),
    jsonb_build_object('table', 'colleges', 'policy', 'colleges_select_authorized'),
    jsonb_build_object('table', 'colleges', 'policy', 'colleges_admin_all'),
    jsonb_build_object('table', 'agent_colleges', 'policy', 'agent_colleges_select'),
    jsonb_build_object('table', 'agent_colleges', 'policy', 'agent_colleges_admin_all'),
    jsonb_build_object('table', 'products', 'policy', 'products_select_active'),
    jsonb_build_object('table', 'products', 'policy', 'products_admin_all'),
    jsonb_build_object('table', 'college_products', 'policy', 'college_products_select'),
    jsonb_build_object('table', 'college_products', 'policy', 'college_products_admin_all'),
    jsonb_build_object('table', 'inventory', 'policy', 'inventory_select'),
    jsonb_build_object('table', 'inventory', 'policy', 'inventory_admin_write'),
    jsonb_build_object('table', 'stock_movements', 'policy', 'stock_movements_admin_select'),
    jsonb_build_object('table', 'stock_movements', 'policy', 'stock_movements_admin_insert'),
    jsonb_build_object('table', 'sales', 'policy', 'sales_select_admin_or_owner')
  );
  v_expected_functions text[] := array[
    'set_updated_at',
    'protect_sole_admin',
    'is_admin',
    'is_active_user',
    'agent_has_college',
    'record_sale',
    'adjust_stock',
    'configure_college_product',
    'delete_college_safe',
    'delete_product_safe'
  ];
  v_expected_triggers jsonb := jsonb_build_array(
    jsonb_build_object('table', 'profiles', 'trigger', 'profiles_set_updated_at'),
    jsonb_build_object('table', 'profiles', 'trigger', 'protect_sole_admin_trigger'),
    jsonb_build_object('table', 'colleges', 'trigger', 'colleges_set_updated_at'),
    jsonb_build_object('table', 'products', 'trigger', 'products_set_updated_at'),
    jsonb_build_object('table', 'college_products', 'trigger', 'college_products_set_updated_at'),
    jsonb_build_object('table', 'inventory', 'trigger', 'inventory_set_updated_at')
  );
  v_missing_tables text[] := '{}'::text[];
  v_missing_rls text[] := '{}'::text[];
  v_missing_privileges text[] := '{}'::text[];
  v_missing_policies text[] := '{}'::text[];
  v_missing_functions text[] := '{}'::text[];
  v_missing_triggers text[] := '{}'::text[];
  v_t text;
  v_item jsonb;
  v_exists boolean;
  v_rls boolean;
  v_single_admin_index boolean;
  v_seq_exists boolean;
  v_sales_write_blocked boolean;
  v_anon_blocked boolean;
  v_admin_count integer := 0;
begin
  -- Verify tables & RLS enabled
  foreach v_t in array v_expected_tables loop
    select true, c.relrowsecurity
      into v_exists, v_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = v_t
      and c.relkind = 'r';

    if not found then
      v_missing_tables := array_append(v_missing_tables, v_t);
      continue;
    end if;

    if not coalesce(v_rls, false) then
      v_missing_rls := array_append(v_missing_rls, v_t);
    end if;

    -- Check service_role SELECT on every required table
    if not has_table_privilege('service_role', format('public.%I', v_t), 'SELECT') then
      v_missing_privileges := array_append(v_missing_privileges, 'service_role:SELECT:' || v_t);
    end if;

    -- Check authenticated SELECT on every required table
    if not has_table_privilege('authenticated', format('public.%I', v_t), 'SELECT') then
      v_missing_privileges := array_append(v_missing_privileges, 'authenticated:SELECT:' || v_t);
    end if;
  end loop;

  -- Check public schema USAGE for service_role & authenticated
  if not has_schema_privilege('service_role', 'public', 'USAGE') then
    v_missing_privileges := array_append(v_missing_privileges, 'service_role:USAGE:schema:public');
  end if;
  if not has_schema_privilege('authenticated', 'public', 'USAGE') then
    v_missing_privileges := array_append(v_missing_privileges, 'authenticated:USAGE:schema:public');
  end if;

  -- Specific write privilege checks for service_role (profiles, agent_colleges)
  if not ('profiles' = any(v_missing_tables)) then
    foreach v_t in array array['INSERT', 'UPDATE', 'DELETE'] loop
      if not has_table_privilege('service_role', 'public.profiles', v_t) then
        v_missing_privileges := array_append(v_missing_privileges, 'service_role:' || v_t || ':profiles');
      end if;
    end loop;
  end if;

  if not ('agent_colleges' = any(v_missing_tables)) then
    foreach v_t in array array['INSERT', 'DELETE'] loop
      if not has_table_privilege('service_role', 'public.agent_colleges', v_t) then
        v_missing_privileges := array_append(v_missing_privileges, 'service_role:' || v_t || ':agent_colleges');
      end if;
    end loop;
  end if;

  -- Ensure authenticated CANNOT write directly to public.sales (must use record_sale RPC)
  if not ('sales' = any(v_missing_tables)) then
    v_sales_write_blocked :=
      not has_table_privilege('authenticated', 'public.sales', 'INSERT')
      and not has_table_privilege('authenticated', 'public.sales', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.sales', 'DELETE');
    if not v_sales_write_blocked then
      v_missing_privileges := array_append(v_missing_privileges, 'revoke:authenticated_write:sales');
    end if;
  else
    v_sales_write_blocked := false;
  end if;

  -- Ensure anon has NO table privileges on ANY of the 8 UniformOps tables
  v_anon_blocked := true;
  foreach v_t in array v_expected_tables loop
    if not (v_t = any(v_missing_tables)) then
      if has_table_privilege('anon', format('public.%I', v_t), 'SELECT')
         or has_table_privilege('anon', format('public.%I', v_t), 'INSERT')
         or has_table_privilege('anon', format('public.%I', v_t), 'UPDATE')
         or has_table_privilege('anon', format('public.%I', v_t), 'DELETE') then
        v_anon_blocked := false;
        v_missing_privileges := array_append(v_missing_privileges, 'revoke:anon:' || v_t);
      end if;
    end if;
  end loop;

  -- Verify RLS policies exist
  for v_item in select * from jsonb_array_elements(v_expected_policies) loop
    if not exists (
      select 1
      from pg_policies
      where schemaname = 'public'
        and tablename = v_item ->> 'table'
        and policyname = v_item ->> 'policy'
    ) then
      v_missing_policies := array_append(
        v_missing_policies,
        (v_item ->> 'table') || '.' || (v_item ->> 'policy')
      );
    end if;
  end loop;

  -- Verify functions exist
  foreach v_t in array v_expected_functions loop
    if not exists (
      select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = v_t
    ) then
      v_missing_functions := array_append(v_missing_functions, v_t);
    end if;
  end loop;

  -- Verify triggers exist
  for v_item in select * from jsonb_array_elements(v_expected_triggers) loop
    if not exists (
      select 1
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = v_item ->> 'table'
        and t.tgname = v_item ->> 'trigger'
        and not t.tgisinternal
    ) then
      v_missing_triggers := array_append(
        v_missing_triggers,
        (v_item ->> 'table') || '.' || (v_item ->> 'trigger')
      );
    end if;
  end loop;

  -- Verify single-admin unique partial index & transaction sequence
  select exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'profiles'
      and indexname = 'only_one_admin_idx'
  ) into v_single_admin_index;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'sale_txn_seq'
      and c.relkind = 'S'
  ) into v_seq_exists;

  if v_seq_exists then
    if not has_sequence_privilege('service_role', 'public.sale_txn_seq', 'USAGE') then
      v_missing_privileges := array_append(v_missing_privileges, 'service_role:USAGE:sale_txn_seq');
    end if;
    if not has_sequence_privilege('authenticated', 'public.sale_txn_seq', 'USAGE') then
      v_missing_privileges := array_append(v_missing_privileges, 'authenticated:USAGE:sale_txn_seq');
    end if;
  end if;

  if not ('record_sale' = any(v_missing_functions)) then
    if not has_function_privilege(
      'authenticated',
      'public.record_sale(uuid, uuid, uuid, text, integer, numeric, text)',
      'EXECUTE'
    ) then
      v_missing_privileges := array_append(v_missing_privileges, 'authenticated:EXECUTE:record_sale');
    end if;
  end if;

  if not ('profiles' = any(v_missing_tables)) then
    select count(*) into v_admin_count from public.profiles where role = 'admin';
  end if;

  return jsonb_build_object(
    'tablesOk', coalesce(array_length(v_missing_tables, 1), 0) = 0,
    'missingTables', to_jsonb(v_missing_tables),
    'privilegesOk', coalesce(array_length(v_missing_privileges, 1), 0) = 0,
    'missingPrivileges', to_jsonb(v_missing_privileges),
    'rlsOk', coalesce(array_length(v_missing_rls, 1), 0) = 0,
    'missingRls', to_jsonb(v_missing_rls),
    'policiesOk', coalesce(array_length(v_missing_policies, 1), 0) = 0,
    'missingPolicies', to_jsonb(v_missing_policies),
    'functionsOk', coalesce(array_length(v_missing_functions, 1), 0) = 0,
    'missingFunctions', to_jsonb(v_missing_functions),
    'triggersOk', coalesce(array_length(v_missing_triggers, 1), 0) = 0,
    'missingTriggers', to_jsonb(v_missing_triggers),
    'singleAdminIndexOk', v_single_admin_index,
    'sequenceOk', v_seq_exists,
    'salesDirectWriteBlocked', v_sales_write_blocked,
    'anonBlocked', v_anon_blocked,
    'adminExists', v_admin_count > 0,
    'adminCount', v_admin_count,
    'allOk', (
      coalesce(array_length(v_missing_tables, 1), 0) = 0
      and coalesce(array_length(v_missing_privileges, 1), 0) = 0
      and coalesce(array_length(v_missing_rls, 1), 0) = 0
      and coalesce(array_length(v_missing_policies, 1), 0) = 0
      and coalesce(array_length(v_missing_functions, 1), 0) = 0
      and coalesce(array_length(v_missing_triggers, 1), 0) = 0
      and v_single_admin_index
      and v_seq_exists
    )
  );
end;
$$;

-- Restrict schema verification strictly to service_role (server-only)
revoke execute on function public.verify_system_schema() from public, anon, authenticated;
grant execute on function public.verify_system_schema() to service_role;

-- 7. Reload PostgREST schema cache so changes take effect immediately
notify pgrst, 'reload schema';
