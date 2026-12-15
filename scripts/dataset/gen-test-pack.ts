/**
 * Test pack for a hands-on run: 5 new SKUs across 5 categories (item master import, Excel),
 * and 3 vendor quotes for them in different formats:
 *   Kaveri (Excel, all 5), Prakash (PDF, all 5), Deccan (phone-photo rate card, 3 of 5).
 * Companies and prices are fictional. Part numbers are public manufacturer part numbers.
 * Run: npx tsx scripts/dataset/gen-test-pack.ts  ->  data/test-pack/
 */
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "data", "test-pack");

const SKUS = [
  { code: "NAC-BRG-0120", description: "Deep groove ball bearing 6308-2RS1, 40 x 90 x 23 mm, rubber seals both sides", category: "Bearings and power transmission", uom: "piece", manufacturer: "SKF", mpn: "6308-2RS1", hsn: "8482", gst: 18, qty: 800 },
  { code: "NAC-ELE-0320", description: "TeSys D contactor 3P 9 A AC-3, 1NO+1NC, 220 V AC coil", category: "Electrical and switchgear", uom: "piece", manufacturer: "Schneider Electric", mpn: "LC1D09M7", hsn: "8536", gst: 18, qty: 120 },
  { code: "NAC-FST-0220", description: "Hex head bolt ISO 4017 M12 x 40, property class 8.8, zinc plated", category: "Fasteners", uom: "piece", manufacturer: "", mpn: "", hsn: "7318", gst: 18, qty: 25000 },
  { code: "NAC-LUB-0420", description: "Hydraulic oil ISO VG 46, anti-wear", category: "Lubricants", uom: "litre", manufacturer: "Mobil", mpn: "DTE 25", hsn: "2710", gst: 18, qty: 2000 },
  { code: "NAC-SAF-0501", description: "N95 particulate respirator, disposable", category: "Safety and PPE", uom: "piece", manufacturer: "3M", mpn: "8210", hsn: "", gst: "", qty: 6000 },
];

// ---------- 1. Item master import + RFQ quantities ----------
async function itemsSheet() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Items");
  ws.columns = [
    { header: "buyer_item_code", key: "code", width: 16 },
    { header: "description", key: "description", width: 62 },
    { header: "category", key: "category", width: 30 },
    { header: "uom_base", key: "uom", width: 10 },
    { header: "manufacturer", key: "manufacturer", width: 20 },
    { header: "mpn", key: "mpn", width: 14 },
    { header: "hsn", key: "hsn", width: 8 },
    { header: "gst_rate", key: "gst", width: 9 },
    { header: "rfq_qty", key: "qty", width: 10 },
  ];
  SKUS.forEach((s) => ws.addRow(s));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5B3DF5" } };
  const how = wb.addWorksheet("How to use");
  [
    "1. RFx Studio > New RFQ > click the paperclip in the co-pilot chat and attach this file.",
    "   New item codes are added to the item master, and each row becomes an RFQ line with its rfq_qty.",
    "   (Or import it in Item master > Import CSV or Excel first; then type the lines in Studio.)",
    "2. Answer the remaining questions: plant, contract type, delivery, questionnaire, due date.",
    "3. Invite Kaveri Industrial Supplies, Prakash Bearings & Transmission and Deccan Tools & Safety, then Send.",
    "4. Quote Inbox > upload each vendor file against that vendor.",
    "Companies and prices are fictional. Part numbers are public manufacturer part numbers.",
  ].forEach((t) => how.addRow([t]));
  how.getColumn(1).width = 120;
  await wb.xlsx.writeFile(path.join(OUT, "AerQuote_TestRFQ_5_SKUs.xlsx"));
}

// ---------- 2. Kaveri: Excel, all 5, per piece / per litre, delivered ----------
async function kaveri() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Quotation");
  ws.addRow(["KAVERI INDUSTRIAL SUPPLIES, PUNE"]).font = { bold: true, size: 14 };
  ws.addRow(["Quotation KIS/Q/26-27/0418    Date: 16-12-2026"]);
  ws.addRow(["To: Narmada Auto Components Pvt Ltd, Hosur. Kind Attn: Ms. Ananya Rao"]);
  ws.addRow([]);
  const head = ws.addRow(["Sr", "Your code", "Description", "Make", "Part no.", "Qty", "UoM", "Rate (INR)", "Amount (INR)"]);
  head.font = { bold: true };
  const rates = [742, 1640, 9.8, 238, 115];
  SKUS.forEach((s, i) => {
    const r = ws.addRow([i + 1, s.code, s.description, s.manufacturer || "Any (IS approved)", s.mpn || "-", s.qty, s.uom === "litre" ? "Ltr" : "Nos", rates[i], { formula: `F${ws.rowCount + 1}*H${ws.rowCount + 1}` }]);
    r.getCell(8).numFmt = "#,##0.00";
    r.getCell(9).numFmt = "#,##0";
  });
  ws.addRow([]);
  [
    "Prices ex-GST. GST extra as applicable (18%).",
    "Delivery: door delivered Hosur, freight included.",
    "Payment: 45 days from invoice. Validity: 60 days.",
    "Lead time: 2 weeks from PO; N95 respirators ex-stock.",
  ].forEach((t) => ws.addRow([t]));
  [5, 14, 58, 20, 12, 9, 6, 12, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await wb.xlsx.writeFile(path.join(OUT, "V1_Kaveri_Quote_TEST.xlsx"));
}

// ---------- 3. Prakash: PDF, all 5, mixed packs, freight 2% extra ----------
function prakash(): Promise<void> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    const out = fs.createWriteStream(path.join(OUT, "V2_Prakash_Quotation_TEST.pdf"));
    doc.pipe(out);
    doc.rect(0, 0, doc.page.width, 70).fill("#1f3a5f");
    doc.fillColor("white").font("Helvetica-Bold").fontSize(18).text("PRAKASH BEARINGS & TRANSMISSION", 40, 20);
    doc.font("Helvetica").fontSize(8.5).text("SIPCOT Industrial Area, Hosur 635126  |  quotes@prakash-bearings.example", 40, 44);
    doc.fillColor("black").font("Helvetica-Bold").fontSize(12).text("QUOTATION  PBT/2026/1187", 40, 90);
    doc.font("Helvetica").fontSize(9).text("Date: 16 December 2026", 40, 106).text("To: Narmada Auto Components Pvt Ltd, Hosur (Attn: Ms. Ananya Rao)", 40, 120);

    const rows = [
      ["1", "SKF 6308-2RS1 ball bearing", "800", "pcs", "705.00 / pc"],
      ["2", "Schneider LC1D09M7 contactor 9A 220VAC", "120", "pcs", "1,725.00 / pc"],
      ["3", "Hex bolt M12x40 8.8 ZP (ISO 4017)", "250", "boxes of 100", "1,050.00 / box"],
      ["4", "Mobil DTE 25 hydraulic oil", "100", "pails of 20 L", "4,650.00 / pail"],
      ["5", "3M 8210 N95 respirator", "6000", "pcs", "118.00 / pc"],
    ];
    const cols = [40, 70, 320, 370, 460];
    let y = 150;
    doc.rect(40, y - 4, 515, 18).fill("#e8eef6");
    doc.fillColor("black").font("Helvetica-Bold").fontSize(8.5);
    ["Sl", "Item", "Qty", "Unit", "Rate (Rs, ex-GST)"].forEach((h, i) => doc.text(h, cols[i], y));
    doc.font("Helvetica");
    rows.forEach((r) => {
      y += 22;
      r.forEach((c, i) => doc.text(c, cols[i], y, { width: i === 1 ? 245 : 90 }));
      doc.moveTo(40, y + 14).lineTo(555, y + 14).strokeColor("#dddddd").stroke();
    });
    y += 40;
    doc.font("Helvetica-Bold").text("Terms", 40, y);
    doc.font("Helvetica").text(
      [
        "1. Rates are ex-works Hosur and exclusive of GST (18%).",
        "2. Freight: 2% of basic value, extra, on every invoice.",
        "3. Payment: 30 days from date of invoice.",
        "4. Delivery: bearings and contactors 3 weeks; bolts, oil and respirators 1 week.",
        "5. Validity: 30 days.",
      ].join("\n"),
      40, y + 14, { lineGap: 3 },
    );
    doc.fontSize(7).fillColor("#888").text("Fictional company and prices for a product prototype test.", 40, 780);
    doc.end();
    out.on("finish", () => resolve());
  });
}

// ---------- 4. Deccan: phone photo of a rate card, 3 of 5, freight extra ----------
async function deccan() {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const rows = [
    ["Contactor Schneider LC1D09M7 (9A, 220V coil)", "Nos", "1,590"],
    ["Bolt hex M12 x 40 gr 8.8 zinc (ISO 4017)", "Nos", "9.40"],
    ["3M 8210 N95 mask", "Nos", "109"],
  ];
  const W = 1400, H = 900;
  let body = "";
  rows.forEach((r, i) => {
    const y = 360 + i * 70;
    body += `<text x="90" y="${y}" class="t">${i + 1}.</text><text x="140" y="${y}" class="t">${esc(r[0])}</text><text x="980" y="${y}" class="t">${r[1]}</text><text x="1290" y="${y}" class="t b" text-anchor="end">${r[2]}</text>`;
    body += `<line x1="80" y1="${y + 22}" x2="1310" y2="${y + 22}" stroke="#c9c2b0" stroke-width="2"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <style>.t{font:34px Helvetica,Arial,sans-serif;fill:#222}.b{font-weight:bold}.h{font:bold 48px Helvetica,Arial,sans-serif;fill:#8a1c1c}.s{font:26px Helvetica,Arial,sans-serif;fill:#444}.hand{font:italic 36px 'Comic Sans MS','Bradley Hand',cursive;fill:#1a3fb8}</style>
  <rect width="${W}" height="${H}" fill="#7a6a55"/>
  <rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="#fbf8ef"/>
  <text x="90" y="130" class="h">DECCAN TOOLS &amp; SAFETY</text>
  <text x="90" y="175" class="s">Bengaluru  |  meera@deccan-tools.example  |  Rate card, 16/12/2026</text>
  <text x="90" y="235" class="s">For: Narmada Auto Components, Hosur. Only items we stock are quoted.</text>
  <text x="140" y="300" class="t b">Item</text><text x="980" y="300" class="t b">Unit</text><text x="1290" y="300" class="t b" text-anchor="end">Rate Rs</text>
  ${body}
  <text x="90" y="640" class="s">Rates ex-GST. Freight extra at actuals. Payment 30 days.</text>
  <text x="90" y="690" class="s">Bearings and hydraulic oil: not in our range.</text>
  <text x="820" y="780" class="hand" transform="rotate(-4 820 780)">Meera, 16/12</text>
  <rect x="${W - 560}" y="40" width="520" height="${H - 80}" fill="url(#g)"/>
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0.35"/></linearGradient></defs>
</svg>`;
  await sharp(Buffer.from(svg))
    .rotate(-2.5, { background: "#5a4d3d" })
    .resize(1300)
    .modulate({ brightness: 0.96 })
    .jpeg({ quality: 72 })
    .toFile(path.join(OUT, "V3_Deccan_RateCard_TEST.jpg"));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await itemsSheet();
  await kaveri();
  await prakash();
  await deccan();
  console.log(fs.readdirSync(OUT).join("\n"));
})();
