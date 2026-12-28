import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { format } from "date-fns";
import { CURRENCY_CODE } from "@/lib/constants";
import { displaySize } from "@/lib/format";

export interface PurchaseInvoicePdfData {
  purchase_number: string;
  purchase_date: string;
  created_at: string;
  college: {
    name: string;
    code: string;
    address?: string | null;
    city?: string | null;
    phone?: string | null;
  };
  supplier_name: string;
  supplier_contact?: string | null;
  supplier_invoice_no?: string | null;
  notes?: string | null;
  total_amount: number;
  items: Array<{
    product_name: string;
    category?: string;
    size: string;
    quantity: number;
    unit_cost: number;
    line_total: number;
  }>;
}

function pdfMoney(value: number | string): string {
  const num = Number(value ?? 0);
  const formatted = new Intl.NumberFormat(CURRENCY_CODE === "INR" ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isNaN(num) ? 0 : num);
  return `${CURRENCY_CODE === "INR" ? "Rs." : CURRENCY_CODE} ${formatted}`;
}

function safeText(text: string | null | undefined, fallback = "—"): string {
  if (!text) return fallback;
  return text
    .replace(/₹/g, "Rs. ")
    .replace(/[—–]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

export async function generatePurchaseInvoicePdf(
  data: PurchaseInvoicePdfData
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Purchase Invoice ${data.purchase_number}`);

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  let page = pdf.addPage([pageWidth, pageHeight]);

  const navy = rgb(0.06, 0.09, 0.16);
  const teal = rgb(0.05, 0.46, 0.43);
  const muted = rgb(0.39, 0.45, 0.55);
  const border = rgb(0.85, 0.88, 0.92);
  const surface = rgb(0.97, 0.98, 0.99);
  const white = rgb(1, 1, 1);

  page.drawRectangle({
    x: 0,
    y: pageHeight - 102,
    width: pageWidth,
    height: 102,
    color: teal,
  });

  page.drawText("STOCK PURCHASE INVOICE", {
    x: margin,
    y: pageHeight - 44,
    size: 18,
    font: fontBold,
    color: white,
  });
  page.drawText(`UniformOps  •  College Stock Inward Entry`, {
    x: margin,
    y: pageHeight - 62,
    size: 9,
    font: fontRegular,
    color: rgb(0.8, 0.98, 0.95),
  });

  const pNoW = fontBold.widthOfTextAtSize(data.purchase_number, 13);
  page.drawText(safeText(data.purchase_number), {
    x: pageWidth - margin - pNoW,
    y: pageHeight - 46,
    size: 13,
    font: fontBold,
    color: white,
  });
  const dStr = `Date: ${format(new Date(data.purchase_date), "dd MMM yyyy")}`;
  const dW = fontRegular.widthOfTextAtSize(dStr, 9);
  page.drawText(dStr, {
    x: pageWidth - margin - dW,
    y: pageHeight - 62,
    size: 9,
    font: fontRegular,
    color: rgb(0.8, 0.98, 0.95),
  });

  let y = pageHeight - 128;
  const gap = 14;
  const boxW = (contentWidth - gap) / 2;
  const boxH = 82;

  // Supplier box
  page.drawRectangle({
    x: margin,
    y: y - boxH,
    width: boxW,
    height: boxH,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawText("SUPPLIER DETAILS", {
    x: margin + 12,
    y: y - 16,
    size: 7.5,
    font: fontBold,
    color: teal,
  });
  page.drawText(safeText(data.supplier_name), {
    x: margin + 12,
    y: y - 34,
    size: 11.5,
    font: fontBold,
    color: navy,
  });
  page.drawText(`Contact: ${safeText(data.supplier_contact, "Not provided")}`, {
    x: margin + 12,
    y: y - 50,
    size: 8.8,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`Supplier Bill #: ${safeText(data.supplier_invoice_no, "N/A")}`, {
    x: margin + 12,
    y: y - 65,
    size: 8.8,
    font: fontRegular,
    color: muted,
  });

  // Destination college box
  const rx = margin + boxW + gap;
  page.drawRectangle({
    x: rx,
    y: y - boxH,
    width: boxW,
    height: boxH,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawText("RECEIVED FOR COLLEGE STOCK", {
    x: rx + 12,
    y: y - 16,
    size: 7.5,
    font: fontBold,
    color: teal,
  });
  page.drawText(safeText(data.college.name), {
    x: rx + 12,
    y: y - 34,
    size: 11,
    font: fontBold,
    color: navy,
  });
  page.drawText(`Code: ${safeText(data.college.code)}`, {
    x: rx + 12,
    y: y - 50,
    size: 8.8,
    font: fontRegular,
    color: muted,
  });
  const loc = [data.college.city, data.college.phone].filter(Boolean).join(" • ");
  page.drawText(safeText(loc, "Campus Warehouse"), {
    x: rx + 12,
    y: y - 65,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });

  y -= boxH + 24;

  const colX = {
    idx: margin + 8,
    name: margin + 32,
    size: margin + 275,
    qty: margin + 345,
    cost: margin + 392,
    total: pageWidth - margin - 8,
  };

  const drawHeader = () => {
    page.drawRectangle({
      x: margin,
      y: y - 24,
      width: contentWidth,
      height: 24,
      color: navy,
    });
    page.drawText("#", { x: colX.idx, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("UNIFORM PRODUCT", { x: colX.name, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("SIZE", { x: colX.size, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("QTY", { x: colX.qty, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("UNIT COST", { x: colX.cost, y: y - 16, size: 8.5, font: fontBold, color: white });
    const tH = "LINE TOTAL";
    page.drawText(tH, {
      x: colX.total - fontBold.widthOfTextAtSize(tH, 8.5),
      y: y - 16,
      size: 8.5,
      font: fontBold,
      color: white,
    });
    y -= 24;
  };

  drawHeader();

  let totalUnits = 0;
  data.items.forEach((item, index) => {
    totalUnits += item.quantity;
    if (y < 140) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - 56;
      drawHeader();
    }
    const rowH = 26;
    if (index % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: y - rowH,
        width: contentWidth,
        height: rowH,
        color: surface,
      });
    }
    page.drawLine({
      start: { x: margin, y: y - rowH },
      end: { x: pageWidth - margin, y: y - rowH },
      thickness: 0.6,
      color: border,
    });

    const ty = y - 17;
    page.drawText(String(index + 1), { x: colX.idx, y: ty, size: 9, font: fontRegular, color: muted });
    page.drawText(safeText(item.product_name).slice(0, 38), { x: colX.name, y: ty, size: 9.2, font: fontBold, color: navy });
    page.drawText(safeText(displaySize(item.size)), { x: colX.size, y: ty, size: 9, font: fontRegular, color: muted });
    page.drawText(String(item.quantity), { x: colX.qty + 4, y: ty, size: 9, font: fontBold, color: navy });
    page.drawText(pdfMoney(item.unit_cost), { x: colX.cost, y: ty, size: 9, font: fontRegular, color: muted });
    const lt = pdfMoney(item.line_total);
    page.drawText(lt, {
      x: colX.total - fontBold.widthOfTextAtSize(lt, 9.2),
      y: ty,
      size: 9.2,
      font: fontBold,
      color: navy,
    });
    y -= rowH;
  });

  y -= 22;
  const sumW = 240;
  const sumX = pageWidth - margin - sumW;
  page.drawRectangle({
    x: sumX,
    y: y - 52,
    width: sumW,
    height: 52,
    color: rgb(0.94, 0.99, 0.98),
    borderColor: teal,
    borderWidth: 1,
  });
  page.drawText(`Total Units Added: ${totalUnits}`, {
    x: sumX + 12,
    y: y - 20,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  const totStr = pdfMoney(data.total_amount);
  page.drawText("TOTAL COST:", { x: sumX + 12, y: y - 40, size: 10.5, font: fontBold, color: navy });
  page.drawText(totStr, {
    x: sumX + sumW - 12 - fontBold.widthOfTextAtSize(totStr, 11.5),
    y: y - 40,
    size: 11.5,
    font: fontBold,
    color: teal,
  });

  if (data.notes) {
    y -= 28;
    page.drawText(`Notes: ${safeText(data.notes).slice(0, 100)}`, {
      x: margin,
      y,
      size: 8.5,
      font: fontRegular,
      color: muted,
    });
  }

  page.drawLine({
    start: { x: margin, y: 66 },
    end: { x: pageWidth - margin, y: 66 },
    thickness: 0.7,
    color: border,
  });
  page.drawText(
    "Stock added strictly to the specified college's inventory ledger via atomic transaction.",
    { x: margin, y: 48, size: 8, font: fontRegular, color: muted }
  );

  return Buffer.from(await pdf.save());
}
