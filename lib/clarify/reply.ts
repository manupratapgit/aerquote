/**
 * A vendor's answer to the buyer's questions, however it arrives: pasted or dropped by the buyer ("Simulate vendor
 * reply", channel email or WhatsApp) or sent by the vendor on AerSell. Each part (typed text, attached file) is saved
 * as the vendor's next file version, linked to the latest clarification sent to them, and read by the same ingestion
 * as every other file. Recompute then resolves what the reply answered.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeAndIngest, type StoreArgs } from "@/lib/ingest/store";
import { friendlyError } from "@/lib/llm/errors";
import { ASK } from "./build";

export interface ReplyPart {
  bytes: Buffer;
  fileName: string;
  mime: string | null;
}

export interface ReplyPartResult {
  fileName: string;
  version: number | null;
  status: string;
  error: string | null;
  from_cache: boolean;
  items: number;
  terms: number;
  answers: number;
}

export interface ReplyOutcome {
  ok: boolean;
  parts: ReplyPartResult[];
  /** questions (exceptions) this reply resolved */
  resolved: number;
  /** questions still open for this vendor after the reply */
  stillOpen: number;
  error?: string;
}

const OPEN = ["open", "sent_to_vendor"];

export async function submitVendorReply(
  db: SupabaseClient,
  a: { rfxId: string; vendorId: string; channel: StoreArgs["channel"]; parts: ReplyPart[]; draftId?: string | null; actor: "buyer" | "vendor" },
): Promise<ReplyOutcome> {
  if (!a.parts.length) return { ok: false, parts: [], resolved: 0, stillOpen: 0, error: "Type a reply or attach a file." };
  // Link to the latest clarification sent to this vendor, so the reply supersedes what it corrects.
  const draftId =
    a.draftId ??
    (await db.from("clarification_drafts").select("id").eq("rfx_id", a.rfxId).eq("vendor_id", a.vendorId).eq("status", "sent_stub").order("sent_at", { ascending: false }).limit(1).maybeSingle()).data?.id ??
    null;
  // questions = exceptions the vendor can be asked about (info flags such as "currency converted" are not questions)
  const asked = async () => ((await db.from("exceptions").select("id, type").eq("rfx_id", a.rfxId).eq("vendor_id", a.vendorId).in("status", OPEN)).data ?? []).filter((e) => ASK[e.type]).map((e) => e.id);
  const before = await asked();

  const parts: ReplyPartResult[] = [];
  for (const p of a.parts) {
    try {
      const r = await storeAndIngest(db, { rfxId: a.rfxId, vendorId: a.vendorId, ...p, channel: a.channel, draftId, actor: a.actor });
      if (!r.ok) {
        parts.push({ fileName: p.fileName, version: null, status: "failed", error: r.error, from_cache: false, items: 0, terms: 0, answers: 0 });
        continue;
      }
      const res = r.result;
      parts.push({ fileName: p.fileName, version: r.version, status: res.status, error: res.error ?? null, from_cache: !!res.from_cache, items: res.items ?? 0, terms: res.terms ?? 0, answers: res.answers ?? 0 });
    } catch (e) {
      parts.push({ fileName: p.fileName, version: null, status: "failed", error: friendlyError(e).message, from_cache: false, items: 0, terms: 0, answers: 0 });
    }
  }
  const after = before.length ? ((await db.from("exceptions").select("id, status").in("id", before)).data ?? []) : [];
  const resolved = after.filter((e) => e.status === "resolved").length;
  const stillOpen = (await asked()).length;
  return { ok: parts.every((p) => p.status === "extracted"), parts, resolved, stillOpen };
}

/** One line for the buyer. */
export function replySummary(o: ReplyOutcome): string {
  const each = o.parts.map((p) =>
    p.status === "extracted"
      ? `${p.fileName} read as version ${p.version}${p.from_cache ? " (cached)" : ""}: ${p.items} items, ${p.terms} terms, ${p.answers} answers`
      : `${p.fileName}${p.version ? ` saved as version ${p.version}` : ""} not read: ${p.error ?? p.status}`,
  );
  return `${each.join(". ")}. ${o.resolved} question${o.resolved === 1 ? "" : "s"} resolved by the reply, ${o.stillOpen} still open.`;
}
