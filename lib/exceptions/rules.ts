/**
 * Exception rules. Pure and deterministic. Inputs are normalized quotes, vendor term facts and gate results;
 * output is one row per issue with severity, a one-line message and a suggested action.
 */
import type { LineInput, NormalizedQuote, VendorInput } from "@/lib/normalize/normalize";
import { isTrusted, r2 } from "@/lib/normalize/normalize";
import { conflictingLeadTimes, type VendorTermFacts } from "@/lib/normalize/terms";
import type { GateSummary } from "./gates";

export const EXCEPTION_TYPES = [
  "missing_line", "unit_ambiguous", "pack_size_assumed", "currency_converted", "gst_mismatch", "freight_excluded",
  "duty_excluded", "conditional_discount", "conflicting_values", "alternate_offered", "alternate_not_approved",
  "price_outlier", "low_confidence_read", "inferred_from_baseline", "list_price_unknown", "validity_short",
  "escalation_clause", "questionnaire_unanswered",
] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];
export type Severity = "red" | "amber" | "info";

export const SEVERITY: Record<ExceptionType, Severity> = {
  price_outlier: "red",
  alternate_not_approved: "red",
  conflicting_values: "red",
  low_confidence_read: "red",
  unit_ambiguous: "red",
  missing_line: "amber",
  pack_size_assumed: "amber",
  gst_mismatch: "amber",
  freight_excluded: "amber",
  duty_excluded: "amber",
  conditional_discount: "amber",
  inferred_from_baseline: "amber",
  list_price_unknown: "amber",
  validity_short: "amber",
  escalation_clause: "amber",
  questionnaire_unanswered: "amber",
  currency_converted: "info",
  alternate_offered: "info",
};

export const LABEL: Record<ExceptionType, string> = {
  missing_line: "Missing line",
  unit_ambiguous: "Unit ambiguous",
  pack_size_assumed: "Pack size assumed",
  currency_converted: "Currency converted",
  gst_mismatch: "GST mismatch",
  freight_excluded: "Freight excluded",
  duty_excluded: "Duty excluded",
  conditional_discount: "Conditional discount",
  conflicting_values: "Conflicting values",
  alternate_offered: "Alternate offered",
  alternate_not_approved: "Alternate not approved",
  price_outlier: "Price outlier",
  low_confidence_read: "Low confidence read",
  inferred_from_baseline: "Inferred from last PO",
  list_price_unknown: "List price unknown",
  validity_short: "Validity short",
  escalation_clause: "Escalation clause",
  questionnaire_unanswered: "Questionnaire unanswered",
};

const ACTION: Record<ExceptionType, string> = {
  missing_line: "Ask the vendor to quote this line, or award it elsewhere.",
  unit_ambiguous: "Ask the vendor for a per-unit price, or edit the value.",
  pack_size_assumed: "Confirm the pack size with the vendor, or accept the assumption.",
  currency_converted: "No action needed; check the rate date before award.",
  gst_mismatch: "Ask the vendor to correct the GST rate on the invoice.",
  freight_excluded: "Ask for a delivered price, or compare on landed cost.",
  duty_excluded: "Compare on landed cost; confirm duty with your customs broker.",
  conditional_discount: "Ask the vendor whether the threshold applies per PO or per contract.",
  conflicting_values: "Ask the vendor which value is binding.",
  alternate_offered: "Review the offered make against the spec.",
  alternate_not_approved: "Ask for the specified make, or get engineering approval first.",
  price_outlier: "Ask the vendor to confirm the price; check for a decimal or unit slip.",
  low_confidence_read: "Check the source file and accept or edit the value.",
  inferred_from_baseline: "Ask the vendor to confirm the rate in writing, or accept it.",
  list_price_unknown: "Ask the vendor for the list price or a net price.",
  validity_short: "Ask the vendor to extend validity to cover the award timeline.",
  escalation_clause: "Negotiate firm prices for the contract period.",
  questionnaire_unanswered: "Ask the vendor to complete the gate questions.",
};

/** Validity below this cannot cover evaluation, negotiation and award (RFx asks for 90). */
export const MIN_VALIDITY_DAYS = 60;
/** Outlier band around the reference price. */
export const OUTLIER_LOW = 0.4;
export const OUTLIER_HIGH = 2.5;

export interface ExceptionDraft {
  vendor_id: string;
  rfx_line_id: string | null;
  type: ExceptionType;
  severity: Severity;
  message: string;
  suggested_action: string;
}

export const exceptionKey = (e: { vendor_id: string | null; rfx_line_id: string | null; type: string }) =>
  `${e.vendor_id ?? "-"}|${e.rfx_line_id ?? "-"}|${e.type}`;

/** Vendor words in quotes, without a trailing full stop (the sentence supplies its own). */
const said = (t: string | null | undefined) => `"${(t ?? "").trim().replace(/[.;]+$/, "")}"`;

const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Reference for the outlier rule: median of all genuine-make quotes when 3 or more vendors priced the line, else the last PO price. */
export function outlierReference(line: LineInput, quotes: NormalizedQuote[]): { value: number; basis: string } | null {
  const priced = quotes.filter((q) => q.rfx_line_id === line.id && !q.is_alternate && q.unit_price_inr_ex_gst != null);
  if (priced.length >= 3) return { value: median(priced.map((q) => q.unit_price_inr_ex_gst!)), basis: `median of ${priced.length} vendor quotes` };
  if (line.last_po) return { value: line.last_po.unit_price_inr, basis: `last PO price (${line.last_po.po_date})` };
  return null;
}

export interface BuildInput {
  lines: LineInput[];
  vendors: VendorInput[];
  quotes: NormalizedQuote[];
  facts: Record<string, VendorTermFacts>;
  gates: Record<string, GateSummary>;
  /** vendor_id -> q_nos with conflicting answers */
  conflictingAnswers: Record<string, number[]>;
}

export function buildExceptions(input: BuildInput): ExceptionDraft[] {
  const out: ExceptionDraft[] = [];
  const add = (vendor_id: string, rfx_line_id: string | null, type: ExceptionType, message: string) =>
    out.push({ vendor_id, rfx_line_id, type, severity: SEVERITY[type], message, suggested_action: ACTION[type] });

  const lineById = new Map(input.lines.map((l) => [l.id, l]));
  for (const q of input.quotes) {
    const line = lineById.get(q.rfx_line_id)!;
    for (const f of q.flags) add(q.vendor_id, q.rfx_line_id, f.type, `${line.code}: ${f.detail}`);
  }

  for (const line of input.lines) {
    const ref = outlierReference(line, input.quotes);
    if (!ref || ref.value <= 0) continue;
    for (const q of input.quotes.filter((x) => x.rfx_line_id === line.id && !x.is_alternate && x.unit_price_inr_ex_gst != null)) {
      const p = q.unit_price_inr_ex_gst!;
      const ratio = p / ref.value;
      if (ratio < OUTLIER_LOW || ratio > OUTLIER_HIGH)
        add(q.vendor_id, line.id, "price_outlier", `${line.code}: INR ${fmt(p)} is ${Math.round(ratio * 100)}% of the reference INR ${fmt(r2(ref.value))} (${ref.basis}).${ratio < 0.15 ? " Looks like a decimal slip." : ""}`);
    }
  }

  for (const v of input.vendors) {
    const f = input.facts[v.id];
    const quoted = input.quotes.filter((q) => q.vendor_id === v.id && q.status !== "missing");
    if (quoted.length === 0 && !f) continue;
    if (f?.freightExcluded && f.freightPct == null) add(v.id, null, "freight_excluded", `Freight not in the price: ${said(f.freightText)}.`);
    if (f?.dutyExcluded) add(v.id, null, "duty_excluded", `Customs duty not in the price: ${said(f.dutyText)}.`);
    if (f?.validityDays != null && f.validityDays < MIN_VALIDITY_DAYS)
      add(v.id, null, "validity_short", `Validity ${f.validityDays} days (${said(f.validityText)}); the RFx asks for 90 and award needs at least ${MIN_VALIDITY_DAYS}.`);
    for (const e of f?.escalation ?? []) add(v.id, null, "escalation_clause", `Prices can move: ${said(e)}.`);
    for (const d of f?.discounts ?? []) {
      if (d.offListPrice) continue; // handled per line as list_price_unknown
      const annual = input.quotes.filter((q) => q.vendor_id === v.id && !q.is_alternate && isTrusted(q.status)).reduce((s, q) => s + (q.line_total_inr ?? 0), 0);
      const thr = d.minOrderValueInr;
      const note = thr != null
        ? ` The annual value of this vendor's priced lines is INR ${fmt(r2(annual))}${annual >= thr ? ", above" : ", below"} the INR ${fmt(thr)} threshold, but "order value" may mean per PO. Not applied to unit prices.`
        : d.thresholdStated
          ? ' A minimum order is stated, but "order value" may mean per PO or per contract. Not applied to unit prices; threshold not checked.'
          : " No minimum order stated. Not applied to unit prices until the vendor confirms net prices.";
      add(v.id, null, "conditional_discount", `${d.pct}% discount with a condition: ${said(d.text)}.${note}`);
    }
    const leads = f ? conflictingLeadTimes(f) : [];
    const conflictQs = input.conflictingAnswers[v.id] ?? [];
    if (leads.length > 1 || conflictQs.length) {
      const parts = [];
      if (leads.length > 1) parts.push(`lead time stated as ${leads.join(" and ")} days in different places`);
      if (conflictQs.length) parts.push(`questionnaire answers differ across files for Q${conflictQs.join(", Q")}`);
      add(v.id, null, "conflicting_values", `Files disagree: ${parts.join("; ")}.`);
    }
    const g = input.gates[v.id];
    const open = (test: (reason: string) => boolean) => (g?.checks ?? []).filter((c) => c.result === "unknown" && test(c.reason)).map((c) => `Q${c.q_no}`);
    const unanswered = open((r) => r === "Not answered."), blanket = open((r) => r.startsWith("A blanket answer")), noDoc = open((r) => r.startsWith("Answered yes but no"));
    // one exception per vendor; the message says why each question is still open (AerSell words its request from it)
    const parts = [
      unanswered.length && `Gate questions not answered: ${unanswered.join(", ")}.`,
      blanket.length && `A blanket answer does not cover ${blanket.join(", ")}.`,
      noDoc.length && `No document or reference given for ${noDoc.join(", ")}.`,
    ].filter(Boolean);
    if (parts.length) add(v.id, null, "questionnaire_unanswered", parts.join(" "));
  }
  return out;
}
