"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Boxes,
  Search,
  History,
  SlidersHorizontal,
  FileSpreadsheet,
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
} from "@/components/ui";
import { MOVEMENT_LABELS } from "@/lib/constants";
import {
  displaySize,
  extractErrorMessage,
  formatCurrency,
  formatDateTime,
  formatNumber,
  getStockStatus,
} from "@/lib/format";
import {
  PRODUCT_CATEGORIES,
  type College,
  type InventoryRow,
  type Product,
  type StockMovement,
} from "@/lib/types";

export default function AdminInventoryPage() {
  const toast = useToast();
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [collegeFilter, setCollegeFilter] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "low" | "out" | "ok">("");

  // Adjust modal
  const [target, setTarget] = useState<InventoryRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<"restock" | "set">("restock");
  const [qty, setQty] = useState("10");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // History modal
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [invRes, colRes, prodRes] = await Promise.all([
        supabase
          .from("inventory")
          .select(
            "id, college_product_id, college_id, product_id, size, quantity, low_stock_threshold, updated_at, college:colleges(id, name, code, is_active), product:products(id, name, category, sku, has_sizes, is_active), college_product:college_products(id, selling_price, has_sizes, is_active)"
          )
          .order("updated_at", { ascending: false }),
        supabase.from("colleges").select("*").order("name"),
        supabase.from("products").select("*").order("name"),
      ]);

      setRows((invRes.data as unknown as InventoryRow[]) ?? []);
      setColleges((colRes.data as College[]) ?? []);
      setProducts((prodRes.data as Product[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["inventory", "college_products", "colleges", "products"], loadData);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (collegeFilter && r.college_id !== collegeFilter) return false;
        if (productFilter && r.product_id !== productFilter) return false;
        if (categoryFilter && r.product?.category !== categoryFilter) return false;
        if (statusFilter) {
          const st = getStockStatus(r.quantity, r.low_stock_threshold);
          if (st !== statusFilter) return false;
        }
        if (!q) return true;
        return (
          (r.college?.name || "").toLowerCase().includes(q) ||
          (r.college?.code || "").toLowerCase().includes(q) ||
          (r.product?.name || "").toLowerCase().includes(q) ||
          r.size.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          (a.college?.name || "").localeCompare(b.college?.name || "") ||
          (a.product?.name || "").localeCompare(b.product?.name || "") ||
          a.size.localeCompare(b.size)
      );
  }, [rows, search, collegeFilter, productFilter, categoryFilter, statusFilter]);

  const totals = useMemo(() => {
    const units = filtered.reduce((sum, r) => sum + r.quantity, 0);
    const value = filtered.reduce(
      (sum, r) => sum + r.quantity * Number(r.college_product?.selling_price ?? 0),
      0
    );
    const low = filtered.filter((r) => getStockStatus(r.quantity, r.low_stock_threshold) === "low").length;
    const out = filtered.filter((r) => r.quantity <= 0).length;
    return { units, value, low, out };
  }, [filtered]);

  const openHistory = async () => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("stock_movements")
        .select(
          "*, creator:profiles(full_name, role), college:colleges(name, code), product:products(name, category)"
        )
        .order("created_at", { ascending: false })
        .limit(100);
      setMovements((data as unknown as StockMovement[]) ?? []);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const parsed = parseInt(qty, 10);
    if (Number.isNaN(parsed) || (adjustMode === "set" && parsed < 0) || (adjustMode === "restock" && parsed === 0)) {
      toast.error("Enter a valid quantity.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("adjust_stock", {
        p_college_id: target.college_id,
        p_product_id: target.product_id,
        p_size: target.size,
        p_delta: parsed,
        p_movement_type: adjustMode === "restock" ? (parsed > 0 ? "restock" : "adjustment") : "adjustment",
        p_note: note || (adjustMode === "restock" ? "Restock via Inventory page" : "Manual count adjustment"),
        p_set_exact: adjustMode === "set",
      });
      if (error) throw error;
      toast.success("Stock updated", "Updated inventory is live across all agents.");
      setTarget(null);
      setNote("");
      await loadData();
    } catch (err) {
      toast.error("Adjustment failed", extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const exportUrl = useMemo(() => {
    const sp = new URLSearchParams();
    if (collegeFilter) sp.set("college_id", collegeFilter);
    if (productFilter) sp.set("product_id", productFilter);
    const qs = sp.toString();
    return `/api/export/${collegeFilter ? "college-inventory" : "inventory"}${qs ? `?${qs}` : ""}`;
  }, [collegeFilter, productFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="College-wise Inventory"
        description="Every college maintains isolated, size-wise stock. Updates synchronize in real time."
        actions={
          <>
            <RealtimeBadge status={rtStatus} />
            <Button variant="outline" size="sm" onClick={openHistory}>
              <History className="h-3.5 w-3.5" />
              Stock Audit Log
            </Button>
            <a href={exportUrl}>
              <Button size="sm">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export Excel
              </Button>
            </a>
          </>
        }
      />

      {/* Filter bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search college, item, size..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={collegeFilter} onChange={(e) => setCollegeFilter(e.target.value)}>
            <option value="">All Colleges</option>
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {PRODUCT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select value={productFilter} onChange={(e) => setProductFilter(e.target.value)}>
            <option value="">All Products</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | "low" | "out" | "ok")}
          >
            <option value="">All Statuses</option>
            <option value="ok">In Stock</option>
            <option value="low">Low Stock</option>
            <option value="out">Out of Stock</option>
          </Select>
        </div>
      </Card>

      {/* Summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Units</p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
            {formatNumber(totals.units)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Stock Value</p>
          <p className="mt-1 text-xl font-extrabold text-blue-700 tabular-nums">
            {formatCurrency(totals.value)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Low Stock SKUs</p>
          <p className="mt-1 text-xl font-extrabold text-amber-700 tabular-nums">
            {formatNumber(totals.low)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Out of Stock</p>
          <p className="mt-1 text-xl font-extrabold text-rose-600 tabular-nums">
            {formatNumber(totals.out)}
          </p>
        </Card>
      </div>

      {loading ? (
        <Skeleton className="h-80" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Boxes className="h-6 w-6" />}
          title="No inventory records found"
          description="Assign uniform products to a college to initialize independent stock tracking."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[780px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3.5 font-semibold">College</th>
                  <th className="px-4 py-3.5 font-semibold">Product</th>
                  <th className="px-4 py-3.5 font-semibold text-center">Size</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Available</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Price</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Value</th>
                  <th className="px-4 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const st = getStockStatus(item.quantity, item.low_stock_threshold);
                  const price = Number(item.college_product?.selling_price ?? 0);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{item.college?.name}</p>
                        <p className="text-[11px] font-bold text-blue-700">{item.college?.code}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{item.product?.name}</p>
                        <p className="text-xs text-slate-500">{item.product?.category}</p>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                          {displaySize(item.size)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold tabular-nums text-slate-900">
                        {formatNumber(item.quantity)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatCurrency(price)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {formatCurrency(item.quantity * price)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={st === "out" ? "red" : st === "low" ? "amber" : "green"}>
                          {st === "out" ? "Out of Stock" : st === "low" ? "Low Stock" : "In Stock"}
                        </Badge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setTarget(item);
                            setAdjustMode("restock");
                            setQty("10");
                            setNote("");
                          }}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          Adjust
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Adjust stock modal */}
      <Modal
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        title={`Adjust Stock — ${target?.product?.name}`}
        description={`${target?.college?.name} · Size ${displaySize(target?.size ?? "")} · Current: ${target?.quantity ?? 0}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setAdjustMode("restock")}
              className={`rounded-lg py-2 text-xs font-bold cursor-pointer ${
                adjustMode === "restock" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
              }`}
            >
              Add / Remove (+/-)
            </button>
            <button
              type="button"
              onClick={() => {
                setAdjustMode("set");
                setQty(String(target?.quantity ?? 0));
              }}
              className={`rounded-lg py-2 text-xs font-bold cursor-pointer ${
                adjustMode === "set" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
              }`}
            >
              Set Exact Count
            </button>
          </div>
          <Field label={adjustMode === "restock" ? "Quantity Delta" : "Exact Quantity"} required>
            <Input
              type="number"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="h-12 text-lg font-bold tabular-nums"
              required
            />
          </Field>
          <Field label="Reason / Note">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Factory delivery, damaged return, stock audit..."
            />
          </Field>
          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button variant="outline" type="button" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Stock Update
            </Button>
          </div>
        </form>
      </Modal>

      {/* Audit log modal */}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Stock Movement Audit Log"
        description="Latest 100 inventory changes including sales, restocks, and manual adjustments."
        maxWidth="max-w-3xl"
      >
        {historyLoading ? (
          <Skeleton className="h-64" />
        ) : movements.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No stock movements recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[60vh] overflow-y-auto">
            {movements.map((m) => {
              const meta = MOVEMENT_LABELS[m.movement_type] ?? MOVEMENT_LABELS.adjustment;
              return (
                <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.tone}`}>
                        {meta.label}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {m.product?.name} ({displaySize(m.size)})
                      </span>
                      <span className="text-xs font-semibold text-blue-700">
                        {m.college?.code}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {m.note || "—"} · By {m.creator?.full_name || "System"} · {formatDateTime(m.created_at)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-extrabold tabular-nums ${
                        m.quantity_change >= 0 ? "text-emerald-700" : "text-rose-600"
                      }`}
                    >
                      {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {m.quantity_before} → {m.quantity_after}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
}
