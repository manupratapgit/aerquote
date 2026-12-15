import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { precheck } from "@/lib/ingest/precheck";

const dir = path.join(__dirname, "..", "data", "demo");

describe("file pre-checks (free, before any model call)", () => {
  it("passes every demo vendor file, including the phone photo", async () => {
    for (const f of fs.readdirSync(dir).filter((x) => /^V\d/.test(x))) {
      const r = await precheck(fs.readFileSync(path.join(dir, f)), f, null);
      expect(r, f).toEqual({ ok: true });
    }
  });

  it("stops files that cannot be a readable quote", async () => {
    const cases: [Buffer, string, RegExp][] = [
      [Buffer.alloc(0), "a.pdf", /empty/],
      [Buffer.from("hello"), "a.pdf", /not a valid PDF/],
      [Buffer.from("%PDF-1.4\n1 0 obj << /Encrypt 2 0 R >>"), "a.pdf", /password/],
      [Buffer.from("not a zip"), "a.xlsx", /not a valid Excel/],
      [Buffer.from([0, 1, 2, 3, 0, 0, 7, 8, 0, 0]), "a.txt", /readable text/],
      [Buffer.from("MZ..."), "setup.exe", /not supported/],
      [Buffer.from("x"), "old.xls", /\.xls/],
    ];
    for (const [b, n, re] of cases) {
      const r = await precheck(b, n, null);
      expect(r.ok, n).toBe(false);
      if (!r.ok) expect(r.error).toMatch(re);
    }
  });

  it("sends unreadable photos to review with the reason", async () => {
    const photo = fs.readFileSync(path.join(dir, "V4_Lionsgate_RateCard.jpg"));
    const variants: [Buffer, RegExp][] = [
      [await sharp(photo).blur(6).jpeg().toBuffer(), /blurred/],
      [await sharp(photo).linear(0.06, 0).jpeg().toBuffer(), /too dark/],
      [await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#f4f4f4" } }).jpeg().toBuffer(), /blank/],
      [await sharp(photo).resize(300).jpeg().toBuffer(), /too small/],
      [Buffer.from("not an image"), /could not be opened/],
    ];
    for (const [b, re] of variants) {
      const r = await precheck(b, "photo.jpg", "image/jpeg");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(re);
    }
  });
});
