import { PDFDocument, StandardFonts, rgb, type PDFImage } from "pdf-lib";
import QRCode from "qrcode";
import { format } from "date-fns";
import { CURRENCY_CODE } from "@/lib/constants";
import { displaySize } from "@/lib/format";
import { fetchPinnedHttpsImage } from "@/lib/security/url";

export interface ReceiptPdfData {
  receipt_number: string;
  sold_at: string;
  verify_url: string;
  college: {
    name: string;
    code: string;
    address?: string | null;
    city?: string | null;
    phone?: string | null;
    email?: string | null;
    logo_url?: string | null;
  };
  student: {
    name: string;
    phone: string;
    email?: string | null;
    student_id_number?: string | null;
    class_department?: string | null;
  };
  agent_name: string;
  payment_method: string;
  payment_reference?: string | null;
  payment_status: string;
  subtotal: number;
  discount_amount: number;
  grand_total: number;
  notes?: string | null;
  items: Array<{
    product_name: string;
    size: string;
    quantity: number;
    unit_price: number;
    total_amount: number;
  }>;
}

// pdf-lib StandardFonts (WinAnsi) cannot render the ₹ glyph, so use crisp ASCII prefix.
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
  // Replace common Unicode chars unsupported by WinAnsi StandardFonts
  return text
    .replace(/₹/g, "Rs. ")
    .replace(/[—–]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

async function tryEmbedCollegeLogo(
  pdf: PDFDocument,
  logoUrl?: string | null
): Promise<PDFImage | null> {
  if (!logoUrl) return null;
  const fetched = await fetchPinnedHttpsImage(logoUrl, {
    maxBytes: 2 * 1024 * 1024,
    timeoutMs: 3000,
  });
  if (!fetched) return null;
  try {
    if (fetched.contentType.includes("image/png")) {
      return await pdf.embedPng(fetched.bytes);
    }
    if (
      fetched.contentType.includes("image/jpeg") ||
      fetched.contentType.includes("image/jpg")
    ) {
      return await pdf.embedJpg(fetched.bytes);
    }
    return null;
  } catch {
    return null;
  }
}

export async function generateReceiptPdf(data: ReceiptPdfData): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Uniform Receipt ${data.receipt_number}`);
  pdf.setAuthor(`${data.college.name} Uniform Store`);

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // A4 Portrait
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  let page = pdf.addPage([pageWidth, pageHeight]);

  // Colors
  const navy = rgb(0.06, 0.09, 0.16);
  const brandBlue = rgb(0.11, 0.25, 0.69);
  const muted = rgb(0.39, 0.45, 0.55);
  const border = rgb(0.85, 0.88, 0.92);
  const surface = rgb(0.97, 0.98, 0.99);
  const emerald = rgb(0.02, 0.47, 0.34);
  const emeraldBg = rgb(0.92, 0.99, 0.96);
  const amber = rgb(0.71, 0.33, 0.04);
  const amberBg = rgb(1.0, 0.97, 0.9);
  const white = rgb(1, 1, 1);

  // Top banner
  page.drawRectangle({
    x: 0,
    y: pageHeight - 108,
    width: pageWidth,
    height: 108,
    color: navy,
  });

  // Optional logo or crisp college monogram badge
  const logoImg = await tryEmbedCollegeLogo(pdf, data.college.logo_url);
  let headerTextX = margin;
  if (logoImg) {
    page.drawRectangle({
      x: margin,
      y: pageHeight - 84,
      width: 56,
      height: 56,
      color: white,
      borderRadius: 8,
    } as Parameters<typeof page.drawRectangle>[0]);
    page.drawImage(logoImg, {
      x: margin + 4,
      y: pageHeight - 80,
      width: 48,
      height: 48,
    });
    headerTextX = margin + 70;
  } else {
    page.drawRectangle({
      x: margin,
      y: pageHeight - 80,
      width: 48,
      height: 48,
      color: brandBlue,
    });
    const codeTxt = safeText(data.college.code, "CU").slice(0, 4).toUpperCase();
    const cw = fontBold.widthOfTextAtSize(codeTxt, 14);
    page.drawText(codeTxt, {
      x: margin + (48 - cw) / 2,
      y: pageHeight - 61,
      size: 14,
      font: fontBold,
      color: white,
    });
    headerTextX = margin + 62;
  }

  page.drawText(safeText(data.college.name), {
    x: headerTextX,
    y: pageHeight - 48,
    size: 16,
    font: fontBold,
    color: white,
  });
  page.drawText("UNIFORM STORE  |  OFFICIAL SALES RECEIPT", {
    x: headerTextX,
    y: pageHeight - 64,
    size: 8.5,
    font: fontBold,
    color: rgb(0.58, 0.77, 0.99),
  });

  const addrLine = [data.college.address, data.college.city, data.college.phone]
    .filter(Boolean)
    .join("  •  ");
  if (addrLine) {
    page.drawText(safeText(addrLine).slice(0, 74), {
      x: headerTextX,
      y: pageHeight - 78,
      size: 8,
      font: fontRegular,
      color: rgb(0.8, 0.84, 0.89),
    });
  }

  // Right receipt badge in banner
  const rLabel = "RECEIPT NO.";
  const rLabelW = fontBold.widthOfTextAtSize(rLabel, 7.5);
  page.drawText(rLabel, {
    x: pageWidth - margin - rLabelW,
    y: pageHeight - 42,
    size: 7.5,
    font: fontBold,
    color: rgb(0.58, 0.77, 0.99),
  });
  const rNum = safeText(data.receipt_number);
  const rNumW = fontBold.widthOfTextAtSize(rNum, 12);
  page.drawText(rNum, {
    x: pageWidth - margin - rNumW,
    y: pageHeight - 58,
    size: 12,
    font: fontBold,
    color: white,
  });
  const dateStr = format(new Date(data.sold_at), "dd MMM yyyy, hh:mm a");
  const dateW = fontRegular.widthOfTextAtSize(dateStr, 8.5);
  page.drawText(dateStr, {
    x: pageWidth - margin - dateW,
    y: pageHeight - 73,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.8, 0.84, 0.89),
  });

  let y = pageHeight - 134;

  // Info cards side by side: Student Details | Payment & Agent Info
  const boxGap = 14;
  const boxW = (contentWidth - boxGap) / 2;
  const boxH = 98;

  // Student Box
  page.drawRectangle({
    x: margin,
    y: y - boxH,
    width: boxW,
    height: boxH,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawText("BILLED TO (STUDENT / CUSTOMER)", {
    x: margin + 12,
    y: y - 16,
    size: 7.5,
    font: fontBold,
    color: brandBlue,
  });
  page.drawText(safeText(data.student.name), {
    x: margin + 12,
    y: y - 34,
    size: 11.5,
    font: fontBold,
    color: navy,
  });
  page.drawText(`Mobile: ${safeText(data.student.phone)}`, {
    x: margin + 12,
    y: y - 50,
    size: 8.8,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`Email: ${safeText(data.student.email, "Not provided")}`, {
    x: margin + 12,
    y: y - 64,
    size: 8.8,
    font: fontRegular,
    color: muted,
  });
  const studentMeta = [
    data.student.student_id_number ? `ID: ${data.student.student_id_number}` : null,
    data.student.class_department ? `Dept: ${data.student.class_department}` : null,
  ]
    .filter(Boolean)
    .join("  |  ");
  if (studentMeta) {
    page.drawText(safeText(studentMeta).slice(0, 44), {
      x: margin + 12,
      y: y - 79,
      size: 8.2,
      font: fontRegular,
      color: muted,
    });
  }

  // Payment Box
  const rightBoxX = margin + boxW + boxGap;
  page.drawRectangle({
    x: rightBoxX,
    y: y - boxH,
    width: boxW,
    height: boxH,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawText("PAYMENT & SALE DETAILS", {
    x: rightBoxX + 12,
    y: y - 16,
    size: 7.5,
    font: fontBold,
    color: brandBlue,
  });

  // Payment status pill
  const isPaid = data.payment_status.toLowerCase() === "paid";
  const statusLabel = safeText(data.payment_status.toUpperCase());
  const statusW = fontBold.widthOfTextAtSize(statusLabel, 8) + 14;
  page.drawRectangle({
    x: rightBoxX + boxW - statusW - 12,
    y: y - 34,
    width: statusW,
    height: 18,
    color: isPaid ? emeraldBg : amberBg,
    borderColor: isPaid ? emerald : amber,
    borderWidth: 0.75,
  });
  page.drawText(statusLabel, {
    x: rightBoxX + boxW - statusW - 5,
    y: y - 28,
    size: 8,
    font: fontBold,
    color: isPaid ? emerald : amber,
  });

  page.drawText(`Method: ${safeText(data.payment_method)}`, {
    x: rightBoxX + 12,
    y: y - 35,
    size: 9.5,
    font: fontBold,
    color: navy,
  });
  page.drawText(`Ref / Txn ID: ${safeText(data.payment_reference, "N/A")}`, {
    x: rightBoxX + 12,
    y: y - 51,
    size: 8.6,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`Sales Agent: ${safeText(data.agent_name)}`, {
    x: rightBoxX + 12,
    y: y - 66,
    size: 8.6,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`College Code: ${safeText(data.college.code)}`, {
    x: rightBoxX + 12,
    y: y - 81,
    size: 8.2,
    font: fontRegular,
    color: muted,
  });

  y -= boxH + 24;

  // Table columns
  const colX = {
    idx: margin + 8,
    name: margin + 32,
    size: margin + 275,
    qty: margin + 345,
    price: margin + 392,
    total: pageWidth - margin - 8,
  };

  const drawTableHeader = () => {
    page.drawRectangle({
      x: margin,
      y: y - 24,
      width: contentWidth,
      height: 24,
      color: navy,
    });
    page.drawText("#", { x: colX.idx, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("ITEM DESCRIPTION", { x: colX.name, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("SIZE", { x: colX.size, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("QTY", { x: colX.qty, y: y - 16, size: 8.5, font: fontBold, color: white });
    page.drawText("UNIT PRICE", { x: colX.price, y: y - 16, size: 8.5, font: fontBold, color: white });
    const totHdr = "AMOUNT";
    const totHdrW = fontBold.widthOfTextAtSize(totHdr, 8.5);
    page.drawText(totHdr, {
      x: colX.total - totHdrW,
      y: y - 16,
      size: 8.5,
      font: fontBold,
      color: white,
    });
    y -= 24;
  };

  drawTableHeader();

  data.items.forEach((item, index) => {
    if (y < 185) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - 56;
      drawTableHeader();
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

    const textY = y - 17;
    page.drawText(String(index + 1), {
      x: colX.idx,
      y: textY,
      size: 9,
      font: fontRegular,
      color: muted,
    });
    page.drawText(safeText(item.product_name).slice(0, 38), {
      x: colX.name,
      y: textY,
      size: 9.2,
      font: fontBold,
      color: navy,
    });
    page.drawText(safeText(displaySize(item.size)), {
      x: colX.size,
      y: textY,
      size: 9,
      font: fontRegular,
      color: muted,
    });
    page.drawText(String(item.quantity), {
      x: colX.qty + 4,
      y: textY,
      size: 9,
      font: fontBold,
      color: navy,
    });
    page.drawText(pdfMoney(item.unit_price), {
      x: colX.price,
      y: textY,
      size: 9,
      font: fontRegular,
      color: muted,
    });
    const amtStr = pdfMoney(item.total_amount);
    const amtW = fontBold.widthOfTextAtSize(amtStr, 9.2);
    page.drawText(amtStr, {
      x: colX.total - amtW,
      y: textY,
      size: 9.2,
      font: fontBold,
      color: navy,
    });

    y -= rowH;
  });

  // Totals & QR verification block
  y -= 20;
  if (y < 170) {
    page = pdf.addPage([pageWidth, pageHeight]);
    y = pageHeight - 60;
  }

  // Generate QR code PNG buffer
  const qrBuffer = await QRCode.toBuffer(data.verify_url, {
    type: "png",
    width: 180,
    margin: 1,
    color: { dark: "#0F172A", light: "#FFFFFF" },
  });
  const qrImage = await pdf.embedPng(qrBuffer);

  // Left: QR verification card
  const qrBoxSize = 96;
  page.drawRectangle({
    x: margin,
    y: y - qrBoxSize,
    width: 242,
    height: qrBoxSize,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawImage(qrImage, {
    x: margin + 8,
    y: y - qrBoxSize + 8,
    width: 80,
    height: 80,
  });
  page.drawText("SCAN TO VERIFY RECEIPT", {
    x: margin + 98,
    y: y - 24,
    size: 7.5,
    font: fontBold,
    color: brandBlue,
  });
  page.drawText(safeText(data.receipt_number), {
    x: margin + 98,
    y: y - 40,
    size: 9.5,
    font: fontBold,
    color: navy,
  });
  page.drawText("Digital verification code", {
    x: margin + 98,
    y: y - 55,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText("Issued by UniformOps Store", {
    x: margin + 98,
    y: y - 68,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });

  // Right: Totals summary
  const sumX = pageWidth - margin - 230;
  const sumW = 230;
  const drawSumLine = (label: string, value: string, yPos: number, bold = false) => {
    page.drawText(label, {
      x: sumX + 8,
      y: yPos,
      size: bold ? 10.5 : 9.2,
      font: bold ? fontBold : fontRegular,
      color: bold ? navy : muted,
    });
    const vw = (bold ? fontBold : fontRegular).widthOfTextAtSize(value, bold ? 11.5 : 9.2);
    page.drawText(value, {
      x: sumX + sumW - vw - 8,
      y: yPos,
      size: bold ? 11.5 : 9.2,
      font: bold ? fontBold : fontRegular,
      color: bold ? emerald : navy,
    });
  };

  drawSumLine("Subtotal", pdfMoney(data.subtotal), y - 18);
  drawSumLine("Discount", `- ${pdfMoney(data.discount_amount)}`, y - 36);
  page.drawRectangle({
    x: sumX,
    y: y - 80,
    width: sumW,
    height: 32,
    color: emeraldBg,
    borderColor: emerald,
    borderWidth: 1,
  });
  drawSumLine("GRAND TOTAL", pdfMoney(data.grand_total), y - 68, true);

  y -= qrBoxSize + 24;

  if (data.notes) {
    page.drawText("Notes:", { x: margin, y, size: 8.5, font: fontBold, color: navy });
    page.drawText(safeText(data.notes).slice(0, 100), {
      x: margin + 36,
      y,
      size: 8.5,
      font: fontRegular,
      color: muted,
    });
    y -= 20;
  }

  // Footer
  page.drawLine({
    start: { x: margin, y: 74 },
    end: { x: pageWidth - margin, y: 74 },
    thickness: 0.8,
    color: border,
  });
  const thanks = `Thank you for purchasing your college uniform from ${safeText(data.college.name)}!`;
  const tw = fontBold.widthOfTextAtSize(thanks, 9);
  page.drawText(thanks, {
    x: Math.max(margin, (pageWidth - tw) / 2),
    y: 56,
    size: 9,
    font: fontBold,
    color: navy,
  });
  const foot = "This is a computer-generated receipt with unique QR verification. No signature required.";
  const fw = fontRegular.widthOfTextAtSize(foot, 7.5);
  page.drawText(foot, {
    x: (pageWidth - fw) / 2,
    y: 42,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });

  const pdfBytes = await pdf.save();
  return Buffer.from(pdfBytes);
}
