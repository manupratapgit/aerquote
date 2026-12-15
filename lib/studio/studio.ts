/**
 * RFx Studio: the template state and the rules around it. Pure TypeScript.
 * The co-pilot model only proposes edit operations; applyOps() validates every one against the item master,
 * so a line can never carry a part number the buyer's catalog does not have.
 */

export interface MasterItem {
  id: string;
  code: string;
  category: string;
  description: string;
  manufacturer: string | null;
  mpn: string | null;
  uom_base: string;
  pack_options: { qty: number; unit: string; label: string }[];
  approved_alternates: { manufacturer: string; mpn: string }[];
  last_qty: number | null; // annual quantity on the last RFx for this item, if any
}

export interface StudioLine {
  item_code: string;
  uom: string | null;
  annual_qty: number | null;
  notes: string | null;
}

export interface StudioQuestion {
  q_no: number;
  text: string;
  type: "yes_no" | "text" | "number" | "file";
  is_gate: boolean;
  gate_rule: Record<string, unknown> | null;
  applies_to_category: string[] | null;
  /** library question this came from, if any */
  library_key?: string | null;
  /** "suggested": added from the suggestions; "buyer": written or edited by the buyer */
  origin?: "suggested" | "buyer";
}

export interface StudioState {
  title: string;
  categories: string[];
  plant: string | null;
  contract_type: string | null;
  delivery_plan: string | null;
  due_date: string | null;
  lines: StudioLine[];
  questionnaire: StudioQuestion[];
  terms: Record<string, unknown>;
  intake_done: string[]; // intake step keys answered or skipped
}

export interface IntakeStep {
  key: "category" | "plant" | "contract_type" | "delivery_plan" | "lines" | "questionnaire";
  ask: string;
  chips: string[];
  multi?: boolean;
}

export const CONTRACT_TYPES = ["Annual rate contract", "Spot buy", "Framework (2 years)"];
export const DELIVERY_PLANS = ["Monthly call-offs", "Quarterly call-offs", "Single delivery"];
export const PLANTS = ["Chakan (Pune)", "Hosur", "Chakan (Pune), Hosur"];

export function intakeSteps(categories: string[]): IntakeStep[] {
  return [
    { key: "category", ask: "What are we sourcing? Pick one or more categories from the item master.", chips: categories, multi: true },
    { key: "plant", ask: "Which plant should vendors deliver to?", chips: PLANTS },
    { key: "contract_type", ask: "What kind of contract is this?", chips: CONTRACT_TYPES },
    { key: "delivery_plan", ask: "How will you call off the material?", chips: DELIVERY_PLANS },
    { key: "lines", ask: "", chips: ["Add all proposed lines", "Only items bought last year"] },
    { key: "questionnaire", ask: "Shall I add the standard supplier questionnaire and commercial terms?", chips: ["Add questionnaire and terms"] },
  ];
}

export function nextStep(s: StudioState, categories: string[]): IntakeStep | null {
  return intakeSteps(categories).find((x) => !s.intake_done.includes(x.key)) ?? null;
}

/** Items from the master in the chosen categories, with last year's quantity where there is one. */
export function proposeLines(items: MasterItem[], categories: string[], onlyBoughtBefore = false): StudioLine[] {
  return items
    .filter((i) => categories.includes(i.category) && (!onlyBoughtBefore || i.last_qty != null))
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((i) => ({ item_code: i.code, uom: i.uom_base, annual_qty: i.last_qty, notes: null }));
}

export interface Missing {
  line_no: number;
  item_code: string;
  fields: ("annual quantity" | "unit of measure")[];
}

/** Fields that normalization needs before vendors can be compared like for like. */
export function missingFields(s: StudioState): Missing[] {
  return s.lines
    .map((l, i) => ({
      line_no: i + 1,
      item_code: l.item_code,
      fields: [...(l.annual_qty == null || !(l.annual_qty > 0) ? (["annual quantity"] as const) : []), ...(!l.uom ? (["unit of measure"] as const) : [])],
    }))
    .filter((m) => m.fields.length > 0);
}

export function noAlternates(s: StudioState, items: MasterItem[]): number[] {
  const byCode = new Map(items.map((i) => [i.code, i]));
  return s.lines.map((l, i) => ({ n: i + 1, it: byCode.get(l.item_code) })).filter((x) => x.it && x.it.approved_alternates.length === 0).map((x) => x.n);
}

/** Valid units for an item: its base unit and its pack options. */
export function unitsFor(it: MasterItem): string[] {
  return [it.uom_base, ...it.pack_options.map((p) => p.label)];
}

export type Op =
  | { op: "add"; item_code: string; annual_qty: number | null; uom: string | null; notes: string | null }
  | { op: "update"; line_no: number; annual_qty: number | null; uom: string | null; notes: string | null }
  | { op: "remove"; line_no: number };

export interface OpResult {
  state: StudioState;
  applied: string[];
  rejected: string[];
}

const CODE_COLS = ["buyer_item_code", "item_code", "code", "sku", "item"];
const QTY_COLS = ["rfq_qty", "qty", "quantity", "annual_qty", "required_qty"];
const UOM_COLS = ["rfq_uom", "uom", "unit", "uom_base"];

/** Reads add-line operations from a table (header keys lower-case): an item code column and a quantity column. */
export function linesFromTable(objs: Record<string, string | undefined>[]): { ok: true; ops: Op[]; skipped: string[] } | { ok: false; error: string } {
  const keys = new Set(objs.flatMap((o) => Object.keys(o)));
  const code = CODE_COLS.find((c) => keys.has(c)), qty = QTY_COLS.find((c) => keys.has(c)), uom = UOM_COLS.find((c) => keys.has(c));
  if (!code) return { ok: false, error: `No item code column. Name one of: ${CODE_COLS.join(", ")}.` };
  const ops: Op[] = [], skipped: string[] = [];
  objs.forEach((o, i) => {
    const c = o[code]?.trim();
    if (!c) return void skipped.push(`Row ${i + 2}: no item code; skipped.`);
    const raw = qty ? o[qty]?.replace(/[,\s]/g, "") : undefined;
    const n = raw ? Number(raw) : null;
    if (raw && !(n! > 0)) skipped.push(`Row ${i + 2}: quantity "${o[qty!]}" is not a number above zero; added without a quantity.`);
    ops.push({ op: "add", item_code: c, annual_qty: n != null && n > 0 ? n : null, uom: uom ? o[uom]?.trim().toLowerCase() || null : null, notes: null });
  });
  return { ok: true, ops, skipped };
}

/** A spot buy is one purchase, so its quantities are totals, not yearly volumes. */
export const isSpot = (s: Pick<StudioState, "contract_type">) => /spot/i.test(s.contract_type ?? "");

/** Applies co-pilot or buyer operations. Anything that does not check out against the item master is rejected, not guessed. */
export function applyOps(s: StudioState, ops: Op[], items: MasterItem[]): OpResult {
  const byCode = new Map(items.map((i) => [i.code.toUpperCase(), i]));
  let lines = s.lines.map((l) => ({ ...l }));
  const applied: string[] = [], rejected: string[] = [];
  const removed = new Set<number>();
  for (const o of ops) {
    if (o.op === "add") {
      const it = byCode.get(o.item_code.toUpperCase());
      if (!it) { rejected.push(`${o.item_code} is not in the item master; nothing added.`); continue; }
      if (lines.some((l) => l.item_code === it.code)) { rejected.push(`${it.code} is already on the RFx (line ${lines.findIndex((l) => l.item_code === it.code) + 1}).`); continue; }
      const uom = o.uom && unitsFor(it).includes(o.uom) ? o.uom : it.uom_base;
      if (o.uom && uom !== o.uom) rejected.push(`Unit "${o.uom}" is not a unit for ${it.code}; used ${it.uom_base}.`);
      if (o.annual_qty != null && !(o.annual_qty > 0)) { rejected.push(`Quantity for ${it.code} must be above zero.`); continue; }
      lines.push({ item_code: it.code, uom, annual_qty: o.annual_qty ?? it.last_qty, notes: o.notes });
      applied.push(`Added ${it.code} ${it.description}${o.annual_qty != null ? `, ${o.annual_qty.toLocaleString("en-IN")} ${uom}${isSpot(s) ? "" : " a year"}` : it.last_qty != null ? `, last year's ${it.last_qty.toLocaleString("en-IN")} ${uom}` : ", quantity still needed"}.`);
    } else {
      const idx = o.line_no - 1;
      if (idx < 0 || idx >= s.lines.length) { rejected.push(`There is no line ${o.line_no}.`); continue; }
      const code = s.lines[idx].item_code;
      const cur = lines.findIndex((l) => l.item_code === code);
      if (cur < 0) { rejected.push(`Line ${o.line_no} was already removed.`); continue; }
      if (o.op === "remove") {
        lines = lines.filter((_, i) => i !== cur);
        removed.add(o.line_no);
        applied.push(`Removed line ${o.line_no} (${code}).`);
        continue;
      }
      const it = byCode.get(code.toUpperCase())!;
      const l = lines[cur];
      const changes: string[] = [];
      if (o.annual_qty != null) {
        if (!(o.annual_qty > 0)) { rejected.push(`Quantity for line ${o.line_no} must be above zero.`); continue; }
        l.annual_qty = o.annual_qty;
        changes.push(`quantity ${o.annual_qty.toLocaleString("en-IN")}`);
      }
      if (o.uom != null) {
        if (!unitsFor(it).includes(o.uom)) rejected.push(`Unit "${o.uom}" is not a unit for ${it.code} (use ${unitsFor(it).join(" or ")}).`);
        else { l.uom = o.uom; changes.push(`unit ${o.uom}`); }
      }
      if (o.notes != null) { l.notes = o.notes || null; changes.push("note"); }
      if (changes.length) applied.push(`Line ${o.line_no} (${code}): ${changes.join(", ")}.`);
    }
  }
  return { state: { ...s, lines }, applied, rejected };
}

/** The standard supplier questionnaire, narrowed to the chosen categories and renumbered. */
export function standardQuestionnaire(all: StudioQuestion[], categories: string[]): StudioQuestion[] {
  return all
    .filter((q) => !q.applies_to_category || !categories.length || q.applies_to_category.some((c) => categories.includes(c)))
    .map((q, i) => ({ ...q, q_no: i + 1 }));
}

/** What still stops this RFQ from being sent. Empty means ready. Checked again on the server when sending. */
/** Today in IST as YYYY-MM-DD (quote due dates are plant dates). */
export function todayIST(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD plus n days. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
}

export const MAX_DUE_DAYS = 60;

/**
 * What still stops sending. Every scope field is required: skipping a question in the chat leaves it open here.
 * The server runs the same check before it creates the RFx; nothing is defaulted silently.
 */
export function blockers(s: StudioState, today: string = todayIST()): string[] {
  const out: string[] = [];
  if (!s.title.trim()) out.push("Give the RFQ a title.");
  if (!s.categories.length) out.push("Pick at least one category.");
  if (!s.plant) out.push("Choose the delivery plant.");
  if (!s.contract_type) out.push("Choose the contract type.");
  if (!s.delivery_plan) out.push("Choose the delivery plan.");
  if (!s.due_date) out.push("Set the quote due date.");
  else if (s.due_date <= today) out.push("The quote due date must be after today.");
  else if (s.due_date > addDays(today, MAX_DUE_DAYS)) out.push(`The quote due date must be within ${MAX_DUE_DAYS} days.`);
  if (!s.lines.length) out.push("Add at least one line.");
  const miss = missingFields(s);
  if (miss.length) out.push(`Fill in ${miss.map((m) => `line ${m.line_no} ${m.fields.join(" and ")}`).join("; ")}.`);
  if (!s.questionnaire.length) out.push("Add the supplier questionnaire.");
  return out;
}

export interface ScopeChange {
  title?: string | null;
  categories?: string[] | null;
  plant?: string | null;
  contract_type?: string | null;
  delivery_plan?: string | null;
  due_date?: string | null;
  add_questionnaire?: boolean | null;
}

/**
 * Applies scope changes from the co-pilot. Values must come from the same lists the form offers; anything else is
 * rejected with the allowed values, never guessed. Setting a field also marks its intake question as answered.
 */
export function applyScope(s: StudioState, c: ScopeChange, ctx: { categories: string[]; questionnaire: StudioQuestion[]; today: string }): OpResult {
  let st: StudioState = { ...s, intake_done: [...s.intake_done] };
  const applied: string[] = [], rejected: string[] = [];
  const done = (k: string) => { if (!st.intake_done.includes(k)) st.intake_done.push(k); };
  const pick = (v: string, list: string[]) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());

  if (c.title != null && c.title.trim()) {
    const t = c.title.trim().slice(0, 120);
    st.title = t;
    applied.push(`Title set to "${t}".`);
  }
  if (c.categories?.length) {
    const ok = c.categories.map((x) => pick(x, ctx.categories)).filter((x): x is string => !!x);
    const bad = c.categories.filter((x) => !pick(x, ctx.categories));
    if (ok.length) { st.categories = [...new Set(ok)]; done("category"); applied.push(`Categories: ${st.categories.join(", ")}.`); }
    if (bad.length) rejected.push(`${bad.join(", ")} is not a category in the item master (${ctx.categories.join(", ")}).`);
  }
  const one = (field: "plant" | "contract_type" | "delivery_plan", key: string, list: string[], label: string) => {
    const v = c[field];
    if (v == null || !v.trim()) return;
    const hit = pick(v, list);
    if (!hit) { rejected.push(`"${v}" is not a ${label} option (${list.join(", ")}).`); return; }
    st = { ...st, [field]: hit };
    done(key);
    applied.push(`${label[0].toUpperCase()}${label.slice(1)}: ${hit}.`);
  };
  one("plant", "plant", PLANTS, "plant");
  one("contract_type", "contract_type", CONTRACT_TYPES, "contract type");
  one("delivery_plan", "delivery_plan", DELIVERY_PLANS, "delivery plan");
  if (c.due_date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.due_date) || Number.isNaN(Date.parse(c.due_date))) rejected.push(`"${c.due_date}" is not a date.`);
    else if (c.due_date <= ctx.today) rejected.push("The quote due date must be after today.");
    else if (c.due_date > addDays(ctx.today, MAX_DUE_DAYS)) rejected.push(`The quote due date must be within ${MAX_DUE_DAYS} days.`);
    else { st.due_date = c.due_date; applied.push(`Quotes due ${c.due_date}.`); }
  }
  if (c.add_questionnaire) {
    st.questionnaire = standardQuestionnaire(ctx.questionnaire, st.categories);
    done("questionnaire");
    applied.push(`Added the standard questionnaire: ${st.questionnaire.length} questions, ${st.questionnaire.filter((q) => q.is_gate).length} of them pass/fail gates.`);
  }
  return { state: st, applied, rejected };
}
