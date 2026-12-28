"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { isToday, isThisWeek, isThisMonth } from "date-fns";
import {
  ReceiptText,
  Search,
  FileSpreadsheet,
  X,
  Download,
  Mail,
  ExternalLink,
  TrendingUp,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import { useToast } from "@/components/providers/ToastProvider";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  RealtimeBadge,
  Select,
  Skeleton,
} from "@/components/ui";
import { EMAIL_STATUS_META, PAYMENT_STATUS_META } from "@/lib/constants";
import {
  displaySize,
  formatCurrency,
  formatDateTime,
  formatNumber,
} from "@/lib/format";
import {
  PAYMENT_METHODS,
  type College,
  type Product,
  type Profile,
  type SaleInvoice,
  type SaleRecord,
} from "@/lib/types";

export default function AdminSalesHistoryPage() {
  const toast = useToast();
  const [tab, setTab] = useState<"invoices" | "lines">("invoices");
  const [invoices, setInvoices] = useState<SaleInvoice[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [agents, setAgents] = useState<Profile[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [productId, setProductId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [resendingId, setResendingId] = useState<string | null>(null);

  const loadFilters = useCallback(async () => {
    const supabase = createClient();
    const [colRes, agRes, prodRes] = await Promise.all([
      supabase.from("colleges").select("*").order("name"),
      supabase.from("profiles").select("*").order("full_name"),
      supabase.from("products").select("*").order("name"),
    ]);
    setColleges((colRes.data as College[]) ?? []);
    setAgents((agRes.data as Profile[]) ?? []);
    setProducts((prodRes.data as Product[]) ?? []);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();

      let invQuery = supabase
        .from("sale_invoices")
        .select(
          "*, college:colleges(id, name, code), agent:profiles(id, full_name, email)"
        )
        .order("sold_at", { ascending: false })
        .limit(1000);

      let lineQuery = supabase
        .from("sales")
        .select(
          "*, college:colleges(id, name, code), product:products(id, name, category), agent:profiles(id, full_name, email)"
        )
        .order("sold_at", { ascending: false })
        .limit(1000);

      if (collegeId) {
        invQuery = invQuery.eq("college_id", collegeId);
        lineQuery = lineQuery.eq("college_id", collegeId);
      }
      if (agentId) {
        invQuery = invQuery.eq("agent_id", agentId);
        lineQuery = lineQuery.eq("agent_id", agentId);
      }
      if (productId) {
        lineQuery = lineQuery.eq("product_id", productId);
      }
      if (paymentMethod) {
        invQuery = invQuery.eq("payment_method", paymentMethod);
      }
      if (fromDate) {
        invQuery = invQuery.gte("sold_at", `${fromDate}T00:00:00.000Z`);
        lineQuery = lineQuery.gte("sold_at", `${fromDate}T00:00:00.000Z`);
      }
      if (toDate) {
        invQuery = invQuery.lte("sold_at", `${toDate}T23:59:59.999Z`);
        lineQuery = lineQuery.lte("sold_at", `${toDate}T23:59:59.999Z`);
      }

      const [invRes, lineRes] = await Promise.all([invQuery, lineQuery]);
      setInvoices((invRes.data as unknown as SaleInvoice[]) ?? []);
      setSales((lineRes.data as unknown as SaleRecord[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, [collegeId, agentId, productId, paymentMethod, fromDate, toDate]);

  useEffect(() => {
    loadFilters();
  }, [loadFilters]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["sale_invoices", "sales", "email_logs"], loadData);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        inv.receipt_number.toLowerCase().includes(q) ||
        inv.student_name.toLowerCase().includes(q) ||
        (inv.student_email || "").toLowerCase().includes(q) ||
        (inv.college?.name || "").toLowerCase().includes(q) ||
        (inv.agent?.full_name || "").toLowerCase().includes(q)
    );
  }, [invoices, search]);

  const filteredLines = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sales;
    return sales.filter(
      (s) =>
        s.transaction_code.toLowerCase().includes(q) ||
        (s.college?.name || "").toLowerCase().includes(q) ||
        (s.agent?.full_name || "").toLowerCase().includes(q) ||
        (s.product?.name || "").toLowerCase().includes(q)
    );
  }, [sales, search]);

  const analytics = useMemo(() => {
    let daily = 0;
    let weekly = 0;
    let monthly = 0;
    let total = 0;
    const byProd = new Map<string, { name: string; qty: number; revenue: number }>();

    for (const s of sales) {
      const dt = new Date(s.sold_at);
      const amt = Number(s.total_amount);
      total += amt;
      if (isToday(dt)) daily += amt;
      if (isThisWeek(dt)) weekly += amt;
      if (isThisMonth(dt)) monthly += amt;

      const key = s.product_id;
      const cur = byProd.get(key) ?? {
        name: s.product?.name || "Uniform",
        qty: 0,
        revenue: 0,
      };
      cur.qty += s.quantity;
      cur.revenue += amt;
      byProd.set(key, cur);
    }

    const bestSelling = [...byProd.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
    const failedEmails = invoices.filter(
      (i) => i.email_status === "failed" || i.email_status === "not_configured"
    ).length;

    return { daily, weekly, monthly, total, bestSelling, failedEmails };
  }, [sales, invoices]);

  const handleResendEmail = async (inv: SaleInvoice) => {
    if (!inv.student_email) {
      toast.info("No email address", "Open the receipt page to specify a recipient email.");
      return;
    }
    setResendingId(inv.id);
    try {
      const res = await fetch(`/api/receipts/${inv.id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok && data.status === "sent") {
        toast.success("Receipt emailed!", `Delivered to ${inv.student_email}.`);
      } else {
        toast.error("Email failed", data.error || "Check RESEND_API_KEY configuration.");
      }
      await loadData();
    } finally {
      setResendingId(null);
    }
  };

  const hasFilters = Boolean(
    search || collegeId || agentId || productId || paymentMethod || fromDate || toDate
  );

  const exportUrl = useMemo(() => {
    const sp = new URLSearchParams();
    if (collegeId) sp.set("college_id", collegeId);
    if (agentId) sp.set("agent_id", agentId);
    if (productId) sp.set("product_id", productId);
    if (fromDate) sp.set("from", fromDate);
    if (toDate) sp.set("to", toDate);
    const qs = sp.toString();
    return `/api/export/sales${qs ? `?${qs}` : ""}`;
  }, [collegeId, agentId, productId, fromDate, toDate]);

  const clearFilters = () => {
    setSearch("");
    setCollegeId("");
    setAgentId("");
    setProductId("");
    setPaymentMethod("");
    setFromDate("");
    setToDate("");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales History & Receipts"
        description="Track daily/weekly/monthly revenue, best-selling uniforms, PDF receipts, and Resend email delivery."
        actions={
          <>
            <RealtimeBadge status={rtStatus} />
            <a href={exportUrl}>
              <Button size="sm">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export Excel
              </Button>
            </a>
          </>
        }
      />

      {/* Revenue KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Today Revenue
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
            {formatCurrency(analytics.daily)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            This Week
          </p>
          <p className="mt-1 text-xl font-extrabold text-blue-700 tabular-nums">
            {formatCurrency(analytics.weekly)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            This Month
          </p>
          <p className="mt-1 text-xl font-extrabold text-emerald-700 tabular-nums">
            {formatCurrency(analytics.monthly)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Email Alerts
          </p>
          <p
            className={`mt-1 text-xl font-extrabold tabular-nums ${
              analytics.failedEmails > 0 ? "text-amber-700" : "text-emerald-700"
            }`}
          >
            {analytics.failedEmails} pending/failed
          </p>
        </Card>
      </div>

      {/* Best-selling products strip */}
      {analytics.bestSelling.length > 0 && (
        <Card className="p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2.5">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-600" /> Best-Selling Uniforms
          </p>
          <div className="flex flex-wrap gap-2">
            {analytics.bestSelling.map((p) => (
              <div
                key={p.name}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
              >
                <span className="font-bold text-slate-900">{p.name}</span>
                <span className="ml-2 text-blue-700 font-semibold tabular-nums">
                  {p.qty} pcs
                </span>
                <span className="ml-1.5 text-slate-500 tabular-nums">
                  ({formatCurrency(p.revenue)})
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search receipt #, student, email, college..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={collegeId} onChange={(e) => setCollegeId(e.target.value)}>
            <option value="">All Colleges</option>
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
          <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">All Agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.full_name}
              </option>
            ))}
          </Select>
          <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
            <option value="">All Payments</option>
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </Select>
          <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">All Products (Line Items)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>From:</span>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            <span>To:</span>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab("invoices")}
              className={`rounded-md px-3 py-1.5 cursor-pointer ${
                tab === "invoices" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
              }`}
            >
              Receipts ({filteredInvoices.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("lines")}
              className={`rounded-md px-3 py-1.5 cursor-pointer ${
                tab === "lines" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
              }`}
            >
              Item Ledger ({filteredLines.length})
            </button>
          </div>
        </div>
      </Card>

      {loading ? (
        <Skeleton className="h-80" />
      ) : tab === "invoices" ? (
        filteredInvoices.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="h-6 w-6" />}
            title="No POS receipts yet"
            description="When agents submit bills from the POS Billing screen, receipts, PDF links, and Resend email statuses appear here."
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[980px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3.5 font-semibold">Receipt #</th>
                    <th className="px-4 py-3.5 font-semibold">Student</th>
                    <th className="px-4 py-3.5 font-semibold">College</th>
                    <th className="px-4 py-3.5 font-semibold">Agent</th>
                    <th className="px-4 py-3.5 font-semibold">Payment</th>
                    <th className="px-4 py-3.5 font-semibold text-right">Total</th>
                    <th className="px-4 py-3.5 font-semibold">Email Status</th>
                    <th className="px-4 py-3.5 font-semibold">Date</th>
                    <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => {
                    const em = EMAIL_STATUS_META[inv.email_status] ?? EMAIL_STATUS_META.skipped;
                    const pm = PAYMENT_STATUS_META[inv.payment_status] ?? PAYMENT_STATUS_META.Paid;
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3 font-mono text-xs font-bold text-slate-900">
                          {inv.receipt_number}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{inv.student_name}</p>
                          <p className="text-xs text-slate-500">
                            {inv.student_email || inv.student_phone}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone="blue">{inv.college?.code}</Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{inv.agent?.full_name}</td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-semibold text-slate-800">{inv.payment_method}</p>
                          <Badge tone={pm.tone} className="mt-0.5">{pm.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold tabular-nums text-emerald-700">
                          {formatCurrency(inv.grand_total)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={em.tone}>{em.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(inv.sold_at)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Link href={`/receipt/${inv.id}`}>
                              <Button variant="outline" size="sm" title="View / Print Receipt">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Button>
                            </Link>
                            <a href={`/api/receipts/${inv.id}/pdf?download=1`}>
                              <Button variant="outline" size="sm" title="Download PDF">
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                            </a>
                            <Button
                              variant="outline"
                              size="sm"
                              loading={resendingId === inv.id}
                              onClick={() => handleResendEmail(inv)}
                              title="Resend / Retry Email Receipt"
                            >
                              <Mail className="h-3.5 w-3.5" />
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
        )
      ) : filteredLines.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="h-6 w-6" />}
          title="No sales line items found"
          description="Try broadening your filters."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[880px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3.5 font-semibold">Transaction ID</th>
                  <th className="px-4 py-3.5 font-semibold">College</th>
                  <th className="px-4 py-3.5 font-semibold">Agent</th>
                  <th className="px-4 py-3.5 font-semibold">Product</th>
                  <th className="px-4 py-3.5 font-semibold text-center">Size</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Qty</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Unit Price</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Total</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Date &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLines.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">
                      {s.invoice_id ? (
                        <Link
                          href={`/receipt/${s.invoice_id}`}
                          className="text-blue-700 hover:underline"
                        >
                          {s.transaction_code}
                        </Link>
                      ) : (
                        s.transaction_code
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{s.college?.name}</p>
                      <p className="text-[11px] font-bold text-blue-700">{s.college?.code}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{s.agent?.full_name}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{s.product?.name}</p>
                      <p className="text-[11px] text-slate-500">{s.product?.category}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge tone="neutral">{displaySize(s.size)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                      {formatNumber(s.quantity)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                      {formatCurrency(s.unit_price)}
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold tabular-nums text-emerald-700">
                      {formatCurrency(s.total_amount)}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(s.sold_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
