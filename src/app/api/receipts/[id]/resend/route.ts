import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/security/auth";
import {
  getSafeAppOrigin,
  isValidUuid,
  verifySameOrigin,
} from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resendEmailSchema } from "@/lib/validation";
import { sendInvoiceReceiptEmail } from "@/lib/email/resend";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid receipt identifier." }, { status: 400 });
  }

  const auth = await requireAuthenticatedUser();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `resend:${auth.userId}`,
    limit: 10,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  // Verify access via RLS (Admin OR owning Agent)
  const { data: invoice } = await auth.supabase
    .from("sale_invoices")
    .select("id, student_email")
    .eq("id", id)
    .maybeSingle();

  if (!invoice) {
    return NextResponse.json({ error: "Receipt not found or access denied." }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = resendEmailSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid email address." },
      { status: 400 }
    );
  }

  const overrideEmail = parsed.data.override_email || null;
  if (!overrideEmail && !invoice.student_email) {
    return NextResponse.json(
      { error: "No email address is recorded for this receipt. Provide a recipient email." },
      { status: 400 }
    );
  }

  const result = await sendInvoiceReceiptEmail({
    invoiceId: id,
    originUrl: getSafeAppOrigin(request),
    triggeredByUserId: auth.userId,
    overrideEmail,
  });

  if (result.status === "sent") {
    return NextResponse.json({ ok: true, ...result });
  }

  const statusCode =
    result.status === "not_configured"
      ? 503
      : result.error?.includes("limit reached")
      ? 429
      : 502;

  return NextResponse.json({ ok: false, ...result }, { status: statusCode });
}
