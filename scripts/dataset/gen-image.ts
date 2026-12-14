/**
 * V4 Lionsgate: a USD rate card rendered as SVG, then degraded into a "phone photo":
 * skew and rotation, glare over the price column on two rows, a handwritten correction, JPEG compression.
 * README note: for the most authentic demo, print it and replace it with a real phone photo.
 */
import sharp from "sharp";
import path from "node:path";
import { byCode } from "./catalog";
import { quoteFor } from "./quotes";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export async function writeV4Image(outDir: string) {
  const q = quoteFor("V4");
  const rows = q.rows.filter((r) => r.price !== null);
  const W = 1560, rowH = 46, top = 250;
  const H = top + rows.length * rowH + 210;
  const x = { no: 60, brand: 110, part: 300, desc: 520, unit: 1040, usd: 1170 };

  let body = "";
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    const item = byCode(r.code);
    if (i % 2 === 0) body += `<rect x="50" y="${y - 30}" width="1440" height="${rowH}" fill="#f3f6fa"/>`;
    const printed = r.printed_price_before_correction ?? r.price!;
    body += `
      <text x="${x.no}" y="${y}" class="t">${i + 1}</text>
      <text x="${x.brand}" y="${y}" class="t">${esc((r.brand ?? "").replace(/\s*\(.*\)/, ""))}</text>
      <text x="${x.part}" y="${y}" class="t mono">${esc(r.written_mpn ?? "")}</text>
      <text x="${x.desc}" y="${y}" class="t">${esc(item.description.length > 42 ? item.description.slice(0, 42).replace(/[ ,][^ ,]*$/, "").replace(/,$/, "") : item.description)}</text>
      <text x="${x.unit}" y="${y}" class="t">${esc(r.per_label)}</text>
      <text x="${x.usd + 120}" y="${y}" class="t b" text-anchor="end">${printed.toFixed(2)}</text>`;
    if (r.printed_price_before_correction) {
      // pen strike-through and the handwritten final price
      body += `
      <path d="M ${x.usd - 4} ${y - 8} q 60 -6 128 4" stroke="#1a3fb8" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M ${x.usd - 2} ${y - 2} q 62 -4 126 -10" stroke="#1a3fb8" stroke-width="2.5" fill="none" stroke-linecap="round"/>
      <text x="${x.usd + 150}" y="${y + 6}" class="hand" transform="rotate(-6 ${x.usd + 150} ${y + 6})">${r.price!.toFixed(2)}</text>
      <text x="${x.usd + 150}" y="${y + 30}" class="hand small" transform="rotate(-6 ${x.usd + 150} ${y + 30})">corr. FK</text>`;
    }
  });

  const glareRows = rows.map((r, i) => (r.glare ? i : -1)).filter((i) => i >= 0);
  const gy = top + Math.min(...glareRows) * rowH - 40;
  const gh = (Math.max(...glareRows) - Math.min(...glareRows) + 1) * rowH + 40;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <style>
      .t{font-family:Helvetica,Arial,sans-serif;font-size:22px;fill:#1c1c1c}
      .b{font-weight:700}
      .mono{font-family:Menlo,Courier,monospace;font-size:21px}
      .h{font-family:Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;fill:#fff}
      .hand{font-family:'Bradley Hand','Chalkboard SE',cursive;font-size:34px;fill:#1a3fb8;font-weight:700}
      .small{font-size:20px}
    </style>
    <radialGradient id="glare" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.97"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fbfaf6"/><stop offset="100%" stop-color="#ecebe4"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#paper)"/>
  <text x="60" y="80" style="font-family:Georgia,serif;font-size:42px;font-weight:700;fill:#0b3d2e">LIONSGATE TRADING FZE</text>
  <text x="60" y="118" class="t">Jebel Ali Free Zone, Dubai, UAE  ·  Industrial spares export to India</text>
  <text x="60" y="160" class="t b">PRICE LIST · USD · December 2026 · CIF Nhava Sheva</text>
  <rect x="50" y="${top - 62}" width="1440" height="44" fill="#0b3d2e"/>
  <text x="${x.no}" y="${top - 32}" class="h">#</text>
  <text x="${x.brand}" y="${top - 32}" class="h">Brand</text>
  <text x="${x.part}" y="${top - 32}" class="h">Part No.</text>
  <text x="${x.desc}" y="${top - 32}" class="h">Description</text>
  <text x="${x.unit}" y="${top - 32}" class="h">Unit</text>
  <text x="${x.usd + 120}" y="${top - 32}" class="h" text-anchor="end">USD</text>
  ${body}
  <text x="60" y="${H - 130}" class="t">Prices CIF Nhava Sheva. Customs duty, clearance and inland freight to buyer's account.</text>
  <text x="60" y="${H - 96}" class="t">Payment 30% advance, 70% against documents. Lead time 21 days to port. Valid 45 days.</text>
  <text x="60" y="${H - 50}" class="t b">faisal@lionsgate-fze.example</text>
  <ellipse cx="${x.usd + 60}" cy="${gy + gh / 2}" rx="170" ry="${gh / 2 + 8}" fill="url(#glare)"/>
</svg>`;

  const card = await sharp(Buffer.from(svg)).png().toBuffer();
  // phone-photo look: shear (cheap perspective), slight rotation, table-top background, soft vignette
  const skewed = await sharp(card)
    .affine([[1, 0.06], [0.025, 0.97]], { background: "#5b4a3a" })
    .rotate(-3.5, { background: "#5b4a3a" })
    .toBuffer();
  const meta = await sharp(skewed).metadata();
  const vignette = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">
      <defs><radialGradient id="v" cx="45%" cy="40%" r="75%">
        <stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.45"/>
      </radialGradient></defs>
      <rect width="100%" height="100%" fill="url(#v)"/></svg>`,
  );
  const vig = await sharp(vignette).resize(meta.width, meta.height, { fit: "fill" }).png().toBuffer();
  // sharp applies resize before composite, so composite first in its own pass
  const shaded = await sharp(skewed).composite([{ input: vig }]).png().toBuffer();
  await sharp(shaded)
    .modulate({ brightness: 0.96, saturation: 0.9 })
    .resize({ width: 1600, withoutEnlargement: true })
    .jpeg({ quality: 58, mozjpeg: true })
    .toFile(path.join(outDir, "V4_Lionsgate_RateCard.jpg"));
}
