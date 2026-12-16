/**
 * Award memo PDF. Deterministic: every figure comes from the award computed in TypeScript; no LLM writes this memo.
 */
import PDFDocument from "pdfkit";
import { withVendorNames } from "@/lib/vendor-names";
import { formatINR, formatINRCompact } from "@/lib/format";
import type { AwardContext, SourceRef } from "./load";

export interface MemoInput {
  ctx: AwardContext;
  status: "approved" | "draft";
  awardCode: string | null;
  approvedAt: string | null;
  remarks: string | null;
  buyer: string;
  sources: SourceRef[];
  audit: Record<string, number>;
}

const C = { ink: "#111827", muted: "#6B7280", brand: "#5B3DF5", line: "#ECECF2", red: "#DC2626", amber: "#D97706", green: "#16A34A" };
const money2 = (n: number) => formatINR(n, { decimals: true });
const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function renderMemo(m: MemoInput): Promise<Buffer> {
  const { ctx } = m;
  // bullets come from the engines, which write vendor codes; the reader gets names
  const names = Object.fromEntries(ctx.vendors.map((v) => [v.short_code, v.name]));
  const a = ctx.award;
  const doc = new PDFDocument({ size: "A4", margins: { top: 48, bottom: 56, left: 48, right: 48 }, bufferPages: true, info: { Title: `Award memo ${ctx.rfx.code}` } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const W = doc.page.width - 96;

  const h = (t: string) => {
    if (doc.y > doc.page.height - 140) doc.addPage();
    doc.moveDown(0.8).font("Helvetica-Bold").fontSize(12).fillColor(C.brand).text(t.toUpperCase(), { characterSpacing: 0.5 }).moveDown(0.3).fillColor(C.ink);
  };
  const p = (t: string, o: { color?: string; size?: number; bold?: boolean } = {}) =>
    doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 10).fillColor(o.color ?? C.ink).text(t, { width: W, lineGap: 2 });
  const bullet = (t: string, color = C.ink) => {
    const y = doc.y;
    doc.circle(54, y + 5, 1.6).fill(color);
    doc.font("Helvetica").fontSize(10).fillColor(C.ink).text(withVendorNames(t, names), 62, y, { width: W - 14, lineGap: 2 });
    doc.x = 48;
  };
  const table = (cols: { label: string; w: number; align?: "left" | "right" }[], rows: string[][], size = 9) => {
    const draw = (cells: string[], bold: boolean, color: string) => {
      const heights = cells.map((c, i) => doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).heightOfString(c, { width: cols[i].w - 6 }));
      const rh = Math.max(...heights) + 6;
      if (doc.y + rh > doc.page.height - 60) doc.addPage();
      const y = doc.y;
      let x = 48;
      cells.forEach((c, i) => {
        doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color).text(c, x + 3, y + 3, { width: cols[i].w - 6, align: cols[i].align ?? "left" });
        x += cols[i].w;
      });
      doc.moveTo(48, y + rh).lineTo(48 + W, y + rh).strokeColor(C.line).lineWidth(0.7).stroke();
      doc.y = y + rh;
      doc.x = 48;
    };
    draw(cols.map((c) => c.label.toUpperCase()), true, C.muted);
    for (const r of rows) draw(r, false, C.ink);
  };

  // ---------- header
  doc.font("Helvetica-Bold").fontSize(18).fillColor(C.ink).text("Award memo", 48, 48);
  doc.font("Helvetica").fontSize(10).fillColor(C.muted).text(`${ctx.rfx.code} · ${ctx.rfx.title}${ctx.rfx.buyer_org ? ` · ${ctx.rfx.buyer_org}` : ""}`);
  const stamp = m.status === "approved" ? `APPROVED${m.awardCode ? ` · ${m.awardCode}` : ""}${m.approvedAt ? ` · ${date(m.approvedAt)}` : ""}` : "DRAFT, NOT APPROVED";
  doc.moveDown(0.3).font("Helvetica-Bold").fontSize(10).fillColor(m.status === "approved" ? C.green : C.amber).text(stamp);
  doc.font("Helvetica").fontSize(9).fillColor(C.muted).text(`Prepared by ${m.buyer} · generated ${date(new Date().toISOString())}`);

  // ---------- recommendation
  h("Recommendation");
  p(`Award ${a.lines_covered} of ${a.lines_total} lines to ${a.by_vendor.length} vendor${a.by_vendor.length === 1 ? "" : "s"} for ${formatINRCompact(a.total)} a year (${money2(a.total)}, ${a.basis === "landed" ? "landed estimate" : "ex-GST"}), based on the scenario "${ctx.scenario.name}"${a.overrides.length ? ` with ${a.overrides.length} buyer override${a.overrides.length === 1 ? "" : "s"}` : ""}.`);
  doc.moveDown(0.4);
  table(
    [{ label: "Vendor", w: 230 }, { label: "Lines", w: 60, align: "right" }, { label: "Annual value", w: 130, align: "right" }, { label: "Share", w: W - 420, align: "right" }],
    a.by_vendor.map((v) => [`${v.vendor} ${v.name}`, String(v.lines), money2(v.value), `${v.share_pct}%`]),
  );
  if (a.uncovered.length) {
    doc.moveDown(0.4);
    p(`Not awarded: ${a.uncovered.map((u) => `line ${u.line_no} (${u.reason})`).join("; ")}.`, { color: C.amber, size: 9 });
  }

  // ---------- rationale
  h("Rationale");
  for (const line of ctx.scenario.method) bullet(line);
  if (ctx.scenario.excluded_vendors.length) bullet(`Excluded: ${ctx.scenario.excluded_vendors.map((e) => `${e.vendor} (${e.reason})`).join(", ")}.`);
  for (const mv of ctx.scenario.constraint_moves) bullet(mv);
  for (const r of a.rows.filter((x) => x.overridden)) bullet(`Override, line ${r.line_no} ${r.code}: ${r.overridden!.from ?? "no award"} to ${r.vendor}. Reason: "${r.overridden!.reason}".`, C.brand);
  if (m.remarks) bullet(`Buyer remarks: "${m.remarks}"`);

  // ---------- savings
  h("Savings");
  p(`On the ${a.rows.filter((r) => r.last_po_price != null).length} awarded lines with PO history, the last PO prices come to ${money2(a.baseline_same_lines)} a year at RFx quantities. This award prices the same lines at ${money2(r2(a.baseline_same_lines - a.savings))}: ${a.savings >= 0 ? "a saving" : "an increase"} of ${money2(Math.abs(a.savings))}${a.savings_pct != null ? ` (${Math.abs(a.savings_pct)}%)` : ""}.`);

  // ---------- assumptions
  h("Assumptions");
  bullet(`Prices are compared ${a.basis === "landed" ? `on landed estimate: duty ${ctx.landed.duty_pct}% and freight ${ctx.landed.freight_pct}% added where a vendor excludes them` : "per RFx unit, ex-GST"}.`);
  bullet(`USD quotes converted at ${ctx.fx.rate} INR/USD as of ${date(ctx.fx.date)}.`);
  bullet("Only values that are confirmed, converted or accepted by the buyer count. A price with an open outlier is held out until it is resolved.");
  bullet("Conditional discounts are not applied to unit prices. Annual quantities are the RFx quantities.");

  // ---------- risks
  h("Open risks");
  const order = { red: 0, amber: 1, ok: 2 } as const;
  for (const r of [...a.risks].sort((x, y) => order[x.level] - order[y.level])) bullet(`${r.label}: ${r.detail}`, r.level === "red" ? C.red : r.level === "amber" ? C.amber : C.green);

  // ---------- audit
  h("Audit summary");
  const au = m.audit;
  p(`${au.files_read} of ${au.files_total} vendor files read. ${au.exceptions_total} exceptions raised: ${au.accepted} accepted, ${au.edited} values edited, ${au.ignored} ignored with a reason, ${au.asked} asked of vendors, ${au.resolved} resolved, ${au.exceptions_open} still open${au.closed_at_award ? `, ${au.closed_at_award} closed as accepted at award` : ""}. ${au.clarifications_sent} clarification email${au.clarifications_sent === 1 ? "" : "s"} sent. Every decision is in the audit log with the buyer's reason.`);

  // ---------- value to seller
  h("Value to each seller");
  for (const v of a.by_vendor) bullet(`${v.vendor} ${v.name}: ${v.lines} lines, about ${formatINRCompact(v.value)} of annual business (${v.share_pct}% of this award).`);

  // ---------- source appendix
  doc.addPage();
  doc.font("Helvetica-Bold").fontSize(12).fillColor(C.brand).text("SOURCE APPENDIX", 48, 48, { characterSpacing: 0.5 }).moveDown(0.3);
  p("Where each awarded price was read from. Open the file in the Quote Inbox to see the highlighted source.", { color: C.muted, size: 9 });
  doc.moveDown(0.3);
  const src = new Map(m.sources.map((s) => [`${s.line_no}|${s.vendor}`, s]));
  table(
    [{ label: "Line", w: 30 }, { label: "Item", w: 72 }, { label: "Vendor", w: 44 }, { label: "Unit price", w: 66, align: "right" }, { label: "Annual value", w: 80, align: "right" }, { label: "File", w: 122 }, { label: "Location", w: W - 414 }],
    a.rows.map((r) => {
      const s = src.get(`${r.line_no}|${r.vendor}`);
      return [String(r.line_no), r.code + (r.is_alternate ? " (alt)" : ""), r.vendor, money2(r.unit_price), money2(r.annual_value), s?.file ?? "n/a", s?.where ?? "n/a"];
    }),
    8,
  );

  // footer on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // the footer sits below the text area; without this pdfkit would start a new page
    doc.font("Helvetica").fontSize(7.5).fillColor(C.muted).text(
      `AerQuote is a prototype built for a product assignment. Companies and data are fictional except public manufacturer part numbers. Page ${i + 1} of ${range.count}.`,
      48, doc.page.height - 40, { width: W, align: "center", lineBreak: false },
    );
  }
  doc.end();
  return done;
}

function r2(n: number) {
  return Math.round(n * 100) / 100;
}
