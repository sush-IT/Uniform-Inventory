import { Resend } from "resend";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { generateReceiptPdf } from "@/lib/pdf/receipt";
import { stripCrlf } from "@/lib/security/http";
import type { EmailStatus } from "@/lib/types";

export function isResendConfigured(): boolean {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  return Boolean(key && from && !key.includes("your-resend-key"));
}

function formatInrPlain(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function buildReceiptEmailContent(params: {
  collegeName: string;
  studentName: string;
  receiptNumber: string;
  grandTotal: number;
  paymentStatus: string;
}) {
  const amountStr = formatInrPlain(Number(params.grandTotal));
  const safeCollege = stripCrlf(params.collegeName);
  const safeStudent = stripCrlf(params.studentName);
  const subject = stripCrlf(`Your Uniform Purchase Receipt - ${safeCollege}`);
  const text = `Dear ${safeStudent},

Thank you for purchasing your college uniform.

Your purchase has been successfully recorded. Please find your purchase receipt attached to this email.

College: ${safeCollege}

Receipt Number: ${params.receiptNumber}

Total Amount: ₹${amountStr}

Payment Status: ${params.paymentStatus}

Thank you for your purchase!

Regards,
${safeCollege} Uniform Store`;

  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
    <div style="background: #0f172a; color: #ffffff; padding: 20px 24px;">
      <p style="margin: 0; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #93c5fd; font-weight: 700;">Official Uniform Receipt</p>
      <h1 style="margin: 6px 0 0; font-size: 18px; font-weight: 800;">${escapeHtml(params.collegeName)}</h1>
    </div>
    <div style="padding: 24px; line-height: 1.65; font-size: 14px;">
      <p style="margin-top: 0;">Dear <strong>${escapeHtml(params.studentName)}</strong>,</p>
      <p>Thank you for purchasing your college uniform.</p>
      <p>Your purchase has been successfully recorded. Please find your purchase receipt attached to this email.</p>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 18px; margin: 18px 0;">
        <p style="margin: 4px 0;"><strong>College:</strong> ${escapeHtml(params.collegeName)}</p>
        <p style="margin: 4px 0;"><strong>Receipt Number:</strong> <span style="font-family: monospace;">${escapeHtml(params.receiptNumber)}</span></p>
        <p style="margin: 4px 0;"><strong>Total Amount:</strong> ₹${escapeHtml(amountStr)}</p>
        <p style="margin: 4px 0;"><strong>Payment Status:</strong> ${escapeHtml(params.paymentStatus)}</p>
      </div>
      <p>Thank you for your purchase!</p>
      <p style="margin-bottom: 0;">Regards,<br/><strong>${escapeHtml(params.collegeName)} Uniform Store</strong></p>
    </div>
  </div>`;

  return { subject, text, html };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Fetches an invoice + items + college + agent using service_role (server-only),
 * generates the PDF receipt with QR code, sends it via Resend if configured,
 * logs the attempt in email_logs, and updates sale_invoices.email_status.
 *
 * NEVER throws for email failures so a completed sale is never cancelled.
 */
export async function sendInvoiceReceiptEmail(options: {
  invoiceId: string;
  originUrl: string;
  triggeredByUserId?: string | null;
  overrideEmail?: string | null;
}): Promise<{ status: EmailStatus; message?: string; error?: string }> {
  const admin = createAdminSupabaseClient();

  const { data: invoice, error: invErr } = await admin
    .from("sale_invoices")
    .select(
      "*, college:colleges(id, name, code, address, city, phone, email, logo_url), agent:profiles(id, full_name, email)"
    )
    .eq("id", options.invoiceId)
    .maybeSingle();

  if (invErr || !invoice) {
    return { status: "failed", error: invErr?.message || "Invoice not found." };
  }

  const recipient = stripCrlf(options.overrideEmail || invoice.student_email || "").toLowerCase();
  if (!recipient) {
    await admin
      .from("sale_invoices")
      .update({ email_status: "skipped", email_error: null })
      .eq("id", invoice.id);
    return { status: "skipped", message: "No student email address provided." };
  }

  // Persistent DB-backed rate limits (survives serverless cold starts)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const [{ count: invoiceHourCount }, { count: userHourCount }] = await Promise.all([
    admin
      .from("email_logs")
      .select("id", { count: "exact", head: true })
      .eq("invoice_id", invoice.id)
      .gte("created_at", oneHourAgo),
    options.triggeredByUserId
      ? admin
          .from("email_logs")
          .select("id", { count: "exact", head: true })
          .eq("triggered_by", options.triggeredByUserId)
          .gte("created_at", oneHourAgo)
      : Promise.resolve({ count: 0 }),
  ]);

  if ((invoiceHourCount ?? 0) >= 5) {
    return {
      status: "failed",
      error: "Email resend limit reached for this receipt (max 5 per hour). Try again later.",
    };
  }
  if ((userHourCount ?? 0) >= 25) {
    return {
      status: "failed",
      error: "Hourly email limit reached for your account (max 25 per hour). Try again later.",
    };
  }

  const { count: priorAttempts } = await admin
    .from("email_logs")
    .select("id", { count: "exact", head: true })
    .eq("invoice_id", invoice.id);

  const attemptNumber = (priorAttempts ?? 0) + 1;
  const college = invoice.college as {
    name: string;
    code: string;
    address?: string | null;
    city?: string | null;
    phone?: string | null;
    email?: string | null;
    logo_url?: string | null;
  };
  const agent = invoice.agent as { full_name: string } | null;

  const { subject, text, html } = buildReceiptEmailContent({
    collegeName: college?.name || "College",
    studentName: invoice.student_name,
    receiptNumber: invoice.receipt_number,
    grandTotal: Number(invoice.grand_total),
    paymentStatus: invoice.payment_status,
  });

  if (!isResendConfigured()) {
    const msg = "RESEND_API_KEY and/or RESEND_FROM_EMAIL are not configured in environment variables.";
    await admin.from("email_logs").insert({
      invoice_id: invoice.id,
      recipient_email: recipient,
      subject,
      status: "not_configured",
      provider: "resend",
      error_message: msg,
      attempt_number: attemptNumber,
      triggered_by: options.triggeredByUserId || null,
    });
    await admin
      .from("sale_invoices")
      .update({ email_status: "not_configured", email_error: msg })
      .eq("id", invoice.id);
    return { status: "not_configured", error: msg };
  }

  try {
    const { data: items } = await admin
      .from("sales")
      .select("size, quantity, unit_price, total_amount, product:products(name)")
      .eq("invoice_id", invoice.id)
      .order("created_at", { ascending: true });

    const verifyUrl = `${options.originUrl.replace(/\/$/, "")}/receipt/${invoice.id}`;

    const pdfBuffer = await generateReceiptPdf({
      receipt_number: invoice.receipt_number,
      sold_at: invoice.sold_at,
      verify_url: verifyUrl,
      college: {
        name: college?.name || "College",
        code: college?.code || "CU",
        address: college?.address,
        city: college?.city,
        phone: college?.phone,
        email: college?.email,
        logo_url: college?.logo_url,
      },
      student: {
        name: invoice.student_name,
        phone: invoice.student_phone,
        email: recipient,
        student_id_number: invoice.student_id_number,
        class_department: invoice.class_department,
      },
      agent_name: agent?.full_name || "Uniform Store Agent",
      payment_method: invoice.payment_method,
      payment_reference: invoice.payment_reference,
      payment_status: invoice.payment_status,
      subtotal: Number(invoice.subtotal),
      discount_amount: Number(invoice.discount_amount),
      grand_total: Number(invoice.grand_total),
      notes: invoice.notes,
      items: (items ?? []).map((it) => {
        const prod = it.product as unknown as { name: string } | null;
        return {
          product_name: prod?.name || "Uniform Item",
          size: it.size,
          quantity: it.quantity,
          unit_price: Number(it.unit_price),
          total_amount: Number(it.total_amount),
        };
      }),
    });

    const resend = new Resend(process.env.RESEND_API_KEY as string);
    const { data: sent, error: sendErr } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL as string,
      to: [recipient],
      subject,
      text,
      html,
      attachments: [
        {
          filename: `${invoice.receipt_number}.pdf`,
          content: pdfBuffer,
        },
      ],
    });

    if (sendErr) {
      const errMsg = sendErr.message || "Resend API rejected the email request.";
      await admin.from("email_logs").insert({
        invoice_id: invoice.id,
        recipient_email: recipient,
        subject,
        status: "failed",
        provider: "resend",
        error_message: errMsg,
        attempt_number: attemptNumber,
        triggered_by: options.triggeredByUserId || null,
      });
      await admin
        .from("sale_invoices")
        .update({ email_status: "failed", email_error: errMsg })
        .eq("id", invoice.id);
      return { status: "failed", error: errMsg };
    }

    await admin.from("email_logs").insert({
      invoice_id: invoice.id,
      recipient_email: recipient,
      subject,
      status: "sent",
      provider: "resend",
      provider_message_id: sent?.id || null,
      attempt_number: attemptNumber,
      triggered_by: options.triggeredByUserId || null,
    });
    await admin
      .from("sale_invoices")
      .update({
        email_status: "sent",
        email_sent_at: new Date().toISOString(),
        email_error: null,
        // Preserve original student_email on completed invoices; only backfill if blank.
        ...(invoice.student_email ? {} : { student_email: recipient }),
      })
      .eq("id", invoice.id);

    return { status: "sent", message: `Receipt emailed to ${recipient}.` };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Failed to generate or email receipt PDF.";
    await admin.from("email_logs").insert({
      invoice_id: invoice.id,
      recipient_email: recipient,
      subject,
      status: "failed",
      provider: "resend",
      error_message: errMsg,
      attempt_number: attemptNumber,
      triggered_by: options.triggeredByUserId || null,
    });
    await admin
      .from("sale_invoices")
      .update({ email_status: "failed", email_error: errMsg })
      .eq("id", invoice.id);
    return { status: "failed", error: errMsg };
  }
}
