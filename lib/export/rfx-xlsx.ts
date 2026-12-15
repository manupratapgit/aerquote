/**
 * The RFx as an Excel workbook in the fixed buyer template (Lines, Terms, Questionnaire), as sent to vendors.
 * Live columns (quotes received, L1) are buyer-internal and never written here.
 */
import ExcelJS from "exceljs";
import type { RfxView } from "@/lib/server/rfx-view";

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE9FE" } };
const VENDOR_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7CC" } };

export async function rfxWorkbook(v: RfxView, buyerOrg: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = buyerOrg;
  const lines = wb.addWorksheet("Lines");
  lines.addRow([`${v.code} · ${v.title} · ${buyerOrg}`]).font = { bold: true, size: 13 };
  lines.addRow([`Response due ${v.due_date ?? "as stated in the invitation"}. Fill the yellow columns only. Do not change line numbers.`]);
  lines.addRow([]);
  const head = [
    "Line No", "Buyer Item Code", "Manufacturer", "MPN", "Description", "Specification", "Approved Alternates", "UoM",
    v.qty_label, "Unit Price (INR ex-GST)", "Pack Size", "GST %", "Lead Time (days)", "Remarks",
  ];
  const hr = lines.addRow(head);
  hr.eachCell((c) => { c.font = { bold: true }; c.fill = HEADER_FILL; c.border = { bottom: { style: "thin" } }; });
  for (const l of v.lines) {
    const r = lines.addRow([
      l.line_no, l.code, l.manufacturer ?? "Any (to spec)", l.mpn ?? "", l.description, l.specs,
      l.alternates.join(", ") || "None", l.uom, l.qty, null, null, null, null, l.notes ?? null,
    ]);
    for (const col of [10, 11, 12, 13, 14]) r.getCell(col).fill = VENDOR_FILL;
  }
  lines.columns.forEach((c, i) => (c.width = [8, 16, 18, 18, 50, 50, 30, 14, 12, 18, 12, 8, 14, 24][i]));
  lines.views = [{ state: "frozen", ySplit: 4 }];

  const terms = wb.addWorksheet("Terms");
  terms.addRow(["Term", "Requirement"]).font = { bold: true };
  for (const [k, val] of [
    ["Plant", v.plant ?? ""], ["Contract type", v.contract_type ?? ""], ["Delivery plan", v.delivery_plan ?? ""], ...v.terms,
  ] as [string, string][]) if (val) terms.addRow([k, val]);
  terms.columns = [{ width: 22 }, { width: 90 }];

  const q = wb.addWorksheet("Questionnaire");
  const qh = q.addRow(["Q No", "Question", "Type", "Gate", "Applies to", "Answer", "Evidence attached"]);
  qh.eachCell((c) => { c.font = { bold: true }; c.fill = HEADER_FILL; });
  for (const x of v.questions) q.addRow([x.q_no, x.text, x.type, x.is_gate ? "Yes" : "No", x.applies_to?.join(", ") ?? "All", "", ""]);
  q.columns = [{ width: 6 }, { width: 80 }, { width: 10 }, { width: 8 }, { width: 40 }, { width: 24 }, { width: 24 }];

  return Buffer.from(await wb.xlsx.writeBuffer());
}
