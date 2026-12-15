/**
 * Less questionnaire work for the vendor. Pure; no database, no LLM.
 *  - Profile reuse: a company question (GST, ISO 9001...) answered once is reused on every RFQ while it is valid.
 *  - Applicability: a vendor sees only the questions that apply to what they quoted (before they quote: to the RFQ's
 *    categories). Hidden questions are n/a for the gates, the same rule the gate scorer uses.
 *  - Effort header: how much is already answered and roughly how long the rest takes.
 * Every input here belongs to one vendor; profileFor() filters by vendor id again so a mixed list can never leak.
 */
import { isApplicable, type QuestionInput } from "@/lib/exceptions/gates";
import type { SellAnswer, SellQuestion, SellQType } from "./questionnaire";

export type Scope = "company" | "rfq";

/** A question library row as the loader reads it. */
export interface LibraryRef {
  id: string;
  key: string;
  text: string;
  scope: Scope;
}

/** The form fields kept on the profile; for the authorized-dealer question also the brands it covers. */
export type ProfileValue = Partial<SellAnswer> & { brands?: string[] };

export interface ProfileRow {
  vendor_id: string;
  library_question_id: string;
  answer_value: ProfileValue | null;
  answer_text: string | null;
  evidence_path: string | null;
  valid_until: string | null; // YYYY-MM-DD; null means no expiry
  source: string;
}

/** What this vendor quoted, or before they quote, what the RFQ asks for. */
export interface VendorScope {
  categories: string[];
  offersAlternates: boolean;
  /** brands per category: offered brand (else the line's make) on quoted lines, or the RFQ's makes before a quote */
  brands: Record<string, string[]>;
  quoted: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const brandKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const isBrand = (s: string | null | undefined): s is string => !!s && !!brandKey(s) && !/^any\b/i.test(s.trim());

/** The library question an RFQ question came from: same text. A question the buyer reworded is the RFQ's own. */
export function libraryFor(text: string, library: LibraryRef[]): LibraryRef | null {
  const t = norm(text);
  return library.find((l) => norm(l.text) === t) ?? null;
}

export function vendorScope(
  lines: { id: string; category: string; manufacturer: string | null }[],
  quotes: { rfx_line_id: string; status: string; is_alternate: boolean; offered_brand: string | null }[],
): VendorScope {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const quoted = quotes.filter((q) => q.status !== "missing" && byId.has(q.rfx_line_id));
  const brands: Record<string, Set<string>> = {};
  const add = (cat: string, b: string | null) => {
    if (isBrand(b)) (brands[cat] ??= new Set()).add(b.trim());
  };
  if (quoted.length) for (const q of quoted) add(byId.get(q.rfx_line_id)!.category, q.offered_brand ?? byId.get(q.rfx_line_id)!.manufacturer);
  else for (const l of lines) add(l.category, l.manufacturer);
  const cats = quoted.length ? quoted.map((q) => byId.get(q.rfx_line_id)!.category) : lines.map((l) => l.category);
  return {
    categories: [...new Set(cats)].sort(),
    offersAlternates: quoted.some((q) => q.is_alternate),
    brands: Object.fromEntries(Object.entries(brands).map(([k, v]) => [k, [...v].sort()])),
    quoted: quoted.length > 0,
  };
}

/** Same rule as the gates: category questions for the categories in scope, "only if alternates" only with an alternate. */
export function applies(q: Pick<QuestionInput, "applies_to_category" | "gate_rule">, s: VendorScope): boolean {
  return isApplicable({ id: "", q_no: 0, text: "", is_gate: false, ...q }, { categoriesQuoted: s.categories, offersAlternates: s.offersAlternates });
}

/** Brands a dealer question has to cover: those in the question's categories (all categories when it has none). */
export function neededBrands(categories: string[] | null, s: VendorScope): string[] {
  const cats = categories?.length ? categories : Object.keys(s.brands);
  return [...new Set(cats.flatMap((c) => s.brands[c] ?? []))].sort();
}

/** "Schaeffler FAG" covers "FAG"; "L&T (Lauritz Knudsen)" covers "L&T". */
export function brandsMissing(have: string[], need: string[]): string[] {
  const h = have.filter(isBrand).map(brandKey);
  return need.filter((b) => {
    const k = brandKey(b);
    return !h.some((x) => x.includes(k) || k.includes(x));
  });
}

/** This vendor's profile answer for one library question. Never another vendor's, whatever the list holds. */
export function profileFor(rows: ProfileRow[], vendorId: string, libraryId: string): ProfileRow | null {
  return rows.find((r) => r.vendor_id === vendorId && r.library_question_id === libraryId) ?? null;
}

export type ProfileState =
  | { state: "valid"; valid_until: string | null }
  | { state: "expired"; valid_until: string }
  | { state: "brands"; missing: string[]; covered: string[] }
  | { state: "none" };

/** Can this profile answer stand in for the question today? Expired or not covering a quoted brand: no. */
export function profileState(row: ProfileRow | null, today: string, need: string[] = []): ProfileState {
  if (!row?.answer_value) return { state: "none" };
  if (row.valid_until && row.valid_until < today) return { state: "expired", valid_until: row.valid_until };
  if (need.length) {
    const have = row.answer_value.brands ?? [];
    const missing = brandsMissing(have, need);
    if (missing.length) return { state: "brands", missing, covered: have };
  }
  return { state: "valid", valid_until: row.valid_until };
}

/** The profile answer as form fields. */
export function profileAnswer(row: ProfileRow, empty: SellAnswer): SellAnswer {
  const v = row.answer_value ?? {};
  return { ...empty, choice: v.choice ?? null, value: v.value ?? "", remark: v.remark ?? "", cert_no: v.cert_no ?? "", cert_date: v.cert_date ?? "", file_name: v.file_name ?? null };
}

export const sameAnswer = (a: SellAnswer, b: SellAnswer) =>
  a.choice === b.choice && a.value.trim() === b.value.trim() && a.remark.trim() === b.remark.trim() && a.cert_no.trim() === b.cert_no.trim() && a.cert_date === b.cert_date && a.file_name === b.file_name;

/** Gate questions first ("required to qualify"), then the rest; each in question-number order. */
export function gatesFirst<T extends { q_no: number; required: boolean }>(qs: T[]): T[] {
  return [...qs].sort((a, b) => Number(b.required) - Number(a.required) || a.q_no - b.q_no);
}

const addYear = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;

/**
 * The profile row an AerSell answer to a company question becomes: valid for one year from today. For the
 * authorized-dealer question a yes adds this RFQ's brands to those already covered; a no leaves the profile alone,
 * since it is a no for these brands, not for every brand the vendor deals in.
 */
export function profileUpdate(o: {
  vendorId: string;
  libraryId: string;
  answer: SellAnswer;
  answerText: string | null;
  prev: ProfileRow | null;
  needBrands: string[];
  isDealer: boolean;
  evidencePath: string | null;
  today: string;
  rfqCode: string;
}): ProfileRow | null {
  if (o.isDealer && o.answer.choice !== "yes") return null;
  const brands = o.isDealer ? [...new Set([...(o.prev?.answer_value?.brands ?? []), ...o.needBrands])].sort() : undefined;
  const { choice, value, remark, cert_no, cert_date, file_name } = o.answer;
  return {
    vendor_id: o.vendorId,
    library_question_id: o.libraryId,
    answer_value: { choice, value, remark, cert_no, cert_date, file_name, ...(brands ? { brands } : {}) },
    answer_text: o.answerText,
    evidence_path: o.evidencePath ?? (file_name && file_name === o.prev?.answer_value?.file_name ? o.prev.evidence_path : null),
    valid_until: addYear(o.today),
    source: `aersell ${o.rfqCode}`,
  };
}

/** Rough minutes for what is left: a document takes longer than a yes/no or a number; confirming takes a minute. */
const MINUTES: Record<SellQType, number> = { yes_no: 1, number: 1, text: 2, file: 3 };

export interface EffortSummary {
  total: number;
  answered: number;
  left: number;
  toConfirm: number;
  minutes: number;
  text: string;
}

/** "8 of 12 already answered, 4 left, about 6 minutes". Live: counted from the form as it is now. */
export function effortSummary(qs: Pick<SellQuestion, "id" | "type" | "origin" | "confirmable" | "profile">[], answers: Record<string, SellAnswer>, isFilled: (q: { type: SellQType }, a: SellAnswer) => boolean): EffortSummary {
  const filled = qs.filter((q) => answers[q.id] && isFilled(q, answers[q.id]));
  const left = qs.filter((q) => !filled.includes(q));
  const toConfirm = qs.filter((q) => (q.origin === "profile" && q.profile && !q.profile.confirmed) || q.confirmable).length;
  const minutes = left.reduce((n, q) => n + MINUTES[q.type], 0) + (toConfirm ? 1 : 0);
  const m = `about ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const text = !left.length
    ? `All ${qs.length} answered${toConfirm ? `, ${toConfirm} to confirm, ${m}` : ""}`
    : `${filled.length} of ${qs.length} already answered, ${left.length} left, ${m}`;
  return { total: qs.length, answered: filled.length, left: left.length, toConfirm, minutes, text };
}
