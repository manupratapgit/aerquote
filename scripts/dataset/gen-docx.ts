/** V3 Deccan: commercials written as prose paragraphs, plus a cover email that contradicts the lead time. */
import { Document, Packer, Paragraph, TextRun, AlignmentType } from "docx";
import fs from "node:fs";
import path from "node:path";
import { byCode } from "./catalog";
import { quoteFor, type QuoteRow } from "./quotes";
import { RFX } from "./rfx";

const inr = (n: number) => `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function phrase(r: QuoteRow): string {
  const item = byCode(r.code);
  const name = item.mpn ? `${item.manufacturer} ${item.mpn}` : `${item.manufacturer} ${item.description.split(",").slice(0, 2).join(",")}`;
  if (r.is_alternate) return `against ${item.manufacturer} ${item.mpn} we offer ${r.written_desc.replace(/^NBC equivalent to [^ ]+ /, "the NBC equivalent ")} at ${inr(r.price!)} each`;
  if (r.per_label === "per kg") return `${name} at ${inr(r.price!)} per kg`;
  if (r.per_label === "per litre") return `${name} at ${inr(r.price!)} per litre`;
  return `${name} at ${inr(r.price!)} each`;
}

function sentence(rows: QuoteRow[], lead: string): string {
  const parts = rows.map(phrase);
  const last = parts.pop();
  return `${lead} ${parts.length ? `${parts.join("; ")}; and ${last}` : last}.`;
}

export async function writeV3(outDir: string) {
  const q = quoteFor("V3");
  const quoted = q.rows.filter((r) => r.price !== null);
  const pick = (prefix: string) => quoted.filter((r) => r.code.startsWith(prefix));
  const alts = quoted.filter((r) => r.is_alternate);
  const brgGenuine = [...pick("NAC-BRG"), ...pick("NAC-PTR")].filter((r) => !r.is_alternate);
  const ele = pick("NAC-ELE");
  const lub = pick("NAC-LUB");

  const p = (text: string, opts: { bold?: boolean; size?: number; after?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) =>
    new Paragraph({
      alignment: opts.align,
      spacing: { after: opts.after ?? 160, line: 300 },
      children: text.split("\n").map((t, i) => new TextRun({ text: t, break: i > 0 ? 1 : undefined, bold: opts.bold, size: opts.size ?? 22, font: "Calibri" })),
    });

  const body = [
    p("DECCAN TOOLS & SAFETY", { bold: true, size: 32, after: 40 }),
    p("No. 18, 2nd Cross, Peenya Industrial Area Phase 2, Bengaluru 560058  ·  meera@deccan-tools.example", { size: 18, after: 300 }),
    p("Date: 05.12.2026", { align: AlignmentType.RIGHT }),
    p("To\nMs. Ananya Rao, Category Buyer\nNarmada Auto Components Pvt Ltd, Chakan"),
    p(`Sub: Techno-commercial offer against your RFQ ${RFX.code}`, { bold: true }),
    p("Dear Madam,"),
    p("Further to your enquiry, we thank you for considering Deccan Tools & Safety. We have gone through your requirement carefully and are pleased to submit our offer in the paragraphs below. All prices are exclusive of GST, which will be charged extra at 18%."),
    p(sentence(brgGenuine, "In bearings and transmission items, we are offering")),
    p(`To help you reduce cost, we are also proposing an equivalent make for a few fast-moving bearings: ${alts.map(phrase).join("; ")}. NBC is a reputed Indian make and is widely used in the automotive industry.`),
    p(sentence(ele, "For the electrical and switchgear items, our rates are")),
    p(sentence(lub, "In lubricants, we can supply")),
    p("We do not deal in fasteners and hence have not quoted for the same.", { after: 240 }),
    p("Commercial terms", { bold: true }),
    p(`Delivery: within ${q.rows.find((r) => r.lead_time_days)?.lead_time_days} days from the date of your purchase order. Payment: 30 days from the date of invoice. Prices are ex-works Bengaluru and freight will be extra at actuals. This offer is valid for 60 days.`),
    p("Regarding your vendor questionnaire", { bold: true }),
    p("We confirm that our GST registration is active with all returns filed, our company is active on the MCA portal, and there are no NCLT proceedings or blacklisting against us. We are MSME registered (Udyam). Our ISO 9001 certification is in process and is expected in Q1 2027. We are authorised for Schneider and Siemens; bearings are procured through a stockist. Datasheets for the offered items will be shared on order confirmation. Our standard lead time is 15 days, and we would prefer 30-day payment terms."),
    p("We look forward to your valued order.", { after: 400 }),
    p("Warm regards,\nMeera Iyer\nDeccan Tools & Safety"),
  ];

  const doc = new Document({ sections: [{ properties: {}, children: body }] });
  fs.writeFileSync(path.join(outDir, "V3_Deccan_Offer.docx"), await Packer.toBuffer(doc));

  fs.writeFileSync(
    path.join(outDir, "V3_cover_email.txt"),
    [
      "From: Meera Iyer <meera@deccan-tools.example>",
      "To: ananya.rao@narmada-auto.example",
      "Date: Sat, 5 Dec 2026 18:42:10 +0530",
      `Subject: RE: ${RFX.code} - Deccan Tools offer`,
      "",
      "Dear Ananya ji,",
      "",
      "Please find attached our offer for the MRO rate contract.",
      "",
      "Good news on timelines: we can deliver all items within 7 days of PO as we are keeping stock for Chakan customers.",
      "",
      "Kindly consider our NBC alternatives, they will save you good money.",
      "",
      "Regards,",
      "Meera",
      "Deccan Tools & Safety, Bengaluru",
      "",
      "Attachment: V3_Deccan_Offer.docx",
    ].join("\n"),
  );
}
