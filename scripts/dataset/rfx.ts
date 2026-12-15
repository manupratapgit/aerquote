/** RFx header, terms, questionnaire and vendors. All companies fictional. */

export const BUYER = {
  org: "Narmada Auto Components Pvt Ltd",
  plants: ["Chakan (Pune)", "Hosur"],
  users: [
    { name: "Ananya Rao", role: "Category Buyer", email: "ananya.rao@narmada-auto.example" },
    { name: "Vikram Shetty", role: "VP Procurement", email: "vikram.shetty@narmada-auto.example" },
  ],
};

export const RFX = {
  code: "RFQ-MRO-26-0142",
  title: "MRO annual rate contract CY2027",
  category: "MRO (bearings, fasteners, electrical, lubricants)",
  plant: "Chakan (Pune), Hosur",
  issued_on: "2026-11-24",
  due_date: "2026-12-08",
  status: "in_progress",
  terms: {
    delivery: "Delivered to Narmada Auto Components, Plot B-14, MIDC Chakan Phase II, Pune 410501",
    payment_days: 60,
    validity_days: 90,
    price_basis: "Prices in INR, ex-GST. GST shown separately per line.",
    freight: "State freight separately if not included in unit price.",
    contract_period: "1 Jan 2027 to 31 Dec 2027, call-off as needed",
    contract_type: "Annual rate contract",
  },
};

export interface Question {
  q_no: number;
  text: string;
  type: "yes_no" | "text" | "number" | "file";
  is_gate: boolean;
  gate_rule: { expect?: "yes" | "no"; requires_evidence?: boolean; only_if?: string } | null;
  applies_to_category: string[] | null;
}

export const QUESTIONS: Question[] = [
  { q_no: 1, text: "Is your GST registration active and have returns been filed for the last 6 months?", type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, applies_to_category: null },
  { q_no: 2, text: "Is your company status active on the MCA portal?", type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, applies_to_category: null },
  { q_no: 3, text: "Any NCLT proceedings, or blacklisting by a PSU or large buyer?", type: "yes_no", is_gate: true, gate_rule: { expect: "no" }, applies_to_category: null },
  { q_no: 4, text: "Are you ISO 9001 certified? Attach the certificate.", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: null },
  { q_no: 5, text: "Are you an authorized dealer for the brands you quoted? Attach the letter.", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: ["Bearings and power transmission", "Electrical and switchgear"] },
  { q_no: 6, text: "Can you provide a spec sheet or datasheet for every quoted item?", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true, only_if: "alternates_offered" }, applies_to_category: null },
  { q_no: 7, text: "Monthly supply capacity for fasteners (pieces)?", type: "number", is_gate: false, gate_rule: null, applies_to_category: ["Fasteners"] },
  { q_no: 8, text: "Standard lead time (days)?", type: "number", is_gate: false, gate_rule: null, applies_to_category: null },
  { q_no: 9, text: "Are you MSME registered?", type: "yes_no", is_gate: false, gate_rule: null, applies_to_category: null },
  { q_no: 10, text: "Do you have an ESG or governance policy available?", type: "yes_no", is_gate: false, gate_rule: null, applies_to_category: null },
  { q_no: 11, text: "On-time delivery % in the last 12 months (self-declared)?", type: "number", is_gate: false, gate_rule: null, applies_to_category: null },
  { q_no: 12, text: "Do you accept 60-day payment terms?", type: "yes_no", is_gate: false, gate_rule: null, applies_to_category: null },
];

const BRG = "Bearings and power transmission", FST = "Fasteners", ELE = "Electrical and switchgear", LUB = "Lubricants", PPE = "Safety and PPE";

/** Directory fields every vendor carries. GSTINs are fictional. */
export interface DirectoryFields {
  categories: string[];
  state: string;
  gstin: string | null;
  gstin_status: "active" | "suspended" | "cancelled" | "not_applicable";
  rating: number;
  active: boolean;
  blacklisted: boolean;
  status_note: string | null;
}

export interface Vendor extends DirectoryFields {
  short_code: "V1" | "V2" | "V3" | "V4" | "V5";
  name: string;
  city: string;
  contact_name: string;
  contact_email: string;
  is_incumbent: boolean;
  msme: boolean;
}

const ok = { active: true, blacklisted: false, status_note: null, gstin_status: "active" as const };

/** The five vendors invited to RFQ-MRO-26-0142, whose replies the demo reads. */
export const VENDORS: Vendor[] = [
  { short_code: "V1", name: "Kaveri Industrial Supplies", city: "Pune", contact_name: "Rohan Kulkarni", contact_email: "sales@kaveri-industrial.example", is_incumbent: true, msme: false, ...ok, categories: [BRG, FST, ELE, LUB], state: "Maharashtra", gstin: "27AAKCK4821M1Z3", rating: 4.2 },
  { short_code: "V2", name: "Prakash Bearings & Transmission", city: "Hosur", contact_name: "S. Prakash", contact_email: "quotes@prakash-bearings.example", is_incumbent: false, msme: true, ...ok, categories: [BRG, FST, ELE, LUB], state: "Tamil Nadu", gstin: "33AAFFP7710Q1Z8", rating: 4.0 },
  { short_code: "V3", name: "Deccan Tools & Safety", city: "Bengaluru", contact_name: "Meera Iyer", contact_email: "meera@deccan-tools.example", is_incumbent: false, msme: true, ...ok, categories: [BRG, ELE, LUB, PPE], state: "Karnataka", gstin: "29AAGCD3361H1Z2", rating: 3.4 },
  { short_code: "V4", name: "Lionsgate Trading FZE", city: "Jebel Ali, UAE", contact_name: "Faisal Khan", contact_email: "faisal@lionsgate-fze.example", is_incumbent: false, msme: false, ...ok, gstin_status: "not_applicable", categories: [BRG, ELE, LUB], state: "Dubai (UAE)", gstin: null, rating: 3.6 },
  { short_code: "V5", name: "Shree Ganesh Hardware", city: "Chakan", contact_name: "Ganesh Patil", contact_email: "shreeganesh.hw@mail.example", is_incumbent: false, msme: true, ...ok, categories: [FST, BRG], state: "Maharashtra", gstin: "27ABVPP2219K1Z6", rating: 3.1 },
];

export interface DirectoryVendor extends DirectoryFields {
  short_code: string;
  name: string;
  city: string;
  contact_email: string;
  is_incumbent: boolean;
  msme: boolean;
}

/** Five more fictional vendors for the directory: not invited to RFQ-0142. One inactive, one blacklisted. */
export const EXTRA_VENDORS: DirectoryVendor[] = [
  { short_code: "V6", name: "Metro Industrial Traders", city: "Pune", contact_email: "orders@metro-industrial.example", is_incumbent: false, msme: true, ...ok, categories: [LUB, FST], state: "Maharashtra", gstin: "27AADFM5508B1Z1", rating: 3.8 },
  { short_code: "V7", name: "Sahyadri Electricals & Controls", city: "Nashik", contact_email: "sales@sahyadri-electricals.example", is_incumbent: false, msme: true, ...ok, categories: [ELE], state: "Maharashtra", gstin: "27AAJCS9043D1Z4", rating: 4.1 },
  { short_code: "V8", name: "Kongu Power Transmission", city: "Coimbatore", contact_email: "enquiry@kongu-pt.example", is_incumbent: false, msme: true, ...ok, categories: [BRG], state: "Tamil Nadu", gstin: "33AAKFK6672L1Z9", rating: 3.9 },
  { short_code: "V9", name: "Gujarat Fastener Works", city: "Ahmedabad", contact_email: "gfw.sales@mail.example", is_incumbent: false, msme: true, categories: [FST], state: "Gujarat", gstin: "24AAHFG3157N1Z7", rating: 3.5, active: false, blacklisted: false, gstin_status: "suspended", status_note: "Inactive: GST registration suspended since Sep 2026" },
  { short_code: "V10", name: "Vidarbha Lubes & Chemicals", city: "Nagpur", contact_email: "vlc@vidarbha-lubes.example", is_incumbent: false, msme: true, categories: [LUB, PPE], state: "Maharashtra", gstin: "27AAMFV8820C1Z5", rating: 2.4, active: true, blacklisted: true, gstin_status: "active", status_note: "Blacklisted: failed batch quality audit and short supply on two POs, Aug 2026" },
];


