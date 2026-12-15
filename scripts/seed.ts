/**
 * npm run db:seed : loads the demo RFx into Supabase. Idempotent: re-running replaces the demo data.
 * Loads items, vendors, the RFx with its 30 lines and 12 questions, 4 quarters of PO history,
 * and uploads the vendor replies to the private vendor-files bucket as queued vendor_files.
 * It never loads answer_key.json: that file is for evaluation only.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { scriptDb, must, DERIVED_TABLES } from "./db";
import { CATALOG } from "./dataset/catalog";
import { RFX, BUYER, QUESTIONS, VENDORS, EXTRA_VENDORS } from "./dataset/rfx";
import { buildBaseline } from "./dataset/baseline";
import { seedLibrary } from "./seed-library";
import { seedProfiles } from "../lib/sell/profile-seed";

const DEMO = path.resolve("data/demo");

/** Which file came from which vendor, over which channel. */
const INBOX: { vendor: string; file: string; channel: "email" | "whatsapp"; mime: string; received_at: string }[] = [
  { vendor: "V1", file: "V1_Kaveri_Quote.xlsx", channel: "email", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", received_at: "2026-12-05T16:20:00+05:30" },
  { vendor: "V2", file: "V2_Prakash_Quotation.pdf", channel: "email", mime: "application/pdf", received_at: "2026-12-04T12:02:00+05:30" },
  { vendor: "V3", file: "V3_Deccan_Offer.docx", channel: "email", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", received_at: "2026-12-05T18:42:10+05:30" },
  { vendor: "V3", file: "V3_cover_email.txt", channel: "email", mime: "text/plain", received_at: "2026-12-05T18:42:10+05:30" },
  { vendor: "V4", file: "V4_Lionsgate_RateCard.jpg", channel: "whatsapp", mime: "image/jpeg", received_at: "2026-12-06T12:31:00+05:30" },
  { vendor: "V4", file: "V4_email.txt", channel: "email", mime: "text/plain", received_at: "2026-12-06T12:35:44+05:30" },
  { vendor: "V5", file: "V5_email.txt", channel: "email", mime: "text/plain", received_at: "2026-12-07T21:17:03+05:30" },
];

async function main() {
  for (const f of INBOX) {
    if (!fs.existsSync(path.join(DEMO, f.file))) throw new Error(`Missing ${f.file}. Run: npm run dataset`);
  }
  const db = scriptDb();

  // ---- clear previous demo data (children first; extraction_cache and llm_usage are kept) ----
  for (const t of DERIVED_TABLES) must(await db.from(t).delete().not("id", "is", null), `clear ${t}`);
  must(await db.from("vendor_files").delete().not("id", "is", null), "clear vendor_files");
  must(await db.from("rfx").delete().eq("code", RFX.code), "clear rfx");
  must(await db.from("baseline_prices").delete().not("id", "is", null), "clear baseline");
  must(await db.from("items").delete().in("buyer_item_code", CATALOG.map((c) => c.code)), "clear items");
  must(await db.from("vendors").delete().in("short_code", [...VENDORS, ...EXTRA_VENDORS].map((v) => v.short_code)), "clear vendors");

  // ---- items ----
  const items = must(
    await db.from("items").insert(
      CATALOG.map((c) => ({
        buyer_item_code: c.code,
        manufacturer: c.manufacturer,
        mpn: c.mpn,
        mpn_verified: c.mpn_verified,
        description: c.description,
        category: c.category,
        specs: c.specs,
        uom_base: c.uom_base,
        pack_options: c.pack_options,
        approved_alternates: c.approved_alternates,
        hsn: c.hsn,
        gst_rate: c.gst_rate,
        image_path: `/catalog/generic/${c.icon}.svg`,
        image_source: "generic",
        source_url: c.source_url,
      })),
    ).select("id, buyer_item_code"),
    "insert items",
  )!;
  const itemId = new Map(items.map((i) => [i.buyer_item_code, i.id]));

  // ---- vendors ----
  const vendors = must(
    await db.from("vendors").insert(
      [...VENDORS, ...EXTRA_VENDORS].map((v) => ({
        name: v.name,
        short_code: v.short_code,
        contact_email: v.contact_email,
        city: v.city,
        is_incumbent: v.is_incumbent,
        msme: v.msme,
        sell_token: crypto.randomBytes(12).toString("hex"),
        categories: v.categories,
        state: v.state,
        gstin: v.gstin,
        gstin_status: v.gstin_status,
        rating: v.rating,
        active: v.active,
        blacklisted: v.blacklisted,
        status_note: v.status_note,
      })),
    ).select("id, short_code"),
    "insert vendors",
  )!;
  const vendorId = new Map(vendors.map((v) => [v.short_code, v.id]));
  const vendorByName = new Map([...VENDORS, ...EXTRA_VENDORS].map((v) => [v.name, vendorId.get(v.short_code)]));

  // ---- RFx, lines, questionnaire ----
  const rfx = must(
    await db.from("rfx").insert({
      code: RFX.code,
      title: RFX.title,
      category: RFX.category,
      buyer_org: BUYER.org,
      plant: RFX.plant,
      status: RFX.status,
      // sent to V1 to V5 only; the directory's other vendors were not invited
      terms: { ...RFX.terms, issued_on: RFX.issued_on, invited_vendor_ids: VENDORS.map((v) => vendorId.get(v.short_code)) },
      due_date: RFX.due_date,
    }).select("id").single(),
    "insert rfx",
  )!;
  must(
    await db.from("rfx_lines").insert(
      CATALOG.map((c, i) => ({ rfx_id: rfx.id, line_no: i + 1, item_id: itemId.get(c.code), uom_requested: c.rfx_uom, annual_qty: c.annual_qty })),
    ),
    "insert rfx_lines",
  );
  must(
    await db.from("questionnaire_questions").insert(
      QUESTIONS.map((q) => ({ rfx_id: rfx.id, q_no: q.q_no, text: q.text, type: q.type, is_gate: q.is_gate, gate_rule: q.gate_rule, applies_to_category: q.applies_to_category })),
    ),
    "insert questions",
  );

  // ---- PO history ----
  const pos = buildBaseline();
  must(
    await db.from("baseline_prices").insert(
      pos.map((p) => ({ item_id: itemId.get(p.item_code), vendor_name: p.vendor_name, vendor_id: vendorByName.get(p.vendor_name) ?? null, unit_price_inr: p.unit_price_inr, uom: p.uom, qty: p.qty, po_date: p.po_date, po_number: p.po_number })),
    ),
    "insert baseline",
  );

  // ---- vendor replies into private storage ----
  for (const f of INBOX) {
    const bytes = fs.readFileSync(path.join(DEMO, f.file));
    const storage_path = `${RFX.code}/${f.vendor}/${f.file}`;
    const up = await db.storage.from("vendor-files").upload(storage_path, bytes, { contentType: f.mime, upsert: true });
    if (up.error) throw new Error(`upload ${f.file}: ${up.error.message}`);
    must(
      await db.from("vendor_files").insert({
        vendor_id: vendorId.get(f.vendor),
        rfx_id: rfx.id,
        storage_path,
        file_name: f.file,
        mime: f.mime,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        channel: f.channel,
        received_at: f.received_at,
        status: "queued",
      }),
      `insert vendor_file ${f.file}`,
    );
  }

  const lib = await seedLibrary();
  console.log(`Question library: ${lib} questions.`);
  // profiles are read from V1's and V2's files, so npm run ingest builds them once the files are read
  console.log(`Vendor profiles: ${await seedProfiles(db)} answers (built from the files by npm run ingest).`);
  console.log(`Seeded ${RFX.code}: ${items.length} items, ${vendors.length} vendors, ${CATALOG.length} lines, ${QUESTIONS.length} questions, ${pos.length} POs, ${INBOX.length} vendor files.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
