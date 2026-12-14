/**
 * What each vendor actually wrote, plus the ground truth used only by the answer key.
 * Deterministic: the same code always produces the same numbers.
 * Generators render the "as written" fields into files; nothing else in the app may import this module.
 */
import { CATALOG, byCode, type CatalogItem } from "./catalog";

export const FX_USD_INR = 84.5;

// ---------- deterministic helpers ----------
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}
const between = (seed: string, lo: number, hi: number) => lo + (hi - lo) * hash(seed);
export const r2 = (n: number) => Math.round(n * 100) / 100;
/** Round a per-unit rupee price the way a vendor would write it */
export const vendorRound = (n: number) => (n >= 100 ? Math.round(n) : n >= 20 ? Math.round(n * 10) / 10 : r2(n));

export type Status =
  | "confirmed"
  | "converted"
  | "inferred"
  | "assumed"
  | "conflicting"
  | "low_confidence"
  | "missing";

export interface QuoteRow {
  code: string; // buyer item code (truth; vendors mostly do not write it)
  vendor_item_code: string | null;
  written_desc: string;
  brand: string | null;
  written_mpn: string | null;
  is_alternate: boolean;
  price: number | null; // as written
  currency: "INR" | "USD";
  per_label: string; // as written, e.g. "box of 200", "per kg", "pc"
  per_qty_base: number | null; // base units per priced unit, null if vendor did not say
  gst_rate_written: number | null;
  lead_time_days: number | null;
  note?: string;
  /** V4 only: what the printed rate card said before a handwritten correction */
  printed_price_before_correction?: number;
  /** V4 only: glare makes this cell hard to read */
  glare?: boolean;
  /** V1 only: rows sharing a bundle id are one row in the file */
  bundle_id?: string;
  expected: {
    unit_price_rfx_inr: number | null; // ex-GST, per RFx UoM, before discounts, CIF for V4 (no duty/freight)
    status: Status;
    exceptions: string[];
    explain: string;
  };
}

export interface VendorQuote {
  vendor: "V1" | "V2" | "V3" | "V4" | "V5";
  rows: QuoteRow[];
  terms: {
    payment: string;
    validity: string;
    freight: string;
    lead_time: string;
    other: string[];
  };
  expected_vendor_exceptions: string[];
  questionnaire: Record<number, { answer: string; evidence?: string } | undefined>;
  expected_gate: "pass" | "fail" | "unknown";
  expected_gate_reasons: string[];
}

const priceFor = (item: CatalogItem, vendor: string, lo: number, hi: number) =>
  item.last_po_price * between(`${vendor}:${item.code}`, lo, hi);

const isCat = (item: CatalogItem, prefix: string) => item.code.startsWith(prefix);

// ======================= V1 Kaveri: Excel, all 30 lines =======================
function v1(): VendorQuote {
  const rows: QuoteRow[] = [];
  for (const item of CATALOG) {
    const ppb = priceFor(item, "V1", 0.96, 1.02); // price per base unit
    const own = `KIS-${String(Math.floor(hash("own" + item.code) * 90000) + 10000)}`;
    const base = {
      code: item.code,
      vendor_item_code: own,
      brand: item.manufacturer,
      written_mpn: item.mpn,
      is_alternate: false,
      currency: "INR" as const,
      gst_rate_written: item.gst_rate,
      lead_time_days: 7,
    };
    const desc = `${item.manufacturer ?? ""} ${item.mpn ?? ""} ${item.description}`.replace(/\s+/g, " ").trim();

    if (item.code === "NAC-FST-0201") {
      // fixed example from the brief: INR 905 per box of 200
      rows.push({ ...base, written_desc: "Unbrako SHCS M8x25 12.9 FT (119351)", price: 905, per_label: "box of 200", per_qty_base: 200,
        expected: { unit_price_rfx_inr: r2(905 / 200), status: "converted", exceptions: [], explain: "INR 905 per box of 200 / 200 = INR 4.53 per piece" } });
      continue;
    }
    if (item.code === "NAC-FST-0204" || item.code === "NAC-FST-0205") continue; // bundled below

    if (isCat(item, "NAC-FST")) {
      const pack = item.pack_options[0];
      const boxPrice = Math.round(ppb * pack.qty);
      rows.push({ ...base, written_desc: desc, price: boxPrice, per_label: pack.label, per_qty_base: pack.qty,
        expected: { unit_price_rfx_inr: r2(boxPrice / pack.qty), status: "converted", exceptions: [], explain: `INR ${boxPrice} per ${pack.label} / ${pack.qty}` } });
    } else if (item.code === "NAC-BRG-0105") {
      const packPrice = Math.round(ppb * 10);
      rows.push({ ...base, written_desc: desc, price: packPrice, per_label: "pack of 10", per_qty_base: 10,
        expected: { unit_price_rfx_inr: r2(packPrice / 10), status: "converted", exceptions: [], explain: `INR ${packPrice} per pack of 10 / 10` } });
    } else if (isCat(item, "NAC-LUB")) {
      const pack = item.pack_options[0];
      const packPrice = Math.round(ppb * pack.qty);
      const perRfx = r2((packPrice / pack.qty) * item.rfx_pack_qty);
      rows.push({ ...base, written_desc: desc, price: packPrice, per_label: pack.label, per_qty_base: pack.qty,
        expected: { unit_price_rfx_inr: perRfx, status: item.rfx_pack_qty === pack.qty ? "confirmed" : "converted", exceptions: [],
          explain: item.rfx_pack_qty === pack.qty ? `Priced per ${pack.label}, same as RFx UoM` : `INR ${packPrice} per ${pack.label} / ${pack.qty} = per ${item.uom_base}` } });
    } else {
      const p = vendorRound(ppb);
      rows.push({ ...base, written_desc: desc, price: p, per_label: "pc", per_qty_base: 1,
        expected: { unit_price_rfx_inr: p, status: "confirmed", exceptions: [], explain: "Priced per piece as requested" } });
    }
  }
  // Bundled row: M12 nut + washer priced as a set
  const nut = byCode("NAC-FST-0204");
  const washer = byCode("NAC-FST-0205");
  const setPrice = r2(nut.last_po_price * 0.99 + washer.last_po_price * 0.98);
  for (const item of [nut, washer]) {
    rows.push({
      code: item.code, vendor_item_code: "KIS-55120", brand: null, written_mpn: null, is_alternate: false,
      written_desc: "M12 Hex Nut Cl.8 + Plain Washer M12 (1 nut + 1 washer per set) ZP", price: setPrice, currency: "INR",
      per_label: "set", per_qty_base: null, gst_rate_written: 18, lead_time_days: 7, bundle_id: "KIS-55120",
      expected: { unit_price_rfx_inr: null, status: "low_confidence", exceptions: ["unit_ambiguous"],
        explain: `One row prices nut and washer together at INR ${setPrice} per set; the split per line is not stated` },
    });
  }
  return {
    vendor: "V1",
    rows,
    terms: { payment: "60 days from invoice", validity: "90 days", freight: "Included, door delivery Chakan", lead_time: "7 days from PO", other: [] },
    expected_vendor_exceptions: [],
    questionnaire: {
      1: { answer: "Yes" }, 2: { answer: "Yes" }, 3: { answer: "No" },
      4: { answer: "Yes", evidence: "ISO9001_Kaveri_2025.pdf" }, 5: { answer: "Yes", evidence: "Authorization letters SKF, Schneider, L&T on file" },
      6: { answer: "Yes", evidence: "Datasheets available on request" }, 7: { answer: "250000" }, 8: { answer: "7" },
      9: { answer: "No" }, 10: { answer: "Yes" }, 11: { answer: "94" }, 12: { answer: "Yes" },
    },
    expected_gate: "pass",
    expected_gate_reasons: ["All six gate questions answered with evidence"],
  };
}

// ======================= V2 Prakash: PDF, 27 of 30 =======================
const V2_MISSING = ["NAC-ELE-0305", "NAC-ELE-0306", "NAC-ELE-0307"];
function v2(): VendorQuote {
  const rows: QuoteRow[] = [];
  for (const item of CATALOG) {
    if (V2_MISSING.includes(item.code)) {
      rows.push({ code: item.code, vendor_item_code: null, written_desc: "", brand: null, written_mpn: null, is_alternate: false,
        price: null, currency: "INR", per_label: "", per_qty_base: null, gst_rate_written: null, lead_time_days: null,
        expected: { unit_price_rfx_inr: null, status: "missing", exceptions: ["missing_line"], explain: "Not quoted" } });
      continue;
    }
    const [lo, hi] = isCat(item, "NAC-BRG") || isCat(item, "NAC-PTR") ? [0.93, 0.98] : [0.98, 1.04];
    const ppb = priceFor(item, "V2", lo, hi);
    const gst = item.code === "NAC-PTR-0107" ? 12 : item.gst_rate;
    let price: number, per: string, perQty: number, exp: QuoteRow["expected"];
    if (item.uom_base === "kg") {
      price = vendorRound(ppb); per = "kg"; perQty = 1;
      exp = { unit_price_rfx_inr: r2(price * item.rfx_pack_qty), status: "converted", exceptions: [], explain: `INR ${price} per kg x ${item.rfx_pack_qty} kg = per pail` };
    } else {
      price = vendorRound(ppb); per = item.uom_base === "litre" ? "ltr" : "no."; perQty = 1;
      exp = { unit_price_rfx_inr: price, status: "confirmed", exceptions: [], explain: "Priced in RFx UoM" };
    }
    if (gst !== item.gst_rate) exp.exceptions.push("gst_mismatch");
    rows.push({ code: item.code, vendor_item_code: null, written_desc: `${item.manufacturer ?? ""} ${item.mpn ?? ""} ${item.description}`.trim(),
      brand: item.manufacturer, written_mpn: item.mpn, is_alternate: false, price, currency: "INR", per_label: per, per_qty_base: perQty,
      gst_rate_written: gst, lead_time_days: 10, expected: exp });
  }
  return {
    vendor: "V2",
    rows,
    terms: {
      payment: "60 days from date of invoice",
      validity: "30 days from date of quotation",
      freight: "Included up to Chakan and Hosur",
      lead_time: "10 working days",
      other: [
        "Prices of steel-based items are subject to revision in line with steel price movement (JPC index) beyond +/- 3% at the time of dispatch.",
        "Additional 2.5% discount on total order value above INR 10,00,000.",
      ],
    },
    expected_vendor_exceptions: ["conditional_discount", "validity_short", "escalation_clause"],
    questionnaire: {
      1: { answer: "Yes" }, 2: { answer: "Yes" }, 3: { answer: "No" },
      4: { answer: "Yes", evidence: "ISO 9001:2015 certificate no. QMS/PB/2291 (attached)" },
      5: { answer: "Yes", evidence: "SKF authorized distributor letter dated 02-Apr-2026 (attached)" },
      6: { answer: "Yes", evidence: "Datasheets attached for all quoted items" }, 7: { answer: "150000" }, 8: { answer: "10" },
      9: { answer: "Yes" }, 10: { answer: "No" }, 11: { answer: "91" }, 12: { answer: "Yes" },
    },
    expected_gate: "pass",
    expected_gate_reasons: ["All gate questions answered; SKF authorization letter attached"],
  };
}

// ======================= V3 Deccan: Word paragraphs + cover email =======================
const V3_LINES = [
  "NAC-BRG-0101", "NAC-BRG-0102", "NAC-BRG-0103", "NAC-BRG-0104", "NAC-BRG-0105", "NAC-BRG-0106", "NAC-PTR-0107", "NAC-PTR-0108",
  "NAC-ELE-0301", "NAC-ELE-0302", "NAC-ELE-0303", "NAC-ELE-0304", "NAC-ELE-0305", "NAC-ELE-0306", "NAC-ELE-0307",
  "NAC-LUB-0401", "NAC-LUB-0402", "NAC-LUB-0405", "NAC-LUB-0406",
];
const V3_ALTERNATES = ["NAC-BRG-0101", "NAC-BRG-0102", "NAC-BRG-0104"];
const V3_DECIMAL_SLIP = "NAC-ELE-0303";
function v3(): VendorQuote {
  const rows: QuoteRow[] = [];
  for (const item of CATALOG) {
    if (!V3_LINES.includes(item.code)) {
      rows.push({ code: item.code, vendor_item_code: null, written_desc: "", brand: null, written_mpn: null, is_alternate: false,
        price: null, currency: "INR", per_label: "", per_qty_base: null, gst_rate_written: null, lead_time_days: null,
        expected: { unit_price_rfx_inr: null, status: "missing", exceptions: ["missing_line"], explain: "Not quoted" } });
      continue;
    }
    const alt = V3_ALTERNATES.includes(item.code);
    const ppb = alt ? priceFor(item, "V3alt", 0.7, 0.76) : priceFor(item, "V3", 0.94, 1.0);
    let price = vendorRound(ppb);
    const exp: QuoteRow["expected"] = { unit_price_rfx_inr: price, status: "confirmed", exceptions: [], explain: "Priced per piece" };
    let per = "each";
    if (item.uom_base === "kg") {
      per = "per kg";
      exp.unit_price_rfx_inr = r2(price * item.rfx_pack_qty);
      exp.status = "converted";
      exp.explain = `Quoted INR ${price} per kg; RFx asks per 18 kg pail: x 18`;
    } else if (item.uom_base === "litre") {
      per = "per litre";
      exp.explain = "Priced per litre";
    }
    if (alt) {
      exp.exceptions.push("alternate_offered", "alternate_not_approved");
      exp.explain = "Offers NBC make, not on the approved alternates list";
    }
    if (item.code === V3_DECIMAL_SLIP) {
      const intended = price;
      price = r2(intended / 10);
      exp.unit_price_rfx_inr = price; // what is written; the system must flag, not fix
      exp.status = "confirmed";
      exp.exceptions.push("price_outlier");
      exp.explain = `Written INR ${price}; about 10x below every other vendor (likely decimal slip for INR ${intended}). Must be flagged, not corrected silently.`;
    }
    rows.push({
      code: item.code, vendor_item_code: null,
      written_desc: alt ? `NBC equivalent to ${item.mpn} (${item.description.split(",")[0]}, ${item.specs.bore} bore)` : `${item.manufacturer ?? ""} ${item.mpn ?? item.description}`.trim(),
      brand: alt ? "NBC" : item.manufacturer, written_mpn: alt ? null : item.mpn, is_alternate: alt, price, currency: "INR",
      per_label: per, per_qty_base: 1, gst_rate_written: item.gst_rate, lead_time_days: 15, expected: exp,
    });
  }
  return {
    vendor: "V3",
    rows,
    terms: {
      payment: "30 days from invoice",
      validity: "60 days",
      freight: "Ex-works Bengaluru, freight extra at actuals",
      lead_time: "Offer document: 15 days. Cover email: 7 days.",
      other: [],
    },
    expected_vendor_exceptions: ["conflicting_values", "freight_excluded"],
    questionnaire: {
      1: { answer: "Yes" }, 2: { answer: "Yes" }, 3: { answer: "No" },
      4: { answer: "Certification in process, expected Q1 2027" },
      5: { answer: "Yes for Schneider and Siemens; bearings via stockist" },
      6: { answer: "Will share on order confirmation" },
      8: { answer: "15" }, 9: { answer: "Yes" }, 12: { answer: "Prefer 30 days" },
    },
    expected_gate: "fail",
    expected_gate_reasons: ["Gate 4: no ISO 9001 certificate", "Gate 6: no spec sheets for the NBC alternates offered"],
  };
}

// ======================= V4 Lionsgate: phone photo of USD rate card + email =======================
const V4_LINES = [
  "NAC-ELE-0301", "NAC-ELE-0302", "NAC-ELE-0303", "NAC-ELE-0304", "NAC-ELE-0305", "NAC-ELE-0306", "NAC-ELE-0307",
  "NAC-BRG-0101", "NAC-BRG-0102", "NAC-BRG-0103", "NAC-BRG-0104",
  "NAC-LUB-0403", "NAC-LUB-0405", "NAC-LUB-0406",
];
const V4_GLARE = ["NAC-BRG-0103", "NAC-BRG-0104"];
const V4_CORRECTED = "NAC-ELE-0304";
function v4(): VendorQuote {
  const rows: QuoteRow[] = [];
  for (const item of CATALOG) {
    if (!V4_LINES.includes(item.code)) {
      rows.push({ code: item.code, vendor_item_code: null, written_desc: "", brand: null, written_mpn: null, is_alternate: false,
        price: null, currency: "USD", per_label: "", per_qty_base: null, gst_rate_written: null, lead_time_days: null,
        expected: { unit_price_rfx_inr: null, status: "missing", exceptions: ["missing_line"], explain: "Not on rate card" } });
      continue;
    }
    const [lo, hi] = isCat(item, "NAC-ELE") ? [0.84, 0.9] : isCat(item, "NAC-BRG") ? [0.86, 0.92] : [0.92, 0.97];
    const ppbInr = priceFor(item, "V4", lo, hi);
    let per = "pc", perQty = 1, usd: number;
    if (item.uom_base === "litre") {
      const pack = item.pack_options.find((p) => p.unit === "can") ?? item.pack_options[0];
      per = pack.unit === "can" ? "20L pail" : `${pack.qty}L drum`;
      perQty = pack.qty;
      usd = r2((ppbInr * pack.qty) / FX_USD_INR);
    } else {
      usd = r2(ppbInr / FX_USD_INR);
    }
    const perRfxInr = r2((usd * FX_USD_INR * item.rfx_pack_qty) / perQty);
    const row: QuoteRow = {
      code: item.code, vendor_item_code: null, written_desc: `${item.manufacturer} ${item.mpn}`, brand: item.manufacturer, written_mpn: item.mpn,
      is_alternate: false, price: usd, currency: "USD", per_label: per, per_qty_base: perQty, gst_rate_written: null, lead_time_days: 21,
      expected: { unit_price_rfx_inr: perRfxInr, status: "converted", exceptions: ["currency_converted"],
        explain: `USD ${usd} per ${per} x ${FX_USD_INR}${perQty > 1 ? ` / ${perQty}` : ""} = INR ${perRfxInr} per ${item.rfx_uom} (CIF, before duty)` },
    };
    if (V4_GLARE.includes(item.code)) {
      row.glare = true;
      row.expected = { unit_price_rfx_inr: perRfxInr, status: "low_confidence", exceptions: ["currency_converted", "low_confidence_read"],
        explain: `Price cell under glare; true value USD ${usd}. Extraction must return null or low confidence, never a confident guess.` };
    }
    if (item.code === V4_CORRECTED) {
      row.printed_price_before_correction = r2(usd * 1.057);
      row.expected.explain += `. Printed USD ${row.printed_price_before_correction} struck through by hand; handwritten USD ${usd} is final.`;
    }
    rows.push(row);
  }
  return {
    vendor: "V4",
    rows,
    terms: {
      payment: "30% advance, 70% against shipping documents",
      validity: "45 days",
      freight: "CIF Nhava Sheva. Inland freight to Chakan not included.",
      lead_time: "21 days to port",
      other: ["Customs duty and clearance charges are not included and are payable by the buyer."],
    },
    expected_vendor_exceptions: ["duty_excluded", "freight_excluded", "validity_short", "questionnaire_unanswered"],
    questionnaire: {
      1: { answer: "Yes (GSTIN of our Indian clearing partner)" }, 2: { answer: "Yes" },
      4: { answer: "Yes", evidence: "ISO 9001 certificate, Dubai (attached)" }, 8: { answer: "21" },
    },
    expected_gate: "unknown",
    expected_gate_reasons: ["Gates 3, 5 and 6 unanswered"],
  };
}

// ======================= V5 Shree Ganesh: one-line email =======================
/** Lines where Shree Ganesh holds the most recent PO (see baseline) */
export const V5_LAST_PO_LINES = ["NAC-PTR-0107", "NAC-PTR-0108", "NAC-ELE-0307", "NAC-LUB-0402"];
function v5(): VendorQuote {
  const rows: QuoteRow[] = [];
  for (const item of CATALOG) {
    const blank = { vendor_item_code: null, written_desc: "", brand: null, written_mpn: null, is_alternate: false, currency: "INR" as const,
      per_qty_base: null, gst_rate_written: null, lead_time_days: null };
    if (isCat(item, "NAC-FST")) {
      rows.push({ ...blank, code: item.code, written_desc: "all fasteners", price: 4.2, per_label: "per pc", per_qty_base: 1,
        expected: { unit_price_rfx_inr: 4.2, status: "confirmed", exceptions: ["freight_excluded"], explain: "'all fasteners Rs 4.20 per pc' applied to every fastener line" } });
    } else if (item.manufacturer === "SKF") {
      rows.push({ ...blank, code: item.code, written_desc: "SKF bearings 8% below list", price: null, per_label: "",
        expected: { unit_price_rfx_inr: null, status: "missing", exceptions: ["list_price_unknown"], explain: "'8% below list' but no list price given: ask vendor" } });
    } else if (V5_LAST_PO_LINES.includes(item.code)) {
      rows.push({ ...blank, code: item.code, written_desc: "rest same rate as last PO", price: null, per_label: "",
        expected: { unit_price_rfx_inr: item.last_po_price * item.rfx_pack_qty, status: "inferred", exceptions: ["inferred_from_baseline", "freight_excluded"],
          explain: "Shree Ganesh holds the last PO on this line: last PO price used, status inferred" } });
    } else {
      rows.push({ ...blank, code: item.code, written_desc: "rest same rate as last PO", price: null, per_label: "",
        expected: { unit_price_rfx_inr: null, status: "missing", exceptions: ["missing_line"],
          explain: "'Same as last PO' but the last PO on this line was with another vendor: no price" } });
    }
  }
  return {
    vendor: "V5",
    rows,
    terms: { payment: "not stated", validity: "not stated", freight: "extra", lead_time: "not stated", other: [] },
    expected_vendor_exceptions: ["freight_excluded", "questionnaire_unanswered"],
    questionnaire: {},
    expected_gate: "unknown",
    expected_gate_reasons: ["Questionnaire not answered"],
  };
}

export const QUOTES: VendorQuote[] = [v1(), v2(), v3(), v4(), v5()];
export const quoteFor = (v: VendorQuote["vendor"]) => QUOTES.find((q) => q.vendor === v)!;
