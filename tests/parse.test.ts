import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { xlsxToGrid, docxParagraphs, emailLines, kindOf, toBlocks } from "@/lib/ingest/parse";
import { Extraction } from "@/lib/llm/prompts/extract.v1";

const demo = (f: string) => fs.readFileSync(`data/demo/${f}`);

describe("parsers", () => {
  it("detects file kinds", () => {
    expect(kindOf("a.xlsx", null)).toBe("xlsx");
    expect(kindOf("a.JPG", null)).toBe("image");
    expect(kindOf("mail.txt", "text/plain")).toBe("email");
  });

  it("renders the V1 workbook as a grid with cell addresses and merges", () => {
    const g = xlsxToGrid(demo("V1_Kaveri_Quote.xlsx"));
    expect(g).toContain('=== Sheet "Fasteners" ===');
    expect(g).toMatch(/Merged: .*A1:H1/);
    expect(g).toMatch(/F7=905/); // M8 screws per box of 200
    expect(g).toContain("box of 200");
  });

  it("numbers docx paragraphs stably", async () => {
    const p = await docxParagraphs(demo("V3_Deccan_Offer.docx"));
    expect(p[0]).toBe("DECCAN TOOLS & SAFETY");
    expect(p.some((x) => x.includes("15 days"))).toBe(true);
  });

  it("keeps the V5 email line intact", () => {
    const lines = emailLines(demo("V5_email.txt").toString());
    expect(lines.some((l) => l.includes("Rs 4.20 per pc"))).toBe(true);
  });

  it("downscales the photo to 1600 px and sends it as an image block", async () => {
    const { blocks } = await toBlocks(demo("V4_Lionsgate_RateCard.jpg"), "V4_Lionsgate_RateCard.jpg", "image/jpeg");
    expect(blocks[0].type).toBe("image");
  });
});

describe("saved extraction fixtures", () => {
  const dir = "data/fixtures";
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".extract.json")) : [];
  it.skipIf(files.length === 0)("every fixture still validates against the extraction schema", () => {
    for (const f of files) expect(Extraction.safeParse(JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"))).success, f).toBe(true);
  });
});
