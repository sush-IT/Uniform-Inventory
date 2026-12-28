import { NextResponse } from "next/server";
import { format } from "date-fns";
import { requireActiveAdmin } from "@/lib/security/auth";
import { isValidIsoDate, isValidUuid } from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  buildGroupedSalesWorkbook,
  buildInventoryWorkbook,
  buildSalesWorkbook,
  type InventoryExportRow,
  type SalesExportRow,
} from "@/lib/excel/builders";
import { safeFileSlug } from "@/lib/format";

export async function GET(
  request: Request,
  context: { params: Promise<{ type: string }> }
) {
  const { type } = await context.params;
  const auth = await requireActiveAdmin();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `export:${auth.userId}`,
    limit: 20,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const supabase = auth.supabase;

  const { searchParams } = new URL(request.url);
  const collegeId = searchParams.get("college_id") || "";
  const agentId = searchParams.get("agent_id") || "";
  const productId = searchParams.get("product_id") || "";
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";

  if ((collegeId && !isValidUuid(collegeId)) || (agentId && !isValidUuid(agentId)) || (productId && !isValidUuid(productId))) {
    return NextResponse.json({ error: "Invalid filter identifier." }, { status: 400 });
  }
  if ((from && !isValidIsoDate(from)) || (to && !isValidIsoDate(to))) {
    return NextResponse.json({ error: "Invalid date filter format. Use YYYY-MM-DD." }, { status: 400 });
  }
  const stamp = format(new Date(), "yyyy-MM-dd");

  try {
    if (type === "inventory" || type === "college-inventory") {
      let query = supabase
        .from("inventory")
        .select(
          `
          id,
          size,
          quantity,
          low_stock_threshold,
          updated_at,
          college:colleges(id, name, code),
          product:products(id, name, category, sku),
          college_product:college_products(selling_price)
        `
        )
        .order("college_id", { ascending: true })
        .order("product_id", { ascending: true });

      if (collegeId) query = query.eq("college_id", collegeId);
      if (productId) query = query.eq("product_id", productId);

      const { data, error } = await query;
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const rows: InventoryExportRow[] = (data ?? []).map((item) => {
        const col = item.college as unknown as { name: string; code: string } | null;
        const prod = item.product as unknown as { name: string; category: string; sku: string | null } | null;
        const cp = item.college_product as unknown as { selling_price: number } | null;
        return {
          college_name: col?.name ?? "Unknown College",
          college_code: col?.code ?? "—",
          product_name: prod?.name ?? "Unknown Product",
          category: prod?.category ?? "Other",
          sku: prod?.sku ?? null,
          size: item.size,
          quantity: item.quantity,
          unit_price: Number(cp?.selling_price ?? 0),
          low_stock_threshold: item.low_stock_threshold,
          updated_at: item.updated_at,
        };
      });

      rows.sort(
        (a, b) =>
          a.college_name.localeCompare(b.college_name) ||
          a.product_name.localeCompare(b.product_name) ||
          a.size.localeCompare(b.size)
      );

      const subtitleParts: string[] = [];
      if (collegeId && rows[0]) subtitleParts.push(`College: ${rows[0].college_name}`);
      if (!collegeId) subtitleParts.push("All Colleges");
      if (productId && rows[0]) subtitleParts.push(`Product: ${rows[0].product_name}`);

      const buffer = await buildInventoryWorkbook(rows, {
        title:
          type === "college-inventory"
            ? "College-wise Uniform Inventory Report"
            : "Complete Uniform Inventory Report",
        subtitle: subtitleParts.join(" · "),
        groupByCollege: type === "college-inventory",
      });

      const fileSlug =
        type === "college-inventory" && collegeId && rows[0]
          ? `inventory-${safeFileSlug(rows[0].college_code)}-${stamp}.xlsx`
          : `${type}-report-${stamp}.xlsx`;

      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${fileSlug}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (type === "sales" || type === "agent-sales" || type === "college-sales") {
      let query = supabase
        .from("sales")
        .select(
          `
          transaction_code,
          sold_at,
          size,
          quantity,
          unit_price,
          total_amount,
          notes,
          college:colleges(name, code),
          product:products(name, category),
          agent:profiles(full_name, email)
        `
        )
        .order("sold_at", { ascending: false });

      if (collegeId) query = query.eq("college_id", collegeId);
      if (agentId) query = query.eq("agent_id", agentId);
      if (productId) query = query.eq("product_id", productId);
      if (from) query = query.gte("sold_at", `${from}T00:00:00.000Z`);
      if (to) query = query.lte("sold_at", `${to}T23:59:59.999Z`);

      const { data, error } = await query;
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const rows: SalesExportRow[] = (data ?? []).map((s) => {
        const col = s.college as unknown as { name: string; code: string } | null;
        const prod = s.product as unknown as { name: string; category: string } | null;
        const ag = s.agent as unknown as { full_name: string; email: string } | null;
        return {
          transaction_code: s.transaction_code,
          sold_at: s.sold_at,
          college_name: col?.name ?? "Unknown College",
          college_code: col?.code ?? "—",
          agent_name: ag?.full_name ?? "Unknown Agent",
          agent_email: ag?.email ?? "—",
          product_name: prod?.name ?? "Unknown Product",
          category: prod?.category ?? "Other",
          size: s.size,
          quantity: s.quantity,
          unit_price: Number(s.unit_price),
          total_amount: Number(s.total_amount),
          notes: s.notes,
        };
      });

      const rangeText = from || to ? `Date Range: ${from || "Start"} to ${to || "Today"}` : "All Dates";
      let buffer: Buffer;
      if (type === "agent-sales") {
        buffer = await buildGroupedSalesWorkbook(rows, "agent", {
          title: "Agent-wise Sales Report",
          subtitle: rangeText,
        });
      } else if (type === "college-sales") {
        buffer = await buildGroupedSalesWorkbook(rows, "college", {
          title: "College-wise Sales Report",
          subtitle: rangeText,
        });
      } else {
        buffer = await buildSalesWorkbook(rows, {
          title: "Sales Transaction Report",
          subtitle: rangeText,
        });
      }

      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${type}-report-${stamp}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ error: "Unknown export type." }, { status: 400 });
  } catch (err) {
    console.error("[api/export] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Failed to generate Excel export." },
      { status: 500 }
    );
  }
}
