"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Boxes, Search, ShoppingBag } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  RealtimeBadge,
  Select,
  Skeleton,
} from "@/components/ui";
import { sortSizes } from "@/lib/constants";
import { displaySize, formatCurrency, formatNumber } from "@/lib/format";
import type { College, InventoryRow } from "@/lib/types";

interface GroupedProduct {
  key: string;
  collegeId: string;
  collegeCode: string;
  collegeName: string;
  productId: string;
  productName: string;
  category: string;
  price: number;
  sizes: InventoryRow[];
  total: number;
}

export default function AgentStockPage() {
  const [colleges, setColleges] = useState<College[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [collegeFilter, setCollegeFilter] = useState("");
  const [search, setSearch] = useState("");

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [colRes, invRes] = await Promise.all([
        supabase.from("colleges").select("*").eq("is_active", true).order("name"),
        supabase
          .from("inventory")
          .select(
            "*, college:colleges(id, name, code, is_active), product:products(id, name, category, sku, has_sizes, is_active), college_product:college_products(id, selling_price, has_sizes, is_active)"
          ),
      ]);
      const cols = (colRes.data as College[]) ?? [];
      setColleges(cols);
      setInventory((invRes.data as unknown as InventoryRow[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["inventory", "college_products"], loadData);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, GroupedProduct>();

    for (const r of inventory) {
      if (collegeFilter && r.college_id !== collegeFilter) continue;
      if (!r.college || !r.product) continue;
      if (r.college_product && !r.college_product.is_active) continue;
      if (q) {
        const hit =
          r.product.name.toLowerCase().includes(q) ||
          r.product.category.toLowerCase().includes(q) ||
          r.college.name.toLowerCase().includes(q) ||
          r.college.code.toLowerCase().includes(q);
        if (!hit) continue;
      }

      const key = `${r.college_id}::${r.product_id}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          collegeId: r.college_id,
          collegeCode: r.college.code,
          collegeName: r.college.name,
          productId: r.product_id,
          productName: r.product.name,
          category: r.product.category,
          price: Number(r.college_product?.selling_price ?? 0),
          sizes: [],
          total: 0,
        });
      }
      const g = map.get(key)!;
      g.sizes.push(r);
      g.total += r.quantity;
    }

    const list = [...map.values()];
    for (const g of list) {
      const order = sortSizes(g.sizes.map((s) => s.size));
      g.sizes.sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size));
    }
    return list.sort(
      (a, b) =>
        a.collegeName.localeCompare(b.collegeName) ||
        a.productName.localeCompare(b.productName)
    );
  }, [inventory, collegeFilter, search]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Live Stock Availability
          </h1>
          <p className="text-xs text-slate-500">Auto-updates whenever any sale is submitted</p>
        </div>
        <RealtimeBadge status={rtStatus} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search shirts, blazers, college..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10 h-11 text-base sm:text-sm"
          />
        </div>
        <Select
          value={collegeFilter}
          onChange={(e) => setCollegeFilter(e.target.value)}
          className="h-11 text-base sm:text-sm"
        >
          <option value="">All My Colleges</option>
          {colleges.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.name}
            </option>
          ))}
        </Select>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : grouped.length === 0 ? (
        <EmptyState
          icon={<Boxes className="h-6 w-6" />}
          title="No matching stock found"
          description="Try another college or search keyword."
        />
      ) : (
        <div className="space-y-3">
          {grouped.map((g) => (
            <Card key={g.key} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 border border-blue-200">
                    {g.collegeCode}
                  </span>
                  <h3 className="mt-1.5 text-base font-bold text-slate-900">
                    {g.productName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {g.category} · {formatCurrency(g.price)}
                  </p>
                </div>
                <Badge tone={g.total <= 0 ? "red" : g.total <= 10 ? "amber" : "green"}>
                  {formatNumber(g.total)} pcs
                </Badge>
              </div>

              <div className="flex flex-wrap gap-2">
                {g.sizes.map((s) => {
                  const isOut = s.quantity <= 0;
                  const isLow = !isOut && s.quantity <= s.low_stock_threshold;
                  return (
                    <div
                      key={s.id}
                      className={`rounded-xl border px-3 py-1.5 text-center min-w-[60px] ${
                        isOut
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : isLow
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-slate-200 bg-slate-50 text-slate-900"
                      }`}
                    >
                      <p className="text-[10px] font-bold uppercase text-slate-500">
                        {displaySize(s.size)}
                      </p>
                      <p className="text-sm font-extrabold tabular-nums">{s.quantity}</p>
                    </div>
                  );
                })}
              </div>

              {g.total > 0 && (
                <Link href={`/agent/sell?college=${g.collegeId}`} className="block pt-1">
                  <Button variant="outline" size="sm" className="w-full h-10">
                    <ShoppingBag className="h-3.5 w-3.5" />
                    Sell from {g.collegeCode}
                  </Button>
                </Link>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
