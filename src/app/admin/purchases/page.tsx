"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import {
  ShoppingCart,
  Plus,
  Trash2,
  FileText,
  Download,
  Printer,
  Search,
  CheckCircle2,
  History,
  Building2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import { useToast } from "@/components/providers/ToastProvider";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  RealtimeBadge,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui";
import { NON_SIZED_KEY, STANDARD_SIZES, sortSizes } from "@/lib/constants";
import {
  displaySize,
  extractErrorMessage,
  formatCurrency,
  formatDateShort,
  formatNumber,
} from "@/lib/format";
import type { College, CollegeProduct, Product, PurchaseRecord } from "@/lib/types";

interface DraftPurchaseLine {
  uid: string;
  product_id: string;
  size: string;
  quantity: number;
  unit_cost: string;
}

function newKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export default function AdminPurchasesPage() {
  const toast = useToast();
  const [tab, setTab] = useState<"new" | "history">("new");
  const [colleges, setColleges] = useState<College[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [collegeProducts, setCollegeProducts] = useState<CollegeProduct[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Form state
  const [collegeId, setCollegeId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierContact, setSupplierContact] = useState("");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftPurchaseLine[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => newKey());
  const [submitting, setSubmitting] = useState(false);

  // Success banner / completed invoice modal
  const [completed, setCompleted] = useState<{
    id: string;
    purchase_number: string;
    college_name: string;
    total_amount: number;
    duplicate?: boolean;
  } | null>(null);

  // History filters & detail view
  const [search, setSearch] = useState("");
  const [historyCollegeId, setHistoryCollegeId] = useState("");
  const [viewPurchase, setViewPurchase] = useState<PurchaseRecord | null>(null);

  const loadBase = useCallback(async () => {
    try {
      const supabase = createClient();
      const [colRes, prodRes, cpRes, purRes] = await Promise.all([
        supabase.from("colleges").select("*").order("name"),
        supabase.from("products").select("*").eq("is_active", true).order("name"),
        supabase.from("college_products").select("*"),
        supabase
          .from("purchases")
          .select(
            "*, college:colleges(id, name, code, address, city, phone), creator:profiles(id, full_name, email), items:purchase_items(*, product:products(id, name, category, sku))"
          )
          .order("purchase_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(300),
      ]);

      const cols = (colRes.data as College[]) ?? [];
      setColleges(cols);
      setCollegeId((prev) => (prev && cols.some((c) => c.id === prev) ? prev : cols[0]?.id ?? ""));

      const prods = (prodRes.data as Product[]) ?? [];
      setProducts(prods);
      setCollegeProducts((cpRes.data as CollegeProduct[]) ?? []);
      setPurchases((purRes.data as unknown as PurchaseRecord[]) ?? []);

      setLines((prev) => {
        if (prev.length > 0 || prods.length === 0) return prev;
        const first = prods[0];
        return [
          {
            uid: newKey(),
            product_id: first.id,
            size: first.has_sizes ? first.default_sizes[0] || "M" : NON_SIZED_KEY,
            quantity: 50,
            unit_cost: String(first.base_price || 0),
          },
        ];
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  const rtStatus = useRealtimeTables(["purchases", "purchase_items", "colleges", "products"], loadBase);

  const selectedCollege = useMemo(
    () => colleges.find((c) => c.id === collegeId) ?? null,
    [colleges, collegeId]
  );

  const getSizeOptions = useCallback(
    (prodId: string) => {
      const prod = products.find((p) => p.id === prodId);
      if (!prod) return [NON_SIZED_KEY];
      const cp = collegeProducts.find(
        (item) => item.college_id === collegeId && item.product_id === prodId
      );
      if (cp && !cp.has_sizes) return [NON_SIZED_KEY];
      if (!prod.has_sizes) return [NON_SIZED_KEY];
      const sizes = cp?.sizes?.length
        ? cp.sizes
        : prod.default_sizes?.length
        ? prod.default_sizes
        : [...STANDARD_SIZES];
      return sortSizes(sizes);
    },
    [products, collegeProducts, collegeId]
  );

  const addLine = () => {
    const first = products[0];
    if (!first) return;
    const opts = getSizeOptions(first.id);
    setLines((prev) => [
      ...prev,
      {
        uid: newKey(),
        product_id: first.id,
        size: opts[0] || NON_SIZED_KEY,
        quantity: 10,
        unit_cost: String(first.base_price || 0),
      },
    ]);
  };

  const updateLine = (uid: string, patch: Partial<DraftPurchaseLine>) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.uid !== uid) return line;
        const next = { ...line, ...patch };
        if (patch.product_id) {
          const prod = products.find((p) => p.id === patch.product_id);
          const opts = getSizeOptions(patch.product_id);
          next.size = opts[0] || NON_SIZED_KEY;
          next.unit_cost = String(prod?.base_price || 0);
        }
        return next;
      })
    );
  };

  const removeLine = (uid: string) => {
    setLines((prev) => prev.filter((l) => l.uid !== uid));
  };

  const totals = useMemo(() => {
    let units = 0;
    let amount = 0;
    for (const l of lines) {
      const q = Number(l.quantity) || 0;
      const c = Number(l.unit_cost) || 0;
      units += q;
      amount += q * c;
    }
    return { units, amount };
  }, [lines]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collegeId) {
      toast.error("Select a college.");
      return;
    }
    if (!supplierName.trim()) {
      toast.error("Enter the supplier name.");
      return;
    }
    if (lines.length === 0) {
      toast.error("Add at least one uniform item.");
      return;
    }

    for (const l of lines) {
      if (!l.product_id || !l.size.trim()) {
        toast.error("Select product and size for every row.");
        return;
      }
      if (!l.quantity || l.quantity <= 0) {
        toast.error("Purchase quantity must be greater than 0.");
        return;
      }
      if (Number(l.unit_cost) < 0 || Number.isNaN(Number(l.unit_cost))) {
        toast.error("Enter a valid purchase unit cost.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("record_purchase", {
        p_idempotency_key: idempotencyKey,
        p_college_id: collegeId,
        p_supplier_name: supplierName.trim(),
        p_supplier_contact: supplierContact.trim() || null,
        p_supplier_invoice_no: supplierInvoiceNo.trim() || null,
        p_purchase_date: purchaseDate,
        p_notes: notes.trim() || null,
        p_items: lines.map((l) => ({
          product_id: l.product_id,
          size: l.size.trim(),
          quantity: Number(l.quantity),
          unit_cost: Number(l.unit_cost),
        })),
      });

      if (error) throw error;

      const pur = data.purchase as { id: string; purchase_number: string; total_amount: number };
      setCompleted({
        id: pur.id,
        purchase_number: pur.purchase_number,
        college_name: data.college_name || selectedCollege?.name || "College",
        total_amount: Number(pur.total_amount),
        duplicate: Boolean(data.duplicate),
      });

      toast.success(
        data.duplicate ? "Purchase already recorded" : "Stock purchase saved!",
        `Added ${totals.units} units to ${selectedCollege?.name || "college"} inventory.`
      );

      // Reset draft cleanly with a fresh idempotency key
      setSupplierInvoiceNo("");
      setNotes("");
      setIdempotencyKey(newKey());
      await loadBase();
    } catch (err) {
      toast.error("Purchase failed", extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (historyCollegeId && p.college_id !== historyCollegeId) return false;
      if (!q) return true;
      return (
        p.purchase_number.toLowerCase().includes(q) ||
        p.supplier_name.toLowerCase().includes(q) ||
        (p.supplier_invoice_no || "").toLowerCase().includes(q) ||
        (p.college?.name || "").toLowerCase().includes(q) ||
        (p.college?.code || "").toLowerCase().includes(q)
      );
    });
  }, [purchases, historyCollegeId, search]);

  const historySummary = useMemo(
    () => ({
      count: filteredHistory.length,
      spent: filteredHistory.reduce((s, p) => s + Number(p.total_amount), 0),
    }),
    [filteredHistory]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Management"
        description="Record factory/supplier stock inward strictly for the selected college and generate purchase invoices."
        actions={<RealtimeBadge status={rtStatus} />}
      />

      {/* Tabs */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setTab("new")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer ${
            tab === "new" ? "bg-teal-700 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <ShoppingCart className="h-4 w-4" />
          New Stock Purchase
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer ${
            tab === "history" ? "bg-teal-700 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <History className="h-4 w-4" />
          Purchase History ({purchases.length})
        </button>
      </div>

      {loading ? (
        <Skeleton className="h-80" />
      ) : tab === "new" ? (
        colleges.length === 0 || products.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="Add colleges & products first"
            description="You need at least one college and one active uniform product in your catalog before recording a stock purchase."
          />
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Left 2 columns: details + items */}
            <div className="xl:col-span-2 space-y-5">
              <Card className="p-5 space-y-4">
                <h2 className="text-sm font-bold text-slate-900">1. College &amp; Supplier Details</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field
                    label="Destination College"
                    required
                    hint="Stock increases ONLY for this college."
                  >
                    <Select
                      value={collegeId}
                      onChange={(e) => setCollegeId(e.target.value)}
                      required
                    >
                      {colleges.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Purchase Date" required>
                    <Input
                      type="date"
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Supplier Name" required>
                    <Input
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      placeholder="e.g. Apex Textile Mills"
                      required
                    />
                  </Field>
                  <Field label="Supplier Contact (Phone / Email)">
                    <Input
                      value={supplierContact}
                      onChange={(e) => setSupplierContact(e.target.value)}
                      placeholder="+91 98765 43210"
                    />
                  </Field>
                  <Field label="Supplier Invoice / Bill No.">
                    <Input
                      value={supplierInvoiceNo}
                      onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                      placeholder="e.g. INV-2026-441"
                    />
                  </Field>
                  <Field label="Purchase Notes (Optional)">
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Batch code, delivery remarks..."
                    />
                  </Field>
                </div>
              </Card>

              <Card className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">2. Uniform Items Purchased</h2>
                    <p className="text-xs text-slate-500">
                      Add multiple products &amp; sizes in one supplier bill.
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={addLine}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Item Row
                  </Button>
                </div>

                {lines.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                    Click &ldquo;Add Item Row&rdquo; to add uniforms to this purchase.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {lines.map((line, idx) => {
                      const sizeOpts = getSizeOptions(line.product_id);
                      const lineTotal = (Number(line.quantity) || 0) * (Number(line.unit_cost) || 0);
                      return (
                        <div
                          key={line.uid}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              Item #{idx + 1}
                            </span>
                            {lines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeLine(line.uid)}
                                className="text-rose-600 hover:text-rose-800 p-1 rounded cursor-pointer"
                                aria-label="Remove item row"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                            <Field label="Product" className="sm:col-span-5">
                              <Select
                                value={line.product_id}
                                onChange={(e) =>
                                  updateLine(line.uid, { product_id: e.target.value })
                                }
                              >
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.category})
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Size" className="sm:col-span-2">
                              <Select
                                value={line.size}
                                onChange={(e) => updateLine(line.uid, { size: e.target.value })}
                              >
                                {sizeOpts.map((sz) => (
                                  <option key={sz} value={sz}>
                                    {displaySize(sz)}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Qty" className="sm:col-span-2">
                              <Input
                                type="number"
                                min={1}
                                value={line.quantity}
                                onChange={(e) =>
                                  updateLine(line.uid, {
                                    quantity: Math.max(1, parseInt(e.target.value || "1", 10)),
                                  })
                                }
                                className="tabular-nums font-bold"
                                required
                              />
                            </Field>
                            <Field label="Cost / Unit" className="sm:col-span-3">
                              <Input
                                type="number"
                                step="0.01"
                                min={0}
                                value={line.unit_cost}
                                onChange={(e) =>
                                  updateLine(line.uid, { unit_cost: e.target.value })
                                }
                                className="tabular-nums"
                                required
                              />
                            </Field>
                          </div>
                          <div className="flex justify-end text-xs text-slate-600">
                            Line Total:{" "}
                            <strong className="ml-1.5 text-slate-900 tabular-nums">
                              {formatCurrency(lineTotal)}
                            </strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>

            {/* Right column: summary card */}
            <div className="xl:col-span-1">
              <Card className="p-5 sticky top-6 space-y-4 border-teal-200 bg-teal-50/30">
                <h2 className="text-sm font-bold text-slate-900">Purchase Summary</h2>
                <div className="space-y-2.5 text-sm border-b border-teal-200/70 pb-4">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">College</span>
                    <span className="font-bold text-slate-900 text-right">
                      {selectedCollege?.code || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Supplier</span>
                    <span className="font-semibold text-slate-900 truncate max-w-[160px]">
                      {supplierName || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Line Items</span>
                    <span className="font-semibold text-slate-900 tabular-nums">{lines.length}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Total Units to Add</span>
                    <span className="font-extrabold text-teal-800 tabular-nums">
                      +{formatNumber(totals.units)}
                    </span>
                  </div>
                </div>
                <div className="flex items-end justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Total Purchase Cost
                  </span>
                  <span className="text-2xl font-extrabold text-teal-800 tabular-nums">
                    {formatCurrency(totals.amount)}
                  </span>
                </div>
                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  className="w-full h-12 bg-teal-700 hover:bg-teal-800"
                >
                  <ShoppingCart className="h-4 w-4" />
                  Save Purchase &amp; Add Stock
                </Button>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Atomically updates inventory for <strong>{selectedCollege?.name}</strong> only
                  and creates a downloadable purchase invoice.
                </p>
              </Card>
            </div>
          </form>
        )
      ) : (
        <div className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row gap-3 flex-1">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Search purchase #, supplier, bill #, college..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select
                value={historyCollegeId}
                onChange={(e) => setHistoryCollegeId(e.target.value)}
                className="sm:w-56"
              >
                <option value="">All Colleges</option>
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="text-xs text-slate-600 shrink-0">
              {historySummary.count} purchase(s) · Total:{" "}
              <strong className="text-teal-800 text-sm tabular-nums">
                {formatCurrency(historySummary.spent)}
              </strong>
            </div>
          </Card>

          {filteredHistory.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="No stock purchases recorded yet"
              description="Submit your first purchase to add stock to a college and generate a purchase invoice."
              action={
                <Button onClick={() => setTab("new")} className="bg-teal-700 hover:bg-teal-800">
                  <Plus className="h-4 w-4" />
                  Record First Purchase
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm min-w-[820px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="px-5 py-3.5 font-semibold">Purchase #</th>
                      <th className="px-4 py-3.5 font-semibold">College</th>
                      <th className="px-4 py-3.5 font-semibold">Supplier</th>
                      <th className="px-4 py-3.5 font-semibold text-center">Units</th>
                      <th className="px-4 py-3.5 font-semibold text-right">Amount</th>
                      <th className="px-4 py-3.5 font-semibold">Date</th>
                      <th className="px-5 py-3.5 font-semibold text-right">Invoice</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHistory.map((p) => {
                      const units = (p.items ?? []).reduce((s, it) => s + it.quantity, 0);
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-5 py-3">
                            <p className="font-mono text-xs font-bold text-slate-900">
                              {p.purchase_number}
                            </p>
                            {p.supplier_invoice_no && (
                              <p className="text-[11px] text-slate-500">
                                Bill: {p.supplier_invoice_no}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">{p.college?.name}</p>
                            <Badge tone="blue">{p.college?.code}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{p.supplier_name}</p>
                            {p.supplier_contact && (
                              <p className="text-xs text-slate-500">{p.supplier_contact}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center font-bold tabular-nums text-teal-700">
                            +{formatNumber(units)}
                          </td>
                          <td className="px-4 py-3 text-right font-extrabold tabular-nums text-slate-900">
                            {formatCurrency(p.total_amount)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {formatDateShort(p.purchase_date)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setViewPurchase(p)}
                              >
                                View
                              </Button>
                              <a href={`/api/purchases/${p.id}/pdf?download=1`}>
                                <Button variant="outline" size="sm" title="Download PDF">
                                  <Download className="h-3.5 w-3.5" />
                                </Button>
                              </a>
                              <a
                                href={`/api/purchases/${p.id}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Button variant="outline" size="sm" title="Print / Open PDF">
                                  <Printer className="h-3.5 w-3.5" />
                                </Button>
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Completed Purchase Confirmation Modal */}
      <Modal
        open={Boolean(completed)}
        onClose={() => setCompleted(null)}
        title="Purchase Recorded!"
        description="Stock has been incremented atomically for the selected college only."
        maxWidth="max-w-md"
      >
        {completed && (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-2xl border border-teal-200 bg-teal-50 p-5 text-center">
              <CheckCircle2 className="h-11 w-11 text-teal-700" />
              <p className="mt-2 font-mono text-xs font-bold text-teal-900">
                {completed.purchase_number}
              </p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(completed.total_amount)}
              </p>
              <p className="mt-1 text-xs text-teal-800">{completed.college_name}</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <a href={`/api/purchases/${completed.id}/pdf?download=1`} className="w-full">
                <Button variant="outline" className="w-full">
                  <Download className="h-4 w-4" />
                  Download PDF
                </Button>
              </a>
              <a
                href={`/api/purchases/${completed.id}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full"
              >
                <Button className="w-full bg-teal-700 hover:bg-teal-800">
                  <Printer className="h-4 w-4" />
                  Print Invoice
                </Button>
              </a>
            </div>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => {
                setCompleted(null);
                setTab("history");
              }}
            >
              View Purchase History
            </Button>
          </div>
        )}
      </Modal>

      {/* Purchase Detail Modal */}
      <Modal
        open={Boolean(viewPurchase)}
        onClose={() => setViewPurchase(null)}
        title={`Purchase Invoice — ${viewPurchase?.purchase_number}`}
        description={`${viewPurchase?.college?.name} · ${viewPurchase ? formatDateShort(viewPurchase.purchase_date) : ""}`}
        maxWidth="max-w-2xl"
      >
        {viewPurchase && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs">
              <div>
                <p className="font-bold uppercase text-slate-500">Supplier</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900">
                  {viewPurchase.supplier_name}
                </p>
                <p className="text-slate-600">{viewPurchase.supplier_contact || "—"}</p>
              </div>
              <div>
                <p className="font-bold uppercase text-slate-500">Bill Reference</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900">
                  {viewPurchase.supplier_invoice_no || "N/A"}
                </p>
                <p className="text-slate-600">
                  Destination: {viewPurchase.college?.name} ({viewPurchase.college?.code})
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-3 py-2.5 text-center">Size</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Unit Cost</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(viewPurchase.items ?? []).map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {it.product?.name}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <Badge tone="neutral">{displaySize(it.size)}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                        {it.quantity}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                        {formatCurrency(it.unit_cost)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900">
                        {formatCurrency(it.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {viewPurchase.notes && (
              <Textarea value={viewPurchase.notes} readOnly className="bg-slate-50 text-xs min-h-[60px]" />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-base font-extrabold text-teal-800 tabular-nums">
                Total: {formatCurrency(viewPurchase.total_amount)}
              </p>
              <div className="flex gap-2">
                <a href={`/api/purchases/${viewPurchase.id}/pdf?download=1`}>
                  <Button variant="outline" size="sm">
                    <Download className="h-3.5 w-3.5" />
                    Download PDF
                  </Button>
                </a>
                <a
                  href={`/api/purchases/${viewPurchase.id}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Button size="sm" className="bg-teal-700 hover:bg-teal-800">
                    <Printer className="h-3.5 w-3.5" />
                    Print Invoice
                  </Button>
                </a>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
