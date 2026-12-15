/**
 * Maps one vendor's extracted items to RFx lines and writes line_mappings.
 * Deterministic matching first; everything it cannot place confidently goes to ONE batched light-model call
 * per vendor (cached by input hash). Buyer-confirmed or rejected mappings are never overwritten.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { matchItem, REVIEW_THRESHOLD, type Alias, type MatchInput } from "./match";
import { loadRfxContext } from "@/lib/ingest/context";
import { callTool, modelFor } from "@/lib/llm/client";
import { getCached, putCached, sha256 } from "@/lib/llm/cache";
import { friendlyError } from "@/lib/llm/errors";
import * as MAP from "@/lib/llm/prompts/map.v1";

interface ItemRow extends MatchInput {
  id: string;
  raw_price: number | null;
  group_text: string | null;
  condition: string | null;
}

export interface MapSummary {
  items: number;
  auto: number;
  needs_review: number;
  unmapped: number;
  llm: "none" | "cached" | "live" | "failed";
  llm_error?: string;
}

/**
 * opts.onlyFile: map just that file's items (a vendor's reply) and leave every earlier mapping as it was. A reply
 * should not change how the vendor's original quote was read, nor pay to map it again.
 */
export async function mapVendor(db: SupabaseClient, rfxId: string, vendorId: string, opts: { live?: boolean; onlyFile?: string } = {}): Promise<MapSummary> {
  const ctx = await loadRfxContext(db, rfxId);
  const files = await db.from("vendor_files").select("id, status").eq("rfx_id", rfxId).eq("vendor_id", vendorId);
  const fileIds = (files.data ?? []).map((f) => f.id);
  // The AI pass needs the vendor's whole reply ("rest" means lines not priced in ANY of its files), and a stable
  // input keeps it cacheable. Until every file is read, leftovers stay unmapped.
  const allRead = (files.data ?? []).filter((f) => !opts.onlyFile || f.id === opts.onlyFile).every((f) => f.status === "extracted");
  const itemsRes = await db
    .from("extracted_items")
    .select("id, vendor_file_id, scope, group_text, raw_item_code, raw_mpn, raw_description, offered_brand, is_alternate, against_reference, bundle_components, raw_price, condition")
    .in("vendor_file_id", opts.onlyFile ? [opts.onlyFile] : fileIds.length ? fileIds : ["00000000-0000-0000-0000-000000000000"])
    .order("created_at");
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  const items = (itemsRes.data ?? []) as ItemRow[];
  const aliases = ((await db.from("item_aliases").select("item_id, alias_code, alias_text").or(`vendor_id.eq.${vendorId},vendor_id.is.null`)).data ?? []) as Alias[];

  // keep the buyer's decisions; recompute the rest
  const ids = items.map((i) => i.id);
  const kept = ids.length
    ? ((await db.from("line_mappings").select("extracted_item_id, rfx_line_id, status").in("extracted_item_id", ids).in("status", ["confirmed", "rejected"])).data ?? [])
    : [];
  const decided = new Set(kept.map((k) => k.extracted_item_id));
  if (ids.length) await db.from("line_mappings").delete().in("extracted_item_id", ids).in("status", ["auto", "needs_review"]);

  let llm: MapSummary["llm"] = "none";
  let llmError: string | undefined;
  const rows: Record<string, unknown>[] = [];
  const leftovers: { item: ItemRow; fallback: ReturnType<typeof matchItem> }[] = [];
  const pricedLines = new Set<string>(kept.filter((k) => k.status === "confirmed").map((k) => k.rfx_line_id));
  if (opts.onlyFile) {
    // lines the vendor's earlier files already priced, so "rest" in a reply means the rest of those
    const earlier = await db.from("extracted_items").select("raw_price, line_mappings(rfx_line_id, status)").in("vendor_file_id", fileIds.filter((f) => f !== opts.onlyFile)).not("raw_price", "is", null);
    for (const e of (earlier.data ?? []) as { line_mappings: { rfx_line_id: string; status: string }[] }[]) for (const m of e.line_mappings) if (m.status !== "rejected") pricedLines.add(m.rfx_line_id);
  }

  for (const it of items) {
    if (decided.has(it.id)) continue;
    const m = matchItem(it, ctx.lines, aliases);
    if (m && m.score >= REVIEW_THRESHOLD) {
      rows.push({ extracted_item_id: it.id, rfx_line_id: m.rfx_line_id, method: m.method, score: m.score, status: "auto", approved_alternate: m.approved_alternate });
      if (it.raw_price != null) pricedLines.add(m.rfx_line_id);
    } else leftovers.push({ item: it, fallback: m });
  }

  if (leftovers.length && !allRead) {
    llm = "none";
    llmError = "Waiting for the vendor's other files before matching the leftovers.";
  } else if (leftovers.length) {
    const lineNo = new Map(ctx.lines.map((l) => [l.rfx_line_id, l.line_no]));
    const already = [...pricedLines].map((id) => lineNo.get(id)).filter(Boolean).sort((a, b) => a! - b!);
    const entries = leftovers.map(({ item }, ref) => ({
      ref,
      kind: item.scope === "group" ? "group statement" : item.bundle_components.length > 1 ? "bundle" : "item",
      text: item.scope === "group" ? item.group_text ?? item.raw_description : item.raw_description,
      ...(item.bundle_components.length > 1 ? { parts: item.bundle_components } : {}),
      ...(item.offered_brand ? { make: item.offered_brand } : {}),
      ...(item.raw_mpn ? { part_number: item.raw_mpn } : {}),
      ...(item.against_reference ? { offered_against: item.against_reference } : {}),
      ...(item.condition ? { condition: item.condition } : {}),
    }));
    const userText = `Lines this vendor has already priced: ${already.join(", ") || "none"}\n\nEntries:\n${JSON.stringify(entries, null, 1)}`;
    const model = modelFor("light");
    const key = sha256(`${ctx.text}\n---\n${userText}`);
    let parsed: MAP.Mapping | null = null;
    const cached = opts.live ? null : await getCached(db, key, MAP.PROMPT_VERSION, model);
    if (cached) {
      parsed = MAP.Mapping.parse(cached);
      llm = "cached";
    } else {
      try {
        const res = await callTool({
          db,
          route: "map",
          role: "light",
          system: [MAP.SYSTEM, ctx.text],
          tool: MAP.TOOL,
          user: [{ type: "text", text: userText }],
          maxTokens: 1000,
          effort: "low",
        });
        const ok = res.ok ? MAP.Mapping.safeParse(res.input) : null;
        if (ok?.success) {
          parsed = ok.data;
          await putCached(db, key, MAP.PROMPT_VERSION, model, parsed);
          llm = "live";
        } else {
          llm = "failed";
          llmError = res.ok ? "Mapping reply did not match the schema." : res.error;
        }
      } catch (e) {
        llm = "failed";
        llmError = friendlyError(e).message;
      }
    }
    const byNo = new Map(ctx.lines.map((l) => [l.line_no, l.rfx_line_id]));
    leftovers.forEach(({ item, fallback }, ref) => {
      const m = parsed?.mappings.find((x) => x.ref === ref);
      const lineIds = (m?.line_nos ?? []).map((n) => byNo.get(n)).filter((x): x is string => !!x);
      if (lineIds.length) {
        // a bundle price must be split by a buyer, so it is always reviewed
        const status = m!.confidence >= REVIEW_THRESHOLD && item.bundle_components.length <= 1 ? "auto" : "needs_review";
        for (const id of lineIds) rows.push({ extracted_item_id: item.id, rfx_line_id: id, method: "llm", score: m!.confidence, status, reason: m!.reason });
      } else if (fallback) {
        rows.push({ extracted_item_id: item.id, rfx_line_id: fallback.rfx_line_id, method: fallback.method, score: fallback.score, status: "needs_review", approved_alternate: fallback.approved_alternate, reason: m?.reason ?? "Low match score" });
      }
    });
  }

  if (rows.length) {
    // PostgREST fills keys missing from some rows with null, so every row carries the same keys
    const ins = await db.from("line_mappings").insert(rows.map((r) => ({ approved_alternate: false, reason: null, ...r })));
    if (ins.error) throw new Error(`line_mappings: ${ins.error.message}`);
  }
  const mappedItems = new Set([...rows.map((r) => r.extracted_item_id as string), ...decided]);
  return {
    items: items.length,
    auto: rows.filter((r) => r.status === "auto").length,
    needs_review: rows.filter((r) => r.status === "needs_review").length,
    unmapped: items.filter((i) => !mappedItems.has(i.id)).length,
    llm,
    llm_error: llmError,
  };
}
