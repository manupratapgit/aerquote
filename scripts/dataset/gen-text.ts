/** Plain-text emails for V4 and V5, and the generic category icons. */
import fs from "node:fs";
import path from "node:path";
import { RFX } from "./rfx";
import { quoteFor } from "./quotes";

export function writeEmails(outDir: string) {
  const v4 = quoteFor("V4");
  const a = (n: number) => v4.questionnaire[n]?.answer ?? "";
  fs.writeFileSync(
    path.join(outDir, "V4_email.txt"),
    [
      "From: Faisal Khan <faisal@lionsgate-fze.example>",
      "To: ananya.rao@narmada-auto.example",
      "Date: Sun, 6 Dec 2026 11:05:44 +0400",
      `Subject: ${RFX.code} | Lionsgate price list (USD)`,
      "",
      "Dear Ms. Rao,",
      "",
      "Greetings from Dubai. Please see photo of our current price list for the items we can supply from stock.",
      "All prices USD, CIF Nhava Sheva. Customs duty and clearance not included, to be borne by buyer.",
      "One price was corrected by hand on the sheet, please take the handwritten figure.",
      "",
      "On your questionnaire:",
      `1) GST: ${a(1)}`,
      `2) Company status: ${a(2)}`,
      `4) ISO 9001: ${a(4)}, certificate attached`,
      `8) Lead time: ${a(8)} days to port`,
      "Other points we will revert.",
      "",
      "Best regards,",
      "Faisal Khan",
      "Lionsgate Trading FZE, Jebel Ali",
      "",
      "Attachment: V4_Lionsgate_RateCard.jpg",
    ].join("\n"),
  );

  fs.writeFileSync(
    path.join(outDir, "V5_email.txt"),
    [
      "From: Shree Ganesh Hardware <shreeganesh.hw@mail.example>",
      "To: ananya.rao@narmada-auto.example",
      "Date: Mon, 7 Dec 2026 21:17:03 +0530",
      `Subject: Re: ${RFX.code}`,
      "",
      "Sir, all fasteners Rs 4.20 per pc, SKF bearings 8% below list, rest same rate as last PO, freight extra. Regards",
      "",
      "Ganesh",
      "Sent from my phone",
    ].join("\n"),
  );
}

const ICONS: Record<string, string> = {
  bearing: `<circle cx="32" cy="32" r="24" fill="none" stroke="#5B3DF5" stroke-width="4"/>
    <circle cx="32" cy="32" r="10" fill="none" stroke="#5B3DF5" stroke-width="4"/>
    ${Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return `<circle cx="${(32 + 17 * Math.cos(a)).toFixed(1)}" cy="${(32 + 17 * Math.sin(a)).toFixed(1)}" r="3.5" fill="#5B3DF5"/>`; }).join("")}`,
  bolt: `<polygon points="20,8 44,8 50,18 44,28 20,28 14,18" fill="none" stroke="#5B3DF5" stroke-width="4" stroke-linejoin="round"/>
    <rect x="26" y="28" width="12" height="28" rx="2" fill="none" stroke="#5B3DF5" stroke-width="4"/>
    <path d="M26 36h12M26 43h12M26 50h12" stroke="#5B3DF5" stroke-width="3"/>`,
  breaker: `<rect x="14" y="6" width="36" height="52" rx="5" fill="none" stroke="#5B3DF5" stroke-width="4"/>
    <rect x="25" y="20" width="14" height="22" rx="3" fill="#5B3DF5"/>
    <path d="M22 12h20M22 52h20" stroke="#5B3DF5" stroke-width="3"/>`,
  oilcan: `<path d="M12 26h30v26a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4z" fill="none" stroke="#5B3DF5" stroke-width="4" stroke-linejoin="round"/>
    <path d="M42 30l14-8v6l-14 10" fill="none" stroke="#5B3DF5" stroke-width="4" stroke-linejoin="round"/>
    <rect x="20" y="16" width="14" height="10" rx="2" fill="none" stroke="#5B3DF5" stroke-width="4"/>
    <path d="M56 32c0 4-3 6-3 9" stroke="#5B3DF5" stroke-width="3" fill="none" stroke-linecap="round"/>`,
};

export function writeIcons(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, inner] of Object.entries(ICONS)) {
    fs.writeFileSync(
      path.join(dir, `${name}.svg`),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${inner}</svg>\n`,
    );
  }
}
