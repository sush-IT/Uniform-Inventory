import React from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { headers } from "next/headers";
import { ShieldCheck, AlertCircle } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isServiceRoleConfigured } from "@/lib/supabase/env";
import { isValidUuid } from "@/lib/security/http";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { ReceiptViewClient } from "@/components/receipt/ReceiptViewClient";
import { formatCurrency, formatDateTime } from "@/lib/format";
import type { EmailLog, SaleInvoice } from "@/lib/types";

export default async function ReceiptPage(context: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3">
          <AlertCircle className="h-10 w-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Invalid Receipt Link</h1>
          <p className="text-xs text-slate-500">This receipt identifier is malformed.</p>
          <Link
            href="/login"
            className="inline-block rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const hdrs = await headers();
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const origin = (() => {
    if (configuredSiteUrl && /^https?:\/\//i.test(configuredSiteUrl)) {
      try {
        return new URL(configuredSiteUrl).origin;
      } catch {
        // fall back
      }
    }
    const host = (hdrs.get("x-forwarded-host") || hdrs.get("host") || "localhost:3000").split(",")[0].trim();
    const proto = hdrs.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
    return `${proto}://${host}`;
  })();
  const verifyUrl = `${origin}/receipt/${id}`;

  // If authenticated, load full receipt via RLS (Admin OR owning Agent)
  if (user) {
    const [{ data: profile }, { data: invoice }] = await Promise.all([
      supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
      supabase
        .from("sale_invoices")
        .select(
          "*, college:colleges(id, name, code, address, city, phone, email, logo_url), agent:profiles(id, full_name, email, phone)"
        )
        .eq("id", id)
        .maybeSingle(),
    ]);

    if (invoice) {
      const [{ data: items }, { data: logs }] = await Promise.all([
        supabase
          .from("sales")
          .select("*, product:products(id, name, category)")
          .eq("invoice_id", id)
          .order("created_at", { ascending: true }),
        supabase
          .from("email_logs")
          .select("*")
          .eq("invoice_id", id)
          .order("created_at", { ascending: false }),
      ]);

      const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
        width: 220,
        margin: 1,
        color: { dark: "#0F172A", light: "#FFFFFF" },
      });

      const fullInvoice: SaleInvoice = {
        ...(invoice as unknown as SaleInvoice),
        items: (items as unknown as SaleInvoice["items"]) ?? [],
      };

      const backHref = profile?.role === "admin" ? "/admin/sales" : "/agent/history";
      return (
        <ReceiptViewClient
          invoice={fullInvoice}
          qrDataUrl={qrDataUrl}
          emailLogs={(logs as EmailLog[]) ?? []}
          backHref={backHref}
        />
      );
    }
  }

  // Public QR verification view (no private PII leaked, rate-limited!)
  if (isServiceRoleConfigured()) {
    const clientIp = (hdrs.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const rl = checkRateLimit({
      key: `public-receipt:${clientIp}`,
      limit: 30,
      windowMs: 60 * 1000,
    });
    if (!rl.allowed) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center space-y-2">
            <h1 className="text-base font-bold text-slate-900">Too Many Requests</h1>
            <p className="text-xs text-slate-500">Please wait a moment before verifying again.</p>
          </div>
        </div>
      );
    }

    const admin = createAdminSupabaseClient();
    const { data: pubInv } = await admin
      .from("sale_invoices")
      .select("receipt_number, grand_total, payment_status, sold_at, college:colleges(name, code)")
      .eq("id", id)
      .maybeSingle();

    if (pubInv) {
      const col = pubInv.college as unknown as { name: string; code: string } | null;
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <ShieldCheck className="h-8 w-8" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Authentic Receipt Verified
              </p>
              <h1 className="mt-1 font-mono text-lg font-extrabold text-slate-900">
                {pubInv.receipt_number}
              </h1>
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm text-left">
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">College</span>
                <span className="font-semibold text-slate-900">{col?.name}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Date</span>
                <span className="text-slate-800">{formatDateTime(pubInv.sold_at)}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Amount</span>
                <span className="font-extrabold text-emerald-700 tabular-nums">
                  {formatCurrency(pubInv.grand_total)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Payment Status</span>
                <span className="font-semibold text-slate-900">{pubInv.payment_status}</span>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Personal student details are hidden on public verification.{" "}
              <Link href="/login" className="font-semibold text-blue-700 hover:underline">
                Sign in
              </Link>{" "}
              for the full printable invoice.
            </p>
          </div>
        </div>
      );
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3">
        <AlertCircle className="h-10 w-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Receipt Not Found</h1>
        <p className="text-xs text-slate-500">
          This receipt link is invalid or you do not have permission to view it.
        </p>
        <Link
          href="/login"
          className="inline-block rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
        >
          Go to Sign In
        </Link>
      </div>
    </div>
  );
}
