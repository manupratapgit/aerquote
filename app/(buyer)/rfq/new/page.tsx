import { db } from "@/lib/server/db";
import { loadStudioData, TEMPLATE_RFX } from "@/lib/studio/load";
import { Studio } from "@/components/studio/studio";

export const dynamic = "force-dynamic";

export default async function RfxStudio() {
  const [{ master, questionnaire, library, terms }, vendorsR] = await Promise.all([
    loadStudioData(db()),
    db().from("vendors").select("id, short_code, name, city, is_incumbent").order("short_code"),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">RFx Studio</h1>
        <p className="text-sm text-muted">The co-pilot asks what normalization needs up front: lines from your item master, units, pack sizes and quantities.</p>
      </div>
      <Studio master={master} questionnaire={questionnaire} library={library} terms={terms} templateCode={TEMPLATE_RFX} vendors={vendorsR.data ?? []} />
    </div>
  );
}

// reading a vendor file or calling Claude from a server action on this page can take a while
export const maxDuration = 120;
