"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { executeTool, type ToolCtx } from "@/lib/analyst/tools";

/** The Scenarios tab uses the same tool code as the Analyst, so both always give the same numbers. */
async function ctx(rfqCode: string): Promise<ToolCtx> {
  const r = (await db().from("rfx").select("id").eq("code", rfqCode).single()).data;
  if (!r) throw new Error("RFx not found");
  return { db: db(), rfxId: r.id, rfqCode, focus: rfqCode, states: new Map(), refs: new Map(), artifacts: [], n: 0 };
}

export async function runScenarioAction(rfqCode: string, input: Record<string, unknown>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const out = await executeTool(await ctx(rfqCode), "run_scenario", { ...input, name: input.name || undefined });
  const res = JSON.parse(out.content);
  if (!out.trace.ok) return { ok: false, error: res.error ?? "Scenario failed" };
  await db().from("scenarios").update({ created_by: "buyer" }).eq("id", res.scenario_id);
  revalidatePath(`/rfq/${rfqCode}/scenarios`);
  return { ok: true, id: res.scenario_id };
}

export async function sensitivityAction(rfqCode: string, scenarioId: string, variable: string, delta: number) {
  const out = await executeTool(await ctx(rfqCode), "sensitivity", { scenario_id: scenarioId, variable, delta_pct: delta });
  return JSON.parse(out.content) as Record<string, unknown>;
}
