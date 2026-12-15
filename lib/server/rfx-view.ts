/** Loads the RFx tab: the RFQ as sent (scope, lines, questionnaire, terms, invitations) plus two live columns per line. */
import { db } from "./db";
import { loadCompare } from "./compare";
import { invitedFrom, onlyInvited } from "./invited";
import { liveColumns, qtyLabel, replyStatus, type ReplyStatus } from "@/lib/rfx/view";

export interface RfxViewLine {
  id: string;
  line_no: number;
  code: string;
  manufacturer: string | null;
  mpn: string | null;
  description: string;
  category: string;
  uom: string;
  qty: number;
  notes: string | null;
  alternates: string[];
  specs: string;
  quotes_received: number;
  l1: { short_code: string; name: string; price: number } | null;
}

export interface RfxView {
  code: string;
  title: string;
  status: string;
  categories: string[];
  plant: string | null;
  contract_type: string | null;
  delivery_plan: string | null;
  issued_on: string | null;
  due_date: string | null;
  qty_label: "Total qty" | "Annual qty";
  terms: [string, string][];
  lines: RfxViewLine[];
  questions: { q_no: number; text: string; type: string; is_gate: boolean; applies_to: string[] | null }[];
  vendors: { short_code: string; name: string; city: string | null; invited_on: string | null; reply: ReplyStatus }[];
}

const TERM_LABEL: Record<string, string> = {
  delivery: "Delivery", payment_days: "Payment (days)", validity_days: "Price validity (days)", price_basis: "Price basis",
  freight: "Freight", contract_period: "Contract period",
};

export async function loadRfxView(rfxId: string): Promise<RfxView | null> {
  const rfx = (await db().from("rfx").select("id, code, title, category, plant, status, terms, due_date").eq("id", rfxId).maybeSingle()).data;
  if (!rfx) return null;
  const terms = (rfx.terms ?? {}) as Record<string, unknown>;
  const [cmp, linesR, qR, vR, inviteR, filesR] = await Promise.all([
    loadCompare(rfxId),
    db().from("rfx_lines").select("id, notes, items(approved_alternates, specs)").eq("rfx_id", rfxId),
    db().from("questionnaire_questions").select("q_no, text, type, is_gate, applies_to_category").eq("rfx_id", rfxId).order("q_no"),
    db().from("vendors").select("id, short_code, name, city").order("short_code"),
    db().from("outbox").select("vendor_id, created_at").eq("rfx_id", rfxId).eq("kind", "rfx_invite"),
    db().from("vendor_files").select("vendor_id, received_at").eq("rfx_id", rfxId),
  ]);
  type It = { approved_alternates: { manufacturer: string; mpn: string }[] | null; specs: Record<string, unknown> | null } | null;
  const extra = new Map((linesR.data ?? []).map((l) => {
    const it = l.items as unknown as It;
    return [l.id, { notes: l.notes as string | null, alts: it?.approved_alternates ?? [], specs: Object.entries(it?.specs ?? {}).map(([k, v]) => `${k}: ${v}`).join("; ") }];
  }));
  const live = new Map(liveColumns(cmp.lines.map((l) => l.id), cmp.quotes).map((x) => [x.rfx_line_id, x]));
  const vendorById = new Map(cmp.vendors.map((v) => [v.id, v]));
  const invitedOn = new Map((inviteR.data ?? []).map((o) => [o.vendor_id as string, o.created_at as string]));
  const filesBy = new Map<string, string[]>();
  for (const f of filesR.data ?? []) filesBy.set(f.vendor_id, [...(filesBy.get(f.vendor_id) ?? []), f.received_at]);
  const issued = typeof terms.issued_on === "string" ? terms.issued_on : null;

  return {
    code: rfx.code,
    title: rfx.title,
    status: rfx.status,
    categories: [...new Set(cmp.lines.map((l) => l.category))],
    plant: rfx.plant,
    contract_type: (terms.contract_type as string | null) ?? null,
    delivery_plan: (terms.delivery_plan as string | null) ?? null,
    issued_on: issued,
    due_date: rfx.due_date,
    qty_label: qtyLabel(terms.contract_type as string | null),
    terms: Object.entries(TERM_LABEL).filter(([k]) => terms[k] != null && terms[k] !== "").map(([k, label]) => [label, String(terms[k])]),
    lines: cmp.lines.map((l) => {
      const x = live.get(l.id)!;
      const v = x.l1_vendor_id ? vendorById.get(x.l1_vendor_id) : undefined;
      return {
        id: l.id, line_no: l.line_no, code: l.code, manufacturer: l.manufacturer, mpn: l.mpn, description: l.description, category: l.category,
        uom: l.uom, qty: l.annual_qty, notes: extra.get(l.id)?.notes ?? null,
        alternates: (extra.get(l.id)?.alts ?? []).map((a) => `${a.manufacturer} ${a.mpn}`),
        specs: extra.get(l.id)?.specs ?? "",
        quotes_received: x.quotes_received,
        l1: v && x.l1_price != null ? { short_code: v.short_code, name: v.name, price: x.l1_price } : null,
      };
    }),
    questions: (qR.data ?? []).map((q) => ({ q_no: q.q_no, text: q.text, type: q.type, is_gate: q.is_gate, applies_to: q.applies_to_category })),
    vendors: onlyInvited(vR.data ?? [], invitedFrom(terms)).map((v) => ({
      short_code: v.short_code, name: v.name, city: v.city,
      invited_on: invitedOn.get(v.id) ?? issued,
      reply: replyStatus(filesBy.get(v.id) ?? []),
    })),
  };
}
