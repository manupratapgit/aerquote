/** Service-role Supabase client for CLI scripts. Never imported by app code. */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

export function scriptDb() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Throw on a Supabase error, return data otherwise. */
export function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

/** Tables rebuilt by the pipeline. reset wipes these; extraction_cache and llm_usage survive. */
export const DERIVED_TABLES = [
  "award_letters",
  "awards",
  "outbox",
  "exceptions",
  "clarification_drafts",
  "scenarios",
  "chat_messages",
  "normalized_quotes",
  "line_mappings",
  "questionnaire_answers",
  "vendor_terms",
  "extracted_items",
  "extraction_runs",
  "item_aliases",
  "audit_log",
] as const;
