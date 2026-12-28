-- =============================================================================
-- College Uniform Inventory & Sales Management System
-- Migration: 003_purchases_billing_receipts.sql
-- Purpose: Add Purchase Management, Multi-Item Sales Billing/Invoices,
--          College Logo URL, and Email Receipt Delivery Logging.
--
-- Non-breaking & additive: preserves all existing tables, records, RLS,
-- single-admin enforcement, and dashboard/export queries on public.sales.
-- Safe to run multiple times (idempotent).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Non-breaking enhancements to existing tables
-- -----------------------------------------------------------------------------

-- Optional college logo URL for PDF receipts & invoices
alter table public.colleges
  add column if not exists logo_url text;

-- Allow 'purchase' as a stock_movements movement_type
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.stock_movements'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%movement_type%'
  loop
    execute format('alter table public.stock_movements drop constraint %I', v_constraint.conname);
  end loop;
end;
$$;

alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in ('initial', 'restock', 'adjustment', 'sale', 'reversal', 'purchase'));

-- Sequences for human-readable invoice & receipt numbers
create sequence if not exists public.purchase_num_seq start with 1 increment by 1;
create sequence if not exists public.receipt_num_seq start with 1 increment by 1;

-- -----------------------------------------------------------------------------
-- 2. Purchase Management Tables (Admin only)
-- -----------------------------------------------------------------------------

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  purchase_number text not null unique default (
    'PUR-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || lpad(nextval('public.purchase_num_seq')::text, 5, '0')
  ),
  idempotency_key uuid not null unique,
  college_id uuid not null references public.colleges(id) on delete restrict,
  supplier_name text not null check (length(trim(supplier_name)) > 0),
  supplier_contact text,
  supplier_invoice_no text,
  purchase_date date not null default current_date,
  subtotal numeric(12, 2) not null default 0 check (subtotal >= 0),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists purchases_college_date_idx
  on public.purchases (college_id, purchase_date desc);

create index if not exists purchases_created_at_idx
  on public.purchases (created_at desc);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  college_product_id uuid not null references public.college_products(id) on delete restrict,
  size text not null default 'STANDARD' check (length(trim(size)) > 0),
  quantity integer not null check (quantity > 0),
  unit_cost numeric(12, 2) not null check (unit_cost >= 0),
  line_total numeric(12, 2) generated always as (quantity * unit_cost) stored,
  created_at timestamptz not null default now()
);

create index if not exists purchase_items_purchase_idx
  on public.purchase_items (purchase_id);

-- -----------------------------------------------------------------------------
-- 3. Sale Invoices Table (Multi-Item POS Billing) + link from public.sales
-- -----------------------------------------------------------------------------

create table if not exists public.sale_invoices (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique default (
    'RCP-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || lpad(nextval('public.receipt_num_seq')::text, 5, '0')
  ),
  idempotency_key uuid not null unique,
  college_id uuid not null references public.colleges(id) on delete restrict,
  agent_id uuid not null references public.profiles(id) on delete restrict,
  student_name text not null check (length(trim(student_name)) > 0),
  student_phone text not null check (length(trim(student_phone)) > 0),
  student_email text,
  student_id_number text,
  class_department text,
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  discount_amount numeric(12, 2) not null default 0 check (discount_amount >= 0),
  grand_total numeric(12, 2) not null check (grand_total >= 0),
  payment_method text not null check (
    payment_method in ('Cash', 'UPI', 'Card', 'Bank Transfer', 'Other')
  ),
  payment_reference text,
  payment_status text not null default 'Paid' check (
    payment_status in ('Paid', 'Pending', 'Partial')
  ),
  email_status text not null default 'pending' check (
    email_status in ('pending', 'sent', 'failed', 'not_configured', 'skipped')
  ),
  email_sent_at timestamptz,
  email_error text,
  notes text,
  sold_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists sale_invoices_sold_at_idx
  on public.sale_invoices (sold_at desc);

create index if not exists sale_invoices_college_sold_at_idx
  on public.sale_invoices (college_id, sold_at desc);

create index if not exists sale_invoices_agent_sold_at_idx
  on public.sale_invoices (agent_id, sold_at desc);

create index if not exists sale_invoices_email_status_idx
  on public.sale_invoices (email_status);

-- Link existing public.sales line items back to their parent POS invoice
alter table public.sales
  add column if not exists invoice_id uuid references public.sale_invoices(id) on delete set null;

create index if not exists sales_invoice_id_idx
  on public.sales (invoice_id);

-- -----------------------------------------------------------------------------
-- 4. Email Delivery Audit Logs (Resend)
-- -----------------------------------------------------------------------------

create table if not exists public.email_logs (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.sale_invoices(id) on delete cascade,
  recipient_email text not null,
  subject text not null,
  status text not null check (status in ('sent', 'failed', 'not_configured', 'skipped')),
  provider text not null default 'resend',
  provider_message_id text,
  error_message text,
  attempt_number integer not null default 1 check (attempt_number > 0),
  triggered_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists email_logs_invoice_created_idx
  on public.email_logs (invoice_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- -----------------------------------------------------------------------------

alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.sale_invoices enable row level security;
alter table public.email_logs enable row level security;

-- Purchases & items: Admin read only (all writes go through record_purchase RPC)
drop policy if exists "purchases_admin_select" on public.purchases;
create policy "purchases_admin_select"
  on public.purchases for select
  using (public.is_admin());

drop policy if exists "purchase_items_admin_select" on public.purchase_items;
create policy "purchase_items_admin_select"
  on public.purchase_items for select
  using (public.is_admin());

-- Sale invoices: Admin reads all; Agents read their own invoices
-- (All writes go through record_sale_invoice RPC or server-side service_role for email status)
drop policy if exists "sale_invoices_select_admin_or_owner" on public.sale_invoices;
create policy "sale_invoices_select_admin_or_owner"
  on public.sale_invoices for select
  using (public.is_admin() or agent_id = auth.uid());

-- Email logs: Admin reads all; Agents read logs for their own invoices
drop policy if exists "email_logs_select_admin_or_owner" on public.email_logs;
create policy "email_logs_select_admin_or_owner"
  on public.email_logs for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.sale_invoices si
      where si.id = email_logs.invoice_id
        and si.agent_id = auth.uid()
    )
  );

-- -----------------------------------------------------------------------------
-- 6. Atomic Purchase RPC (Admin Only)
-- -----------------------------------------------------------------------------

create or replace function public.record_purchase(
  p_idempotency_key uuid,
  p_college_id uuid,
  p_supplier_name text,
  p_supplier_contact text default null,
  p_supplier_invoice_no text default null,
  p_purchase_date date default current_date,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing public.purchases%rowtype;
  v_college public.colleges%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_cp public.college_products%rowtype;
  v_inv public.inventory%rowtype;
  v_product_id uuid;
  v_size text;
  v_qty integer;
  v_unit_cost numeric(12, 2);
  v_subtotal numeric(12, 2) := 0;
  v_purchase public.purchases%rowtype;
  v_before integer;
  v_after integer;
  v_new_sizes text[];
  v_items_out jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only the Admin can record stock purchases.';
  end if;

  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;

  if trim(coalesce(p_supplier_name, '')) = '' then
    raise exception 'Supplier name is required.';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one uniform item to the purchase.';
  end if;

  -- Idempotency check
  select * into v_existing
  from public.purchases
  where idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object(
      'duplicate', true,
      'purchase', to_jsonb(v_existing)
    );
  end if;

  select * into v_college
  from public.colleges
  where id = p_college_id;

  if not found then
    raise exception 'Selected college was not found.';
  end if;

  -- Pre-validate all items & compute subtotal before creating header
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
    v_unit_cost := coalesce((v_item ->> 'unit_cost')::numeric, -1);

    if v_qty <= 0 then
      raise exception 'Purchase quantity must be greater than zero.';
    end if;
    if v_unit_cost < 0 then
      raise exception 'Purchase unit cost cannot be negative.';
    end if;

    select * into v_product from public.products where id = v_product_id;
    if not found then
      raise exception 'One of the selected products does not exist.';
    end if;

    v_subtotal := v_subtotal + round(v_qty * v_unit_cost, 2);
  end loop;

  insert into public.purchases (
    idempotency_key,
    college_id,
    supplier_name,
    supplier_contact,
    supplier_invoice_no,
    purchase_date,
    subtotal,
    total_amount,
    notes,
    created_by
  )
  values (
    p_idempotency_key,
    p_college_id,
    trim(p_supplier_name),
    nullif(trim(coalesce(p_supplier_contact, '')), ''),
    nullif(trim(coalesce(p_supplier_invoice_no, '')), ''),
    coalesce(p_purchase_date, current_date),
    v_subtotal,
    v_subtotal,
    nullif(trim(coalesce(p_notes, '')), ''),
    v_user_id
  )
  returning * into v_purchase;

  -- Apply each purchased item atomically to the SELECTED college only
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::integer;
    v_unit_cost := round((v_item ->> 'unit_cost')::numeric, 2);

    select * into v_product from public.products where id = v_product_id;

    -- Ensure product is configured for this specific college
    select * into v_cp
    from public.college_products
    where college_id = p_college_id
      and product_id = v_product_id;

    if not v_product.has_sizes then
      v_size := 'STANDARD';
    else
      v_size := trim(coalesce(v_item ->> 'size', ''));
      if v_size = '' then
        raise exception 'Please specify a size for %.', v_product.name;
      end if;
    end if;

    if v_cp.id is null then
      v_new_sizes := case when v_product.has_sizes then array[v_size]::text[] else array['STANDARD']::text[] end;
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
        v_product_id,
        v_product.base_price,
        v_product.has_sizes,
        v_new_sizes,
        10,
        true
      )
      returning * into v_cp;
    elsif v_cp.has_sizes and not (v_size = any(v_cp.sizes)) then
      update public.college_products
      set sizes = array_append(sizes, v_size),
          updated_at = now()
      where id = v_cp.id
      returning * into v_cp;
    end if;

    -- Normalize size if existing college_product disables sizes
    if not v_cp.has_sizes then
      v_size := 'STANDARD';
    end if;

    -- Ensure inventory row exists for (college_id, product_id, size)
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
      v_product_id,
      v_size,
      0,
      v_cp.low_stock_threshold
    )
    on conflict (college_id, product_id, size) do nothing;

    select * into v_inv
    from public.inventory
    where college_id = p_college_id
      and product_id = v_product_id
      and size = v_size
    for update;

    v_before := v_inv.quantity;
    v_after := v_before + v_qty;

    update public.inventory
    set quantity = v_after,
        updated_at = now()
    where id = v_inv.id;

    insert into public.purchase_items (
      purchase_id,
      product_id,
      college_product_id,
      size,
      quantity,
      unit_cost
    )
    values (
      v_purchase.id,
      v_product_id,
      v_cp.id,
      v_size,
      v_qty,
      v_unit_cost
    );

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
      v_product_id,
      v_size,
      'purchase',
      v_qty,
      v_before,
      v_after,
      v_purchase.id,
      'Purchase ' || v_purchase.purchase_number || ' from ' || trim(p_supplier_name),
      v_user_id
    );

    v_items_out := v_items_out || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product_id,
        'product_name', v_product.name,
        'size', v_size,
        'quantity', v_qty,
        'unit_cost', v_unit_cost,
        'line_total', round(v_qty * v_unit_cost, 2),
        'stock_after', v_after
      )
    );
  end loop;

  return jsonb_build_object(
    'duplicate', false,
    'purchase', to_jsonb(v_purchase),
    'college_name', v_college.name,
    'items', v_items_out
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Atomic Multi-Item Sale Invoice RPC (Admin & Authorized Agents)
-- -----------------------------------------------------------------------------

create or replace function public.record_sale_invoice(
  p_idempotency_key uuid,
  p_college_id uuid,
  p_student_name text,
  p_student_phone text,
  p_student_email text default null,
  p_student_id_number text default null,
  p_class_department text default null,
  p_payment_method text default 'Cash',
  p_payment_reference text default null,
  p_payment_status text default 'Paid',
  p_discount_amount numeric default 0,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_existing public.sale_invoices%rowtype;
  v_college public.colleges%rowtype;
  v_product public.products%rowtype;
  v_cp public.college_products%rowtype;
  v_inv public.inventory%rowtype;
  v_item jsonb;
  v_product_id uuid;
  v_size text;
  v_qty integer;
  v_unit_price numeric(12, 2);
  v_subtotal numeric(12, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_grand_total numeric(12, 2);
  v_email text;
  v_initial_email_status text;
  v_invoice public.sale_invoices%rowtype;
  v_sale public.sales%rowtype;
  v_idx integer := 0;
  v_child_key uuid;
  v_before integer;
  v_after integer;
  v_agg record;
  v_items_out jsonb := '[]'::jsonb;
  v_existing_items jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;

  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;

  select * into v_profile from public.profiles where id = v_user_id;
  if not found or not v_profile.is_active then
    raise exception 'Your account is inactive or unauthorized.';
  end if;

  -- Idempotency check: prevent duplicate billing & duplicate stock deduction
  select * into v_existing
  from public.sale_invoices
  where idempotency_key = p_idempotency_key;

  if found then
    if v_existing.agent_id <> v_user_id and v_profile.role <> 'admin' then
      raise exception 'Duplicate idempotency key conflict.';
    end if;

    select coalesce(jsonb_agg(
      jsonb_build_object(
        'sale_id', s.id,
        'transaction_code', s.transaction_code,
        'product_id', s.product_id,
        'product_name', p.name,
        'size', s.size,
        'quantity', s.quantity,
        'unit_price', s.unit_price,
        'total_amount', s.total_amount
      ) order by s.created_at asc
    ), '[]'::jsonb)
    into v_existing_items
    from public.sales s
    join public.products p on p.id = s.product_id
    where s.invoice_id = v_existing.id;

    return jsonb_build_object(
      'duplicate', true,
      'invoice', to_jsonb(v_existing),
      'items', v_existing_items
    );
  end if;

  if trim(coalesce(p_student_name, '')) = '' then
    raise exception 'Student / customer name is required.';
  end if;

  if trim(coalesce(p_student_phone, '')) = '' then
    raise exception 'Student / customer mobile number is required.';
  end if;

  if p_payment_method not in ('Cash', 'UPI', 'Card', 'Bank Transfer', 'Other') then
    raise exception 'Invalid payment method.';
  end if;

  if p_payment_status not in ('Paid', 'Pending', 'Partial') then
    raise exception 'Invalid payment status.';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one uniform item to the bill.';
  end if;

  if not public.agent_has_college(p_college_id) then
    raise exception 'You are not authorized to record sales for this college.';
  end if;

  select * into v_college from public.colleges where id = p_college_id;
  if not found or not v_college.is_active then
    raise exception 'Selected college is not active.';
  end if;

  -- Pass 1: validate every line item & compute subtotal with server-side price enforcement
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := coalesce((v_item ->> 'quantity')::integer, 0);

    if v_qty <= 0 then
      raise exception 'Item quantity must be greater than zero.';
    end if;

    select * into v_product from public.products where id = v_product_id;
    if not found or not v_product.is_active then
      raise exception 'One of the selected products is inactive or unavailable.';
    end if;

    select * into v_cp
    from public.college_products
    where college_id = p_college_id
      and product_id = v_product_id;

    if not found or not v_cp.is_active then
      raise exception '% is not configured or active for %.', v_product.name, v_college.name;
    end if;

    if (v_profile.role = 'admin' or v_profile.allow_price_override = true)
       and (v_item ? 'unit_price')
       and (v_item ->> 'unit_price') is not null
       and (v_item ->> 'unit_price') <> '' then
      v_unit_price := round((v_item ->> 'unit_price')::numeric, 2);
      if v_unit_price < 0 then
        raise exception 'Unit selling price cannot be negative.';
      end if;
    else
      v_unit_price := v_cp.selling_price;
    end if;

    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  -- Authorize discount (only Admin or agents with allow_price_override)
  if (v_profile.role = 'admin' or v_profile.allow_price_override = true) then
    v_discount := round(greatest(0, coalesce(p_discount_amount, 0)), 2);
  else
    v_discount := 0;
  end if;

  if v_discount > v_subtotal then
    raise exception 'Discount cannot exceed the subtotal (%).', v_subtotal;
  end if;

  v_grand_total := v_subtotal - v_discount;

  v_email := nullif(lower(trim(coalesce(p_student_email, ''))), '');
  v_initial_email_status := case when v_email is not null then 'pending' else 'skipped' end;

  -- Pass 2: deterministically lock every distinct (product_id, size) row and verify aggregated qty
  for v_agg in
    select
      (el ->> 'product_id')::uuid as product_id,
      case when cp.has_sizes then trim(coalesce(el ->> 'size', '')) else 'STANDARD' end as size,
      sum((el ->> 'quantity')::integer)::integer as total_qty
    from jsonb_array_elements(p_items) el
    join public.college_products cp
      on cp.college_id = p_college_id
     and cp.product_id = (el ->> 'product_id')::uuid
    group by 1, 2
    order by 1, 2
  loop
    select * into v_product from public.products where id = v_agg.product_id;

    if v_agg.size = '' then
      raise exception 'Please select a size for %.', v_product.name;
    end if;

    select * into v_inv
    from public.inventory
    where college_id = p_college_id
      and product_id = v_agg.product_id
      and size = v_agg.size
    for update;

    if not found then
      raise exception 'No stock record exists for % (Size: %) at %.', v_product.name, v_agg.size, v_college.name;
    end if;

    if v_inv.quantity < v_agg.total_qty then
      raise exception 'Insufficient stock! Only % available for % (Size: %) at %.',
        v_inv.quantity, v_product.name, v_agg.size, v_college.name;
    end if;
  end loop;

  -- Insert invoice header
  insert into public.sale_invoices (
    idempotency_key,
    college_id,
    agent_id,
    student_name,
    student_phone,
    student_email,
    student_id_number,
    class_department,
    subtotal,
    discount_amount,
    grand_total,
    payment_method,
    payment_reference,
    payment_status,
    email_status,
    notes,
    sold_at
  )
  values (
    p_idempotency_key,
    p_college_id,
    v_user_id,
    trim(p_student_name),
    trim(p_student_phone),
    v_email,
    nullif(trim(coalesce(p_student_id_number, '')), ''),
    nullif(trim(coalesce(p_class_department, '')), ''),
    v_subtotal,
    v_discount,
    v_grand_total,
    p_payment_method,
    nullif(trim(coalesce(p_payment_reference, '')), ''),
    p_payment_status,
    v_initial_email_status,
    nullif(trim(coalesce(p_notes, '')), ''),
    now()
  )
  returning * into v_invoice;

  -- Pass 3: deduct inventory and create linked sales & stock_movements rows
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::integer;

    select * into v_product from public.products where id = v_product_id;
    select * into v_cp
    from public.college_products
    where college_id = p_college_id
      and product_id = v_product_id;

    v_size := case when v_cp.has_sizes then trim(v_item ->> 'size') else 'STANDARD' end;

    if (v_profile.role = 'admin' or v_profile.allow_price_override = true)
       and (v_item ? 'unit_price')
       and (v_item ->> 'unit_price') is not null
       and (v_item ->> 'unit_price') <> '' then
      v_unit_price := round((v_item ->> 'unit_price')::numeric, 2);
    else
      v_unit_price := v_cp.selling_price;
    end if;

    select * into v_inv
    from public.inventory
    where college_id = p_college_id
      and product_id = v_product_id
      and size = v_size
    for update;

    v_before := v_inv.quantity;
    v_after := v_before - v_qty;

    update public.inventory
    set quantity = v_after,
        updated_at = now()
    where id = v_inv.id;

    v_child_key := md5(p_idempotency_key::text || ':' || v_idx::text)::uuid;

    insert into public.sales (
      idempotency_key,
      invoice_id,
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
      v_child_key,
      v_invoice.id,
      p_college_id,
      v_product_id,
      v_cp.id,
      v_user_id,
      v_size,
      v_qty,
      v_unit_price,
      coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Receipt ' || v_invoice.receipt_number),
      v_invoice.sold_at
    )
    returning * into v_sale;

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
      v_product_id,
      v_size,
      'sale',
      -v_qty,
      v_before,
      v_after,
      v_sale.id,
      'Receipt ' || v_invoice.receipt_number || ' — ' || trim(p_student_name),
      v_user_id
    );

    v_items_out := v_items_out || jsonb_build_array(
      jsonb_build_object(
        'sale_id', v_sale.id,
        'transaction_code', v_sale.transaction_code,
        'product_id', v_product_id,
        'product_name', v_product.name,
        'size', v_size,
        'quantity', v_qty,
        'unit_price', v_unit_price,
        'total_amount', v_sale.total_amount,
        'remaining_stock', v_after
      )
    );
  end loop;

  return jsonb_build_object(
    'duplicate', false,
    'invoice', to_jsonb(v_invoice),
    'items', v_items_out,
    'college_name', v_college.name,
    'college_code', v_college.code
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Explicit Least-Privilege Grants (never touches unrelated tables)
-- -----------------------------------------------------------------------------

revoke all privileges on table
  public.purchases,
  public.purchase_items,
  public.sale_invoices,
  public.email_logs
from anon;

revoke all privileges on sequence
  public.purchase_num_seq,
  public.receipt_num_seq
from anon;

-- Authenticated role: read-only (writes occur via atomic RPCs / server service_role)
revoke insert, update, delete on table
  public.purchases,
  public.purchase_items,
  public.sale_invoices,
  public.email_logs
from authenticated;

grant select on table
  public.purchases,
  public.purchase_items,
  public.sale_invoices,
  public.email_logs
to authenticated;

grant usage, select on sequence
  public.purchase_num_seq,
  public.receipt_num_seq
to authenticated, service_role;

-- Service role (for server-side PDF/email routes & email delivery tracking)
grant select on table
  public.purchases,
  public.purchase_items
to service_role;

grant select, update on table public.sale_invoices to service_role;
grant select, insert on table public.email_logs to service_role;

-- RPC execute permissions
revoke execute on function public.record_purchase(uuid, uuid, text, text, text, date, text, jsonb) from public, anon;
grant execute on function public.record_purchase(uuid, uuid, text, text, text, date, text, jsonb) to authenticated, service_role;

revoke execute on function public.record_sale_invoice(uuid, uuid, text, text, text, text, text, text, text, text, numeric, text, jsonb) from public, anon;
grant execute on function public.record_sale_invoice(uuid, uuid, text, text, text, text, text, text, text, text, numeric, text, jsonb) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 9. Supabase Realtime Publication
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.purchases;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.sale_invoices;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.email_logs;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

notify pgrst, 'reload schema';
