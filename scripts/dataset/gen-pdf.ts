/** V2 Prakash: 3-page letterhead PDF. Discount hides in a page-3 footnote; belts carry a wrong 12% GST. */
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { byCode } from "./catalog";
import { quoteFor } from "./quotes";
import { QUESTIONS, RFX } from "./rfx";

const NAVY = "#1d3557";

export function writeV2(outDir: string): Promise<void> {
  const q = quoteFor("V2");
  const doc = new PDFDocument({ size: "A4", margins: { top: 40, left: 40, right: 40, bottom: 40 }, bufferPages: true });
  const out = fs.createWriteStream(path.join(outDir, "V2_Prakash_Quotation.pdf"));
  doc.pipe(out);

  const letterhead = () => {
    doc.save().rect(0, 0, doc.page.width, 78).fill(NAVY).restore();
    doc.fillColor("white").font("Helvetica-Bold").fontSize(20).text("PRAKASH BEARINGS & TRANSMISSION", 40, 20);
    doc.font("Helvetica").fontSize(8.5)
      .text("Authorised Distributor  |  No. 41, SIPCOT Industrial Complex Phase I, Hosur 635126, Tamil Nadu", 40, 46)
      .text("Tel 04344-27 0000  |  quotes@prakash-bearings.example  |  MSME Udyam registered", 40, 58);
    doc.fillColor("black");
    doc.y = 96;
  };
  const footer = (n: number) => {
    doc.page.margins.bottom = 0; // writing inside the bottom margin must not trigger a new page
    doc.font("Helvetica").fontSize(7.5).fillColor("#666")
      .text(`Prakash Bearings & Transmission  ·  Quotation PBT/Q/1187/26-27  ·  Page ${n} of 3`, 40, doc.page.height - 30, { align: "center", width: doc.page.width - 80, lineBreak: false });
    doc.fillColor("black");
  };

  // ---- table helpers ----
  const cols = [
    { h: "S.No", w: 30, a: "left" as const },
    { h: "Description", w: 225, a: "left" as const },
    { h: "Make", w: 70, a: "left" as const },
    { h: "Unit", w: 40, a: "center" as const },
    { h: "Rate (Rs)", w: 65, a: "right" as const },
    { h: "GST %", w: 40, a: "right" as const },
    { h: "Delivery", w: 45, a: "center" as const },
  ];
  const drawRow = (vals: string[], bold = false, fill?: string) => {
    const y = doc.y;
    const h = 30;
    if (fill) doc.save().rect(40, y, 515, h).fill(fill).restore();
    let x = 40;
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    vals.forEach((v, i) => {
      doc.fillColor("black").text(v, x + 4, y + 6, { width: cols[i].w - 8, height: 22, align: cols[i].a, ellipsis: true });
      x += cols[i].w;
    });
    doc.moveTo(40, y + h).lineTo(555, y + h).lineWidth(0.4).strokeColor("#c9ced6").stroke();
    doc.y = y + h;
  };
  const header = () => drawRow(cols.map((c) => c.h), true, "#e8edf5");

  const quoted = q.rows.filter((r) => r.price !== null);
  const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rowVals = (r: (typeof quoted)[number], i: number) => {
    const item = byCode(r.code);
    return [String(i + 1), `${item.mpn ?? ""} ${item.description}`.trim(), r.brand ?? "-", r.per_label, fmt(r.price!), `${r.gst_rate_written}%`, `${r.lead_time_days} days`];
  };

  // ---- Page 1 ----
  letterhead();
  doc.font("Helvetica").fontSize(9);
  doc.text("Ref: PBT/Q/1187/26-27", 40, doc.y);
  doc.text("Date: 04 December 2026", 400, doc.y - 11, { align: "right", width: 155 });
  doc.x = 40;
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").text("To,");
  doc.font("Helvetica").text("The Category Buyer (MRO)\nNarmada Auto Components Pvt Ltd\nPlot B-14, MIDC Chakan Phase II, Pune 410501");
  doc.moveDown(0.6);
  doc.font("Helvetica-Bold").text(`Sub: Our best offer against your enquiry ${RFX.code} (MRO annual rate contract CY2027)`);
  doc.moveDown(0.5);
  doc.font("Helvetica").text("Dear Madam,\nThank you for the opportunity. We are pleased to submit our most competitive rates for the items below. As SKF authorised distributors we assure genuine material with full traceability.", { width: 515 });
  doc.moveDown(0.8);
  header();
  quoted.slice(0, 12).forEach((r, i) => drawRow(rowVals(r, i)));
  footer(1);

  // ---- Page 2 ----
  doc.addPage();
  letterhead();
  doc.font("Helvetica-Oblique").fontSize(8).text("(continued from previous page)", 40, doc.y);
  doc.moveDown(0.4);
  header();
  quoted.slice(12, 25).forEach((r, i) => drawRow(rowVals(r, i + 12)));
  footer(2);

  // ---- Page 3 ----
  doc.addPage();
  letterhead();
  header();
  quoted.slice(25).forEach((r, i) => drawRow(rowVals(r, i + 25)));
  doc.moveDown(0.8);
  doc.font("Helvetica").fontSize(8.5).text("Note: Items not listed above are not in our current range.", 40);
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(9.5).text("COMMERCIAL TERMS");
  doc.font("Helvetica").fontSize(8.5);
  for (const t of [
    `1. Prices: Ex-GST, F.O.R. destination. ${q.terms.freight}.`,
    `2. Payment: ${q.terms.payment}.`,
    `3. Validity: ${q.terms.validity}.`,
    `4. Delivery: ${q.terms.lead_time} from receipt of PO.`,
    `5. ${q.terms.other[0]}`,
    "6. GST as applicable at the time of dispatch.",
  ]) doc.text(t, { width: 515 });
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(9.5).text("COMPLIANCE (against your questionnaire)");
  doc.font("Helvetica").fontSize(8);
  for (const x of QUESTIONS) {
    const a = q.questionnaire[x.q_no];
    doc.text(`Q${x.q_no}. ${x.text}  ${a ? `-- ${a.answer}${a.evidence ? ` (${a.evidence})` : ""}` : ""}`, { width: 515 });
  }
  doc.moveDown(1.2);
  doc.font("Helvetica").fontSize(9).text("Thanking you and assuring our best services,");
  doc.text("For PRAKASH BEARINGS & TRANSMISSION");
  doc.moveDown(1.6);
  doc.font("Helvetica-Oblique").text("S. Prakash, Proprietor");
  // the footnote that carries the money
  doc.page.margins.bottom = 0;
  doc.font("Helvetica").fontSize(6.5).fillColor("#555")
    .text(`* ${q.terms.other[1]}`, 40, doc.page.height - 52, { width: 515, lineBreak: false });
  footer(3);

  doc.end();
  return new Promise((res) => out.on("finish", () => res()));
}
