import { describe, expect, it } from "vitest";
import { EMPTY_ANSWER, isFilled, sellerQuestions, toAnswerRow, type SellerContext, type StoredAnswer, type StoredQuestion } from "@/lib/sell/questionnaire";
import { brandsMissing, effortSummary, profileAnswer, profileState, profileUpdate, vendorScope, type LibraryRef, type ProfileRow } from "@/lib/sell/profile";
import { evaluateGates, type QuestionInput } from "@/lib/exceptions/gates";
import { answerSource } from "@/lib/sell/answer-source";
import { LIBRARY, COMPANY_KEYS } from "@/scripts/dataset/library";
import { brandsNamed, fileAnswer, PROFILE_DEMO_EXPIRED, PROFILE_VENDORS, profileFromFile } from "@/lib/sell/profile-seed";

const BRG = "Bearings and power transmission", ELE = "Electrical and switchgear", FST = "Fasteners";
const TEXT = Object.fromEntries(LIBRARY.map((l) => [l.key, l.text]));
const library: LibraryRef[] = LIBRARY.map((l) => ({ id: `lib_${l.key}`, key: l.key, text: l.text, scope: l.scope }));

const qs: (StoredQuestion & QuestionInput)[] = [
  { id: "q1", q_no: 1, text: TEXT.gst_active, type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, applies_to_category: null },
  { id: "q4", q_no: 4, text: TEXT.iso_9001, type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: null },
  { id: "q5", q_no: 5, text: TEXT.authorized_dealer, type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: [BRG, ELE] },
  { id: "q6", q_no: 6, text: TEXT.datasheets, type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true, only_if: "alternates_offered" }, applies_to_category: null },
  { id: "q7", q_no: 7, text: TEXT.fastener_capacity, type: "number", is_gate: false, gate_rule: null, applies_to_category: [FST] },
  { id: "q8", q_no: 8, text: TEXT.lead_time, type: "number", is_gate: false, gate_rule: null, applies_to_category: null },
  { id: "q9", q_no: 9, text: TEXT.msme, type: "yes_no", is_gate: false, gate_rule: null, applies_to_category: null },
];
const lines = [
  { id: "l1", category: BRG, manufacturer: "SKF" },
  { id: "l2", category: ELE, manufacturer: "Siemens" },
  { id: "l3", category: FST, manufacturer: null },
];
const row = (vendor: string, key: string, value: ProfileRow["answer_value"], valid_until: string | null): ProfileRow => ({
  vendor_id: vendor, library_question_id: `lib_${key}`, answer_value: value, answer_text: null, evidence_path: null, valid_until, source: "seed",
});
const v1Profile = [
  row("V1", "gst_active", { choice: "yes" }, "2027-03-31"),
  row("V1", "iso_9001", { choice: "yes", cert_no: "QMS-1", cert_date: "2024-08-12" }, "2027-08-11"),
  row("V1", "authorized_dealer", { choice: "yes", cert_no: "AD-1", brands: ["SKF", "Siemens"] }, "2027-06-30"),
  row("V1", "msme", { choice: "no" }, "2027-03-31"),
];
const ctx = (vendorId: string, profile: ProfileRow[], quotes: Parameters<typeof vendorScope>[1] = []): SellerContext => ({
  vendorId, today: "2026-12-16", scope: vendorScope(lines, quotes), library, profile,
});
const files = new Map([["f1", { received_at: "2026-12-05T10:00:00Z", channel: "email" }]]);
const profileAnswerOf = (r: ProfileRow) => profileAnswer(r, EMPTY_ANSWER);
const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x]));

describe("question library scope", () => {
  it("marks the company questions and leaves RFQ-specific ones per RFQ", () => {
    const company = LIBRARY.filter((l) => l.scope === "company").map((l) => l.key).sort();
    expect(company).toEqual([...COMPANY_KEYS].sort());
    for (const k of ["lead_time", "fastener_capacity", "payment_60", "datasheets"]) expect(LIBRARY.find((l) => l.key === k)!.scope).toBe("rfq");
  });
});

describe("demo profiles are read from the vendors' own files", () => {
  const isoQ: StoredQuestion = { id: "q4", q_no: 4, text: TEXT.iso_9001, type: "file", is_gate: true };
  const dealerQ: StoredQuestion = { id: "q5", q_no: 5, text: TEXT.authorized_dealer, type: "file", is_gate: true };
  const fromPdf: StoredAnswer = { question_id: "q4", answer_text: "Yes (ISO 9001:2015 certificate no. QMS/PB/2291 (attached))", answer_value: "yes", evidence_file: "ISO 9001:2015 certificate no. QMS/PB/2291", status: "answered", source: { kind: "pdf", file_name: "V2_Prakash_Quotation.pdf", vendor_file_id: "f2" } };
  it("only V1 and V2, and the one expired answer is V2's ISO", () => {
    expect(PROFILE_VENDORS).toEqual(["V1", "V2"]);
    expect(PROFILE_DEMO_EXPIRED).toMatchObject({ vendor: "V2", key: "iso_9001" });
  });
  it("keeps the file's answer and evidence, valid a year from the day the file arrived", () => {
    const answer: StoredAnswer = { ...fromPdf, answer_text: "Yes", evidence_file: "ISO9001_Kaveri_2025.pdf", source: { kind: "xlsx", file_name: "V1_Kaveri_Quote.xlsx", vendor_file_id: "f1" } };
    const r = profileFromFile({ vendor_id: "v1", vendor_code: "V1", library_id: "lib_iso", key: "iso_9001", question: isoQ, answer, received_at: "2026-12-05T10:50:00Z", makes: [] });
    expect(r.answer_value).toMatchObject({ choice: "yes", cert_no: "ISO9001_Kaveri_2025.pdf" });
    expect(r.valid_until).toBe("2027-12-05");
    expect(r.source).toBe("V1_Kaveri_Quote.xlsx (RFQ-MRO-26-0142)");
    // sent on as written, not relabelled as a certificate number
    expect(toAnswerRow({ type: "file", unit: null }, profileAnswerOf(r)).evidence_file).toBe("ISO9001_Kaveri_2025.pdf");
  });
  it("marks V2's ISO answer expired, as the demo setting says", () => {
    const r = profileFromFile({ vendor_id: "v2", vendor_code: "V2", library_id: "lib_iso", key: "iso_9001", question: isoQ, answer: fromPdf, received_at: "2026-12-04T06:32:00Z", makes: [] });
    expect(r.valid_until).toBe(PROFILE_DEMO_EXPIRED.valid_until);
    expect(r.answer_value!.cert_no).toBe("ISO 9001:2015 certificate no. QMS/PB/2291");
  });
  it("a dealer answer covers only the makes it names", () => {
    const makes = ["SKF", "Schaeffler FAG", "NTN", "Fenner", "Schneider Electric", "L&T (Lauritz Knudsen)", "ABB", "Siemens"];
    expect(brandsNamed("Yes Authorization letters SKF, Schneider, L&T on file", makes)).toEqual(["L&T (Lauritz Knudsen)", "SKF", "Schneider Electric"]);
    expect(brandsNamed("SKF authorized distributor letter dated 02-Apr-2026", makes)).toEqual(["SKF"]);
    const answer: StoredAnswer = { ...fromPdf, question_id: "q5", answer_text: "Yes", evidence_file: "SKF authorized distributor letter dated 02-Apr-2026" };
    const r = profileFromFile({ vendor_id: "v2", vendor_code: "V2", library_id: "lib_ad", key: "authorized_dealer", question: dealerQ, answer, received_at: "2026-12-04T06:32:00Z", makes });
    expect(r.answer_value!.brands).toEqual(["SKF"]);
  });
  it("walks an AerSell answer back to what the original file said, and skips unanswered ones", () => {
    const aersell: StoredAnswer = { ...fromPdf, answer_text: "No", source: { kind: "aersell", at: "2026-12-15T00:00:00Z", supersedes: fromPdf } };
    expect(fileAnswer(aersell, (id) => id === "f2")!.answer_text).toBe(fromPdf.answer_text);
    expect(fileAnswer({ ...fromPdf, status: "unanswered" }, () => true)).toBeNull();
    expect(fileAnswer(fromPdf, () => false)).toBeNull(); // a buyer upload or simulated reply is not the vendor's file
  });
});

describe("profile reuse", () => {
  it("fills company questions from a valid profile answer, collapsed, and does not touch RFQ questions", () => {
    const v = byId(sellerQuestions(qs, [], files, ctx("V1", v1Profile)));
    expect(v.q1.origin).toBe("profile");
    expect(v.q1.answer.choice).toBe("yes");
    expect(v.q1.profile).toEqual({ valid_until: "2027-03-31", confirmed: false });
    expect(v.q4.answer.cert_no).toBe("QMS-1");
    expect(v.q9.answer.choice).toBe("no");
    expect(v.q8.origin).toBeNull();
    expect(v.q8.answer).toEqual(EMPTY_ANSWER);
  });
  it("an answer already given for this RFQ wins over the profile", () => {
    const a: StoredAnswer[] = [{ question_id: "q1", answer_text: "No", answer_value: false, evidence_file: null, status: "answered", source: { vendor_file_id: "f1" } }];
    const q1 = byId(sellerQuestions(qs, a, files, ctx("V1", v1Profile))).q1;
    expect(q1.origin).toBe("document");
    expect(q1.answer.choice).toBe("no");
    expect(q1.confirmable).toBe(true);
    expect(q1.prefill_note).toBe("From your quote of 5 Dec 2026, please confirm");
  });
  it("shows a confirmed profile answer as confirmed", () => {
    const a: StoredAnswer[] = [{ question_id: "q1", answer_text: "Yes", answer_value: true, evidence_file: null, status: "answered", source: { kind: "aersell", at: "2026-12-16T00:00:00Z", form: { ...EMPTY_ANSWER, choice: "yes" }, from_profile: { valid_until: "2027-03-31" } } }];
    const q1 = byId(sellerQuestions(qs, a, files, ctx("V1", v1Profile))).q1;
    expect(q1.origin).toBe("profile");
    expect(q1.profile).toEqual({ valid_until: "2027-03-31", confirmed: true });
  });
  it("an AerSell answer to a company question becomes the profile answer for a year", () => {
    const answer = { ...EMPTY_ANSWER, choice: "yes" as const, cert_no: "NEW-9", cert_date: "2026-11-01" };
    const upd = profileUpdate({ vendorId: "V2", libraryId: "lib_iso_9001", answer, answerText: "Yes", prev: null, needBrands: [], isDealer: false, evidencePath: "RFQ/V2/x.pdf", today: "2026-12-16", rfqCode: "RFQ-1" });
    expect(upd).toMatchObject({ vendor_id: "V2", valid_until: "2027-12-16", evidence_path: "RFQ/V2/x.pdf", answer_value: { cert_no: "NEW-9" }, source: "aersell RFQ-1" });
  });
  it("a dealer yes adds this RFQ's brands; a no leaves the profile alone", () => {
    const prev = v1Profile[2];
    const yes = profileUpdate({ vendorId: "V1", libraryId: prev.library_question_id, answer: { ...EMPTY_ANSWER, choice: "yes" }, answerText: "Yes", prev, needBrands: ["ABB"], isDealer: true, evidencePath: null, today: "2026-12-16", rfqCode: "R" });
    expect(yes!.answer_value!.brands).toEqual(["ABB", "SKF", "Siemens"]);
    expect(profileUpdate({ vendorId: "V1", libraryId: prev.library_question_id, answer: { ...EMPTY_ANSWER, choice: "no" }, answerText: "No", prev, needBrands: ["ABB"], isDealer: true, evidencePath: null, today: "2026-12-16", rfqCode: "R" })).toBeNull();
  });
});

describe("profile expiry and brands", () => {
  it("an expired answer shows the question open with a note", () => {
    const v2 = [row("V2", "iso_9001", { choice: "yes", cert_no: "OLD" }, "2026-10-31")];
    const q4 = byId(sellerQuestions(qs, [], files, ctx("V2", v2))).q4;
    expect(q4.origin).toBeNull();
    expect(q4.answer).toEqual(EMPTY_ANSWER);
    expect(q4.prefill_note).toBe("Your profile answer expired on 31 Oct 2026; please answer again.");
    expect(profileState(v2[0], "2026-10-31")).toEqual({ state: "valid", valid_until: "2026-10-31" }); // valid through its last day
  });
  it("a dealer answer that does not cover a quoted brand is asked again", () => {
    const p = [row("V2", "authorized_dealer", { choice: "yes", brands: ["SKF", "NBC"] }, "2027-06-30")];
    const q5 = byId(sellerQuestions(qs, [], files, ctx("V2", p))).q5;
    expect(q5.origin).toBeNull();
    expect(q5.prefill_note).toContain("this RFQ also has Siemens");
  });
  it("matches brand names loosely", () => {
    expect(brandsMissing(["Schaeffler FAG", "L&T (Lauritz Knudsen)"], ["FAG", "L&T", "ABB"])).toEqual(["ABB"]);
  });
});

describe("applicability", () => {
  it("before a quote: the RFQ's categories, and no 'only if alternates' question", () => {
    const ids = sellerQuestions(qs, [], files, ctx("V3", [])).map((q) => q.id);
    expect(ids).toContain("q7");
    expect(ids).not.toContain("q6");
  });
  it("after a quote: only the quoted categories; an alternate brings the datasheet question", () => {
    const quotes = [{ rfx_line_id: "l1", status: "priced", is_alternate: true, offered_brand: "NBC" }, { rfx_line_id: "l3", status: "missing", is_alternate: false, offered_brand: null }];
    const v = sellerQuestions(qs, [], files, ctx("V3", [], quotes)).map((q) => q.id);
    expect(v).toContain("q6");
    expect(v).not.toContain("q7"); // fasteners line not quoted
    expect(v).toContain("q5");
  });
  it("puts gate questions first, in number order", () => {
    const v = sellerQuestions(qs, [], files, ctx("V3", []));
    expect(v.map((q) => q.q_no)).toEqual([1, 4, 5, 7, 8, 9]);
    expect(v.findIndex((q) => !q.required)).toBe(3);
  });
  it("a hidden question is n/a for the gates, never a fail", () => {
    const scope = vendorScope(lines, [{ rfx_line_id: "l3", status: "priced", is_alternate: false, offered_brand: null }]);
    const g = evaluateGates(qs, [], { categoriesQuoted: scope.categories, offersAlternates: scope.offersAlternates });
    const q5 = g.checks.find((c) => c.question_id === "q5")!;
    const q6 = g.checks.find((c) => c.question_id === "q6")!;
    expect([q5.result, q6.result]).toEqual(["n/a", "n/a"]);
    expect(g.checks.some((c) => c.result === "fail")).toBe(false);
  });
});

describe("no cross-vendor data", () => {
  it("never uses another vendor's profile, even when the list holds it", () => {
    const mixed = [...v1Profile];
    const v = sellerQuestions(qs, [], files, ctx("V2", mixed));
    expect(v.some((q) => q.origin === "profile")).toBe(false);
    expect(JSON.stringify(v)).not.toMatch(/QMS-1|AD-1/);
  });
  it("the seller view carries no gate rule or expected answer", () => {
    const json = JSON.stringify(sellerQuestions(qs, [], files, ctx("V1", v1Profile)));
    expect(json).not.toMatch(/expect|gate_rule|gate_result|only_if|"brands"/);
  });
});

describe("gates unchanged", () => {
  it("a profile answer sent for the RFQ scores like any other answer", () => {
    const q1 = byId(sellerQuestions(qs, [], files, ctx("V1", v1Profile)));
    const answers = (["q1", "q4", "q5"] as const).map((id) => ({ question_id: id, ...toAnswerRow(q1[id], q1[id].answer) }));
    const g = evaluateGates(qs, answers, { categoriesQuoted: [BRG, ELE], offersAlternates: false });
    expect(g.checks.map((c) => [c.q_no, c.result])).toEqual([[1, "pass"], [4, "pass"], [5, "pass"], [6, "n/a"]]);
  });
  it("an unconfirmed profile answer is not an answer until sent: the gate is unknown", () => {
    const g = evaluateGates(qs, [], { categoriesQuoted: [BRG], offersAlternates: false });
    expect(g.checks.find((c) => c.q_no === 1)!.result).toBe("unknown");
  });
});

describe("effort header and buyer source", () => {
  it("counts answered, left and minutes from the form", () => {
    const v = sellerQuestions(qs, [], files, ctx("V1", v1Profile));
    const answers = Object.fromEntries(v.map((q) => [q.id, q.answer]));
    const e = effortSummary(v, answers, isFilled);
    // shown: q1 q4 q5 q7 q8 q9; profile fills q1 q4 q5 q9; left q7 q8 (1 min each) + 1 to confirm
    expect(e.text).toBe("4 of 6 already answered, 2 left, about 3 minutes");
  });
  it("names the source of each answer", () => {
    const fm = new Map([
      ["e", { channel: "email", received_at: "2026-12-05T00:00:00Z", file_name: "V5_email.txt" }],
      ["d", { channel: "email", received_at: "2026-12-05T00:00:00Z", file_name: "V2_Quotation.pdf" }],
    ]);
    expect(answerSource({ vendor_file_id: "e" }, fm)!.label).toBe("Email");
    expect(answerSource({ vendor_file_id: "d" }, fm)).toMatchObject({ label: "Document", title: "V2_Quotation.pdf" });
    expect(answerSource({ kind: "aersell", at: "2026-12-16T00:00:00Z" }, fm)!.label).toBe("AerSell form");
    const prof = answerSource({ kind: "aersell", at: "2026-12-16T00:00:00Z", from_profile: { valid_until: "2027-03-31" } }, fm)!;
    expect(prof.label).toBe("Vendor profile");
    expect(prof.title).toContain("valid till 31 Mar 2027");
  });
});
