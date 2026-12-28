import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/security/auth";
import { getSafeAppOrigin, isValidUuid } from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { generateReceiptPdf } from "@/lib/pdf/receipt";
import { safeFileSlug } from "@/lib/format";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid receipt identifier." }, { status: 400 });
  }

  const auth = await requireAuthenticatedUser();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `pdf-receipt:${auth.userId}`,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  // RLS enforces Admin OR owning Agent automatically
  const { data: invoice, error } = await auth.supabase
    .from("sale_invoices")
    .select(
      "*, college:colleges(id, name, code, address, city, phone, email, logo_url), agent:profiles(id, full_name, email)"
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !invoice) {
    return NextResponse.json({ error: "Receipt not found or access denied." }, { status: 404 });
  }

  const { data: items } = await auth.supabase
    .from("sales")
    .select("size, quantity, unit_price, total_amount, product:products(name)")
    .eq("invoice_id", id)
    .order("created_at", { ascending: true });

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

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  const verifyUrl = `${getSafeAppOrigin(request)}/receipt/${invoice.id}`;

  try {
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
        email: invoice.student_email,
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

    const filename = `${safeFileSlug(invoice.receipt_number) || "receipt"}.pdf`;
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[api/receipts/pdf] generation failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Failed to generate receipt PDF." },
      { status: 500 }
    );
  }
}
