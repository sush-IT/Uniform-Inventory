"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Plus,
  Edit3,
  PackagePlus,
  FileSpreadsheet,
  Phone,
  MapPin,
  User,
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
  RealtimeBadge,
  Select,
  Skeleton,
} from "@/components/ui";
import {
  CATEGORY_COLORS,
  NON_SIZED_KEY,
  NUMERIC_PANT_SIZES,
  NUMERIC_SHIRT_SIZES,
  STANDARD_SIZES,
  sortSizes,
} from "@/lib/constants";
import {
  displaySize,
  extractErrorMessage,
  formatCurrency,
  formatNumber,
} from "@/lib/format";
import type { College, CollegeProduct, InventoryRow, Product } from "@/lib/types";

export default function CollegeDetailPage() {
  const params = useParams<{ id: string }>();
  const collegeId = params.id;
  const toast = useToast();

  const [college, setCollege] = useState<College | null>(null);
  const [configured, setConfigured] = useState<CollegeProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  // Assign / configure product modal
  const [configOpen, setConfigOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [sellingPrice, setSellingPrice] = useState("0");
  const [hasSizes, setHasSizes] = useState(true);
  const [sizesText, setSizesText] = useState("S, M, L, XL, XXL");
  const [threshold, setThreshold] = useState("10");
  const [isActive, setIsActive] = useState(true);
  const [initialStockMap, setInitialStockMap] = useState<Record<string, string>>({});
  const [editingCp, setEditingCp] = useState<CollegeProduct | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // Restock / adjust modal
  const [adjustTarget, setAdjustTarget] = useState<InventoryRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<"restock" | "set">("restock");
  const [adjustQty, setAdjustQty] = useState("10");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjusting, setAdjusting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [colRes, cpRes, invRes, prodRes] = await Promise.all([
        supabase.from("colleges").select("*").eq("id", collegeId).maybeSingle(),
        supabase
          .from("college_products")
          .select("*, product:products(*)")
          .eq("college_id", collegeId)
          .order("created_at", { ascending: true }),
        supabase
          .from("inventory")
          .select("*, product:products(id, name, category, sku, has_sizes, is_active)")
          .eq("college_id", collegeId),
        supabase
          .from("products")
          .select("*")
          .eq("is_active", true)
          .order("name", { ascending: true }),
      ]);

      setCollege((colRes.data as College) ?? null);
      setConfigured((cpRes.data as unknown as CollegeProduct[]) ?? []);
      setInventory((invRes.data as unknown as InventoryRow[]) ?? []);
      setCatalog((prodRes.data as Product[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, [collegeId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["colleges", "college_products", "inventory"], loadData);

  const invByCp = useMemo(() => {
    const map = new Map<string, InventoryRow[]>();
    for (const row of inventory) {
      if (!map.has(row.college_product_id)) map.set(row.college_product_id, []);
      map.get(row.college_product_id)!.push(row);
    }
    for (const [key, list] of map.entries()) {
      const order = sortSizes(list.map((i) => i.size));
      map.set(
        key,
        [...list].sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size))
      );
    }
    return map;
  }, [inventory]);

  const unassignedProducts = useMemo(() => {
    const assigned = new Set(configured.map((c) => c.product_id));
    return catalog.filter((p) => !assigned.has(p.id));
  }, [catalog, configured]);

  const totalUnits = useMemo(
    () => inventory.reduce((sum, r) => sum + r.quantity, 0),
    [inventory]
  );

  const openAssignNew = () => {
    const first = unassignedProducts[0];
    setEditingCp(null);
    setSelectedProductId(first?.id ?? "");
    setSellingPrice(String(first?.base_price ?? 0));
    setHasSizes(first?.has_sizes ?? true);
    setSizesText((first?.default_sizes?.length ? first.default_sizes : STANDARD_SIZES).join(", "));
    setThreshold("10");
    setIsActive(true);
    setInitialStockMap({});
    setConfigOpen(true);
  };

  const openEditCp = (cp: CollegeProduct) => {
    setEditingCp(cp);
    setSelectedProductId(cp.product_id);
    setSellingPrice(String(cp.selling_price));
    setHasSizes(cp.has_sizes);
    setSizesText(
      cp.has_sizes ? cp.sizes.filter((s) => s !== NON_SIZED_KEY).join(", ") : ""
    );
    setThreshold(String(cp.low_stock_threshold));
    setIsActive(cp.is_active);
    setInitialStockMap({});
    setConfigOpen(true);
  };

  const handleProductPick = (prodId: string) => {
    setSelectedProductId(prodId);
    const p = catalog.find((item) => item.id === prodId);
    if (p) {
      setSellingPrice(String(p.base_price));
      setHasSizes(p.has_sizes);
      setSizesText((p.default_sizes?.length ? p.default_sizes : STANDARD_SIZES).join(", "));
    }
  };

  const parsedSizes = useMemo(() => {
    if (!hasSizes) return [NON_SIZED_KEY];
    return Array.from(
      new Set(
        sizesText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }, [hasSizes, sizesText]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId) {
      toast.error("Select a product to assign.");
      return;
    }
    if (hasSizes && parsedSizes.length === 0) {
      toast.error("Enter at least one size (e.g. S, M, L, XL).");
      return;
    }

    setSavingConfig(true);
    try {
      const initObj: Record<string, number> = {};
      if (!editingCp) {
        for (const sz of parsedSizes) {
          const val = parseInt(initialStockMap[sz] || "0", 10);
          initObj[sz] = Number.isNaN(val) || val < 0 ? 0 : val;
        }
      }

      const supabase = createClient();
      const { error } = await supabase.rpc("configure_college_product", {
        p_college_id: collegeId,
        p_product_id: selectedProductId,
        p_selling_price: Number(sellingPrice),
        p_has_sizes: hasSizes,
        p_sizes: parsedSizes,
        p_low_stock_threshold: Math.max(0, parseInt(threshold || "10", 10)),
        p_is_active: isActive,
        p_initial_stock: initObj,
      });

      if (error) throw error;
      toast.success(
        editingCp ? "Product settings updated" : "Product assigned to college",
        "College-specific pricing and size inventory are live."
      );
      setConfigOpen(false);
      await loadData();
    } catch (err) {
      toast.error("Failed to save configuration", extractErrorMessage(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;

    const qty = parseInt(adjustQty, 10);
    if (Number.isNaN(qty) || (adjustMode === "set" && qty < 0) || (adjustMode === "restock" && qty === 0)) {
      toast.error("Enter a valid quantity.");
      return;
    }

    setAdjusting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("adjust_stock", {
        p_college_id: collegeId,
        p_product_id: adjustTarget.product_id,
        p_size: adjustTarget.size,
        p_delta: qty,
        p_movement_type: adjustMode === "restock" ? (qty > 0 ? "restock" : "adjustment") : "adjustment",
        p_note: adjustNote || (adjustMode === "restock" ? "College restock" : "Stock count adjustment"),
        p_set_exact: adjustMode === "set",
      });

      if (error) throw error;
      toast.success("Inventory updated", "Real-time stock synced to all dashboards & agents.");
      setAdjustTarget(null);
      setAdjustNote("");
      await loadData();
    } catch (err) {
      toast.error("Stock adjustment failed", extractErrorMessage(err));
    } finally {
      setAdjusting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!college) {
    return (
      <EmptyState
        icon={<PackagePlus className="h-6 w-6" />}
        title="College not found"
        description="The requested college does not exist or may have been removed."
        action={
          <Link href="/admin/colleges">
            <Button>Back to Colleges</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/admin/colleges"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          All Colleges
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <RealtimeBadge status={rtStatus} />
          <a href={`/api/export/college-inventory?college_id=${college.id}`}>
            <Button variant="outline" size="sm">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Stock Excel
            </Button>
          </a>
          <Button size="sm" onClick={openAssignNew} disabled={unassignedProducts.length === 0}>
            <Plus className="h-4 w-4" />
            Assign Product
          </Button>
        </div>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700 border border-blue-200">
                {college.code}
              </span>
              <Badge tone={college.is_active ? "green" : "neutral"}>
                {college.is_active ? "Active" : "Inactive"}
              </Badge>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-extrabold text-slate-900">
              {college.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
              {college.contact_person && (
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-slate-400" />
                  {college.contact_person}
                </span>
              )}
              {college.phone && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  {college.phone}
                </span>
              )}
              {(college.address || college.city) && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {[college.address, college.city].filter(Boolean).join(", ")}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-6 rounded-2xl bg-slate-50 px-5 py-3.5 border border-slate-200 shrink-0">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Products
              </p>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {configured.length}
              </p>
            </div>
            <div className="h-9 w-px bg-slate-200" />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                College Stock
              </p>
              <p className="text-2xl font-extrabold text-blue-700 tabular-nums">
                {formatNumber(totalUnits)}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {configured.length === 0 ? (
        <EmptyState
          icon={<PackagePlus className="h-6 w-6" />}
          title="No uniform products configured for this college"
          description="Assign shirts, pants, ties, blazers, socks, or complete uniform sets with college-specific pricing and size stock."
          action={
            catalog.length === 0 ? (
              <Link href="/admin/products">
                <Button>Add Products to Catalog First</Button>
              </Link>
            ) : (
              <Button onClick={openAssignNew}>
                <Plus className="h-4 w-4" />
                Assign First Product
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          {configured.map((cp) => {
            const rows = invByCp.get(cp.id) ?? [];
            const productTotal = rows.reduce((sum, r) => sum + r.quantity, 0);
            const catClass =
              CATEGORY_COLORS[cp.product?.category || "Other"] ?? CATEGORY_COLORS.Other;
            return (
              <Card key={cp.id} className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        {cp.product?.name}
                      </h3>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${catClass}`}
                      >
                        {cp.product?.category}
                      </span>
                      {!cp.is_active && <Badge tone="neutral">Hidden</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      College Price:{" "}
                      <span className="font-bold text-slate-900">
                        {formatCurrency(cp.selling_price)}
                      </span>{" "}
                      · Low-stock alert ≤ {cp.low_stock_threshold} · Total:{" "}
                      <span className="font-bold text-blue-700 tabular-nums">
                        {formatNumber(productTotal)} pcs
                      </span>
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => openEditCp(cp)}>
                    <Edit3 className="h-3.5 w-3.5" />
                    Configure Price / Sizes
                  </Button>
                </div>

                <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 xl:grid-cols-6 gap-2.5">
                  {rows.map((inv) => {
                    const isOut = inv.quantity <= 0;
                    const isLow = !isOut && inv.quantity <= inv.low_stock_threshold;
                    return (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => {
                          setAdjustTarget(inv);
                          setAdjustMode("restock");
                          setAdjustQty("10");
                          setAdjustNote("");
                        }}
                        className={`group rounded-xl border p-3 text-left transition-all cursor-pointer hover:shadow-sm ${
                          isOut
                            ? "border-rose-200 bg-rose-50/60 hover:border-rose-300"
                            : isLow
                            ? "border-amber-200 bg-amber-50/60 hover:border-amber-300"
                            : "border-slate-200 bg-slate-50/50 hover:border-blue-300 hover:bg-blue-50/40"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-700">
                            {displaySize(inv.size)}
                          </span>
                          <span className="text-[10px] font-semibold text-blue-700 opacity-0 group-hover:opacity-100 transition-opacity">
                            Edit
                          </span>
                        </div>
                        <p
                          className={`mt-1 text-xl font-extrabold tabular-nums ${
                            isOut
                              ? "text-rose-700"
                              : isLow
                              ? "text-amber-800"
                              : "text-slate-900"
                          }`}
                        >
                          {formatNumber(inv.quantity)}
                        </p>
                        <p className="text-[10px] font-medium text-slate-500">
                          {isOut ? "Out of stock" : isLow ? "Low stock" : "Available"}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Assign / Configure Product Modal */}
      <Modal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title={
          editingCp
            ? `Configure ${editingCp.product?.name} for ${college.code}`
            : `Assign Product to ${college.code}`
        }
        description="Independent pricing, size options, and starting stock for this college only."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveConfig} className="space-y-4">
          {!editingCp && (
            <Field label="Uniform Product" required>
              <Select
                value={selectedProductId}
                onChange={(e) => handleProductPick(e.target.value)}
                required
              >
                {unassignedProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.category})
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="College Selling Price" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                required
              />
            </Field>
            <Field label="Low-Stock Alert Threshold" required>
              <Input
                type="number"
                min="0"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                required
              />
            </Field>
          </div>

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={hasSizes}
              onChange={(e) => setHasSizes(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Track inventory separately by size
          </label>

          {hasSizes && (
            <Field
              label="Available Sizes (comma-separated)"
              required
              hint="Existing sizes with stock are always preserved safely."
            >
              <Input
                value={sizesText}
                onChange={(e) => setSizesText(e.target.value)}
                placeholder="S, M, L, XL, XXL"
                required
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSizesText(STANDARD_SIZES.join(", "))}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  S–XXL
                </button>
                <button
                  type="button"
                  onClick={() => setSizesText(NUMERIC_SHIRT_SIZES.join(", "))}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Shirts 36–46
                </button>
                <button
                  type="button"
                  onClick={() => setSizesText(NUMERIC_PANT_SIZES.join(", "))}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Pants 28–40
                </button>
              </div>
            </Field>
          )}

          {!editingCp && parsedSizes.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs font-bold text-slate-700 mb-2.5">
                Opening Stock Quantity (Optional)
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {parsedSizes.map((sz) => (
                  <Field key={sz} label={displaySize(sz)}>
                    <Input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={initialStockMap[sz] ?? ""}
                      onChange={(e) =>
                        setInitialStockMap((prev) => ({ ...prev, [sz]: e.target.value }))
                      }
                      className="h-9 text-center tabular-nums"
                    />
                  </Field>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Visible &amp; sellable to agents for this college
          </label>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button variant="outline" type="button" onClick={() => setConfigOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingConfig}>
              {editingCp ? "Save Configuration" : "Assign Product & Initialize Stock"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Restock / Adjust Stock Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={`Adjust Stock — ${adjustTarget?.product?.name}`}
        description={`${college.name} · Size: ${displaySize(adjustTarget?.size ?? "")} · Current: ${adjustTarget?.quantity ?? 0}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjustStock} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setAdjustMode("restock")}
              className={`rounded-lg py-2 text-xs font-bold transition-all cursor-pointer ${
                adjustMode === "restock"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500"
              }`}
            >
              Add / Remove (+/-)
            </button>
            <button
              type="button"
              onClick={() => {
                setAdjustMode("set");
                setAdjustQty(String(adjustTarget?.quantity ?? 0));
              }}
              className={`rounded-lg py-2 text-xs font-bold transition-all cursor-pointer ${
                adjustMode === "set"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500"
              }`}
            >
              Set Exact Count
            </button>
          </div>

          <Field
            label={adjustMode === "restock" ? "Quantity Change (use negative to deduct)" : "New Exact Quantity"}
            required
          >
            <Input
              type="number"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              className="text-lg font-bold tabular-nums h-12"
              required
            />
          </Field>

          <Field label="Reason / Note">
            <Input
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
              placeholder="e.g. New factory batch received"
            />
          </Field>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button variant="outline" type="button" onClick={() => setAdjustTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={adjusting}>
              Update Stock
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
