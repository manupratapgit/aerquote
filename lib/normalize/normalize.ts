/**
 * Normalization: turns extracted vendor items into one comparable price per vendor x RFx line, in INR ex-GST per RFx UoM.
 * Pure and deterministic. The LLM only read the files; every number here is computed by this code, and every step is
 * written out as a sentence in conversion.steps.
 */
import { parseRfxUom, parseUnit, resolveUnit, type PackOption } from "./units";
import { lineSaysFreightExtra, type VendorTermFacts } from "./terms";

export const TRUSTED_STATUSES = ["confirmed", "converted", "accepted_by_buyer"] as const;
export type QuoteStatus =
  | "confirmed" | "converted" | "inferred" | "assumed" | "conflicting" | "low_confidence" | "missing" | "accepted_by_buyer";

export const isTrusted = (s: QuoteStatus) => (TRUSTED_STATUSES as readonly string[]).includes(s);

/** Read confidence below this makes the value low_confidence (kept out of totals until the buyer accepts it). */
export const LOW_CONFIDENCE = 0.7;
/** Two readings of the same vendor x line from different files that differ by more than this are a conflict. */
export const CONFLICT_TOLERANCE = 0.005;

export interface LineInput {
  id: string;
  line_no: number;
  code: string;
  category: string;
  manufacturer: string | null;
  mpn: string | null;
  uom_requested: string;
  uom_base: string;
  pack_options: PackOption[];
  gst_rate: number | null;
  annual_qty: number;
  last_po: { unit_price_inr: number; vendor_name: string; po_date: string; po_number: string | null } | null;
}

export interface VendorInput {
  id: string;
  short_code: string;
  name: string;
}

export interface MappingInput {
  rfx_line_id: string;
  status: "auto" | "needs_review" | "confirmed" | "rejected";
  approved_alternate: boolean;
}

export interface ItemInput {
  id: string;
  vendor_id: string;
  scope: "line" | "group";
  group_text: string | null;
  raw_price: number | null;
  raw_currency: string | null;
  raw_uom: string | null;
  raw_pack_size: string | null;
  raw_gst_text: string | null;
  raw_lead_time: string | null;
  offered_brand: string | null;
  is_alternate: boolean;
  confidence: number | null;
  reason: string | null;
  bundle_components: string[];
  printed_price_before_correction: number | null;
  condition: string | null;
  received_at: string; // of the file it came from; later files win when values agree
  /** The file answers a clarification: its value supersedes earlier files instead of conflicting with them. */
  is_reply?: boolean;
  mappings: MappingInput[];
}

export interface BuyerResolution {
  vendor_id: string;
  rfx_line_id: string;
  is_alternate: boolean;
  action: "accept" | "edit";
  unit_price_inr?: number;
  exception_type: string;
  reason?: string | null;
}

export interface NormalizeParams {
  fxUsdInr: number;
  fxDate: string;
  /** Estimated duty on imports, percent of CIF value. Editable; always labelled an estimate. */
  dutyPct: number;
  /** Estimated freight where the vendor excludes it, percent of value. Editable; always labelled an estimate. */
  freightPct: number;
}

export type LineFlagType =
  | "missing_line" | "unit_ambiguous" | "pack_size_assumed" | "currency_converted" | "gst_mismatch" | "freight_excluded"
  | "conflicting_values" | "alternate_offered" | "alternate_not_approved" | "low_confidence_read"
  | "inferred_from_baseline" | "list_price_unknown";

export interface LineFlag {
  type: LineFlagType;
  detail: string;
}

export interface NormalizedQuote {
  rfx_line_id: string;
  vendor_id: string;
  is_alternate: boolean;
  unit_price_inr_ex_gst: number | null;
  landed_unit_price_inr: number | null;
  line_total_inr: number | null;
  status: QuoteStatus;
  lead_time_days: number | null;
  source_item_ids: string[];
  offered_brand: string | null;
  confidence: number | null;
  conversion: { formula: string; inputs: Record<string, unknown>; steps: string[]; notes: string[]; landed_steps: string[] };
  flags: LineFlag[];
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : String(r2(n)));

export function currencyOf(raw: string | null): "INR" | "USD" | "unknown" {
  if (!raw || /^(inr|rs\.?|₹|rupees?)$/i.test(raw.trim())) return "INR";
  if (/usd|us\$|^\$$|dollar/i.test(raw)) return "USD";
  if (/rs|inr|₹|rupee/i.test(raw)) return "INR";
  return "unknown";
}

function parseGstPct(text: string | null): number | null {
  const m = text?.match(/(\d+(?:\.\d+)?)\s*%/);
  return m ? Number(m[1]) : null;
}

function parseDays(text: string | null): number | null {
  const m = text?.match(/(\d+)\s*(working\s+)?days?/i);
  return m ? Number(m[1]) : null;
}

/** What a price-less group statement refers to. Keyword rules over the vendor's own words. */
export function groupBasis(item: Pick<ItemInput, "condition" | "group_text">): "last_po" | "list_price" | "none" {
  const t = `${item.group_text ?? ""} ${item.condition ?? ""}`;
  if (/\blast\s+(po|p\.o\.|purchase|order|rate|price)\b|\bsame\s+(rate|price)\b/i.test(t)) return "last_po";
  if (/\blist\b/i.test(t)) return "list_price";
  return "none";
}

interface Reading {
  item: ItemInput;
  price: number | null; // INR per RFx UoM, unrounded
  status: QuoteStatus;
  steps: string[];
  notes: string[];
  flags: LineFlag[];
  descriptorOnly?: boolean; // a group statement that names items but carries no price
  declined?: boolean; // the vendor wrote that they do not supply this line
}

/** Words that name no unit at all: "per unit", "each". */
export const GENERIC_UNIT = /^(per\s+)?(unit|units|each|ea|per unit)$/i;

const DECLINED = /\b(not (?:supply|supplied|available|quoting|quoted|offered)|do(?:es)? not (?:supply|deal|stock|quote)|don'?t (?:supply|deal|stock)|cannot supply|can'?t supply|regret|no quote|unable to (?:supply|quote))\b/i;

function readItem(item: ItemInput, line: LineInput, vendor: VendorInput, mapping: MappingInput, p: NormalizeParams): Reading {
  const flags: LineFlag[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  const rfx = parseRfxUom(line.uom_requested, line.uom_base, line.pack_options);
  const cur = currencyOf(item.raw_currency);
  if (cur === "USD") flags.push({ type: "currency_converted", detail: `Quoted in USD; converted at ${p.fxUsdInr} INR/USD as of ${p.fxDate}.` });

  // A row that prices several RFx lines together cannot be split without guessing.
  if (item.bundle_components.length > 1 || (item.scope === "line" && item.mappings.filter((m) => m.status !== "rejected").length > 1)) {
    flags.push({ type: "unit_ambiguous", detail: `One price (${item.raw_currency ?? "INR"} ${item.raw_price ?? "n/a"} per ${item.raw_uom ?? "unit"}) covers ${Math.max(item.bundle_components.length, item.mappings.length)} RFx lines bundled together; the split per line is not stated.` });
    return { item, price: null, status: "low_confidence", steps: [`Bundled row: ${item.raw_price ?? "no price"} per ${item.raw_uom ?? "unit"} for several lines; not split.`], notes, flags };
  }

  if (item.raw_price == null) {
    // In a reply, "we do not supply this item" answers the question: the line is not quoted, and that is now known.
    if (item.is_reply && item.scope === "line" && DECLINED.test(`${item.condition ?? ""} ${item.reason ?? ""} ${item.group_text ?? ""}`))
      return { item, price: null, status: "missing", steps: [], notes: ["Vendor confirmed in a reply that they do not supply this item."], flags, declined: true };
    if (item.scope === "group") {
      const basis = groupBasis(item);
      if (basis === "last_po") {
        const lp = line.last_po;
        if (lp && lp.vendor_name.trim().toLowerCase() === vendor.name.trim().toLowerCase()) {
          flags.push({ type: "inferred_from_baseline", detail: `"${item.group_text ?? "rest"}: ${item.condition ?? "same as last PO"}". Last PO ${lp.po_number ?? ""} on ${lp.po_date} was with this vendor at INR ${money(lp.unit_price_inr)}.` });
          if (lineSaysFreightExtra(item.condition)) flags.push({ type: "freight_excluded", detail: `Vendor wrote "${item.condition}".` });
          return { item, price: lp.unit_price_inr, status: "inferred", steps: [`Vendor said "same rate as last PO". Last PO ${lp.po_number ?? ""} (${lp.po_date}) with ${lp.vendor_name}: INR ${money(lp.unit_price_inr)} per ${rfx.label}.`], notes, flags };
        }
        flags.push({ type: "missing_line", detail: lp ? `Vendor said "same rate as last PO", but the last PO for this item was with ${lp.vendor_name}, not this vendor. No price to infer.` : `Vendor said "same rate as last PO", but there is no PO history for this item.` });
        return { item, price: null, status: "missing", steps: [], notes, flags };
      }
      if (basis === "list_price") {
        flags.push({ type: "list_price_unknown", detail: `Vendor wrote "${item.group_text ?? ""} ${item.condition ?? ""}". The list price is not stated, so the net price cannot be computed.`.replace(/\s+/g, " ") });
        return { item, price: null, status: "missing", steps: [], notes, flags };
      }
      return { item, price: null, status: "missing", steps: [], notes, flags, descriptorOnly: true };
    }
    flags.push({ type: "low_confidence_read", detail: item.reason ? `Price not readable: ${item.reason}` : "Price not readable in the file." });
    return { item, price: null, status: "low_confidence", steps: ["Price could not be read; no value is guessed."], notes, flags };
  }

  if (cur === "unknown") {
    flags.push({ type: "unit_ambiguous", detail: `Currency "${item.raw_currency}" is not supported for conversion.` });
    return { item, price: null, status: "low_confidence", steps: [], notes, flags };
  }

  // Unit: quote first, item master next, standard container size last (an assumption).
  let status: QuoteStatus = "confirmed";
  const raw = item.raw_price;
  let q = resolveUnit(parseUnit(item.raw_uom, item.raw_pack_size), line.pack_options);
  // "per unit" / "each" on a litre or kg line almost always means per the RFx unit. Read it that way, but as an
  // assumption: kept out of totals until the vendor confirms or the buyer accepts. (On a piece line it is a piece.)
  if (GENERIC_UNIT.test((item.raw_uom ?? "").trim()) && !item.raw_pack_size && rfx.base !== "piece") {
    q = { base: rfx.base, qty: rfx.qty, container: null, label: rfx.label, qtySource: "standard_default" };
    flags.push({ type: "unit_ambiguous", detail: `Quoted per "${item.raw_uom}"; read as per ${rfx.label}, the unit the RFx asks for. Confirm with the vendor.` });
    status = "assumed";
  } else if (q.base == null && !item.raw_uom && !item.raw_pack_size) {
    q = { base: rfx.base, qty: rfx.qty, container: null, label: rfx.label, qtySource: "standard_default" };
    flags.push({ type: "pack_size_assumed", detail: `Unit not stated; read as the RFx unit (${rfx.label}).` });
    status = "assumed";
  } else if (q.base == null || q.qty == null || q.base !== rfx.base) {
    const why = q.base == null ? `unit "${q.label}" is not recognised` : q.qty == null ? `pack size of "${q.label}" is not stated in the quote or the item master` : `quoted per ${q.label} (${q.base}) but the RFx asks per ${rfx.label} (${rfx.base})`;
    flags.push({ type: "unit_ambiguous", detail: `Cannot convert: ${why}.` });
    return { item, price: null, status: "low_confidence", steps: [`${item.raw_currency ?? "INR"} ${raw} per ${q.label}: ${why}.`], notes, flags };
  } else if (q.qtySource === "standard_default") {
    flags.push({ type: "pack_size_assumed", detail: `Pack size not stated; assumed the standard ${q.container} of ${qtyText(q.qty)} ${q.base}.` });
    status = "assumed";
  }

  let inr = raw;
  const unitLabel = q.label;
  if (cur === "USD") {
    inr = raw * p.fxUsdInr;
    steps.push(`USD ${raw} per ${unitLabel} x ${p.fxUsdInr} INR/USD (rate as of ${p.fxDate}) = INR ${money(r2(inr))} per ${unitLabel}`);
    if (status === "confirmed") status = "converted";
  }
  const qq = q.qty!;
  let price = inr;
  if (qq !== rfx.qty) {
    const perBase = inr / qq;
    price = perBase * rfx.qty;
    if (rfx.qty === 1) steps.push(`INR ${money(r2(inr))} per ${unitLabel} / ${qtyText(qq)} = INR ${money(r2(price))} per ${rfx.label}`);
    else if (qq === 1) steps.push(`INR ${money(r2(inr))} per ${q.base} x ${qtyText(rfx.qty)} ${q.base} per ${rfx.label} = INR ${money(r2(price))} per ${rfx.label}`);
    else steps.push(`INR ${money(r2(inr))} per ${unitLabel} / ${qtyText(qq)} x ${qtyText(rfx.qty)} = INR ${money(r2(price))} per ${rfx.label}`);
    if (q.qtySource === "item_master") notes.push(`Pack size ${qtyText(qq)} taken from the item master (${q.label}).`);
    if (status === "confirmed") status = "converted";
  } else if (steps.length === 0) {
    steps.push(`INR ${money(raw)} per ${unitLabel}, same as the RFx unit (${rfx.label}). No conversion.`);
  }

  const gst = parseGstPct(item.raw_gst_text);
  if (gst != null && line.gst_rate != null && gst !== Number(line.gst_rate))
    flags.push({ type: "gst_mismatch", detail: `Vendor shows ${gst}% GST; item master rate for ${line.code} is ${line.gst_rate}%. Price compared ex-GST and left unchanged.` });

  if (item.printed_price_before_correction != null)
    notes.push(`Handwritten correction: printed ${item.printed_price_before_correction}, final ${raw}. The final value is used.`);

  if (item.confidence != null && item.confidence < LOW_CONFIDENCE) {
    flags.push({ type: "low_confidence_read", detail: `Read confidence ${item.confidence}${item.reason ? `: ${item.reason}` : ""}${item.printed_price_before_correction != null ? ` (printed ${item.printed_price_before_correction}, corrected by hand to ${raw})` : ""}.` });
    status = "low_confidence";
  }
  if (mapping.status === "needs_review" && (status === "confirmed" || status === "converted")) {
    notes.push("The match to this RFx line awaits buyer review in the Inbox; the value is held out of totals until then.");
    status = "low_confidence";
  }
  if (lineSaysFreightExtra(item.condition)) flags.push({ type: "freight_excluded", detail: `Vendor wrote "${item.condition}".` });

  return { item, price, status, steps, notes, flags };
}

function emptyQuote(line: LineInput, vendor: VendorInput, isAlt: boolean): NormalizedQuote {
  return {
    rfx_line_id: line.id, vendor_id: vendor.id, is_alternate: isAlt, unit_price_inr_ex_gst: null, landed_unit_price_inr: null,
    line_total_inr: null, status: "missing", lead_time_days: null, source_item_ids: [], offered_brand: null, confidence: null,
    conversion: { formula: "", inputs: {}, steps: [], notes: [], landed_steps: [] }, flags: [],
  };
}

function landed(q: NormalizedQuote, line: LineInput, terms: VendorTermFacts, p: NormalizeParams) {
  if (q.unit_price_inr_ex_gst == null) return;
  let v = q.unit_price_inr_ex_gst;
  const s: string[] = [];
  if (terms.dutyExcluded) {
    const nv = v * (1 + p.dutyPct / 100);
    s.push(`Estimate: + ${p.dutyPct}% customs duty on INR ${money(r2(v))} = INR ${money(r2(nv))}`);
    v = nv;
  }
  if (terms.freightPct != null) {
    const nv = v * (1 + terms.freightPct / 100);
    s.push(`Vendor-stated: + ${terms.freightPct}% freight on INR ${money(r2(v))} = INR ${money(r2(nv))}`);
    v = nv;
  } else if (terms.freightExcluded || q.flags.some((f) => f.type === "freight_excluded")) {
    const nv = v * (1 + p.freightPct / 100);
    s.push(`Estimate: + ${p.freightPct}% freight on INR ${money(r2(v))} = INR ${money(r2(nv))}`);
    v = nv;
  }
  if (s.length === 0) s.push("Freight and duty included by the vendor; landed equals ex-GST unit price.");
  q.landed_unit_price_inr = r2(v);
  q.conversion.landed_steps = s;
  void line;
}

/** Normalize one vendor across all RFx lines. */
export function normalizeVendor(
  vendor: VendorInput,
  lines: LineInput[],
  items: ItemInput[],
  terms: VendorTermFacts,
  resolutions: BuyerResolution[],
  p: NormalizeParams,
): NormalizedQuote[] {
  const out: NormalizedQuote[] = [];
  const vendorLead = terms.leadTimes[0]?.days ?? null;

  for (const line of lines) {
    const candidates = items.flatMap((it) =>
      it.mappings.filter((m) => m.rfx_line_id === line.id && m.status !== "rejected").map((m) => ({ it, m })),
    );
    const produced: NormalizedQuote[] = [];

    for (const isAlt of [false, true]) {
      const mine = candidates.filter((c) => c.it.is_alternate === isAlt);
      const lineScope = mine.filter((c) => c.it.scope === "line");
      const use = lineScope.length ? lineScope : mine.filter((c) => c.it.scope === "group");
      const readings = use.map((c) => ({ r: readItem(c.it, line, vendor, c.m, p), m: c.m })).filter((x) => !x.r.descriptorOnly);
      if (readings.length === 0) continue;

      const q = emptyQuote(line, vendor, isAlt);
      // Later files win when values agree; different values across files are a conflict, never silently picked.
      readings.sort((a, b) => b.r.item.received_at.localeCompare(a.r.item.received_at));
      // the newest file saying "not supplied" wins over an older price
      const priced = readings[0].r.declined ? [] : readings.filter((x) => x.r.price != null);
      const best = priced[0] ?? readings[0];
      const r = best.r;
      q.source_item_ids = readings.map((x) => x.r.item.id);
      q.offered_brand = r.item.offered_brand;
      q.confidence = r.item.confidence;
      q.status = r.status;
      q.conversion.steps = [...r.steps];
      q.conversion.notes = [...r.notes];
      q.conversion.inputs = {
        raw_price: r.item.raw_price, raw_currency: r.item.raw_currency, raw_uom: r.item.raw_uom, raw_pack_size: r.item.raw_pack_size,
        rfx_uom: line.uom_requested, fx_usd_inr: currencyOf(r.item.raw_currency) === "USD" ? p.fxUsdInr : null,
      };
      q.conversion.formula = "unit_price_rfx = raw_price x fx / pack_qty_quoted x pack_qty_rfx";
      const seen = new Set<string>();
      // a reply that gives the value replaces what the older files raised (latest version wins); otherwise flags add up
      q.flags = (r.declined ? [] : r.item.is_reply && r.price != null ? r.flags : readings.flatMap((x) => x.r.flags))
        .filter((f) => !(f.type === "freight_excluded" && terms.freightPct != null)) // freight is known, nothing to ask
        .filter((f) => (seen.has(f.type) ? false : (seen.add(f.type), true)));
      if (r.price != null) q.unit_price_inr_ex_gst = r2(r.price);

      const distinct = [...new Set(priced.map((x) => r2(x.r.price!)))];
      const differs = distinct.length > 1 && (Math.max(...distinct) - Math.min(...distinct)) / Math.min(...distinct) > CONFLICT_TOLERANCE;
      if (differs && priced[0].r.item.is_reply) {
        const earlier = [...new Set(priced.slice(1).map((x) => r2(x.r.price!)))].filter((d) => d !== r2(priced[0].r.price!));
        q.conversion.notes.push(`Vendor corrected the price in a clarification reply; earlier value${earlier.length > 1 ? "s" : ""} ${earlier.map((d) => `INR ${money(d)}`).join(", ")} replaced.`);
      } else if (differs) {
        q.status = "conflicting";
        q.flags.push({ type: "conflicting_values", detail: `Files disagree: ${distinct.map((d) => `INR ${money(d)}`).join(" vs ")}. Latest file shown.` });
      }

      if (isAlt) {
        q.flags.push({ type: "alternate_offered", detail: `Offers ${r.item.offered_brand ?? "another make"} in place of ${line.manufacturer ?? "the specified make"} ${line.mpn ?? ""}.`.replace(/\s+/g, " ") });
        if (!best.m.approved_alternate)
          q.flags.push({ type: "alternate_not_approved", detail: `${r.item.offered_brand ?? "This make"} is not in the approved alternates for ${line.code}.` });
      }

      q.lead_time_days = parseDays(r.item.raw_lead_time) ?? vendorLead;
      produced.push(q);
    }

    if (produced.length === 0) {
      const q = emptyQuote(line, vendor, false);
      q.flags.push({ type: "missing_line", detail: `${vendor.short_code} did not quote ${line.code}.` });
      produced.push(q);
    }

    for (const q of produced) {
      applyResolutions(q, resolutions.filter((x) => x.vendor_id === vendor.id && x.rfx_line_id === line.id && x.is_alternate === q.is_alternate));
      if (q.unit_price_inr_ex_gst != null) q.line_total_inr = r2(q.unit_price_inr_ex_gst * line.annual_qty);
      landed(q, line, terms, p);
      out.push(q);
    }
  }
  return out;
}

/** Statuses a buyer's Accept can lift into totals. Missing values stay missing: there is nothing to accept. */
const ACCEPTABLE: QuoteStatus[] = ["inferred", "assumed", "conflicting", "low_confidence"];

function applyResolutions(q: NormalizedQuote, rs: BuyerResolution[]) {
  const edit = rs.filter((r) => r.action === "edit" && r.unit_price_inr != null).at(-1);
  if (edit) {
    q.conversion.steps.push(`Buyer set the value to INR ${money(edit.unit_price_inr!)} per RFx unit${edit.reason ? ` (${edit.reason})` : ""}.`);
    q.unit_price_inr_ex_gst = r2(edit.unit_price_inr!);
    q.status = "accepted_by_buyer";
    return;
  }
  if (q.unit_price_inr_ex_gst != null && ACCEPTABLE.includes(q.status) && rs.some((r) => r.action === "accept")) {
    q.conversion.notes.push(`Buyer accepted the ${q.status.replace("_", " ")} value.`);
    q.status = "accepted_by_buyer";
  }
}
