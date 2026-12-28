"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  ShoppingBag,
  Building2,
  ArrowRight,
  Boxes,
  History,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/components/providers/AuthProvider";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  RealtimeBadge,
  Skeleton,
} from "@/components/ui";
import { formatCurrency, formatNumber, formatRelativeDay } from "@/lib/format";
import type { College, InventoryRow, SaleRecord } from "@/lib/types";

export default function AgentHomePage() {
  const { profile } = useAuth();
  const [colleges, setColleges] = useState<College[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [colRes, invRes, salesRes] = await Promise.all([
        supabase.from("colleges").select("*").eq("is_active", true).order("name"),
        supabase.from("inventory").select("id, college_id, product_id, college_product_id, size, quantity, low_stock_threshold, updated_at"),
        supabase
          .from("sales")
          .select("*, college:colleges(id, name, code), product:products(id, name, category)")
          .order("sold_at", { ascending: false })
          .limit(30),
      ]);
      setColleges((colRes.data as College[]) ?? []);
      setInventory((invRes.data as unknown as InventoryRow[]) ?? []);
      setSales((salesRes.data as unknown as SaleRecord[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["inventory", "sales", "colleges"], loadData);

  const todayStats = useMemo(() => {
    const today = format(new Date(), "yyyy-MM-dd");
    const todays = sales.filter((s) => format(new Date(s.sold_at), "yyyy-MM-dd") === today);
    return {
      orders: todays.length,
      units: todays.reduce((a, b) => a + b.quantity, 0),
      revenue: todays.reduce((a, b) => a + Number(b.total_amount), 0),
    };
  }, [sales]);

  const collegeStock = useMemo(() => {
    const map = new Map<string, { units: number; low: number }>();
    for (const r of inventory) {
      const cur = map.get(r.college_id) ?? { units: 0, low: 0 };
      cur.units += r.quantity;
      if (r.quantity <= r.low_stock_threshold) cur.low += 1;
      map.set(r.college_id, cur);
    }
    return map;
  }, [inventory]);

  return (
    <div className="space-y-5">
      {/* Greeting & Realtime badge */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Field Sales Console
          </p>
          <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-900">
            Hello, {profile?.full_name?.split(" ")[0] || "Agent"}
          </h1>
        </div>
        <RealtimeBadge status={rtStatus} />
      </div>

      {/* Today's performance card + giant primary CTA */}
      <Card className="bg-slate-900 border-slate-900 text-white p-5 space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-400">Today&apos;s Sales</p>
            <p className="mt-1 text-3xl font-extrabold tabular-nums tracking-tight">
              {formatCurrency(todayStats.revenue)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold tabular-nums text-emerald-400">
              {todayStats.orders} sale{todayStats.orders === 1 ? "" : "s"}
            </p>
            <p className="text-xs text-slate-400 tabular-nums">
              {formatNumber(todayStats.units)} units sold
            </p>
          </div>
        </div>

        <Link href="/agent/sell" className="block">
          <Button
            size="lg"
            className="w-full h-14 text-base bg-blue-600 hover:bg-blue-500 rounded-2xl shadow-lg"
          >
            <ShoppingBag className="h-5 w-5" />
            Record New Sale
            <ArrowRight className="h-5 w-5 ml-auto" />
          </Button>
        </Link>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Link href="/agent/stock">
            <button
              type="button"
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <Boxes className="h-4 w-4" />
              Check Live Stock
            </button>
          </Link>
          <Link href="/agent/history">
            <button
              type="button"
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <History className="h-4 w-4" />
              My History
            </button>
          </Link>
        </div>
      </Card>

      {/* Accessible colleges list */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Your Colleges</h2>
          <Badge tone="blue">{colleges.length}</Badge>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : colleges.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="No colleges assigned yet"
            description="Ask the Admin to assign your account to one or more colleges so you can check stock and record sales."
          />
        ) : (
          <div className="space-y-2.5">
            {colleges.map((c) => {
              const st = collegeStock.get(c.id) ?? { units: 0, low: 0 };
              return (
                <Link
                  key={c.id}
                  href={`/agent/sell?college=${c.id}`}
                  className="block rounded-2xl border border-slate-200 bg-white p-4 active:scale-[0.99] transition-all hover:border-blue-300"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 border border-blue-200">
                          {c.code}
                        </span>
                        {st.low > 0 && <Badge tone="amber">{st.low} low</Badge>}
                      </div>
                      <h3 className="mt-1.5 text-base font-bold text-slate-900 truncate">
                        {c.name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatNumber(st.units)} uniform units available
                      </p>
                    </div>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                      <ArrowRight className="h-5 w-5" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent sales */}
      {sales.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Recent Submissions</h2>
            <Link href="/agent/history" className="text-xs font-semibold text-blue-700 hover:underline">
              See all
            </Link>
          </div>
          <Card className="divide-y divide-slate-100">
            {sales.slice(0, 4).map((s) => (
              <div key={s.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {s.product?.name} × {s.quantity}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {s.college?.code} · {formatRelativeDay(s.sold_at)}
                  </p>
                </div>
                <p className="text-sm font-extrabold text-emerald-700 tabular-nums shrink-0">
                  {formatCurrency(s.total_amount)}
                </p>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
