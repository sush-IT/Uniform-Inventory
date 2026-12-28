-- =============================================================================
-- College Uniform Inventory & Sales Management System
-- Migration: 001_initial_schema.sql
-- Database: PostgreSQL (Supabase)
-- =============================================================================

-- Enable required extensions
create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Helper Utilities
-- -----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Sequence for human-readable transaction codes (e.g., TXN-20261226-00001)
create sequence if not exists public.sale_txn_seq start with 1 increment by 1;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------

-- 2.1 User Profiles (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null check (length(trim(full_name)) > 0),
  phone text,
  role text not null check (role in ('admin', 'agent')),
  is_active boolean not null default true,
  all_colleges_access boolean not null default false,
  allow_price_override boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce EXACTLY ONE Admin account at the database level
create unique index if not exists only_one_admin_idx
  on public.profiles (role)
  where role = 'admin';

create index if not exists profiles_role_active_idx
  on public.profiles (role, is_active);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Prevent demoting or deactivating the single admin account accidentally
create or replace function public.protect_sole_admin()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    if old.role = 'admin' and new.role <> 'admin' then
      raise exception 'The single Admin account cannot be demoted to an agent.';
    end if;
    if old.role = 'admin' and new.is_active = false then
      raise exception 'The single Admin account cannot be deactivated.';
    end if;
  elsif tg_op = 'DELETE' then
    if old.role = 'admin' then
      raise exception 'The single Admin account cannot be deleted from profiles directly.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists protect_sole_admin_trigger on public.profiles;
create trigger protect_sole_admin_trigger
  before update or delete on public.profiles
  for each row execute function public.protect_sole_admin();

-- 2.2 Colleges
create table if not exists public.colleges (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  code text not null unique check (length(trim(code)) >= 2),
  address text,
  city text,
  contact_person text,
  phone text,
  email text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists colleges_active_name_idx
  on public.colleges (is_active, name);

drop trigger if exists colleges_set_updated_at on public.colleges;
create trigger colleges_set_updated_at
  before update on public.colleges
  for each row execute function public.set_updated_at();

-- 2.3 Agent ↔ College Assignments
create table if not exists public.agent_colleges (
  agent_id uuid not null references public.profiles(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (agent_id, college_id)
);

create index if not exists agent_colleges_college_idx
  on public.agent_colleges (college_id);

-- 2.4 Master Uniform Products Catalog
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  category text not null check (
    category in (
      'Shirt',
      'Pant',
      'Tie',
      'Blazer',
      'Coat',
      'Socks',
      'Complete Uniform Set',
      'Other'
    )
  ),
  sku text unique,
  description text,
  base_price numeric(12, 2) not null default 0 check (base_price >= 0),
  has_sizes boolean not null default true,
  default_sizes text[] not null default array['S', 'M', 'L', 'XL', 'XXL']::text[],
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_category_active_idx
  on public.products (category, is_active);

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- 2.5 College-Specific Product Configuration
create table if not exists public.college_products (
  id uuid primary key default gen_random_uuid(),
  college_id uuid not null references public.colleges(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  selling_price numeric(12, 2) not null check (selling_price >= 0),
  has_sizes boolean not null default true,
  sizes text[] not null default array['S', 'M', 'L', 'XL', 'XXL']::text[],
  low_stock_threshold integer not null default 10 check (low_stock_threshold >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (college_id, product_id)
);

create index if not exists college_products_college_idx
  on public.college_products (college_id, is_active);

create index if not exists college_products_product_idx
  on public.college_products (product_id);

drop trigger if exists college_products_set_updated_at on public.college_products;
create trigger college_products_set_updated_at
  before update on public.college_products
  for each row execute function public.set_updated_at();

-- 2.6 Separate College-wise & Size-wise Inventory
create table if not exists public.inventory (
  id uuid primary key default gen_random_uuid(),
  college_product_id uuid not null references public.college_products(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  size text not null default 'STANDARD' check (length(trim(size)) > 0),
  quantity integer not null default 0 check (quantity >= 0),
  low_stock_threshold integer not null default 10 check (low_stock_threshold >= 0),
  updated_at timestamptz not null default now(),
  unique (college_id, product_id, size)
);

create index if not exists inventory_college_idx
  on public.inventory (college_id);

create index if not exists inventory_college_product_idx
  on public.inventory (college_product_id);

create index if not exists inventory_low_stock_idx
  on public.inventory (quantity, low_stock_threshold);

drop trigger if exists inventory_set_updated_at on public.inventory;
create trigger inventory_set_updated_at
  before update on public.inventory
  for each row execute function public.set_updated_at();

-- 2.7 Stock Movements Audit Ledger
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  inventory_id uuid not null references public.inventory(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  size text not null,
  movement_type text not null check (
    movement_type in ('initial', 'restock', 'adjustment', 'sale', 'reversal')
  ),
  quantity_change integer not null,
  quantity_before integer not null check (quantity_before >= 0),
  quantity_after integer not null check (quantity_after >= 0),
  reference_id uuid,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_college_created_idx
  on public.stock_movements (college_id, created_at desc);

create index if not exists stock_movements_inventory_idx
  on public.stock_movements (inventory_id, created_at desc);

-- 2.8 Sales Transactions
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  transaction_code text not null unique default (
    'TXN-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || lpad(nextval('public.sale_txn_seq')::text, 5, '0')
  ),
  idempotency_key uuid not null unique,
  college_id uuid not null references public.colleges(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  college_product_id uuid not null references public.college_products(id) on delete restrict,
  agent_id uuid not null references public.profiles(id) on delete restrict,
  size text not null check (length(trim(size)) > 0),
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  total_amount numeric(12, 2) generated always as (quantity * unit_price) stored,
  notes text,
  sold_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists sales_sold_at_idx
  on public.sales (sold_at desc);

create index if not exists sales_college_sold_at_idx
  on public.sales (college_id, sold_at desc);

create index if not exists sales_agent_sold_at_idx
  on public.sales (agent_id, sold_at desc);

create index if not exists sales_product_sold_at_idx
  on public.sales (product_id, sold_at desc);

-- -----------------------------------------------------------------------------
-- 3. Security Helper Functions (SECURITY DEFINER to avoid RLS recursion)
-- -----------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and is_active = true
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and is_active = true
  );
$$;

create or replace function public.agent_has_college(p_college_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and (
        p.role = 'admin'
        or p.all_colleges_access = true
        or exists (
          select 1
          from public.agent_colleges ac
          where ac.agent_id = p.id
            and ac.college_id = p_college_id
        )
      )
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) Policies
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.colleges enable row level security;
alter table public.agent_colleges enable row level security;
alter table public.products enable row level security;
alter table public.college_products enable row level security;
alter table public.inventory enable row level security;
alter table public.stock_movements enable row level security;
alter table public.sales enable row level security;

-- Profiles policies
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin"
  on public.profiles for select
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_admin_insert" on public.profiles;
create policy "profiles_admin_insert"
  on public.profiles for insert
  with check (public.is_admin());

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update"
  on public.profiles for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "profiles_admin_delete" on public.profiles;
create policy "profiles_admin_delete"
  on public.profiles for delete
  using (public.is_admin());

-- Colleges policies
drop policy if exists "colleges_select_authorized" on public.colleges;
create policy "colleges_select_authorized"
  on public.colleges for select
  using (
    public.is_admin()
    or (is_active = true and public.agent_has_college(id))
  );

drop policy if exists "colleges_admin_all" on public.colleges;
create policy "colleges_admin_all"
  on public.colleges for all
  using (public.is_admin())
  with check (public.is_admin());

-- Agent Colleges policies
drop policy if exists "agent_colleges_select" on public.agent_colleges;
create policy "agent_colleges_select"
  on public.agent_colleges for select
  using (public.is_admin() or agent_id = auth.uid());

drop policy if exists "agent_colleges_admin_all" on public.agent_colleges;
create policy "agent_colleges_admin_all"
  on public.agent_colleges for all
  using (public.is_admin())
  with check (public.is_admin());

-- Products policies
drop policy if exists "products_select_active" on public.products;
create policy "products_select_active"
  on public.products for select
  using (public.is_admin() or (is_active = true and public.is_active_user()));

drop policy if exists "products_admin_all" on public.products;
create policy "products_admin_all"
  on public.products for all
  using (public.is_admin())
  with check (public.is_admin());

-- College Products policies
drop policy if exists "college_products_select" on public.college_products;
create policy "college_products_select"
  on public.college_products for select
  using (
    public.is_admin()
    or (is_active = true and public.agent_has_college(college_id))
  );

drop policy if exists "college_products_admin_all" on public.college_products;
create policy "college_products_admin_all"
  on public.college_products for all
  using (public.is_admin())
  with check (public.is_admin());

-- Inventory policies (agents can ONLY read; all stock writes go through atomic RPCs)
drop policy if exists "inventory_select" on public.inventory;
create policy "inventory_select"
  on public.inventory for select
  using (public.is_admin() or public.agent_has_college(college_id));

drop policy if exists "inventory_admin_write" on public.inventory;
create policy "inventory_admin_write"
  on public.inventory for all
  using (public.is_admin())
  with check (public.is_admin());

-- Stock Movements policies (read for admin only)
drop policy if exists "stock_movements_admin_select" on public.stock_movements;
create policy "stock_movements_admin_select"
  on public.stock_movements for select
  using (public.is_admin());

drop policy if exists "stock_movements_admin_insert" on public.stock_movements;
create policy "stock_movements_admin_insert"
  on public.stock_movements for insert
  with check (public.is_admin());

-- Sales policies (all inserts go exclusively through public.record_sale RPC!)
drop policy if exists "sales_select_admin_or_owner" on public.sales;
create policy "sales_select_admin_or_owner"
  on public.sales for select
  using (public.is_admin() or agent_id = auth.uid());

-- Deny direct client inserts/updates/deletes to sales to enforce atomic RPC validation
-- (SECURITY DEFINER RPCs run with owner privileges and bypass RLS safely after checking auth.uid())

-- -----------------------------------------------------------------------------
-- 5. Atomic Business Logic RPCs
-- -----------------------------------------------------------------------------

-- 5.1 Atomic Sale Recording (prevents overselling & duplicate transactions)
create or replace function public.record_sale(
  p_idempotency_key uuid,
  p_college_id uuid,
  p_product_id uuid,
  p_size text,
  p_quantity integer,
  p_unit_price numeric default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_existing public.sales%rowtype;
  v_college public.colleges%rowtype;
  v_product public.products%rowtype;
  v_cp public.college_products%rowtype;
  v_inv public.inventory%rowtype;
  v_size text;
  v_final_price numeric(12, 2);
  v_qty_after integer;
  v_sale public.sales%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;

  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_user_id;

  if not found or not v_profile.is_active then
    raise exception 'Your account is inactive or unauthorized.';
  end if;

  -- Idempotency check: prevent duplicate sales on retries or double-taps
  select * into v_existing
  from public.sales
  where idempotency_key = p_idempotency_key;

  if found then
    if v_existing.agent_id <> v_user_id and v_profile.role <> 'admin' then
      raise exception 'Duplicate idempotency key conflict.';
    end if;

    select quantity into v_qty_after
    from public.inventory
    where college_id = v_existing.college_id
      and product_id = v_existing.product_id
      and size = v_existing.size;

    return jsonb_build_object(
      'duplicate', true,
      'sale', to_jsonb(v_existing),
      'remaining_stock', coalesce(v_qty_after, 0)
    );
  end if;

  -- Verify college access
  if not public.agent_has_college(p_college_id) then
    raise exception 'You are not authorized to record sales for this college.';
  end if;

  -- Verify active college & product
  select * into v_college
  from public.colleges
  where id = p_college_id;

  if not found or not v_college.is_active then
    raise exception 'Selected college is not active.';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id;

  if not found or not v_product.is_active then
    raise exception 'Selected product is not active.';
  end if;

  select * into v_cp
  from public.college_products
  where college_id = p_college_id
    and product_id = p_product_id;

  if not found or not v_cp.is_active then
    raise exception 'This product is not configured or active for the selected college.';
  end if;

  -- Normalize size for non-sized products
  if not v_cp.has_sizes then
    v_size := 'STANDARD';
  else
    v_size := trim(coalesce(p_size, ''));
    if v_size = '' then
      raise exception 'Please select a size for this product.';
    end if;
  end if;

  -- Determine authorized selling price (server-side enforcement!)
  if (v_profile.role = 'admin' or v_profile.allow_price_override = true) and p_unit_price is not null then
    if p_unit_price < 0 then
      raise exception 'Selling price cannot be negative.';
    end if;
    v_final_price := round(p_unit_price, 2);
  else
    v_final_price := v_cp.selling_price;
  end if;

  -- Lock the exact college + product + size inventory row to prevent overselling
  select * into v_inv
  from public.inventory
  where college_id = p_college_id
    and product_id = p_product_id
    and size = v_size
  for update;

  if not found then
    raise exception 'No stock record exists for % (Size: %) at %.', v_product.name, v_size, v_college.name;
  end if;

  if v_inv.quantity < p_quantity then
    raise exception 'Insufficient stock! Only % available for % (Size: %) at %.',
      v_inv.quantity, v_product.name, v_size, v_college.name;
  end if;

  v_qty_after := v_inv.quantity - p_quantity;

  -- Deduct inventory atomically
  update public.inventory
  set quantity = v_qty_after,
      updated_at = now()
  where id = v_inv.id;

  -- Insert sale transaction
  insert into public.sales (
    idempotency_key,
    college_id,
    product_id,
    college_product_id,
    agent_id,
    size,
    quantity,
    unit_price,
    notes,
    sold_at
  )
  values (
    p_idempotency_key,
    p_college_id,
    p_product_id,
    v_cp.id,
    v_user_id,
    v_size,
    p_quantity,
    v_final_price,
    nullif(trim(coalesce(p_notes, '')), ''),
    now()
  )
  returning * into v_sale;

  -- Write immutable stock movement audit entry
  insert into public.stock_movements (
    inventory_id,
    college_id,
    product_id,
    size,
    movement_type,
    quantity_change,
    quantity_before,
    quantity_after,
    reference_id,
    note,
    created_by
  )
  values (
    v_inv.id,
    p_college_id,
    p_product_id,
    v_size,
    'sale',
    -p_quantity,
    v_inv.quantity,
    v_qty_after,
    v_sale.id,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Sale ' || v_sale.transaction_code),
    v_user_id
  );

  return jsonb_build_object(
    'duplicate', false,
    'sale', to_jsonb(v_sale),
    'remaining_stock', v_qty_after,
    'college_name', v_college.name,
    'product_name', v_product.name
  );
end;
$$;

grant execute on function public.record_sale(uuid, uuid, uuid, text, integer, numeric, text) to authenticated;

-- 5.2 Atomic Stock Adjustment / Restock (Admin Only)
create or replace function public.adjust_stock(
  p_college_id uuid,
  p_product_id uuid,
  p_size text,
  p_delta integer,
  p_movement_type text default 'restock',
  p_note text default null,
  p_set_exact boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_cp public.college_products%rowtype;
  v_inv public.inventory%rowtype;
  v_size text;
  v_before integer := 0;
  v_after integer;
  v_change integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access required to adjust inventory.';
  end if;

  if p_movement_type not in ('initial', 'restock', 'adjustment', 'reversal') then
    raise exception 'Invalid movement type.';
  end if;

  select * into v_cp
  from public.college_products
  where college_id = p_college_id
    and product_id = p_product_id;

  if not found then
    raise exception 'Product is not assigned to this college.';
  end if;

  v_size := case when v_cp.has_sizes then trim(coalesce(p_size, '')) else 'STANDARD' end;
  if v_size = '' then
    raise exception 'Size is required for this product.';
  end if;

  -- Ensure inventory row exists
  insert into public.inventory (
    college_product_id,
    college_id,
    product_id,
    size,
    quantity,
    low_stock_threshold
  )
  values (
    v_cp.id,
    p_college_id,
    p_product_id,
    v_size,
    0,
    v_cp.low_stock_threshold
  )
  on conflict (college_id, product_id, size) do nothing;

  select * into v_inv
  from public.inventory
  where college_id = p_college_id
    and product_id = p_product_id
    and size = v_size
  for update;

  v_before := v_inv.quantity;
  if p_set_exact then
    v_after := p_delta;
    v_change := v_after - v_before;
  else
    v_change := p_delta;
    v_after := v_before + v_change;
  end if;

  if v_after < 0 then
    raise exception 'Stock cannot become negative. Current stock: %, attempted change: %.', v_before, v_change;
  end if;

  update public.inventory
  set quantity = v_after,
      updated_at = now()
  where id = v_inv.id;

  if v_change <> 0 then
    insert into public.stock_movements (
      inventory_id,
      college_id,
      product_id,
      size,
      movement_type,
      quantity_change,
      quantity_before,
      quantity_after,
      note,
      created_by
    )
    values (
      v_inv.id,
      p_college_id,
      p_product_id,
      v_size,
      p_movement_type,
      v_change,
      v_before,
      v_after,
      nullif(trim(coalesce(p_note, '')), ''),
      v_user_id
    );
  end if;

  return jsonb_build_object(
    'inventory_id', v_inv.id,
    'size', v_size,
    'quantity_before', v_before,
    'quantity_after', v_after,
    'quantity_change', v_change
  );
end;
$$;

grant execute on function public.adjust_stock(uuid, uuid, text, integer, text, text, boolean) to authenticated;

-- 5.3 Configure/Assign a Product to a College & Sync Inventory Rows (Admin Only)
create or replace function public.configure_college_product(
  p_college_id uuid,
  p_product_id uuid,
  p_selling_price numeric,
  p_has_sizes boolean,
  p_sizes text[],
  p_low_stock_threshold integer default 10,
  p_is_active boolean default true,
  p_initial_stock jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_cp public.college_products%rowtype;
  v_clean_sizes text[];
  v_size text;
  v_init_qty integer;
  v_inv_id uuid;
  v_existing_qty integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  if p_selling_price < 0 then
    raise exception 'Selling price cannot be negative.';
  end if;

  if p_low_stock_threshold < 0 then
    raise exception 'Low stock threshold cannot be negative.';
  end if;

  if p_has_sizes then
    select coalesce(array_agg(distinct trim(s)), '{}'::text[])
    into v_clean_sizes
    from unnest(coalesce(p_sizes, '{}'::text[])) s
    where trim(s) <> '';

    if array_length(v_clean_sizes, 1) is null then
      raise exception 'Please provide at least one size when sizes are enabled.';
    end if;
  else
    v_clean_sizes := array['STANDARD']::text[];
  end if;

  insert into public.college_products (
    college_id,
    product_id,
    selling_price,
    has_sizes,
    sizes,
    low_stock_threshold,
    is_active
  )
  values (
    p_college_id,
    p_product_id,
    round(p_selling_price, 2),
    p_has_sizes,
    v_clean_sizes,
    p_low_stock_threshold,
    p_is_active
  )
  on conflict (college_id, product_id) do update
    set selling_price = excluded.selling_price,
        has_sizes = excluded.has_sizes,
        sizes = excluded.sizes,
        low_stock_threshold = excluded.low_stock_threshold,
        is_active = excluded.is_active,
        updated_at = now()
  returning * into v_cp;

  -- Ensure inventory rows exist for every configured size
  foreach v_size in array v_clean_sizes loop
    v_init_qty := greatest(0, coalesce((p_initial_stock ->> v_size)::integer, 0));

    select id, quantity into v_inv_id, v_existing_qty
    from public.inventory
    where college_id = p_college_id
      and product_id = p_product_id
      and size = v_size;

    if v_inv_id is null then
      insert into public.inventory (
        college_product_id,
        college_id,
        product_id,
        size,
        quantity,
        low_stock_threshold
      )
      values (
        v_cp.id,
        p_college_id,
        p_product_id,
        v_size,
        v_init_qty,
        p_low_stock_threshold
      )
      returning id into v_inv_id;

      if v_init_qty > 0 then
        insert into public.stock_movements (
          inventory_id,
          college_id,
          product_id,
          size,
          movement_type,
          quantity_change,
          quantity_before,
          quantity_after,
          note,
          created_by
        )
        values (
          v_inv_id,
          p_college_id,
          p_product_id,
          v_size,
          'initial',
          v_init_qty,
          0,
          v_init_qty,
          'Initial stock setup',
          v_user_id
        );
      end if;
    else
      update public.inventory
      set low_stock_threshold = p_low_stock_threshold,
          updated_at = now()
      where id = v_inv_id;
    end if;

    v_inv_id := null;
  end loop;

  return jsonb_build_object(
    'college_product', to_jsonb(v_cp),
    'sizes', to_jsonb(v_clean_sizes)
  );
end;
$$;

grant execute on function public.configure_college_product(uuid, uuid, numeric, boolean, text[], integer, boolean, jsonb) to authenticated;

-- 5.4 Safe Delete College (blocks deletion if sales history exists)
create or replace function public.delete_college_safe(p_college_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sales_count integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  select count(*) into v_sales_count
  from public.sales
  where college_id = p_college_id;

  if v_sales_count > 0 then
    raise exception 'Cannot delete college with % existing sales transaction(s). Deactivate the college instead to preserve audit history.', v_sales_count;
  end if;

  delete from public.inventory where college_id = p_college_id;
  delete from public.college_products where college_id = p_college_id;
  delete from public.agent_colleges where college_id = p_college_id;
  delete from public.colleges where id = p_college_id;

  return jsonb_build_object('deleted', true);
end;
$$;

grant execute on function public.delete_college_safe(uuid) to authenticated;

-- 5.5 Safe Delete Product (blocks deletion if sales history exists)
create or replace function public.delete_product_safe(p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sales_count integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  select count(*) into v_sales_count
  from public.sales
  where product_id = p_product_id;

  if v_sales_count > 0 then
    raise exception 'Cannot delete product with % existing sales transaction(s). Deactivate the product instead to preserve audit history.', v_sales_count;
  end if;

  delete from public.inventory where product_id = p_product_id;
  delete from public.college_products where product_id = p_product_id;
  delete from public.products where id = p_product_id;

  return jsonb_build_object('deleted', true);
end;
$$;

grant execute on function public.delete_product_safe(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Supabase Realtime Publication
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.inventory;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.sales;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.college_products;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.colleges;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.products;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Explicit Role Privileges (Least Privilege)
-- -----------------------------------------------------------------------------

grant usage on schema public to authenticated, service_role;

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

revoke insert, update, delete on table public.sales from authenticated;
grant select on table public.sales to authenticated;

grant usage, select on sequence public.sale_txn_seq to authenticated;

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

notify pgrst, 'reload schema';
