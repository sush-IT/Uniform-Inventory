export type UserRole = "admin" | "agent";

export const PRODUCT_CATEGORIES = [
  "Shirt",
  "Pant",
  "Tie",
  "Blazer",
  "Coat",
  "Socks",
  "Complete Uniform Set",
  "Other",
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const PAYMENT_METHODS = [
  "Cash",
  "UPI",
  "Card",
  "Bank Transfer",
  "Other",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ["Paid", "Pending", "Partial"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type EmailStatus =
  | "pending"
  | "sent"
  | "failed"
  | "not_configured"
  | "skipped";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  all_colleges_access: boolean;
  allow_price_override: boolean;
  created_at: string;
  updated_at: string;
}

export interface College {
  id: string;
  name: string;
  code: string;
  address: string | null;
  city: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  logo_url?: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  sku: string | null;
  description: string | null;
  base_price: number;
  has_sizes: boolean;
  default_sizes: string[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CollegeProduct {
  id: string;
  college_id: string;
  product_id: string;
  selling_price: number;
  has_sizes: boolean;
  sizes: string[];
  low_stock_threshold: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  product?: Product;
  college?: College;
}

export interface InventoryRow {
  id: string;
  college_product_id: string;
  college_id: string;
  product_id: string;
  size: string;
  quantity: number;
  low_stock_threshold: number;
  updated_at: string;
  college?: Pick<College, "id" | "name" | "code" | "is_active">;
  product?: Pick<Product, "id" | "name" | "category" | "sku" | "has_sizes" | "is_active">;
  college_product?: Pick<CollegeProduct, "id" | "selling_price" | "has_sizes" | "is_active">;
}

export type StockMovementType =
  | "initial"
  | "restock"
  | "adjustment"
  | "sale"
  | "reversal"
  | "purchase";

export interface StockMovement {
  id: string;
  inventory_id: string;
  college_id: string;
  product_id: string;
  size: string;
  movement_type: StockMovementType;
  quantity_change: number;
  quantity_before: number;
  quantity_after: number;
  reference_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  creator?: Pick<Profile, "full_name" | "role">;
  college?: Pick<College, "name" | "code">;
  product?: Pick<Product, "name" | "category">;
}

export interface SaleRecord {
  id: string;
  transaction_code: string;
  idempotency_key: string;
  invoice_id?: string | null;
  college_id: string;
  product_id: string;
  college_product_id: string;
  agent_id: string;
  size: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  notes: string | null;
  sold_at: string;
  created_at: string;
  college?: Pick<College, "id" | "name" | "code" | "logo_url">;
  product?: Pick<Product, "id" | "name" | "category">;
  agent?: Pick<Profile, "id" | "full_name" | "email">;
  invoice?: Pick<
    SaleInvoice,
    | "id"
    | "receipt_number"
    | "student_name"
    | "student_phone"
    | "student_email"
    | "payment_method"
    | "payment_status"
    | "email_status"
  > | null;
}

export interface PurchaseItem {
  id: string;
  purchase_id: string;
  product_id: string;
  college_product_id: string;
  size: string;
  quantity: number;
  unit_cost: number;
  line_total: number;
  created_at?: string;
  product?: Pick<Product, "id" | "name" | "category" | "sku">;
}

export interface PurchaseRecord {
  id: string;
  purchase_number: string;
  idempotency_key: string;
  college_id: string;
  supplier_name: string;
  supplier_contact: string | null;
  supplier_invoice_no: string | null;
  purchase_date: string;
  subtotal: number;
  total_amount: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  college?: Pick<College, "id" | "name" | "code" | "address" | "city" | "phone" | "logo_url">;
  creator?: Pick<Profile, "id" | "full_name" | "email">;
  items?: PurchaseItem[];
}

export interface SaleInvoice {
  id: string;
  receipt_number: string;
  idempotency_key: string;
  college_id: string;
  agent_id: string;
  student_name: string;
  student_phone: string;
  student_email: string | null;
  student_id_number: string | null;
  class_department: string | null;
  subtotal: number;
  discount_amount: number;
  grand_total: number;
  payment_method: PaymentMethod;
  payment_reference: string | null;
  payment_status: PaymentStatus;
  email_status: EmailStatus;
  email_sent_at: string | null;
  email_error: string | null;
  notes: string | null;
  sold_at: string;
  created_at: string;
  college?: Pick<College, "id" | "name" | "code" | "address" | "city" | "phone" | "email" | "logo_url">;
  agent?: Pick<Profile, "id" | "full_name" | "email" | "phone">;
  items?: SaleRecord[];
}

export interface EmailLog {
  id: string;
  invoice_id: string;
  recipient_email: string;
  subject: string;
  status: Exclude<EmailStatus, "pending">;
  provider: string;
  provider_message_id: string | null;
  error_message: string | null;
  attempt_number: number;
  triggered_by: string | null;
  created_at: string;
}

export interface AgentWithAssignments extends Profile {
  assigned_college_ids: string[];
  assigned_colleges: Pick<College, "id" | "name" | "code">[];
}

export interface RecordSaleResult {
  duplicate: boolean;
  sale: SaleRecord;
  remaining_stock: number;
  college_name?: string;
  product_name?: string;
}

export interface RecordSaleInvoiceResult {
  duplicate: boolean;
  invoice: SaleInvoice;
  items: Array<{
    sale_id: string;
    transaction_code: string;
    product_id: string;
    product_name: string;
    size: string;
    quantity: number;
    unit_price: number;
    total_amount: number;
    remaining_stock?: number;
  }>;
  college_name?: string;
  college_code?: string;
  email?: {
    status: EmailStatus;
    message?: string;
    error?: string;
  };
}
