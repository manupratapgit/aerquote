import { notFound } from "next/navigation";
import { Award } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";
import { AwardWorkspace } from "@/components/award/workspace";
import { getRfxByCode } from "@/lib/server/inbox";
import { db } from "@/lib/server/db";
import { loadAwardContext } from "@/lib/award/load";
import type { Override } from "@/lib/award/award";
import { AwardLetters, type LetterRow } from "@/components/award/letters";

export const dynamic = "force-dynamic";

export default async function AwardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const { id } = await params;
  const { s } = await searchParams;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const [scR, awR] = await Promise.all([
    db().from("scenarios").select("id, name, created_by, created_at, params").eq("rfx_id", rfx.id).order("created_at", { ascending: false }),
    db().from("awards").select("id, code, scenario_id, overrides, approved_at, remarks, snapshot").eq("rfx_id", rfx.id).eq("status", "approved").order("approved_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const scenarios = (scR.data ?? []).filter((x) => (x.params as { strategy: string }).strategy !== "single_vendor" || (x.params as { vendor_id?: string }).vendor_id);
  if (!scenarios.length)
    return <EmptyState icon={<Award className="h-5 w-5" />} title="No scenarios yet" body="Run a scenario on the Scenarios tab or ask the Analyst, then come back to award it." />;
  const approved = awR.data;
  const pick = scenarios.find((x) => x.id === s) ?? scenarios.find((x) => x.id === approved?.scenario_id) ?? scenarios.find((x) => x.created_by === "buyer") ?? scenarios[0];
  const overrides = (pick.id === approved?.scenario_id ? (approved?.overrides as Override[]) : []) ?? [];
  let ctx;
  try {
    ctx = await loadAwardContext(db(), id, pick.id, overrides);
  } catch (e) {
    // shown on the page instead of an error screen; reloading usually clears a failed read
    return <EmptyState icon={<Award className="h-5 w-5" />} title="The award could not be loaded" body={`${e instanceof Error ? e.message : String(e)} Reload the page to try again.`} />;
  }
  type LR = Omit<LetterRow, "short_code" | "name"> & { vendors: { short_code: string; name: string } };
  const letters: LetterRow[] = approved
    ? (((await db().from("award_letters").select("kind, sent_at, viewed_at, acknowledged_at, acknowledged_by_name, vendors(short_code, name)").eq("award_id", approved.id)).data ?? []) as unknown as LR[])
        .map(({ vendors, ...l }) => ({ ...l, short_code: vendors.short_code, name: vendors.name }))
        .sort((a, b) => (a.kind === b.kind ? a.short_code.localeCompare(b.short_code) : a.kind === "award" ? -1 : 1))
    : [];
  const failed = approved && !letters.length
    ? ((await db().from("audit_log").select("after").eq("entity_id", approved.id).eq("action", "award_letters_failed").order("created_at", { ascending: false }).limit(1).maybeSingle()).data?.after as { error?: string } | null)?.error ?? null
    : null;
  return (
    <div className="space-y-5">
    <AwardWorkspace
      rfqCode={id}
      scenarios={scenarios.map((x) => ({ id: x.id, name: x.name, by: x.created_by }))}
      initial={ctx}
      initialOverrides={overrides}
      approved={approved ? { id: approved.id, code: approved.code, at: approved.approved_at, remarks: approved.remarks, scenario_id: approved.scenario_id, total: (approved.snapshot as { award: { total: number } }).award.total } : null}
    />
    {approved && <AwardLetters rfqCode={id} awardCode={approved.code} letters={letters} failed={failed} />}
    </div>
  );
}

// reading a vendor file or calling Claude from a server action on this page can take a while
export const maxDuration = 120;
