/**
 * Award and regret letters: what each vendor's letter says, built from the approved award. Pure and deterministic.
 * Vendor-safe by construction: an award letter carries only that vendor's own lines and prices; a regret letter
 * carries no prices, ranks or names of other vendors.
 */
import { r2 } from "@/lib/normalize/normalize";
import { formatDayIST } from "@/lib/format";
import type { AwardRow } from "./award";

export interface LetterLine {
  line_no: number;
  code: string;
  description: string;
  make: string;
  unit: string;
  annual_qty: number;
  unit_price: number;
  line_value: number;
}

interface LetterBase {
  award_code: string;
  rfq_code: string;
  rfq_title: string;
  buyer_org: string;
  plant: string;
  vendor: { short_code: string; name: string };
  date: string; // YYYY-MM-DD
  signatory: { name: string; title: string };
}

export interface AwardLetterData extends LetterBase {
  kind: "award";
  lines: LetterLine[];
  total: number;
  price_label: string;
  qty_label: string;
  terms: { label: string; value: string }[];
}

export interface RegretLetterData extends LetterBase {
  kind: "regret";
}

export type LetterData = AwardLetterData | RegretLetterData;

export interface LetterInput {
  award_code: string;
  date: string;
  rfx: { code: string; title: string; buyer_org: string | null; plant: string | null; terms: Record<string, unknown> };
  basis: "unit_ex_gst" | "landed" | string;
  rows: AwardRow[];
  /** invited vendors, by short code */
  vendors: { short_code: string; name: string }[];
  /** short codes of invited vendors that quoted at least one line */
  quoted: string[];
  lineInfo: Map<number, { description: string; make: string; unit: string }>;
  spot: boolean;
  signatory: { name: string; title: string };
}

const s = (v: unknown) => (v == null || v === "" ? null : String(v));

/** The commercial terms a letter states, as the RFQ set them; anything the RFQ did not record says so. */
export function letterTerms(t: Record<string, unknown>): { label: string; value: string }[] {
  return [
    { label: "Contract type", value: s(t.contract_type) ?? "As per the RFQ" },
    { label: "Contract period", value: s(t.contract_period) ?? "As per the RFQ" },
    { label: "Delivery plan", value: s(t.delivery_plan) ?? "As per the RFQ" },
    { label: "Delivery", value: s(t.delivery) ?? "As per the RFQ" },
    { label: "Payment terms", value: t.payment_days != null ? `${t.payment_days} days from receipt of invoice` : "As per the RFQ" },
    { label: "Price validity", value: t.validity_days != null ? `${t.validity_days} days, as required by the RFQ` : "As per the RFQ" },
    { label: "Price basis", value: s(t.price_basis) ?? "As per the RFQ" },
  ];
}

export function buildLetters(a: LetterInput): { award: AwardLetterData[]; regret: RegretLetterData[] } {
  const base = (v: { short_code: string; name: string }): LetterBase => ({
    award_code: a.award_code,
    rfq_code: a.rfx.code,
    rfq_title: a.rfx.title,
    buyer_org: a.rfx.buyer_org ?? "",
    plant: a.rfx.plant ?? "",
    vendor: { short_code: v.short_code, name: v.name },
    date: a.date,
    signatory: a.signatory,
  });
  const byCode = new Map(a.vendors.map((v) => [v.short_code, v]));
  const winners = [...new Set(a.rows.map((r) => r.vendor))].filter((c) => byCode.has(c));
  const award: AwardLetterData[] = winners.map((code) => {
    const lines: LetterLine[] = a.rows
      .filter((r) => r.vendor === code)
      .sort((x, y) => x.line_no - y.line_no)
      .map((r) => {
        const info = a.lineInfo.get(r.line_no);
        return { line_no: r.line_no, code: r.code, description: info?.description ?? r.code, make: info?.make ?? "", unit: info?.unit ?? "", annual_qty: r.annual_qty, unit_price: r.unit_price, line_value: r2(r.annual_value) };
      });
    return {
      ...base(byCode.get(code)!),
      kind: "award",
      lines,
      total: r2(lines.reduce((t, l) => t + l.line_value, 0)),
      price_label: a.basis === "landed" ? "Landed unit price (INR, ex-GST)" : "Unit price (INR, ex-GST)",
      qty_label: a.spot ? "Total qty" : "Annual qty",
      terms: letterTerms(a.rfx.terms),
    };
  });
  const regret: RegretLetterData[] = a.quoted.filter((c) => !winners.includes(c) && byCode.has(c)).map((c) => ({ ...base(byCode.get(c)!), kind: "regret" }));
  return { award, regret };
}

/** One sentence for the AerSell card and the email body. */
export function letterSummary(l: LetterData): string {
  if (l.kind === "regret") return `${l.rfq_code}: not awarded this time. Thank you for quoting.`;
  return `${l.rfq_code}: you have been awarded ${l.lines.length} line${l.lines.length === 1 ? "" : "s"}, INR ${l.total.toLocaleString("en-IN", { maximumFractionDigits: 2 })} a year.`;
}

export function letterBody(l: LetterData): string {
  const greet = `Dear ${l.vendor.name} team,\n\n`;
  const sign = `\n\nRegards,\n${l.signatory.name}\n${l.signatory.title}, ${l.buyer_org}`;
  if (l.kind === "regret")
    return `${greet}Thank you for your quotation against ${l.rfq_code} (${l.rfq_title}). After evaluation, we are not awarding any lines to you this time. We value your participation and look forward to your quotes on future requirements. The letter is attached and on your AerSell page.${sign}`;
  return `${greet}We are pleased to award you ${l.lines.length} line${l.lines.length === 1 ? "" : "s"} of ${l.rfq_code} (${l.rfq_title}) under award ${l.award_code}, worth INR ${l.total.toLocaleString("en-IN", { maximumFractionDigits: 2 })} a year at your quoted prices. The award letter with the lines and terms is attached. Please acknowledge it on your AerSell page. Purchase orders will be released against this award.${sign}`;
}

export const letterDate = (d: string) => formatDayIST(d);
