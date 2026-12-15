/**
 * Seeded vendor profiles: V1 and V2 answered the company questions on earlier RFQs; V3 to V5 have no profile.
 * V2's ISO 9001 answer has expired, so AerSell asks V2 for it again. Certificate numbers are fictional.
 * Used by `npm run db:seed` and by Reset demo (which puts the profiles back to this).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProfileValue } from "./profile";

interface SeedAnswer {
  key: string;
  value: ProfileValue;
  text: string;
  valid_until: string;
}

const yes = (key: string, text: string, valid_until: string, extra: ProfileValue = {}): SeedAnswer => ({ key, value: { choice: "yes", ...extra }, text, valid_until });
const no = (key: string, text: string, valid_until: string): SeedAnswer => ({ key, value: { choice: "no" }, text, valid_until });

export const PROFILE_SEED: Record<string, SeedAnswer[]> = {
  V1: [
    yes("gst_active", "Yes", "2027-03-31"),
    yes("mca_active", "Yes", "2027-03-31"),
    no("nclt_blacklist", "No", "2027-03-31"),
    yes("iso_9001", "Yes. Certificate number QMS-IN-24-11873, dated 12 Aug 2024", "2027-08-11", { cert_no: "QMS-IN-24-11873", cert_date: "2024-08-12" }),
    no("msme", "No", "2027-03-31"),
    yes("esg_policy", "Yes", "2027-03-31"),
    yes("authorized_dealer", "Yes. Dealer letters on file", "2027-06-30", { cert_no: "Dealer letters KIS/AD/2026", brands: ["SKF", "Schaeffler FAG", "NTN", "Fenner", "Schneider Electric", "L&T (Lauritz Knudsen)", "ABB", "Siemens"] }),
  ],
  V2: [
    yes("gst_active", "Yes", "2027-03-31"),
    yes("mca_active", "Yes", "2027-03-31"),
    no("nclt_blacklist", "No", "2027-03-31"),
    // expired: AerSell shows this question open again
    yes("iso_9001", "Yes. Certificate number TN-QMS-21-4410, dated 1 Nov 2023", "2026-10-31", { cert_no: "TN-QMS-21-4410", cert_date: "2023-11-01" }),
    yes("msme", "Yes", "2027-03-31"),
    yes("esg_policy", "Yes", "2027-03-31"),
    yes("authorized_dealer", "Yes. Dealer letters on file", "2027-06-30", { cert_no: "PBT/AD/2026", brands: ["SKF", "NBC", "Schaeffler FAG", "NTN", "Fenner"] }),
  ],
};

/** Replaces every vendor profile answer with the seed. Returns how many rows were written. */
export async function seedProfiles(db: SupabaseClient): Promise<number> {
  const [vR, lR] = await Promise.all([
    db.from("vendors").select("id, short_code").in("short_code", Object.keys(PROFILE_SEED)),
    db.from("question_library").select("id, key"),
  ]);
  if (vR.error || lR.error) throw new Error(`vendor profiles: ${(vR.error ?? lR.error)!.message}`);
  const vid = new Map((vR.data ?? []).map((v) => [v.short_code as string, v.id as string]));
  const lid = new Map((lR.data ?? []).map((l) => [l.key as string, l.id as string]));
  const rows = Object.entries(PROFILE_SEED).flatMap(([code, answers]) =>
    vid.has(code)
      ? answers.filter((a) => lid.has(a.key)).map((a) => ({ vendor_id: vid.get(code)!, library_question_id: lid.get(a.key)!, answer_value: a.value, answer_text: a.text, evidence_path: null, valid_until: a.valid_until, source: "seed" }))
      : [],
  );
  const del = await db.from("vendor_profile_answers").delete().not("id", "is", null);
  if (del.error) throw new Error(`vendor profiles: ${del.error.message}`);
  if (rows.length) {
    const ins = await db.from("vendor_profile_answers").insert(rows);
    if (ins.error) throw new Error(`vendor profiles: ${ins.error.message}`);
  }
  return rows.length;
}
