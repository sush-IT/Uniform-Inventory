"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Shirt, Search, Edit3, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { productSchema } from "@/lib/validation";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import { useToast } from "@/components/providers/ToastProvider";
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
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
import {
  CATEGORY_COLORS,
  NUMERIC_PANT_SIZES,
  NUMERIC_SHIRT_SIZES,
  STANDARD_SIZES,
} from "@/lib/constants";
import { extractErrorMessage, formatCurrency } from "@/lib/format";
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from "@/lib/types";

const emptyProduct = {
  name: "",
  category: "Shirt" as ProductCategory,
  sku: "",
  description: "",
  base_price: "0",
  has_sizes: true,
  sizesText: STANDARD_SIZES.join(", "),
  is_active: true,
};

export default function AdminProductsPage() {
  const toast = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [collegeCounts, setCollegeCounts] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyProduct);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [prodRes, cpRes] = await Promise.all([
        supabase.from("products").select("*").order("category").order("name"),
        supabase.from("college_products").select("product_id"),
      ]);
      setProducts((prodRes.data as Product[]) ?? []);

      const map = new Map<string, number>();
      for (const cp of cpRes.data ?? []) {
        map.set(cp.product_id, (map.get(cp.product_id) ?? 0) + 1);
      }
      setCollegeCounts(map);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["products", "college_products"], loadData);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyProduct);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      category: p.category,
      sku: p.sku ?? "",
      description: p.description ?? "",
      base_price: String(p.base_price),
      has_sizes: p.has_sizes,
      sizesText: (p.default_sizes ?? []).join(", "),
      is_active: p.is_active,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const sizesArray = form.has_sizes
      ? Array.from(
          new Set(
            form.sizesText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          )
        )
      : [];

    if (form.has_sizes && sizesArray.length === 0) {
      setFormError("Provide at least one default size when sizes are enabled.");
      return;
    }

    const parsed = productSchema.safeParse({
      name: form.name,
      category: form.category,
      sku: form.sku,
      description: form.description,
      base_price: form.base_price,
      has_sizes: form.has_sizes,
      default_sizes: sizesArray,
      is_active: form.is_active,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || "Invalid product details.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        name: parsed.data.name,
        category: parsed.data.category,
        sku: parsed.data.sku || null,
        description: parsed.data.description || null,
        base_price: parsed.data.base_price,
        has_sizes: parsed.data.has_sizes,
        default_sizes: parsed.data.default_sizes,
        is_active: parsed.data.is_active,
      };

      if (editing) {
        const { error } = await supabase.from("products").update(payload).eq("id", editing.id);
        if (error) throw error;
        toast.success("Product updated", `${payload.name} saved.`);
      } else {
        const { error } = await supabase.from("products").insert(payload);
        if (error) throw error;
        toast.success("Product created", `Now assign ${payload.name} to colleges to track stock.`);
      }

      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("delete_product_safe", {
        p_product_id: deleteTarget.id,
      });
      if (error) throw error;
      toast.success("Product deleted", `${deleteTarget.name} removed from catalog.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      toast.error("Cannot delete product", extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Uniform Products"
        description="Maintain the master catalog of shirts, pants, ties, blazers, coats, socks, and uniform sets."
        actions={
          <>
            <RealtimeBadge status={rtStatus} />
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Product
            </Button>
          </>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search products by name, category, or SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="sm:w-56"
        >
          <option value="">All Categories</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>

      {loading ? (
        <Skeleton className="h-72" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Shirt className="h-6 w-6" />}
          title={search || categoryFilter ? "No products match filters" : "No uniform products yet"}
          description="Add shirts, pants, ties, blazers, socks, or complete uniform sets, then configure them independently per college."
          action={
            !search && !categoryFilter && (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add First Product
              </Button>
            )
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3.5 font-semibold">Product</th>
                  <th className="px-4 py-3.5 font-semibold">Category</th>
                  <th className="px-4 py-3.5 font-semibold">Default Sizes</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Base Price</th>
                  <th className="px-4 py-3.5 font-semibold text-center">Colleges</th>
                  <th className="px-4 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => {
                  const catClass = CATEGORY_COLORS[p.category] ?? CATEGORY_COLORS.Other;
                  const count = collegeCounts.get(p.id) ?? 0;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {p.sku || "No SKU"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${catClass}`}
                        >
                          {p.category}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        {p.has_sizes ? (
                          <div className="flex flex-wrap gap-1">
                            {p.default_sizes.slice(0, 6).map((s) => (
                              <span
                                key={s}
                                className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                              >
                                {s}
                              </span>
                            ))}
                            {p.default_sizes.length > 6 && (
                              <span className="text-[11px] text-slate-500">
                                +{p.default_sizes.length - 6}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">Standard (No sizes)</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatCurrency(p.base_price)}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <Badge tone={count > 0 ? "blue" : "neutral"}>{count}</Badge>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge tone={p.is_active ? "green" : "neutral"}>
                          {p.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDeleteTarget(p)}
                            className="text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Product" : "Add Uniform Product"}
        description="Each college can override price and available sizes independently."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <Field label="Product Name" required>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. White Full-Sleeve Shirt"
              required
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Category" required>
              <Select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value as ProductCategory }))
                }
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Default Base Price" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.base_price}
                onChange={(e) => setForm((f) => ({ ...f, base_price: e.target.value }))}
                required
              />
            </Field>
          </div>

          <Field label="SKU / Code (Optional)">
            <Input
              value={form.sku}
              onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
              placeholder="e.g. UNI-SHIRT-01"
            />
          </Field>

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.has_sizes}
              onChange={(e) => setForm((f) => ({ ...f, has_sizes: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Product has sizes (e.g. S, M, L, XL, XXL)
          </label>

          {form.has_sizes && (
            <Field label="Default Sizes (comma-separated)" required>
              <Input
                value={form.sizesText}
                onChange={(e) => setForm((f) => ({ ...f, sizesText: e.target.value }))}
                placeholder="S, M, L, XL, XXL"
                required
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({ ...f, sizesText: STANDARD_SIZES.join(", ") }))
                  }
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  S–XXL
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({ ...f, sizesText: NUMERIC_SHIRT_SIZES.join(", ") }))
                  }
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Shirts 36–46
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({ ...f, sizesText: NUMERIC_PANT_SIZES.join(", ") }))
                  }
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Pants 28–40
                </button>
              </div>
            </Field>
          )}

          <Field label="Description">
            <Textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Fabric specs, stitching notes, or fitting guidelines..."
            />
          </Field>

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Active in catalog
          </label>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Save Changes" : "Create Product"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Product?"
        message={`Delete "${deleteTarget?.name}"? Products with existing sales history cannot be deleted and should be deactivated instead.`}
      />
    </div>
  );
}
