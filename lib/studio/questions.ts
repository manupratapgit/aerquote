/**
 * RFx Studio questionnaire: suggestions from the library, buyer edits, gate settings. Pure and deterministic.
 * Suggestions follow the items on the RFQ (the categories of its lines), not only the scope.
 * Nothing is ever deleted automatically: a suggested question whose category has no lines left gets a note.
 */
import type { MasterItem, OpResult, StudioQuestion, StudioState } from "./studio";

export type QType = StudioQuestion["type"];
export const Q_TYPES: QType[] = ["yes_no", "number", "text", "file"];

export interface LibraryQuestion {
  key: string;
  text: string;
  type: QType;
  is_gate: boolean;
  gate_rule: { expect?: "yes" | "no"; requires_evidence?: boolean; only_if?: string } | null;
  categories: string[] | null;
  tags: string[];
}

/** What the buyer sets for a question. For a gate: yes_no needs the expected answer; file means a document is required. */
export interface QuestionInput {
  text: string;
  type: QType;
  is_gate: boolean;
  expect?: "yes" | "no" | null;
}

/** Categories of the items on the RFQ lines. */
export function lineCategories(lines: StudioState["lines"], master: MasterItem[]): string[] {
  const byCode = new Map(master.map((m) => [m.code, m.category]));
  return [...new Set(lines.map((l) => byCode.get(l.item_code)).filter((c): c is string => !!c))];
}

const fits = (cats: string[] | null, present: string[]) => !cats?.length || cats.some((c) => present.includes(c));

/** Library questions that fit the RFQ's line categories (all-category ones always), minus those already on it. */
export function suggestQuestions(lines: StudioState["lines"], master: MasterItem[], library: LibraryQuestion[], current: StudioQuestion[] = []): LibraryQuestion[] {
  const present = lineCategories(lines, master);
  const have = new Set(current.map((q) => q.library_key).filter(Boolean));
  return library.filter((q) => fits(q.categories, present) && !have.has(q.key));
}

const renumber = (qs: StudioQuestion[]) => qs.map((q, i) => ({ ...q, q_no: i + 1 }));

export function fromLibrary(q: LibraryQuestion, origin: "suggested" | "buyer" = "suggested"): StudioQuestion {
  return { q_no: 0, text: q.text, type: q.type, is_gate: q.is_gate, gate_rule: q.gate_rule, applies_to_category: q.categories, library_key: q.key, origin };
}

/** Adds library questions (skipping ones already on the RFQ) and renumbers. */
export function addQuestions(s: StudioState, add: StudioQuestion[]): StudioState {
  const have = new Set(s.questionnaire.map((q) => q.library_key).filter(Boolean));
  return { ...s, questionnaire: renumber([...s.questionnaire, ...add.filter((q) => !q.library_key || !have.has(q.library_key))]) };
}

/** Validates a buyer's question and turns its gate settings into the gate rule the scorer reads. */
export function validateQuestion(q: QuestionInput): { ok: true; value: Pick<StudioQuestion, "text" | "type" | "is_gate" | "gate_rule"> } | { ok: false; error: string } {
  const text = q.text.trim().replace(/\s+/g, " ");
  if (text.length < 5) return { ok: false, error: "Write the question (at least a few words)." };
  if (!Q_TYPES.includes(q.type)) return { ok: false, error: `Answer type must be one of: ${Q_TYPES.join(", ")}.` };
  if (!q.is_gate) return { ok: true, value: { text, type: q.type, is_gate: false, gate_rule: null } };
  if (q.type === "yes_no") {
    if (q.expect !== "yes" && q.expect !== "no") return { ok: false, error: "For a yes/no gate, say which answer qualifies: yes or no." };
    return { ok: true, value: { text, type: q.type, is_gate: true, gate_rule: { expect: q.expect } } };
  }
  if (q.type === "file") return { ok: true, value: { text, type: q.type, is_gate: true, gate_rule: { expect: "yes", requires_evidence: true } } };
  return { ok: false, error: "Only yes/no and document questions can be gates." };
}

/** A buyer-written question, appended. */
export function addCustomQuestion(s: StudioState, q: QuestionInput): OpResult {
  const v = validateQuestion(q);
  if (!v.ok) return { state: s, applied: [], rejected: [v.error] };
  const added: StudioQuestion = { q_no: 0, ...v.value, applies_to_category: null, library_key: null, origin: "buyer" };
  const state = { ...s, questionnaire: renumber([...s.questionnaire, added]) };
  return { state, applied: [`Added Q${state.questionnaire.length}: ${v.value.text}`], rejected: [] };
}

/** Edits a question's text, type or gate settings; an edited question is the buyer's from then on. */
export function editQuestion(s: StudioState, qNo: number, patch: Partial<QuestionInput>): OpResult {
  const cur = s.questionnaire.find((q) => q.q_no === qNo);
  if (!cur) return { state: s, applied: [], rejected: [`There is no question ${qNo}.`] };
  const v = validateQuestion({
    text: patch.text ?? cur.text,
    type: patch.type ?? cur.type,
    is_gate: patch.is_gate ?? cur.is_gate,
    expect: patch.expect !== undefined ? patch.expect : (cur.gate_rule?.expect as "yes" | "no" | undefined) ?? null,
  });
  if (!v.ok) return { state: s, applied: [], rejected: [`Q${qNo}: ${v.error}`] };
  // keep rule details the form does not show (only_if) when the gate stays a document gate
  const gate_rule = v.value.gate_rule && cur.gate_rule?.only_if && v.value.type === "file" ? { ...v.value.gate_rule, only_if: cur.gate_rule.only_if } : v.value.gate_rule;
  const questionnaire = s.questionnaire.map((q) => (q.q_no === qNo ? { ...q, ...v.value, gate_rule, origin: "buyer" as const } : q));
  return { state: { ...s, questionnaire }, applied: [`Updated Q${qNo}.`], rejected: [] };
}

export function removeQuestion(s: StudioState, qNo: number): OpResult {
  if (!s.questionnaire.some((q) => q.q_no === qNo)) return { state: s, applied: [], rejected: [`There is no question ${qNo}.`] };
  return { state: { ...s, questionnaire: renumber(s.questionnaire.filter((q) => q.q_no !== qNo)) }, applied: [`Removed question ${qNo}; the rest are renumbered.`], rejected: [] };
}

export function moveQuestion(s: StudioState, qNo: number, dir: "up" | "down"): StudioState {
  const i = s.questionnaire.findIndex((q) => q.q_no === qNo);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= s.questionnaire.length) return s;
  const qs = [...s.questionnaire];
  [qs[i], qs[j]] = [qs[j], qs[i]];
  return { ...s, questionnaire: renumber(qs) };
}

/** Suggested questions whose categories have no lines left: shown with a note and a Remove button, never deleted. */
export function staleQuestions(s: StudioState, master: MasterItem[]): { q_no: number; note: string }[] {
  const present = lineCategories(s.lines, master);
  return s.questionnaire
    .filter((q) => q.origin === "suggested" && q.applies_to_category?.length && !fits(q.applies_to_category, present))
    .map((q) => ({ q_no: q.q_no, note: `No lines in ${q.applies_to_category!.join(", ")} any more` }));
}

/** Shown next to Send, not a blocker. */
export function questionnaireNote(s: StudioState): string | null {
  return s.questionnaire.length ? null : "No questionnaire: every vendor is treated as qualified.";
}

export type QuestionOp =
  | { op: "add_question"; library_key?: string | null; text?: string | null; type?: QType | null; is_gate?: boolean | null; expect?: "yes" | "no" | null }
  | { op: "edit_question"; q_no: number; text?: string | null; type?: QType | null; is_gate?: boolean | null; expect?: "yes" | "no" | null }
  | { op: "remove_question"; q_no: number };

/** Co-pilot question operations, through the same validation as the form. Library keys must exist; nothing is guessed. */
export function applyQuestionOps(s: StudioState, ops: QuestionOp[], library: LibraryQuestion[]): OpResult {
  const byKey = new Map(library.map((q) => [q.key, q]));
  let st = s;
  const applied: string[] = [], rejected: string[] = [];
  // remove from the highest number down so earlier removals do not shift later ones
  const ordered = [...ops.filter((o) => o.op !== "remove_question"), ...ops.filter((o): o is Extract<QuestionOp, { op: "remove_question" }> => o.op === "remove_question").sort((a, b) => b.q_no - a.q_no)];
  for (const o of ordered) {
    if (o.op === "add_question") {
      if (o.library_key) {
        const q = byKey.get(o.library_key);
        if (!q) { rejected.push(`"${o.library_key}" is not in the question library.`); continue; }
        if (st.questionnaire.some((x) => x.library_key === q.key)) { rejected.push(`"${q.text}" is already on the RFQ.`); continue; }
        st = addQuestions(st, [fromLibrary(q, "buyer")]);
        applied.push(`Added Q${st.questionnaire.length}: ${q.text}`);
      } else {
        const r = addCustomQuestion(st, { text: o.text ?? "", type: o.type ?? "text", is_gate: !!o.is_gate, expect: o.expect ?? null });
        st = r.state; applied.push(...r.applied); rejected.push(...r.rejected);
      }
    } else if (o.op === "edit_question") {
      const patch: Partial<QuestionInput> = {};
      if (o.text) patch.text = o.text;
      if (o.type) patch.type = o.type;
      if (o.is_gate != null) patch.is_gate = o.is_gate;
      if (o.expect) patch.expect = o.expect;
      const r = editQuestion(st, o.q_no, patch);
      st = r.state; applied.push(...r.applied); rejected.push(...r.rejected);
    } else {
      const r = removeQuestion(st, o.q_no);
      st = r.state; applied.push(...r.applied); rejected.push(...r.rejected);
    }
  }
  return { state: st, applied, rejected };
}
