"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  Printer,
  Mail,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Send,
} from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { Badge, Button, Card, Field, Input, Modal } from "@/components/ui";
import { EMAIL_STATUS_META, PAYMENT_STATUS_META } from "@/lib/constants";
import { displaySize, formatCurrency, formatDateTime } from "@/lib/format";
import type { EmailLog, SaleInvoice } from "@/lib/types";

interface Props {
  invoice: SaleInvoice;
  qrDataUrl: string;
  emailLogs: EmailLog[];
  backHref: string;
}

export function ReceiptViewClient({ invoice: initialInvoice, qrDataUrl, emailLogs: initialLogs, backHref }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [invoice, setInvoice] = useState(initialInvoice);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(initialInvoice.student_email || "");
  const [sending, setSending] = useState(false);

  const emailMeta = EMAIL_STATUS_META[invoice.email_status] ?? EMAIL_STATUS_META.skipped;
  const payMeta = PAYMENT_STATUS_META[invoice.payment_status] ?? PAYMENT_STATUS_META.Paid;

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail.trim()) {
      toast.error("Enter a recipient email address.");
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/receipts/${invoice.id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ override_email: recipientEmail.trim() }),
      });
      const data = await res.json();
      setInvoice((prev) => ({
        ...prev,
        email_status: data.status || (res.ok ? "sent" : "failed"),
        email_error: data.error || null,
        student_email: recipientEmail.trim(),
      }));
      if (res.ok && data.status === "sent") {
        toast.success("Receipt emailed!", `Sent to ${recipientEmail.trim()}.`);
        setEmailModalOpen(false);
        router.refresh();
      } else {
        toast.error("Email delivery failed", data.error || "Check Resend configuration.");
      }
    } catch {
      toast.error("Network error while sending email.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 sm:px-6 print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Action bar (hidden when printing) */}
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={() => router.push(backHref)}>
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={emailMeta.tone}>{emailMeta.label}</Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEmailModalOpen(true)}
            >
              <Mail className="h-3.5 w-3.5" />
              {invoice.email_status === "sent" ? "Resend Email" : "Send / Retry Email"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print
            </Button>
            <a href={`/api/receipts/${invoice.id}/pdf?download=1`}>
              <Button size="sm">
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </Button>
            </a>
          </div>
        </div>

        {/* Printable Retail Invoice */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm print:border-0 print:shadow-none print:rounded-none">
          {/* Header banner */}
          <div className="bg-slate-900 text-white px-6 py-6 sm:px-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-4">
              {invoice.college?.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={invoice.college.logo_url}
                  alt={invoice.college.name}
                  className="h-14 w-14 rounded-xl bg-white object-contain p-1 shrink-0"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-lg font-extrabold text-white">
                  {(invoice.college?.code || "CU").slice(0, 4)}
                </div>
              )}
              <div>
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">
                  {invoice.college?.name}
                </h1>
                <p className="text-[11px] font-bold uppercase tracking-widest text-blue-300 mt-0.5">
                  Uniform Store • Official Sales Receipt
                </p>
                {(invoice.college?.address || invoice.college?.phone) && (
                  <p className="text-xs text-slate-300 mt-1">
                    {[invoice.college?.address, invoice.college?.city, invoice.college?.phone]
                      .filter(Boolean)
                      .join(" • ")}
                  </p>
                )}
              </div>
            </div>
            <div className="sm:text-right shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-blue-300">
                Receipt Number
              </p>
              <p className="font-mono text-base font-extrabold mt-0.5">
                {invoice.receipt_number}
              </p>
              <p className="text-xs text-slate-300 mt-1">
                {formatDateTime(invoice.sold_at)}
              </p>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Student & payment cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1 text-sm">
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  Billed To (Student / Customer)
                </p>
                <p className="text-base font-bold text-slate-900">{invoice.student_name}</p>
                <p className="text-xs text-slate-600">Mobile: {invoice.student_phone}</p>
                <p className="text-xs text-slate-600">
                  Email: {invoice.student_email || "Not provided"}
                </p>
                {(invoice.student_id_number || invoice.class_department) && (
                  <p className="text-xs text-slate-500 pt-0.5">
                    {[
                      invoice.student_id_number ? `ID: ${invoice.student_id_number}` : null,
                      invoice.class_department ? `Class/Dept: ${invoice.class_department}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5 text-sm">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    Payment &amp; Sale Details
                  </p>
                  <Badge tone={payMeta.tone}>{payMeta.label}</Badge>
                </div>
                <p className="text-sm font-bold text-slate-900">
                  Method: {invoice.payment_method}
                </p>
                <p className="text-xs text-slate-600">
                  Ref / Txn ID: {invoice.payment_reference || "N/A"}
                </p>
                <p className="text-xs text-slate-600">
                  Sales Agent: {invoice.agent?.full_name || "Store Agent"}
                </p>
                <p className="text-xs text-slate-500">
                  College Code: {invoice.college?.code}
                </p>
              </div>
            </div>

            {/* Items table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-900 text-white text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Item Description</th>
                    <th className="px-3 py-3 text-center">Size</th>
                    <th className="px-3 py-3 text-right">Qty</th>
                    <th className="px-3 py-3 text-right">Unit Price</th>
                    <th className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(invoice.items ?? []).map((item, idx) => (
                    <tr key={item.id} className={idx % 2 === 1 ? "bg-slate-50/70" : ""}>
                      <td className="px-4 py-3 text-xs text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {item.product?.name}
                      </td>
                      <td className="px-3 py-3 text-center text-xs font-semibold text-slate-700">
                        {displaySize(item.size)}
                      </td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                        {formatCurrency(item.unit_price)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                        {formatCurrency(item.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* QR + Totals */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 pt-2">
              <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${invoice.receipt_number}`}
                  className="h-20 w-20 rounded-lg bg-white p-1 border border-slate-200"
                />
                <div className="text-xs space-y-0.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    Scan to Verify
                  </p>
                  <p className="font-mono font-bold text-slate-900">{invoice.receipt_number}</p>
                  <p className="text-slate-500">Authentic digital receipt</p>
                </div>
              </div>

              <div className="w-full sm:w-64 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="tabular-nums font-medium">{formatCurrency(invoice.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Discount</span>
                  <span className="tabular-nums font-medium">
                    - {formatCurrency(invoice.discount_amount)}
                  </span>
                </div>
                <div className="flex justify-between items-center rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                    Grand Total
                  </span>
                  <span className="text-xl font-extrabold text-emerald-700 tabular-nums">
                    {formatCurrency(invoice.grand_total)}
                  </span>
                </div>
              </div>
            </div>

            {invoice.notes && (
              <p className="text-xs text-slate-600 border-t border-slate-100 pt-3">
                <strong>Notes:</strong> {invoice.notes}
              </p>
            )}

            <p className="border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
              Thank you for purchasing your college uniform from{" "}
              <strong>{invoice.college?.name} Uniform Store</strong>!
            </p>
          </div>
        </div>

        {/* Email Delivery History (hidden when printing) */}
        <Card className="p-5 space-y-3 print:hidden">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Email Delivery Status &amp; History</h2>
            <Badge tone={emailMeta.tone}>{emailMeta.label}</Badge>
          </div>
          {invoice.email_error && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>{invoice.email_error}</span>
            </div>
          )}
          {initialLogs.length === 0 ? (
            <p className="text-xs text-slate-500">
              No email send attempts recorded yet. Click &ldquo;Send / Retry Email&rdquo; to dispatch the PDF receipt.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {initialLogs.map((log) => {
                const lm = EMAIL_STATUS_META[log.status] ?? EMAIL_STATUS_META.skipped;
                return (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 flex items-center gap-2">
                        Attempt #{log.attempt_number} → {log.recipient_email}
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        {formatDateTime(log.created_at)}
                        {log.error_message ? ` · ${log.error_message}` : ""}
                      </p>
                    </div>
                    <Badge tone={lm.tone}>{lm.label}</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Resend email modal */}
      <Modal
        open={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        title="Send / Resend Receipt Email"
        description={`Attaches ${invoice.receipt_number}.pdf and logs delivery via Resend.`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleResend} className="space-y-4">
          <Field label="Recipient Email Address" required>
            <Input
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="student@college.edu"
              required
            />
          </Field>
          {invoice.email_status === "sent" && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Previously delivered successfully. You can resend anytime.</span>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" type="button" onClick={() => setEmailModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={sending}>
              <Send className="h-3.5 w-3.5" />
              Send PDF Receipt
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
