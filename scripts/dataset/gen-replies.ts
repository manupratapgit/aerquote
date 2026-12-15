/**
 * Pre-written vendor answers to the clarification emails (npm run dataset:replies). Written to data/demo/replies/.
 * They are NOT seeded into the inbox: the buyer submits them through "Simulate vendor reply" or the vendor's AerSell
 * page, and they go through the same ingestion as every other file. Companies, prices and certificates are fictional.
 */
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "data/demo/replies");

const V5 = `From: Shree Ganesh Hardware <shreeganesh.hw@mail.example>
To: ananya.rao@narmada-auto.example
Date: Wed, 16 Dec 2026 10:12:40 +0530
Subject: Re: RFQ-MRO-26-0142: clarifications on your quotation

Madam,

SKF bearings net price per piece (after 8% off list), freight extra as below:
Line 1  SKF 6205-2RSH/C3 - Rs 236 per pc
Line 2  SKF 6206-2Z/C3 - Rs 296 per pc
Line 3  SKF 22210 E - Rs 4,640 per pc
Line 6  SKF SY 30 TF - Rs 2,535 per pc

Line 17  Schneider MCB A9F54332 - sorry madam, we do not supply this item. Not quoting.

Freight: charged at 1.5% of basic value on every invoice, delivered Chakan.

Regards
Ganesh Patil
Shree Ganesh Hardware, Chakan
`;

const V4 = `From: Faisal Khan <faisal@lionsgate-fze.example>
To: ananya.rao@narmada-auto.example
Date: Wed, 16 Dec 2026 09:40:12 +0400
Subject: RE: RFQ-MRO-26-0142: clarifications on your quotation

Dear Ms. Rao,

Thank you for your questions. We confirm that customs duty and clearance are not included in our prices and are to the buyer's account. Prices remain USD, CIF Nhava Sheva.

HS codes for the items we quoted:
- Ball bearings (lines 1, 2, 4): HS 8482.10
- Spherical roller bearing (line 3): HS 8482.30
- Miniature circuit breakers (lines 17, 20): HS 8536.20
- Contactors (lines 18, 19, 22): HS 8536.49
- Thermal overload relay (line 21): HS 8536.30
- Push button (line 23): HS 8536.50
- Hydraulic and gear oils (lines 26, 28, 29): HS 2710.19

Our other points remain as per our price list.

Best regards,
Faisal Khan
Lionsgate Trading FZE, Jebel Ali
`;

function writeV3(): Promise<void> {
  const doc = new PDFDocument({ size: "A4", margins: { top: 50, left: 56, right: 56, bottom: 50 } });
  const out = fs.createWriteStream(path.join(OUT, "V3_reply_v2.pdf"));
  doc.pipe(out);
  const TEAL = "#0f766e";

  // Page 1: covering letter
  doc.save().rect(0, 0, doc.page.width, 70).fill(TEAL).restore();
  doc.fillColor("white").font("Helvetica-Bold").fontSize(18).text("DECCAN TOOLS & SAFETY", 56, 20);
  doc.font("Helvetica").fontSize(8.5).text("No. 18, 2nd Cross, Peenya Industrial Area Phase 2, Bengaluru 560058  ·  meera@deccan-tools.example", 56, 44);
  doc.fillColor("black").font("Helvetica").fontSize(10.5);
  doc.y = 100;
  doc.text("Date: 16 December 2026");
  doc.moveDown();
  doc.text("To: Ms. Ananya Rao, Category Buyer, Narmada Auto Components Pvt Ltd");
  doc.moveDown();
  doc.font("Helvetica-Bold").text("Sub: RFQ-MRO-26-0142, reply to your clarifications");
  doc.font("Helvetica").moveDown();
  doc.text("Dear Ananya ji,", { paragraphGap: 8 });
  doc.text("1. ISO 9001: our ISO 9001:2015 certification audit was completed and the certificate has been issued. A copy of the certificate is attached as page 2 of this letter.", { paragraphGap: 8 });
  doc.text("2. Lead time: our binding lead time is 15 days from the date of purchase order, for all lines we quoted. This replaces the figure in my earlier cover email.", { paragraphGap: 8 });
  doc.text("All other terms of our offer remain unchanged.", { paragraphGap: 16 });
  doc.text("Warm regards,\nMeera Iyer\nDeccan Tools & Safety, Bengaluru");

  // Page 2: certificate
  doc.addPage();
  const w = doc.page.width, h = doc.page.height;
  doc.save().lineWidth(3).strokeColor(TEAL).rect(36, 36, w - 72, h - 72).stroke().lineWidth(1).rect(44, 44, w - 88, h - 88).stroke().restore();
  doc.fillColor(TEAL).font("Helvetica-Bold").fontSize(13).text("NILGIRI QUALITY ASSESSORS PVT LTD", 56, 90, { align: "center", width: w - 112 });
  doc.fillColor("black").font("Helvetica").fontSize(9).text("Management system certification body", { align: "center", width: w - 112 });
  doc.moveDown(2.5);
  doc.font("Helvetica-Bold").fontSize(24).text("CERTIFICATE OF REGISTRATION", { align: "center", width: w - 112 });
  doc.moveDown(1.5);
  doc.font("Helvetica").fontSize(11).text("This is to certify that the quality management system of", { align: "center", width: w - 112 });
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(16).text("Deccan Tools & Safety", { align: "center", width: w - 112 });
  doc.font("Helvetica").fontSize(10).text("No. 18, 2nd Cross, Peenya Industrial Area Phase 2, Bengaluru 560058, India", { align: "center", width: w - 112 });
  doc.moveDown(1.2);
  doc.fontSize(11).text("has been assessed and found to conform to the requirements of", { align: "center", width: w - 112 });
  doc.moveDown(0.6);
  doc.font("Helvetica-Bold").fontSize(20).text("ISO 9001:2015", { align: "center", width: w - 112 });
  doc.moveDown(1.2);
  doc.font("Helvetica").fontSize(10.5).text("Scope: Trading and distribution of industrial tools, bearings, electrical switchgear, lubricants and safety equipment.", { align: "center", width: w - 112 });
  doc.moveDown(2);
  const rows: [string, string][] = [
    ["Certificate number", "NQA/QMS/26/4417"],
    ["Date of initial registration", "2 December 2026"],
    ["Valid until", "1 December 2029"],
    ["Surveillance", "Annual, subject to satisfactory audits"],
  ];
  let y = doc.y;
  for (const [k, v] of rows) {
    doc.font("Helvetica").fontSize(10.5).text(k, 140, y, { width: 170 });
    doc.font("Helvetica-Bold").text(v, 320, y, { width: 200 });
    y += 20;
  }
  doc.font("Helvetica").fontSize(9).fillColor("#555").text("Authorised signatory, Nilgiri Quality Assessors Pvt Ltd, Coimbatore", 56, h - 120, { align: "center", width: w - 112 });
  doc.end();
  return new Promise((res) => out.on("finish", () => res()));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "V5_reply_v2.txt"), V5);
  fs.writeFileSync(path.join(OUT, "V4_reply_v2.txt"), V4);
  await writeV3();
  console.log(`Wrote ${fs.readdirSync(OUT).join(", ")} to data/demo/replies/`);
}
main();
