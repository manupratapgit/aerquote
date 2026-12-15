import "server-only";
import { invitedFrom, onlyInvited } from "@/lib/server/invited";
import { db } from "@/lib/server/db";
import { compareQuotes, exceptionsOf, scenarioLines, scenarioVendors, state, type ToolCtx } from "@/lib/analyst/tools";
import { runScenario } from "@/lib/scenarios/engine";
import { countable } from "@/lib/compare/l1";

/** Everything the Overview tab and the dashboard show for one RFx. Deterministic; no model call. */
export async function loadRfxSummary(rfx: { id: string; code: string }) {
  const ctx: ToolCtx = { db: db(), rfxId: rfx.id, rfqCode: rfx.code, states: new Map(), refs: new Map(), artifacts: [], n: 0 };
  const [s, files, award, full, gq] = await Promise.all([
    state(ctx),
    db().from("vendor_files").select("id, vendor_id, status, received_at").eq("rfx_id", rfx.id),
    db().from("awards").select("code, approved_at, snapshot").eq("rfx_id", rfx.id).eq("status", "approved").order("approved_at", { ascending: false }).limit(1).maybeSingle(),
    db().from("rfx").select("terms, due_date, created_at, status").eq("id", rfx.id).single(),
    db().from("questionnaire_questions").select("id", { count: "exact", head: true }).eq("rfx_id", rfx.id).eq("is_gate", true),
  ]);
  const quotes = await compareQuotes(ctx, s);
  const ex = await exceptionsOf(ctx);
  const lines = scenarioLines(s);
  const vendors = scenarioVendors(s);
  const qualified = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst", eligible: { quality_gate_pass: true } });
  const anyL1 = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst" });
  const covered = lines.filter((l) => quotes.some((q) => q.rfx_line_id === l.id && countable(q, { basis: "ex_gst", includeAlternates: false }))).length;
  const open = ex.filter((e) => e.status === "open" || e.status === "sent_to_vendor");
  const fileRows = files.data ?? [];
  const terms = (full.data?.terms ?? {}) as Record<string, unknown>;
  return {
    linesTotal: lines.length,
    vendorsTotal: onlyInvited(vendors, invitedFrom(full.data?.terms)).length,
    vendorsReplied: new Set(fileRows.map((f) => f.vendor_id)).size,
    filesRead: fileRows.filter((f) => f.status === "extracted").length,
    filesTotal: fileRows.length,
    lastReply: fileRows.map((f) => f.received_at).sort().pop() ?? null,
    covered,
    qualified,
    anyL1,
    gates: vendors.map((v) => ({ code: v.short_code, name: v.name, gate: v.gate })),
    /** gate questions on this RFQ; with none, every vendor is treated as qualified */
    gateQuestions: gq.count ?? 0,
    openRed: open.filter((e) => e.severity === "red").length,
    openAmber: open.filter((e) => e.severity === "amber").length,
    open: open.length,
    fx: s.params,
    issuedOn: (terms.issued_on as string | undefined) ?? full.data?.created_at?.slice(0, 10) ?? null,
    dueDate: (full.data?.due_date as string | null) ?? null,
    status: (full.data?.status as string) ?? "draft",
    award: award.data ? { code: award.data.code as string, at: award.data.approved_at as string, total: (award.data.snapshot as { award: { total: number } }).award.total } : null,
  };
}
export type RfxSummary = Awaited<ReturnType<typeof loadRfxSummary>>;
