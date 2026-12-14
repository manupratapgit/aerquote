/** Extraction cache: key = sha256(input) + prompt version + model. Survives db:reset so replays cost zero tokens. */
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export const sha256 = (data: Buffer | string) => crypto.createHash("sha256").update(data).digest("hex");

export async function getCached(db: SupabaseClient, key: string, promptVersion: string, model: string): Promise<unknown | null> {
  const res = await db
    .from("extraction_cache")
    .select("raw_json")
    .eq("sha256", key)
    .eq("prompt_version", promptVersion)
    .eq("model", model)
    .maybeSingle();
  if (res.error) throw new Error(`extraction_cache: ${res.error.message}`);
  return res.data?.raw_json ?? null;
}

export async function putCached(db: SupabaseClient, key: string, promptVersion: string, model: string, raw: unknown) {
  const res = await db
    .from("extraction_cache")
    .upsert({ sha256: key, prompt_version: promptVersion, model, raw_json: raw }, { onConflict: "sha256,prompt_version,model" });
  if (res.error) throw new Error(`extraction_cache: ${res.error.message}`);
}

/** cache_first (default) returns cached results without calling the API; live always calls. */
export const demoMode = () => (process.env.DEMO_MODE === "live" ? "live" : "cache_first");
