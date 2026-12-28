import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/security/auth";
import {
  getSafeAppOrigin,
  safeClientError,
  verifySameOrigin,
} from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { saleInvoiceSchema } from "@/lib/validation";
import { sendInvoiceReceiptEmail } from "@/lib/email/resend";

export async function POST(request: Request) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `invoice:${auth.userId}`,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const body = await request.json().catch(() => null);
  const parsed = saleInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid billing details." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const { data: result, error: rpcErr } = await auth.supabase.rpc("record_sale_invoice", {
    p_idempotency_key: d.idempotency_key,
    p_college_id: d.college_id,
    p_student_name: d.student_name,
    p_student_phone: d.student_phone,
    p_student_email: d.student_email || null,
    p_student_id_number: d.student_id_number || null,
    p_class_department: d.class_department || null,
    p_payment_method: d.payment_method,
    p_payment_reference: d.payment_reference || null,
    p_payment_status: d.payment_status,
    p_discount_amount: d.discount_amount ?? 0,
    p_notes: d.notes || null,
    p_items: d.items,
  });

  if (rpcErr || !result) {
    console.error("[api/invoices] record_sale_invoice failed:", rpcErr?.code || rpcErr?.message);
    return NextResponse.json(
      { error: safeClientError(rpcErr, "Failed to record sale invoice.") },
      { status: 400 }
    );
  }

  // Send PDF receipt via Resend automatically for NEW sales with student email.
  // If email delivery fails, the sale remains COMPLETED and can be retried anytime.
  const invoice = result.invoice as {
    id: string;
    student_email: string | null;
    email_status: string;
  };
  let emailOutcome: { status: string; message?: string; error?: string } = {
    status: invoice.email_status || "skipped",
  };

  if (!result.duplicate && invoice.student_email) {
    emailOutcome = await sendInvoiceReceiptEmail({
      invoiceId: invoice.id,
      originUrl: getSafeAppOrigin(request),
      triggeredByUserId: auth.userId,
    });
  }

  return NextResponse.json({
    ...result,
    invoice: {
      ...result.invoice,
      email_status: emailOutcome.status,
      email_error: emailOutcome.error || null,
    },
    email: emailOutcome,
  });
}
