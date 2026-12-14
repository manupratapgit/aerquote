/**
 * The answer key is ground truth for evaluation only. If any app code can read it, the demo is rigged.
 * This test fails when app/, lib/ or components/ reference the answer key or the dataset generator.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOTS = ["app", "lib", "components"];
const FORBIDDEN = [/answer[_-]?key/i, /scripts\/dataset/, /data\/demo\/.*\.json/];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name) ? [p] : [];
  });
}

describe("answer key isolation", () => {
  it("no app code references the answer key or dataset generator", () => {
    const hits: string[] = [];
    for (const f of ROOTS.flatMap(walk)) {
      const src = fs.readFileSync(f, "utf8");
      for (const re of FORBIDDEN) if (re.test(src)) hits.push(`${f} matches ${re}`);
    }
    expect(hits).toEqual([]);
  });

  it("the answer key exists and covers 5 vendors x 30 lines", () => {
    const key = JSON.parse(fs.readFileSync("data/demo/answer_key.json", "utf8"));
    expect(Object.keys(key.vendors)).toEqual(["V1", "V2", "V3", "V4", "V5"]);
    for (const v of Object.values<{ lines: object }>(key.vendors)) expect(Object.keys(v.lines)).toHaveLength(30);
  });
});
