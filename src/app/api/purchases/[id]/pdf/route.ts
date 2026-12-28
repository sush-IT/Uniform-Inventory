import { NextResponse } from "next/server";
import { requireActiveAdmin } from "@/lib/security/auth";
import { isValidUuid } from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { generatePurchaseInvoicePdf } from "@/lib/pdf/purchase-invoice";
import { safeFileSlug } from "@/lib/format";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid purchase identifier." }, { status: 400 });
  }

  const auth = await requireActiveAdmin();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `pdf-purchase:${auth.userId}`,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { data: purchase, error } = await auth.supabase
    .from("purchases")
    .select("*, college:colleges(id, name, code, address, city, phone)")
    .eq("id", id)
    .maybeSingle();

  if (error || !purchase) {
    return NextResponse.json({ error: "Purchase invoice not found." }, { status: 404 });
  }

  const { data: items } = await auth.supabase
    .from("purchase_items")
    .select("size, quantity, unit_cost, line_total, product:products(name, category)")
    .eq("purchase_id", id)
    .order("created_at", { ascending: true });

  const college = purchase.college as {
    name: string;
    code: string;
    address?: string | null;
    city?: string | null;
    phone?: string | null;
  };

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";

  try {
    const pdfBuffer = await generatePurchaseInvoicePdf({
      purchase_number: purchase.purchase_number,
      purchase_date: purchase.purchase_date,
      created_at: purchase.created_at,
      college: {
        name: college?.name || "College",
        code: college?.code || "CU",
        address: college?.address,
        city: college?.city,
        phone: college?.phone,
      },
      supplier_name: purchase.supplier_name,
      supplier_contact: purchase.supplier_contact,
      supplier_invoice_no: purchase.supplier_invoice_no,
      notes: purchase.notes,
      total_amount: Number(purchase.total_amount),
      items: (items ?? []).map((it) => {
        const prod = it.product as unknown as { name: string; category?: string } | null;
        return {
          product_name: prod?.name || "Uniform Item",
          category: prod?.category,
          size: it.size,
          quantity: it.quantity,
          unit_cost: Number(it.unit_cost),
          line_total: Number(it.line_total),
        };
      }),
    });

    const filename = `${safeFileSlug(purchase.purchase_number) || "purchase-invoice"}.pdf`;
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
    console.error("[api/purchases/pdf] generation failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Failed to generate purchase invoice PDF." },
      { status: 500 }
    );
  }
}
