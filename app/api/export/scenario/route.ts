import { db } from "@/lib/server/db";
import { getRfxByCode } from "@/lib/server/inbox";
import type { ScenarioResult } from "@/lib/scenarios/engine";

export const dynamic = "force-dynamic";

const csv = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const u = new URL(req.url);
  const rfx = await getRfxByCode(u.searchParams.get("rfq") ?? "");
  if (!rfx) return new Response("RFx not found", { status: 404 });
  const r = await db().from("scenarios").select("name, result").eq("id", u.searchParams.get("id") ?? "").eq("rfx_id", rfx.id).maybeSingle();
  if (!r.data) return new Response("Scenario not found", { status: 404 });
  const res = r.data.result as ScenarioResult;
  const names: Record<string, string> = Object.fromEntries(((await db().from("vendors").select("short_code, name")).data ?? []).map((v) => [v.short_code, v.name]));
  const lines = [
    `# ${r.data.name}`,
    ...res.method.map((m) => `# ${m}`),
    `# Total INR ${res.total} on ${res.lines_covered} of ${res.lines_total} lines; savings vs last PO INR ${res.savings} (${res.savings_pct ?? "n/a"}%)`,
    "line_no,code,category,vendor,alternate,unit_price_inr,annual_qty,annual_value_inr,last_po_price_inr,saving_vs_last_po_inr,vendor_name",
    ...res.allocation.map((a) => [a.line_no, a.code, a.category, a.vendor, a.is_alternate, a.unit_price, a.annual_qty, a.annual_value, a.last_po_price, a.saving_vs_last_po, names[a.vendor] ?? ""].map(csv).join(",")),
    ...res.uncovered.map((x) => [x.line_no, x.code, "", "none", "", "", "", "", "", `not covered: ${x.reason}`].map(csv).join(",")),
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="scenario_${u.searchParams.get("id")?.slice(0, 8)}.csv"` } });
}
