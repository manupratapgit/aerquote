/** RFx template (fixed buyer format) and V1 Kaveri's quote, which ignores the template. */
import ExcelJS from "exceljs";
import path from "node:path";
import { CATALOG } from "./catalog";
import { quoteFor } from "./quotes";
import { QUESTIONS, RFX, BUYER } from "./rfx";

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE9FE" } };

export async function writeRfxTemplate(outDir: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = BUYER.org;
  const lines = wb.addWorksheet("Lines");
  lines.addRow([`${RFX.code} · ${RFX.title} · ${BUYER.org}`]).font = { bold: true, size: 13 };
  lines.addRow([`Response due ${RFX.due_date}. Fill the yellow columns only. Do not change line numbers.`]);
  lines.addRow([]);
  const head = [
    "Line No", "Buyer Item Code", "Manufacturer", "MPN", "Description", "Specification", "Approved Alternates", "UoM",
    "Annual Qty", "Unit Price (INR ex-GST)", "Pack Size", "GST %", "Lead Time (days)", "Remarks",
  ];
  const hr = lines.addRow(head);
  hr.eachCell((c) => { c.font = { bold: true }; c.fill = HEADER_FILL; c.border = { bottom: { style: "thin" } }; });
  CATALOG.forEach((it, i) => {
    const r = lines.addRow([
      i + 1, it.code, it.manufacturer ?? "Any (to spec)", it.mpn ?? "", it.description,
      Object.entries(it.specs).map(([k, v]) => `${k}: ${v}`).join("; "),
      it.approved_alternates.map((a) => `${a.manufacturer} ${a.mpn}`).join(", ") || "None",
      it.rfx_uom, it.annual_qty, null, null, null, null, null,
    ]);
    for (const col of [10, 11, 12, 13, 14]) r.getCell(col).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7CC" } };
  });
  lines.columns.forEach((c, i) => (c.width = [8, 16, 18, 18, 50, 50, 30, 14, 12, 18, 12, 8, 14, 24][i]));
  lines.views = [{ state: "frozen", ySplit: 4 }];

  const terms = wb.addWorksheet("Terms");
  terms.addRow(["Term", "Requirement"]).font = { bold: true };
  for (const [k, v] of Object.entries(RFX.terms)) terms.addRow([k.replace(/_/g, " "), String(v)]);
  terms.columns = [{ width: 22 }, { width: 90 }];

  const q = wb.addWorksheet("Questionnaire");
  const qh = q.addRow(["Q No", "Question", "Type", "Gate", "Applies to", "Answer", "Evidence attached"]);
  qh.eachCell((c) => { c.font = { bold: true }; c.fill = HEADER_FILL; });
  for (const x of QUESTIONS) q.addRow([x.q_no, x.text, x.type, x.is_gate ? "Yes" : "No", x.applies_to_category?.join(", ") ?? "All", "", ""]);
  q.columns = [{ width: 6 }, { width: 80 }, { width: 10 }, { width: 8 }, { width: 40 }, { width: 24 }, { width: 24 }];

  await wb.xlsx.writeFile(path.join(outDir, "RFQ-MRO-26-0142_RFx_Template.xlsx"));
}

export async function writeV1(outDir: string) {
  const quote = quoteFor("V1");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kaveri Industrial Supplies";

  const letterhead = (ws: ExcelJS.Worksheet, title: string) => {
    ws.mergeCells("A1:H1");
    ws.getCell("A1").value = "KAVERI INDUSTRIAL SUPPLIES";
    ws.getCell("A1").font = { bold: true, size: 16, color: { argb: "FF1F3A93" } };
    ws.mergeCells("A2:H2");
    ws.getCell("A2").value = "Gat No. 112, Bhosari MIDC, Pune 411026  |  Ph 020-2712 0000  |  sales@kaveri-industrial.example";
    ws.mergeCells("A3:H3");
    ws.getCell("A3").value = `Quotation KIS/Q/26-27/0418  dt. 05-Dec-2026   To: Narmada Auto Components Pvt Ltd, Chakan   Your Ref: ${RFX.code}`;
    ws.mergeCells("A4:H4");
    ws.getCell("A4").value = title;
    ws.getCell("A4").font = { bold: true, size: 12 };
    ws.getCell("A4").alignment = { horizontal: "center" };
    // two-level merged header
    ws.mergeCells("A5:C5"); ws.getCell("A5").value = "ITEM";
    ws.mergeCells("D5:G5"); ws.getCell("D5").value = "COMMERCIALS";
    ws.getCell("H5").value = "";
    const h = ws.getRow(6);
    h.values = ["Sr", "Our Code", "Description", "Make", "Unit / Pack", "Rate (Rs)", "GST %", "Remarks"];
    for (const r of [5, 6]) ws.getRow(r).eachCell((c) => { c.font = { bold: true }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E1F2" } }; c.alignment = { horizontal: "center" }; });
    ws.columns = [{ width: 5 }, { width: 11 }, { width: 62 }, { width: 18 }, { width: 14 }, { width: 11 }, { width: 7 }, { width: 22 }];
  };

  let sr = 1;
  const addItem = (ws: ExcelJS.Worksheet, code: string) => {
    const row = quote.rows.find((r) => r.code === code)!;
    ws.addRow([sr++, row.vendor_item_code, row.written_desc, row.brand ?? "", row.per_label, row.price, row.gst_rate_written, ""]);
  };
  const subtotal = (ws: ExcelJS.Worksheet, label: string, codes: string[]) => {
    const total = codes.reduce((s, c) => s + (quote.rows.find((r) => r.code === c)!.price ?? 0), 0);
    const r = ws.addRow(["", "", label, "", "", Math.round(total * 100) / 100, "", ""]);
    r.font = { bold: true, italic: true };
    r.getCell(6).border = { top: { style: "thin" }, bottom: { style: "double" } };
  };

  // Sheet 1: Bearings & Transmission, with a subtotal row in the middle
  const s1 = wb.addWorksheet("Bearings & Transmission");
  letterhead(s1, "BEARINGS & POWER TRANSMISSION");
  const brg = CATALOG.filter((i) => i.code.startsWith("NAC-BRG")).map((i) => i.code);
  const ptr = CATALOG.filter((i) => i.code.startsWith("NAC-PTR")).map((i) => i.code);
  brg.forEach((c) => addItem(s1, c));
  subtotal(s1, "Sub Total - Bearings", brg);
  s1.addRow([]);
  ptr.forEach((c) => addItem(s1, c));
  s1.addRow([]);
  for (const t of [
    "TERMS: Payment 60 days from invoice. Validity 90 days. Freight included, door delivery Chakan.",
    "Delivery: 7 days from PO. GST extra as applicable. Subject to Pune jurisdiction.",
  ]) s1.addRow(["", "", t]).font = { italic: true, size: 9 };

  // Sheet 2: Fasteners, priced per box; nut and washer bundled in one row
  sr = 1;
  const s2 = wb.addWorksheet("Fasteners");
  letterhead(s2, "FASTENERS (Rate per box / pack as indicated)");
  for (const it of CATALOG.filter((i) => i.code.startsWith("NAC-FST"))) {
    if (it.code === "NAC-FST-0205") continue;
    if (it.code === "NAC-FST-0204") {
      const b = quote.rows.find((r) => r.code === "NAC-FST-0204")!;
      s2.addRow([sr++, b.vendor_item_code, b.written_desc, "", b.per_label, b.price, 18, "Supplied as set"]);
      continue;
    }
    addItem(s2, it.code);
  }

  // Sheet 3: Electrical & Lubes, subtotal between them, then the declaration block
  sr = 1;
  const s3 = wb.addWorksheet("Electrical & Lubes");
  letterhead(s3, "ELECTRICAL & LUBRICANTS");
  const ele = CATALOG.filter((i) => i.code.startsWith("NAC-ELE")).map((i) => i.code);
  ele.forEach((c) => addItem(s3, c));
  subtotal(s3, "Sub Total - Electrical", ele);
  s3.addRow([]);
  CATALOG.filter((i) => i.code.startsWith("NAC-LUB")).forEach((i) => addItem(s3, i.code));
  s3.addRow([]);
  s3.addRow(["", "", "VENDOR DECLARATION (against your questionnaire)"]).font = { bold: true };
  for (const q of QUESTIONS) {
    const a = quote.questionnaire[q.q_no];
    s3.addRow(["", `Q${q.q_no}`, q.text, a?.answer ?? "", "", "", "", a?.evidence ?? ""]);
  }
  s3.addRow([]);
  s3.addRow(["", "", "For Kaveri Industrial Supplies -- Authorised Signatory"]).font = { italic: true };

  await wb.xlsx.writeFile(path.join(outDir, "V1_Kaveri_Quote.xlsx"));
}
