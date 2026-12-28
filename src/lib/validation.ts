import { z } from "zod";
import { PAYMENT_METHODS, PAYMENT_STATUSES, PRODUCT_CATEGORIES } from "./types";

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export const setupAdminSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required.").max(100),
  email: z.string().trim().email("Enter a valid email address."),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters."),
  setup_secret: z.string().trim().min(1, "Setup secret is required."),
});

export const collegeSchema = z.object({
  name: z.string().trim().min(2, "College name is required.").max(160),
  code: z
    .string()
    .trim()
    .min(2, "Code must be at least 2 characters.")
    .max(20)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, "")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  contact_person: z.string().trim().max(120).optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email.").optional().or(z.literal("")),
  logo_url: z
    .string()
    .trim()
    .url("Enter a valid https:// image URL.")
    .refine((v) => /^https:\/\//i.test(v), "College logo URL must use https://")
    .optional()
    .or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
  is_active: z.boolean().default(true),
});

export const productSchema = z.object({
  name: z.string().trim().min(2, "Product name is required.").max(160),
  category: z.enum(PRODUCT_CATEGORIES),
  sku: z.string().trim().max(50).optional().or(z.literal("")),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  base_price: z.coerce.number().min(0, "Price cannot be negative.").max(1000000),
  has_sizes: z.boolean().default(true),
  default_sizes: z.array(z.string().trim().min(1)).default([]),
  is_active: z.boolean().default(true),
});

export const createAgentSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters."),
  all_colleges_access: z.boolean().default(false),
  allow_price_override: z.boolean().default(false),
  assigned_college_ids: z.array(z.string().uuid()).default([]),
  is_active: z.boolean().default(true),
});

export const updateAgentSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters.").optional().or(z.literal("")),
  all_colleges_access: z.boolean().optional(),
  allow_price_override: z.boolean().optional(),
  assigned_college_ids: z.array(z.string().uuid()).optional(),
  is_active: z.boolean().optional(),
});

export const saleSubmissionSchema = z.object({
  college_id: z.string().uuid("Select a valid college."),
  product_id: z.string().uuid("Select a valid product."),
  size: z.string().trim().min(1, "Select a size."),
  quantity: z.coerce.number().int("Whole numbers only.").positive("Quantity must be at least 1."),
  unit_price: z.coerce.number().min(0, "Price cannot be negative.").optional(),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
});

export const purchaseItemSchema = z.object({
  product_id: z.string().uuid("Select a valid product."),
  size: z.string().trim().min(1, "Select or enter a size.").max(30),
  quantity: z.coerce.number().int("Whole numbers only.").positive("Quantity must be at least 1."),
  unit_cost: z.coerce.number().min(0, "Cost cannot be negative.").max(1000000),
});

export const purchaseSchema = z.object({
  idempotency_key: z.string().uuid(),
  college_id: z.string().uuid("Select a valid college."),
  supplier_name: z.string().trim().min(2, "Supplier name is required.").max(160),
  supplier_contact: z.string().trim().max(100).optional().or(z.literal("")),
  supplier_invoice_no: z.string().trim().max(80).optional().or(z.literal("")),
  purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
  items: z.array(purchaseItemSchema).min(1, "Add at least one uniform item."),
});

export const saleInvoiceItemSchema = z.object({
  product_id: z.string().uuid("Select a valid product."),
  size: z.string().trim().min(1, "Select a size.").max(30),
  quantity: z.coerce.number().int("Whole numbers only.").positive("Quantity must be at least 1."),
  unit_price: z.coerce.number().min(0, "Price cannot be negative.").max(1000000).optional(),
});

export const saleInvoiceSchema = z.object({
  idempotency_key: z.string().uuid(),
  college_id: z.string().uuid("Select a valid college."),
  student_name: z.string().trim().min(2, "Student / customer name is required.").max(140),
  student_phone: z
    .string()
    .trim()
    .min(6, "Enter a valid mobile number.")
    .max(25),
  student_email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .optional()
    .or(z.literal("")),
  student_id_number: z.string().trim().max(60).optional().or(z.literal("")),
  class_department: z.string().trim().max(100).optional().or(z.literal("")),
  payment_method: z.enum(PAYMENT_METHODS),
  payment_reference: z.string().trim().max(120).optional().or(z.literal("")),
  payment_status: z.enum(PAYMENT_STATUSES).default("Paid"),
  discount_amount: z.coerce.number().min(0, "Discount cannot be negative.").max(1000000).default(0),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
  items: z.array(saleInvoiceItemSchema).min(1, "Add at least one uniform item to the bill."),
});

export const resendEmailSchema = z.object({
  override_email: z.string().trim().email("Enter a valid email address.").optional().or(z.literal("")),
});
