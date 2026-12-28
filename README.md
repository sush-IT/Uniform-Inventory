# College Uniform Inventory & Sales Management System

A unified, responsive, production-ready web application for manufacturing and supplying college uniforms (Shirts, Pants, Ties, Blazers, Coats, Socks, Complete Uniform Sets, and custom products) with **independent college-wise and size-wise inventory** synchronized in real time via **Supabase**.

- **Admin Interface (Desktop-First):** Full operations dashboard, Recharts analytics, college CRUD, product catalog, independent college pricing/size matrix, stock adjustments & audit log, agent management, sales history filters, and styled ExcelJS exports.
- **Agent Interface (Mobile-First):** Fast, thumb-friendly smartphone workflow with college selection, live stock pills, guided checkout with size chips & quantity stepper, idempotent duplicate-sale prevention, and personal sales history.
- **Progressive Web App (PWA):** Installable to Android & iOS home screens via `public/manifest.json` + lightweight service worker (`public/sw.js`).

---

## Tech Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4
- **Backend / Database:** Supabase (PostgreSQL, Supabase Auth, Supabase Realtime)
- **Charts:** Recharts
- **Excel Export:** ExcelJS (styled server-side `.xlsx` workbooks with formulas & totals)
- **Validation:** Zod

---

## Architecture & Database Schema

Migration file: [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql)

| Table | Purpose |
| --- | --- |
| `profiles` | Extends `auth.users`. **Unique partial index (`only_one_admin_idx`) enforces EXACTLY ONE Admin account.** Trigger prevents demoting/deactivating/deleting the sole Admin. |
| `colleges` | College directory (name, unique code, contact person, phone, email, address, active flag). |
| `agent_colleges` | Maps agents to authorized colleges (or `profiles.all_colleges_access = true`). |
| `products` | Master uniform catalog with categories (`Shirt`, `Pant`, `Tie`, `Blazer`, `Coat`, `Socks`, `Complete Uniform Set`, `Other`), base price, and default sizes. |
| `college_products` | Independent per-college configuration (custom selling price, custom size options, low-stock threshold, visibility). |
| `inventory` | **Isolated college-wise & size-wise stock** (`UNIQUE (college_id, product_id, size)` + `CHECK (quantity >= 0)`). Non-sized items use `size = 'STANDARD'`. |
| `stock_movements` | Immutable audit ledger for `initial`, `restock`, `adjustment`, `sale`, and `reversal` changes. |
| `sales` | Complete transaction log with auto-generated `transaction_code` (`TXN-YYYYMMDD-00001`), `idempotency_key`, generated `total_amount`, college, product, size, qty, unit price, agent, and timestamp. |

### Security & Concurrency Guarantees

- **Row Level Security (RLS)** is enabled on every table using `SECURITY DEFINER` helper functions (`is_admin()`, `is_active_user()`, `agent_has_college()`).
- **Direct client writes to `sales` are blocked by RLS.** Every sale goes through the atomic PostgreSQL RPC `public.record_sale(...)` which:
  1. Verifies authentication, active status, and college assignment.
  2. Deduplicates retries / double-taps using `idempotency_key`.
  3. Enforces server-side `college_products.selling_price` unless the user is Admin or has `allow_price_override = true`.
  4. Locks the exact `inventory` row using `SELECT ... FOR UPDATE` to prevent overselling under concurrent requests.
  5. Deducts stock, inserts the `sales` record, and writes a `stock_movements` audit entry in **one atomic transaction**.
- **Safe deletion RPCs** (`delete_college_safe`, `delete_product_safe`) prevent removing colleges or products that have existing sales history.
- **Role-based middleware** (`src/middleware.ts`) automatically directs Admin users to `/admin` and Agent users to `/agent`, blocking agents from `/admin` and Admin API routes.

---

## Quick Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Create a Supabase project & apply the schema
1. Create a new project in [Supabase](https://supabase.com).
2. Open **SQL Editor** and run the full contents of `supabase/migrations/001_initial_schema.sql`.
3. Confirm Realtime is enabled for `inventory`, `sales`, `college_products`, `colleges`, and `products` (handled automatically by the migration).

### 3. Configure environment variables
Copy `.env.example` to `.env.local` and fill in your credentials:
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
SETUP_SECRET=choose-a-strong-random-secret
NEXT_PUBLIC_CURRENCY=INR
```

> **Security:** Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser. It is only imported inside server-only API routes (`src/lib/supabase/admin.ts`).

### 4. Run the app & bootstrap the single Admin account
```bash
npm run dev
```
1. Open `http://localhost:3000` — if no Admin exists yet, visit `/setup`.
2. Verify all checklist indicators are green.
3. Enter your Admin details and `SETUP_SECRET` to create the single Admin account.
4. *(Recommended)* Remove or rotate `SETUP_SECRET` after bootstrapping.
5. Sign in at `/login` to add colleges, uniform products, college-wise stock, and sales agent accounts.

---

## Excel Exports (Admin Only)

Available at `/admin/reports` (or contextual buttons on Inventory/Sales pages), powered by **ExcelJS** via `/api/export/[type]`:
- **Complete Inventory** (`/api/export/inventory`)
- **College-wise Inventory Workbook** (`/api/export/college-inventory`) — summary tab + dedicated sheet per college
- **Sales Report** (`/api/export/sales`) — respects active college, agent, product, and date range filters
- **Agent-wise Sales** (`/api/export/agent-sales`)
- **College-wise Sales** (`/api/export/college-sales`)

---

## Production Build & Checks

```bash
npm run typecheck
npm run lint
npm run build
npm run start
```
