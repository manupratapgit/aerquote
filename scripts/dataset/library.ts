/** Questionnaire library: the 12 standard questions (as on RFQ-MRO-26-0142) plus category-specific ones. */
import { QUESTIONS } from "./rfx";

export interface LibraryRow {
  key: string;
  text: string;
  type: "yes_no" | "number" | "text" | "file";
  is_gate: boolean;
  gate_rule: { expect?: "yes" | "no"; requires_evidence?: boolean; only_if?: string } | null;
  categories: string[] | null;
  tags: string[];
  /** company: true of the vendor whatever the RFQ (answered once on the vendor profile); rfq: depends on this RFQ */
  scope: "company" | "rfq";
}

/** Company questions: answered once, reused from the vendor profile while valid. Everything else is per RFQ. */
export const COMPANY_KEYS = ["gst_active", "mca_active", "nclt_blacklist", "iso_9001", "msme", "esg_policy", "authorized_dealer"];
const scopeOf = (key: string): LibraryRow["scope"] => (COMPANY_KEYS.includes(key) ? "company" : "rfq");

const STANDARD_KEYS = ["gst_active", "mca_active", "nclt_blacklist", "iso_9001", "authorized_dealer", "datasheets", "fastener_capacity", "lead_time", "msme", "esg_policy", "otd_pct", "payment_60"];

export const LIBRARY: LibraryRow[] = [
  ...QUESTIONS.map((q, i) => ({ key: STANDARD_KEYS[i], text: q.text, type: q.type, is_gate: q.is_gate, gate_rule: q.gate_rule, categories: q.applies_to_category, tags: ["standard"], scope: scopeOf(STANDARD_KEYS[i]) })),
  { key: "brg_mill_certs", text: "Can you supply mill test or batch certificates for the bearings?", type: "yes_no", is_gate: false, gate_rule: null, categories: ["Bearings and power transmission"], tags: ["quality"], scope: "rfq" },
  { key: "ele_bis_cert", text: "Are quoted switchgear items BIS/IS-certified? Give the certificate number.", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, categories: ["Electrical and switchgear"], tags: ["compliance"], scope: "rfq" },
  { key: "ele_warranty", text: "Manufacturer warranty on switchgear (months)?", type: "number", is_gate: false, gate_rule: null, categories: ["Electrical and switchgear"], tags: ["commercial"], scope: "rfq" },
  { key: "lub_msds", text: "Can you provide MSDS and a batch test certificate with every delivery?", type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, categories: ["Lubricants"], tags: ["compliance", "safety"], scope: "rfq" },
  { key: "lub_shelf_life", text: "Minimum shelf life remaining at delivery (months)?", type: "number", is_gate: false, gate_rule: null, categories: ["Lubricants"], tags: ["quality"], scope: "rfq" },
  { key: "fst_property_class", text: "Is the property class marked on the bolt head as per IS 1367?", type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, categories: ["Fasteners"], tags: ["quality"], scope: "rfq" },
  { key: "fst_inspection", text: "Can you supply a dimensional inspection report per lot?", type: "yes_no", is_gate: false, gate_rule: null, categories: ["Fasteners"], tags: ["quality"], scope: "rfq" },
  { key: "ppe_certified", text: "Are the respirators certified to NIOSH N95 or IS 9473? Give the certificate number.", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, categories: ["Safety and PPE"], tags: ["compliance", "safety"], scope: "rfq" },
];
