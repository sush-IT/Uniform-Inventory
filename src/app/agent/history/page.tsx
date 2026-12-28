"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { History, Search, Download, Mail, ExternalLink } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import { useToast } from "@/components/providers/ToastProvider";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  RealtimeBadge,
  Select,
  Skeleton,
} from "@/components/ui";
import { EMAIL_STATUS_META } from "@/lib/constants";
import {
  displaySize,
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatRelativeDay,
} from "@/lib/format";
import type { College, SaleInvoice, SaleRecord } from "@/lib/types";

export default function AgentHistoryPage() {
  const toast = useToast();
  const [invoices, setInvoices] = useState<SaleInvoice[]>([]);
  const [legacySales, setLegacySales] = useState<SaleRecord[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [loading, setLoading] = useState(true);
  const [collegeFilter, setCollegeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedLegacy, setSelectedLegacy] = useState<SaleRecord | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [colRes, invRes, legRes] = await Promise.all([
        supabase.from("colleges").select("*").eq("is_active", true).order("name"),
        supabase
          .from("sale_invoices")
          .select("*, college:colleges(id, name, code)")
          .order("sold_at", { ascending: false })
          .limit(300),
        supabase
          .from("sales")
          .select("*, college:colleges(id, name, code), product:products(id, name, category)")
          .is("invoice_id", null)
          .order("sold_at", { ascending: false })
          .limit(200),
      ]);
      setColleges((colRes.data as College[]) ?? []);
      setInvoices((invRes.data as unknown as SaleInvoice[]) ?? []);
      setLegacySales((legRes.data as unknown as SaleRecord[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["sale_invoices", "sales"], loadData);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (collegeFilter && inv.college_id !== collegeFilter) return false;
      if (!q) return true;
      return (
        inv.receipt_number.toLowerCase().includes(q) ||
        inv.student_name.toLowerCase().includes(q) ||
        (inv.student_email || "").toLowerCase().includes(q) ||
        (inv.college?.name || "").toLowerCase().includes(q)
      );
    });
  }, [invoices, collegeFilter, search]);

  const filteredLegacy = useMemo(() => {
    const q = search.trim().toLowerCase();
    return legacySales.filter((s) => {
      if (collegeFilter && s.college_id !== collegeFilter) return false;
      if (!q) return true;
      return (
        s.transaction_code.toLowerCase().includes(q) ||
        (s.product?.name || "").toLowerCase().includes(q) ||
        (s.college?.name || "").toLowerCase().includes(q)
      );
    });
  }, [legacySales, collegeFilter, search]);

  const totals = useMemo(() => {
    const invRev = filteredInvoices.reduce((a, b) => a + Number(b.grand_total), 0);
    const legRev = filteredLegacy.reduce((a, b) => a + Number(b.total_amount), 0);
    return {
      count: filteredInvoices.length + filteredLegacy.length,
      revenue: invRev + legRev,
    };
  }, [filteredInvoices, filteredLegacy]);

  const handleRetryEmail = async (inv: SaleInvoice) => {
    if (!inv.student_email) {
      toast.info("No email recorded", "Open the receipt to add an email address and send.");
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
        toast.success("Receipt emailed!", `Sent to ${inv.student_email}.`);
      } else {
        toast.error("Email failed", data.error || "Check Resend configuration.");
      }
      await loadData();
    } finally {
      setResendingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            My Sales &amp; Receipts
          </h1>
          <p className="text-xs text-slate-500">Download PDFs or retry email receipts anytime</p>
        </div>
        <RealtimeBadge status={rtStatus} />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Card className="p-3.5 text-center">
          <p className="text-[10px] font-bold uppercase text-slate-500">Receipts / Sales</p>
          <p className="text-xl font-extrabold text-slate-900 tabular-nums">
            {formatNumber(totals.count)}
          </p>
        </Card>
        <Card className="p-3.5 text-center">
          <p className="text-[10px] font-bold uppercase text-slate-500">Total Revenue</p>
          <p className="text-xl font-extrabold text-emerald-700 tabular-nums truncate">
            {formatCurrency(totals.revenue)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search receipt #, student, email..."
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
          <option value="">All Colleges</option>
          {colleges.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.name}
            </option>
          ))}
        </Select>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : filteredInvoices.length === 0 && filteredLegacy.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6" />}
          title="No sales receipts yet"
          description="Bills submitted from New Sale will appear here with downloadable PDF receipts."
        />
      ) : (
        <div className="space-y-2.5">
          {filteredInvoices.map((inv) => {
            const em = EMAIL_STATUS_META[inv.email_status] ?? EMAIL_STATUS_META.skipped;
            return (
              <Card key={inv.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-slate-700">
                        {inv.receipt_number}
                      </span>
                      <Badge tone="blue">{inv.college?.code}</Badge>
                      <Badge tone={em.tone}>{em.label}</Badge>
                    </div>
                    <p className="mt-1 text-sm font-bold text-slate-900 truncate">
                      {inv.student_name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {inv.payment_method} · {inv.payment_status} · {formatRelativeDay(inv.sold_at)}
                    </p>
                  </div>
                  <p className="text-base font-extrabold text-emerald-700 tabular-nums shrink-0">
                    {formatCurrency(inv.grand_total)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link href={`/receipt/${inv.id}`} className="flex-1">
                    <Button variant="outline" size="sm" className="w-full h-9">
                      <ExternalLink className="h-3.5 w-3.5" />
                      View / Print
                    </Button>
                  </Link>
                  <a href={`/api/receipts/${inv.id}/pdf?download=1`}>
                    <Button variant="outline" size="sm" className="h-9" title="Download PDF">
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                  </a>
                  {inv.student_email && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9"
                      loading={resendingId === inv.id}
                      onClick={() => handleRetryEmail(inv)}
                      title="Resend / Retry Email"
                    >
                      <Mail className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}

          {filteredLegacy.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedLegacy(s)}
              className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-blue-300 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-600">
                      {s.transaction_code}
                    </span>
                    <Badge tone="blue">{s.college?.code}</Badge>
                  </div>
                  <p className="mt-1 text-sm font-bold text-slate-900 truncate">
                    {s.product?.name}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Size {displaySize(s.size)} × {s.quantity} · {formatRelativeDay(s.sold_at)}
                  </p>
                </div>
                <p className="text-base font-extrabold text-emerald-700 tabular-nums shrink-0">
                  {formatCurrency(s.total_amount)}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selectedLegacy)}
        onClose={() => setSelectedLegacy(null)}
        title="Transaction Detail"
        description={selectedLegacy?.transaction_code}
        maxWidth="max-w-md"
      >
        {selectedLegacy && (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-slate-500">College</span>
              <span className="font-semibold text-slate-900">{selectedLegacy.college?.name}</span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-slate-500">Product</span>
              <span className="font-semibold text-slate-900">{selectedLegacy.product?.name}</span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-slate-500">Size / Qty</span>
              <span className="font-semibold text-slate-900">
                {displaySize(selectedLegacy.size)} × {selectedLegacy.quantity}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5 bg-emerald-50">
              <span className="font-bold text-emerald-900">Total</span>
              <span className="font-extrabold text-emerald-700 tabular-nums">
                {formatCurrency(selectedLegacy.total_amount)}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-slate-500">Date</span>
              <span className="text-xs">{formatDateTime(selectedLegacy.sold_at)}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
