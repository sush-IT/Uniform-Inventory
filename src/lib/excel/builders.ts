import ExcelJS from "exceljs";
import { format } from "date-fns";
import { displaySize } from "@/lib/format";
import { CURRENCY_CODE } from "@/lib/constants";
import { sanitizeExcelCell } from "@/lib/security/http";

const BRAND_BLUE = "1E40AF";
const BRAND_BLUE_LIGHT = "EFF6FF";
const BORDER_COLOR = "CBD5E1";
const ZEBRA_COLOR = "F8FAFC";
const TOTAL_BG = "E2E8F0";

function currencyFormat(): string {
  return CURRENCY_CODE === "INR" ? "₹#,##0.00" : "$#,##0.00";
}

function thinBorder(): Partial<ExcelJS.Borders> {
  return {
    top: { style: "thin", color: { argb: BORDER_COLOR } },
    left: { style: "thin", color: { argb: BORDER_COLOR } },
    bottom: { style: "thin", color: { argb: BORDER_COLOR } },
    right: { style: "thin", color: { argb: BORDER_COLOR } },
  };
}

function applySheetHeader(
  sheet: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  colCount: number
) {
  sheet.mergeCells(1, 1, 1, colCount);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: "Calibri", size: 15, bold: true, color: { argb: "FFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_BLUE } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 32;

  sheet.mergeCells(2, 1, 2, colCount);
  const subCell = sheet.getCell(2, 1);
  subCell.value = `${subtitle}  |  Generated: ${format(new Date(), "dd MMM yyyy, hh:mm a")}`;
  subCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "1E3A8A" } };
  subCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_BLUE_LIGHT } };
  subCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(2).height = 20;

  sheet.addRow([]);
  sheet.getRow(3).height = 8;
}

function styleTableHeaderRow(row: ExcelJS.Row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "0F172A" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = thinBorder();
  });
}

function styleDataRow(row: ExcelJS.Row, index: number) {
  row.height = 20;
  row.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 10, color: { argb: "0F172A" } };
    if (index % 2 === 1) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_COLOR } };
    }
    cell.border = thinBorder();
    cell.alignment = { vertical: "middle" };
  });
}

function styleTotalRow(row: ExcelJS.Row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "0F172A" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_BG } };
    cell.border = {
      top: { style: "medium", color: { argb: "0F172A" } },
      bottom: { style: "double", color: { argb: "0F172A" } },
      left: { style: "thin", color: { argb: BORDER_COLOR } },
      right: { style: "thin", color: { argb: BORDER_COLOR } },
    };
    cell.alignment = { vertical: "middle" };
  });
}

export interface InventoryExportRow {
  college_name: string;
  college_code: string;
  product_name: string;
  category: string;
  sku: string | null;
  size: string;
  quantity: number;
  unit_price: number;
  low_stock_threshold: number;
  updated_at: string;
}

export interface SalesExportRow {
  transaction_code: string;
  sold_at: string;
  college_name: string;
  college_code: string;
  agent_name: string;
  agent_email: string;
  product_name: string;
  category: string;
  size: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  notes: string | null;
}

export async function buildInventoryWorkbook(
  rows: InventoryExportRow[],
  options: { title: string; subtitle: string; groupByCollege?: boolean }
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "College Uniform Inventory & Sales Management System";
  wb.created = new Date();

  const populateSheet = (
    sheet: ExcelJS.Worksheet,
    sheetTitle: string,
    sheetSubtitle: string,
    sheetRows: InventoryExportRow[]
  ) => {
    const headers = [
      "College",
      "Code",
      "Product",
      "Category",
      "SKU",
      "Size",
      "Available Qty",
      "Threshold",
      "Status",
      "Unit Price",
      "Stock Value",
      "Last Updated",
    ];
    applySheetHeader(sheet, sheetTitle, sheetSubtitle, headers.length);

    sheet.columns = [
      { key: "college", width: 26 },
      { key: "code", width: 10 },
      { key: "product", width: 24 },
      { key: "category", width: 18 },
      { key: "sku", width: 14 },
      { key: "size", width: 11 },
      { key: "qty", width: 14 },
      { key: "threshold", width: 11 },
      { key: "status", width: 14 },
      { key: "price", width: 14 },
      { key: "value", width: 16 },
      { key: "updated", width: 20 },
    ];

    const headerRow = sheet.addRow(headers);
    styleTableHeaderRow(headerRow);
    sheet.views = [{ state: "frozen", ySplit: 4 }];

    const startRow = 5;
    sheetRows.forEach((r, idx) => {
      const status =
        r.quantity <= 0
          ? "OUT OF STOCK"
          : r.quantity <= r.low_stock_threshold
          ? "LOW STOCK"
          : "IN STOCK";

      const row = sheet.addRow([
        sanitizeExcelCell(r.college_name),
        sanitizeExcelCell(r.college_code),
        sanitizeExcelCell(r.product_name),
        sanitizeExcelCell(r.category),
        sanitizeExcelCell(r.sku || "—"),
        sanitizeExcelCell(displaySize(r.size)),
        r.quantity,
        r.low_stock_threshold,
        status,
        Number(r.unit_price),
        Number(r.quantity) * Number(r.unit_price),
        format(new Date(r.updated_at), "dd MMM yyyy, hh:mm a"),
      ]);
      styleDataRow(row, idx);

      row.getCell(6).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(7).numFmt = "#,##0";
      row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
      row.getCell(8).numFmt = "#,##0";
      row.getCell(8).alignment = { horizontal: "right", vertical: "middle" };
      row.getCell(9).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(10).numFmt = currencyFormat();
      row.getCell(11).numFmt = currencyFormat();

      if (status === "OUT OF STOCK") {
        row.getCell(9).font = { bold: true, color: { argb: "BE123C" } };
        row.getCell(9).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4E6" } };
      } else if (status === "LOW STOCK") {
        row.getCell(9).font = { bold: true, color: { argb: "B45309" } };
        row.getCell(9).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FEF3C7" } };
      } else {
        row.getCell(9).font = { bold: true, color: { argb: "047857" } };
      }
    });

    const endRow = Math.max(startRow, startRow + sheetRows.length - 1);
    const totalRow = sheet.addRow([
      "TOTAL",
      "",
      `${sheetRows.length} SKU row(s)`,
      "",
      "",
      "",
      sheetRows.length > 0 ? { formula: `SUM(G${startRow}:G${endRow})` } : 0,
      "",
      "",
      "",
      sheetRows.length > 0 ? { formula: `SUM(K${startRow}:K${endRow})` } : 0,
      "",
    ]);
    styleTotalRow(totalRow);
    totalRow.getCell(7).numFmt = "#,##0";
    totalRow.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
    totalRow.getCell(11).numFmt = currencyFormat();
    totalRow.getCell(11).alignment = { horizontal: "right", vertical: "middle" };
  };

  if (options.groupByCollege) {
    // Summary sheet first
    const summarySheet = wb.addWorksheet("College Summary");
    const collegeMap = new Map<string, { name: string; code: string; rows: InventoryExportRow[] }>();
    for (const r of rows) {
      const key = r.college_code || r.college_name;
      if (!collegeMap.has(key)) {
        collegeMap.set(key, { name: r.college_name, code: r.college_code, rows: [] });
      }
      collegeMap.get(key)!.rows.push(r);
    }

    const sHeaders = ["College", "Code", "SKU Rows", "Total Units", "Low Stock Items", "Out of Stock Items", "Inventory Value"];
    applySheetHeader(summarySheet, options.title, options.subtitle, sHeaders.length);
    summarySheet.columns = [
      { width: 28 },
      { width: 12 },
      { width: 12 },
      { width: 14 },
      { width: 16 },
      { width: 18 },
      { width: 18 },
    ];
    styleTableHeaderRow(summarySheet.addRow(sHeaders));
    summarySheet.views = [{ state: "frozen", ySplit: 4 }];

    const startRow = 5;
    let idx = 0;
    for (const group of collegeMap.values()) {
      const totalUnits = group.rows.reduce((a, b) => a + b.quantity, 0);
      const lowCount = group.rows.filter((r) => r.quantity > 0 && r.quantity <= r.low_stock_threshold).length;
      const outCount = group.rows.filter((r) => r.quantity <= 0).length;
      const val = group.rows.reduce((a, b) => a + b.quantity * Number(b.unit_price), 0);

      const row = summarySheet.addRow([sanitizeExcelCell(group.name), sanitizeExcelCell(group.code), group.rows.length, totalUnits, lowCount, outCount, val]);
      styleDataRow(row, idx++);
      row.getCell(3).numFmt = "#,##0";
      row.getCell(4).numFmt = "#,##0";
      row.getCell(5).numFmt = "#,##0";
      row.getCell(6).numFmt = "#,##0";
      row.getCell(7).numFmt = currencyFormat();
    }

    const endRow = Math.max(startRow, startRow + collegeMap.size - 1);
    const totalRow = summarySheet.addRow([
      "GRAND TOTAL",
      "",
      collegeMap.size > 0 ? { formula: `SUM(C${startRow}:C${endRow})` } : 0,
      collegeMap.size > 0 ? { formula: `SUM(D${startRow}:D${endRow})` } : 0,
      collegeMap.size > 0 ? { formula: `SUM(E${startRow}:E${endRow})` } : 0,
      collegeMap.size > 0 ? { formula: `SUM(F${startRow}:F${endRow})` } : 0,
      collegeMap.size > 0 ? { formula: `SUM(G${startRow}:G${endRow})` } : 0,
    ]);
    styleTotalRow(totalRow);
    for (const col of [3, 4, 5, 6]) totalRow.getCell(col).numFmt = "#,##0";
    totalRow.getCell(7).numFmt = currencyFormat();

    const usedNames = new Set<string>(["College Summary"]);
    for (const group of collegeMap.values()) {
      let baseName = `${group.code} - ${group.name}`.replace(/[:\\/?*\[\]]/g, " ").trim().slice(0, 28);
      if (!baseName) baseName = "College";
      let sheetName = baseName;
      let counter = 2;
      while (usedNames.has(sheetName.toLowerCase())) {
        sheetName = `${baseName.slice(0, 24)} (${counter++})`;
      }
      usedNames.add(sheetName.toLowerCase());
      const ws = wb.addWorksheet(sheetName);
      populateSheet(ws, `${group.name} (${group.code}) — Inventory`, options.subtitle, group.rows);
    }
  } else {
    const ws = wb.addWorksheet("Complete Inventory");
    populateSheet(ws, options.title, options.subtitle, rows);
  }

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function buildSalesWorkbook(
  rows: SalesExportRow[],
  options: { title: string; subtitle: string }
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "College Uniform Inventory & Sales Management System";
  wb.created = new Date();

  const sheet = wb.addWorksheet("Sales Report");
  const headers = [
    "Transaction ID",
    "Date & Time",
    "College",
    "Code",
    "Agent",
    "Product",
    "Category",
    "Size",
    "Qty",
    "Unit Price",
    "Total Amount",
    "Notes",
  ];
  applySheetHeader(sheet, options.title, options.subtitle, headers.length);

  sheet.columns = [
    { width: 22 },
    { width: 21 },
    { width: 25 },
    { width: 10 },
    { width: 22 },
    { width: 24 },
    { width: 18 },
    { width: 10 },
    { width: 9 },
    { width: 14 },
    { width: 16 },
    { width: 28 },
  ];
  styleTableHeaderRow(sheet.addRow(headers));
  sheet.views = [{ state: "frozen", ySplit: 4 }];

  const startRow = 5;
  rows.forEach((r, idx) => {
    const row = sheet.addRow([
      sanitizeExcelCell(r.transaction_code),
      format(new Date(r.sold_at), "dd MMM yyyy, hh:mm a"),
      sanitizeExcelCell(r.college_name),
      sanitizeExcelCell(r.college_code),
      sanitizeExcelCell(r.agent_name),
      sanitizeExcelCell(r.product_name),
      sanitizeExcelCell(r.category),
      sanitizeExcelCell(displaySize(r.size)),
      r.quantity,
      Number(r.unit_price),
      Number(r.total_amount),
      sanitizeExcelCell(r.notes || ""),
    ]);
    styleDataRow(row, idx);
    row.getCell(8).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(9).numFmt = "#,##0";
    row.getCell(9).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(10).numFmt = currencyFormat();
    row.getCell(11).numFmt = currencyFormat();
  });

  const endRow = Math.max(startRow, startRow + rows.length - 1);
  const totalRow = sheet.addRow([
    "TOTAL",
    `${rows.length} transaction(s)`,
    "",
    "",
    "",
    "",
    "",
    "",
    rows.length > 0 ? { formula: `SUM(I${startRow}:I${endRow})` } : 0,
    "",
    rows.length > 0 ? { formula: `SUM(K${startRow}:K${endRow})` } : 0,
    "",
  ]);
  styleTotalRow(totalRow);
  totalRow.getCell(9).numFmt = "#,##0";
  totalRow.getCell(9).alignment = { horizontal: "right", vertical: "middle" };
  totalRow.getCell(11).numFmt = currencyFormat();
  totalRow.getCell(11).alignment = { horizontal: "right", vertical: "middle" };

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function buildGroupedSalesWorkbook(
  rows: SalesExportRow[],
  groupBy: "agent" | "college",
  options: { title: string; subtitle: string }
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "College Uniform Inventory & Sales Management System";
  wb.created = new Date();

  const summarySheet = wb.addWorksheet(groupBy === "agent" ? "Agent Summary" : "College Summary");
  const groups = new Map<string, { label: string; secondary: string; rows: SalesExportRow[] }>();

  for (const r of rows) {
    const key = groupBy === "agent" ? r.agent_email : r.college_code;
    const label = groupBy === "agent" ? r.agent_name : r.college_name;
    const secondary = groupBy === "agent" ? r.agent_email : r.college_code;
    if (!groups.has(key)) {
      groups.set(key, { label, secondary, rows: [] });
    }
    groups.get(key)!.rows.push(r);
  }

  const sHeaders = [
    groupBy === "agent" ? "Agent Name" : "College Name",
    groupBy === "agent" ? "Email" : "Code",
    "Transactions",
    "Total Units Sold",
    "Total Revenue",
    "Avg Order Value",
    "Last Sale Date",
  ];
  applySheetHeader(summarySheet, options.title, options.subtitle, sHeaders.length);
  summarySheet.columns = [
    { width: 28 },
    { width: 26 },
    { width: 14 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 21 },
  ];
  styleTableHeaderRow(summarySheet.addRow(sHeaders));
  summarySheet.views = [{ state: "frozen", ySplit: 4 }];

  const sortedGroups = [...groups.values()].sort(
    (a, b) =>
      b.rows.reduce((s, r) => s + Number(r.total_amount), 0) -
      a.rows.reduce((s, r) => s + Number(r.total_amount), 0)
  );

  const startRow = 5;
  sortedGroups.forEach((g, idx) => {
    const units = g.rows.reduce((s, r) => s + r.quantity, 0);
    const revenue = g.rows.reduce((s, r) => s + Number(r.total_amount), 0);
    const avg = g.rows.length > 0 ? revenue / g.rows.length : 0;
    const latest = g.rows.reduce(
      (max, r) => (r.sold_at > max ? r.sold_at : max),
      g.rows[0]?.sold_at ?? ""
    );

    const row = summarySheet.addRow([
      sanitizeExcelCell(g.label),
      sanitizeExcelCell(g.secondary),
      g.rows.length,
      units,
      revenue,
      avg,
      latest ? format(new Date(latest), "dd MMM yyyy, hh:mm a") : "—",
    ]);
    styleDataRow(row, idx);
    row.getCell(3).numFmt = "#,##0";
    row.getCell(4).numFmt = "#,##0";
    row.getCell(5).numFmt = currencyFormat();
    row.getCell(6).numFmt = currencyFormat();
  });

  const endRow = Math.max(startRow, startRow + sortedGroups.length - 1);
  const totalRow = summarySheet.addRow([
    "GRAND TOTAL",
    "",
    sortedGroups.length > 0 ? { formula: `SUM(C${startRow}:C${endRow})` } : 0,
    sortedGroups.length > 0 ? { formula: `SUM(D${startRow}:D${endRow})` } : 0,
    sortedGroups.length > 0 ? { formula: `SUM(E${startRow}:E${endRow})` } : 0,
    "",
    "",
  ]);
  styleTotalRow(totalRow);
  totalRow.getCell(3).numFmt = "#,##0";
  totalRow.getCell(4).numFmt = "#,##0";
  totalRow.getCell(5).numFmt = currencyFormat();

  // Add detailed transactions sheet
  const detailSheet = wb.addWorksheet("Detailed Transactions");
  const dHeaders = [
    "Transaction ID",
    "Date & Time",
    "College",
    "Agent",
    "Product",
    "Size",
    "Qty",
    "Unit Price",
    "Total Amount",
  ];
  applySheetHeader(detailSheet, `${options.title} — Transactions`, options.subtitle, dHeaders.length);
  detailSheet.columns = [
    { width: 22 },
    { width: 21 },
    { width: 25 },
    { width: 22 },
    { width: 24 },
    { width: 10 },
    { width: 9 },
    { width: 14 },
    { width: 16 },
  ];
  styleTableHeaderRow(detailSheet.addRow(dHeaders));
  detailSheet.views = [{ state: "frozen", ySplit: 4 }];

  rows.forEach((r, idx) => {
    const row = detailSheet.addRow([
      sanitizeExcelCell(r.transaction_code),
      format(new Date(r.sold_at), "dd MMM yyyy, hh:mm a"),
      sanitizeExcelCell(r.college_name),
      sanitizeExcelCell(r.agent_name),
      sanitizeExcelCell(r.product_name),
      sanitizeExcelCell(displaySize(r.size)),
      r.quantity,
      Number(r.unit_price),
      Number(r.total_amount),
    ]);
    styleDataRow(row, idx);
    row.getCell(7).numFmt = "#,##0";
    row.getCell(8).numFmt = currencyFormat();
    row.getCell(9).numFmt = currencyFormat();
  });

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
