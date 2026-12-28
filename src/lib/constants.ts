export const STANDARD_SIZES = ["S", "M", "L", "XL", "XXL"] as const;
export const NUMERIC_SHIRT_SIZES = ["36", "38", "40", "42", "44", "46"] as const;
export const NUMERIC_PANT_SIZES = ["28", "30", "32", "34", "36", "38", "40"] as const;
export const NON_SIZED_KEY = "STANDARD";

export const APP_NAME =
  process.env.NEXT_PUBLIC_APP_NAME || "College Uniform Inventory";

export const CURRENCY_CODE = process.env.NEXT_PUBLIC_CURRENCY || "INR";

export const CATEGORY_COLORS: Record<string, string> = {
  Shirt: "bg-blue-50 text-blue-700 border-blue-200",
  Pant: "bg-slate-100 text-slate-700 border-slate-200",
  Tie: "bg-indigo-50 text-indigo-700 border-indigo-200",
  Blazer: "bg-violet-50 text-violet-700 border-violet-200",
  Coat: "bg-purple-50 text-purple-700 border-purple-200",
  Socks: "bg-cyan-50 text-cyan-700 border-cyan-200",
  "Complete Uniform Set": "bg-emerald-50 text-emerald-700 border-emerald-200",
  Other: "bg-amber-50 text-amber-700 border-amber-200",
};

export const MOVEMENT_LABELS: Record<string, { label: string; tone: string }> = {
  initial: { label: "Initial Stock", tone: "bg-blue-50 text-blue-700 border-blue-200" },
  purchase: { label: "Purchase", tone: "bg-teal-50 text-teal-700 border-teal-200" },
  restock: { label: "Restock", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  adjustment: { label: "Adjustment", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  sale: { label: "Sale", tone: "bg-rose-50 text-rose-700 border-rose-200" },
  reversal: { label: "Reversal", tone: "bg-violet-50 text-violet-700 border-violet-200" },
};

export const EMAIL_STATUS_META: Record<
  string,
  { label: string; tone: "green" | "red" | "amber" | "blue" | "neutral" }
> = {
  sent: { label: "Email Sent", tone: "green" },
  failed: { label: "Email Failed", tone: "red" },
  pending: { label: "Sending...", tone: "blue" },
  not_configured: { label: "Resend Not Set", tone: "amber" },
  skipped: { label: "No Email", tone: "neutral" },
};

export const PAYMENT_STATUS_META: Record<
  string,
  { label: string; tone: "green" | "amber" | "red" }
> = {
  Paid: { label: "Paid", tone: "green" },
  Partial: { label: "Partial", tone: "amber" },
  Pending: { label: "Pending", tone: "red" },
};

export const SIZE_SORT_ORDER = new Map<string, number>([
  ["XS", 1],
  ["S", 2],
  ["M", 3],
  ["L", 4],
  ["XL", 5],
  ["XXL", 6],
  ["XXXL", 7],
  ["3XL", 7],
  ["FREE", 90],
  ["STANDARD", 99],
]);

export function sortSizes(sizes: string[]): string[] {
  return [...sizes].sort((a, b) => {
    const oa = SIZE_SORT_ORDER.get(a.toUpperCase());
    const ob = SIZE_SORT_ORDER.get(b.toUpperCase());
    if (oa !== undefined && ob !== undefined) return oa - ob;
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  });
}
