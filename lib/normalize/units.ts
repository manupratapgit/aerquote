/**
 * Unit basis. Every quoted unit is reduced to a quantity of a base unit (piece, kg, litre, metre).
 * Pure TypeScript, no IO. Deterministic: same text in, same result out.
 */

export type BaseUnit = "piece" | "kg" | "litre" | "metre";

export interface PackOption {
  label: string;
  unit?: string;
  qty: number;
}

export interface ParsedUnit {
  base: BaseUnit | null; // null when the text cannot be read as a unit
  qty: number | null; // base units in one quoted unit; null when the pack size is unknown
  container: string | null; // "box", "pail", ... (null for a plain base unit)
  label: string; // human label, e.g. "box of 200"
}

const PIECE = /^(pc|pcs|piece|pieces|no|nos|no\.|nos\.|each|ea|unit|units|number|numbers|pce)$/i;
const KG = /^(kg|kgs|kilo|kilogram|kilograms)$/i;
const LITRE = /^(l|lt|ltr|ltrs|litre|litres|liter|liters)$/i;
const METRE = /^(m|mtr|mtrs|metre|metres|meter|meters)$/i;

/** Containers and what they hold. Default size applies only when neither the quote nor the item master states one. */
const CONTAINERS: Record<string, { base: BaseUnit; defaultQty?: number }> = {
  box: { base: "piece" },
  pack: { base: "piece" },
  packet: { base: "piece" },
  pkt: { base: "piece" },
  carton: { base: "piece" },
  bag: { base: "piece" },
  pair: { base: "piece", defaultQty: 2 },
  set: { base: "piece" },
  pail: { base: "kg", defaultQty: 18 },
  bucket: { base: "kg", defaultQty: 18 },
  can: { base: "litre", defaultQty: 20 },
  barrel: { base: "litre", defaultQty: 210 },
  drum: { base: "litre", defaultQty: 210 },
};

/** "pair" is a defined quantity, not an assumption. */
const EXACT_DEFAULTS = new Set(["pair"]);

function baseOf(word: string): BaseUnit | null {
  if (PIECE.test(word)) return "piece";
  if (KG.test(word)) return "kg";
  if (LITRE.test(word)) return "litre";
  if (METRE.test(word)) return "metre";
  return null;
}

function containerOf(text: string): string | null {
  const m = text.toLowerCase().match(/\b(box|pack|packet|pkt|carton|bag|pair|set|pail|bucket|can|barrel|drum)s?\b/);
  return m ? m[1] : null;
}

/** "18 kg", "20L", "210 ltr", "200" -> { qty, base? } */
function sizeOf(text: string): { qty: number; base: BaseUnit | null } | null {
  const withUnit = text.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|l|lt|ltr|ltrs|litre|litres|liter|liters|m|mtr|metre|meter|pcs|pc|nos|pieces)\b/i);
  if (withUnit) return { qty: Number(withUnit[1]), base: baseOf(withUnit[2]) };
  const of = text.match(/\bof\s+(\d+(?:\.\d+)?)\b/i);
  if (of) return { qty: Number(of[1]), base: null };
  const bare = text.trim().match(/^(\d+(?:\.\d+)?)$/);
  if (bare) return { qty: Number(bare[1]), base: null };
  return null;
}

/** Read a unit as written in a quote (raw_uom plus raw_pack_size). Pack size is not filled from anywhere else here. */
export function parseUnit(rawUom: string | null | undefined, rawPack?: string | null): ParsedUnit {
  const uom = (rawUom ?? "").trim();
  const pack = (rawPack ?? "").trim();
  const label = [uom, pack && !uom.includes(pack) ? `(${pack})` : ""].filter(Boolean).join(" ") || "unstated";
  if (!uom && !pack) return { base: null, qty: null, container: null, label };

  const plain = baseOf(uom.replace(/^per\s+/i, "").replace(/\.$/, "").trim()) ?? (uom === "no." || uom === "nos." ? "piece" : null);
  if (plain && !pack) return { base: plain, qty: 1, container: null, label: uom };

  const container = containerOf(uom) ?? containerOf(pack);
  const size = sizeOf(uom) ?? sizeOf(pack);
  if (container) {
    const c = CONTAINERS[container];
    // "20L pail" holds litres even though a pail usually holds kg: the written size wins.
    const base = size?.base ?? c.base;
    const qty = size ? size.qty : EXACT_DEFAULTS.has(container) ? (c.defaultQty ?? null) : null;
    return { base, qty, container, label };
  }
  if (plain && size) return { base: plain, qty: size.qty, container: null, label };
  if (size?.base) return { base: size.base, qty: size.qty, container: null, label };
  return { base: null, qty: null, container: null, label };
}

export interface ResolvedUnit extends ParsedUnit {
  qtySource: "quote" | "item_master" | "standard_default" | "none";
}

/**
 * Fill a missing pack size: quote first, then the item master pack options, then the standard container size
 * (pail 18 kg, can 20 L, barrel or drum 210 L). Anything from the last step is an assumption.
 */
export function resolveUnit(parsed: ParsedUnit, packOptions: PackOption[]): ResolvedUnit {
  if (parsed.qty != null) return { ...parsed, qtySource: "quote" };
  if (!parsed.container) return { ...parsed, qtySource: "none" };
  const fromMaster = packOptions.find((p) => (p.unit ?? containerOf(p.label)) === parsed.container || containerOf(p.label) === parsed.container);
  if (fromMaster) return { ...parsed, qty: fromMaster.qty, label: fromMaster.label, qtySource: "item_master" };
  const def = CONTAINERS[parsed.container]?.defaultQty;
  if (def != null) return { ...parsed, qty: def, qtySource: "standard_default" };
  return { ...parsed, qtySource: "none" };
}

/** The RFx UoM ("piece", "litre", "pail (18 kg)") as a base quantity. */
export function parseRfxUom(uom: string, itemBase: string, packOptions: PackOption[]): { base: BaseUnit; qty: number; label: string } {
  const p = resolveUnit(parseUnit(uom), packOptions);
  if (p.base && p.qty != null) return { base: p.base, qty: p.qty, label: uom };
  const b = baseOf(itemBase) ?? "piece";
  return { base: b, qty: 1, label: uom };
}
