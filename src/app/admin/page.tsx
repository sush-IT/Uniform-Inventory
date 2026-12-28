"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format, subDays } from "date-fns";
import {
  Building2,
  Shirt,
  Boxes,
  IndianRupee,
  Users,
  AlertTriangle,
  ArrowUpRight,
  FileSpreadsheet,
  RefreshCw,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import {
  Badge,
  Button,
  Card,
  PageHeader,
  RealtimeBadge,
  Skeleton,
  StatCard,
} from "@/components/ui";
import {
  AgentSalesChart,
  CollegeSalesChart,
  SalesTrendChart,
  type GroupMetric,
  type TrendPoint,
} from "@/components/admin/DashboardCharts";
import {
  displaySize,
  formatCurrency,
  formatNumber,
  formatRelativeDay,
} from "@/lib/format";
import type { InventoryRow, SaleRecord } from "@/lib/types";

interface DashboardState {
  totalColleges: number;
  totalProducts: number;
  activeAgents: number;
  inventory: InventoryRow[];
  sales: SaleRecord[];
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardState>({
    totalColleges: 0,
    totalProducts: 0,
    activeAgents: 0,
    inventory: [],
    sales: [],
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchDashboard = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const supabase = createClient();
      const [colRes, prodRes, agentRes, invRes, salesRes] = await Promise.all([
        supabase.from("colleges").select("id", { count: "exact", head: true }).eq("is_active", true),
        supabase.from("products").select("id", { count: "exact", head: true }).eq("is_active", true),
        supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("role", "agent")
          .eq("is_active", true),
        supabase
          .from("inventory")
          .select(
            "id, college_id, product_id, college_product_id, size, quantity, low_stock_threshold, updated_at, college:colleges(id, name, code, is_active), product:products(id, name, category, sku, has_sizes, is_active)"
          )
          .order("quantity", { ascending: true }),
        supabase
          .from("sales")
          .select(
            "id, transaction_code, idempotency_key, college_id, product_id, college_product_id, agent_id, size, quantity, unit_price, total_amount, notes, sold_at, created_at, college:colleges(id, name, code), product:products(id, name, category), agent:profiles(id, full_name, email)"
          )
          .order("sold_at", { ascending: false })
          .limit(500),
      ]);

      setData({
        totalColleges: colRes.count ?? 0,
        totalProducts: prodRes.count ?? 0,
        activeAgents: agentRes.count ?? 0,
        inventory: (invRes.data as unknown as InventoryRow[]) ?? [],
        sales: (salesRes.data as unknown as SaleRecord[]) ?? [],
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const rtStatus = useRealtimeTables(
    ["inventory", "sales", "colleges", "products", "college_products"],
    () => fetchDashboard(true)
  );

  const metrics = useMemo(() => {
    const totalStock = data.inventory.reduce((sum, r) => sum + r.quantity, 0);
    const lowStockItems = data.inventory.filter(
      (r) => r.quantity <= r.low_stock_threshold
    );
    const outOfStockCount = data.inventory.filter((r) => r.quantity <= 0).length;

    const totalRevenue = data.sales.reduce((sum, s) => sum + Number(s.total_amount), 0);
    const totalUnitsSold = data.sales.reduce((sum, s) => sum + s.quantity, 0);

    const todayStr = format(new Date(), "yyyy-MM-dd");
    const todayRevenue = data.sales
      .filter((s) => format(new Date(s.sold_at), "yyyy-MM-dd") === todayStr)
      .reduce((sum, s) => sum + Number(s.total_amount), 0);

    // 14-day trend
    const trendMap = new Map<string, TrendPoint>();
    for (let i = 13; i >= 0; i--) {
      const d = subDays(new Date(), i);
      trendMap.set(format(d, "yyyy-MM-dd"), {
        date: format(d, "dd MMM"),
        revenue: 0,
        units: 0,
      });
    }
    for (const s of data.sales) {
      const key = format(new Date(s.sold_at), "yyyy-MM-dd");
      const entry = trendMap.get(key);
      if (entry) {
        entry.revenue += Number(s.total_amount);
        entry.units += s.quantity;
      }
    }

    // College-wise sales
    const collegeMap = new Map<string, GroupMetric>();
    for (const s of data.sales) {
      const label = s.college?.code || s.college?.name || "Unknown";
      if (!collegeMap.has(label)) {
        collegeMap.set(label, { name: label, revenue: 0, units: 0, orders: 0 });
      }
      const m = collegeMap.get(label)!;
      m.revenue += Number(s.total_amount);
      m.units += s.quantity;
      m.orders += 1;
    }

    // Agent-wise sales
    const agentMap = new Map<string, GroupMetric>();
    for (const s of data.sales) {
      const label = s.agent?.full_name || "Unknown";
      if (!agentMap.has(label)) {
        agentMap.set(label, { name: label, revenue: 0, units: 0, orders: 0 });
      }
      const m = agentMap.get(label)!;
      m.revenue += Number(s.total_amount);
      m.units += s.quantity;
      m.orders += 1;
    }

    // College stock availability summary
    const stockByCollege = new Map<string, { id: string; name: string; code: string; units: number; low: number }>();
    for (const r of data.inventory) {
      if (!r.college) continue;
      if (!stockByCollege.has(r.college_id)) {
        stockByCollege.set(r.college_id, {
          id: r.college_id,
          name: r.college.name,
          code: r.college.code,
          units: 0,
          low: 0,
        });
      }
      const item = stockByCollege.get(r.college_id)!;
      item.units += r.quantity;
      if (r.quantity <= r.low_stock_threshold) item.low += 1;
    }

    return {
      totalStock,
      lowStockItems,
      outOfStockCount,
      totalRevenue,
      totalUnitsSold,
      todayRevenue,
      trend: [...trendMap.values()],
      byCollege: [...collegeMap.values()].sort((a, b) => b.revenue - a.revenue),
      byAgent: [...agentMap.values()].sort((a, b) => b.revenue - a.revenue),
      stockByCollege: [...stockByCollege.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations Dashboard"
        description="Real-time overview of college-wise uniform stock, sales performance, and active agents."
        actions={
          <>
            <RealtimeBadge status={rtStatus} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchDashboard(true)}
              loading={refreshing}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Link href="/admin/reports">
              <Button size="sm">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export Excel
              </Button>
            </Link>
          </>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          <StatCard
            label="Total Colleges"
            value={formatNumber(data.totalColleges)}
            subtext="Active supply accounts"
            icon={<Building2 className="h-5 w-5" />}
            tone="blue"
          />
          <StatCard
            label="Products"
            value={formatNumber(data.totalProducts)}
            subtext="Catalog items"
            icon={<Shirt className="h-5 w-5" />}
            tone="violet"
          />
          <StatCard
            label="Available Stock"
            value={formatNumber(metrics.totalStock)}
            subtext={`${metrics.outOfStockCount} out · ${metrics.lowStockItems.length} alert(s)`}
            icon={<Boxes className="h-5 w-5" />}
            tone={metrics.outOfStockCount > 0 ? "amber" : "green"}
          />
          <StatCard
            label="Total Sales"
            value={formatCurrency(metrics.totalRevenue)}
            subtext={`Today: ${formatCurrency(metrics.todayRevenue)} · ${formatNumber(metrics.totalUnitsSold)} pcs`}
            icon={<IndianRupee className="h-5 w-5" />}
            tone="green"
          />
          <StatCard
            label="Active Agents"
            value={formatNumber(data.activeAgents)}
            subtext="Field sales accounts"
            icon={<Users className="h-5 w-5" />}
            tone="slate"
          />
        </div>
      )}

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SalesTrendChart data={metrics.trend} />
        <CollegeSalesChart data={metrics.byCollege} />
      </div>

      {/* Middle row: Agent performance + College stock availability */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2">
          <AgentSalesChart data={metrics.byAgent} />
        </div>
        <Card className="lg:col-span-3 p-5 flex flex-col">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Stock Availability by College</h3>
              <p className="text-xs text-slate-500">Independent live stock balances</p>
            </div>
            <Link
              href="/admin/inventory"
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
            >
              Manage Stock <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {metrics.stockByCollege.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-xs text-slate-400">
              Assign products to a college to monitor live stock levels.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {metrics.stockByCollege.map((c) => (
                <Link
                  key={c.id}
                  href={`/admin/colleges/${c.id}`}
                  className="group rounded-xl border border-slate-200 p-3.5 hover:border-blue-300 hover:bg-blue-50/30 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-blue-700">{c.code}</p>
                      <p className="truncate text-sm font-semibold text-slate-900 mt-0.5">
                        {c.name}
                      </p>
                    </div>
                    <Badge tone={c.low > 0 ? "amber" : "green"}>
                      {c.low > 0 ? `${c.low} low` : "Healthy"}
                    </Badge>
                  </div>
                  <p className="mt-2.5 text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatNumber(c.units)}{" "}
                    <span className="text-xs font-medium text-slate-500">units available</span>
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom row: Low-stock alerts + Recent sales */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        <Card className="xl:col-span-2 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h3 className="text-sm font-bold text-slate-900">Low-Stock Alerts</h3>
            </div>
            <Badge tone={metrics.lowStockItems.length > 0 ? "amber" : "green"}>
              {metrics.lowStockItems.length}
            </Badge>
          </div>
          {metrics.lowStockItems.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              All configured uniform stock levels are above threshold.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto pr-1">
              {metrics.lowStockItems.slice(0, 12).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {item.product?.name}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {item.college?.name} · Size {displaySize(item.size)}
                    </p>
                  </div>
                  <Badge tone={item.quantity === 0 ? "red" : "amber"}>
                    {item.quantity === 0 ? "Out (0)" : `${item.quantity} left`}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-3 p-5 overflow-hidden">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Recent Sales Transactions</h3>
              <p className="text-xs text-slate-500">Updates automatically when agents submit sales</p>
            </div>
            <Link
              href="/admin/sales"
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
            >
              View All <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.sales.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              No sales recorded yet. Transactions submitted by agents appear here instantly.
            </p>
          ) : (
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-left text-sm min-w-[540px]">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="pb-2.5 font-semibold">Txn / Time</th>
                    <th className="pb-2.5 font-semibold">College</th>
                    <th className="pb-2.5 font-semibold">Product</th>
                    <th className="pb-2.5 font-semibold">Agent</th>
                    <th className="pb-2.5 font-semibold text-right">Qty</th>
                    <th className="pb-2.5 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.sales.slice(0, 8).map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 pr-3">
                        <p className="font-mono text-xs font-semibold text-slate-800">
                          {s.transaction_code}
                        </p>
                        <p className="text-[11px] text-slate-500">{formatRelativeDay(s.sold_at)}</p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-medium text-slate-900">{s.college?.code}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="text-slate-900 font-medium truncate max-w-[160px]">
                          {s.product?.name}
                        </p>
                        <p className="text-[11px] text-slate-500">Size: {displaySize(s.size)}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 truncate max-w-[120px]">
                        {s.agent?.full_name}
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums text-slate-800">
                        {s.quantity}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-bold tabular-nums text-emerald-700">
                        {formatCurrency(s.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
