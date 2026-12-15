/**
 * Vendor codes (V1, V2...) are how the engines, saved scenarios and exports refer to vendors. People read names:
 * these turn a code, or every code in an engine sentence, into "Name (V1)" for display. Pure; nothing stored changes.
 */
export type VendorNames = Record<string, string>;

/** "V1 · Kaveri Industrial Supplies"; the bare code when the name is unknown. */
export const vendorLabel = (code: string, names: VendorNames) => (names[code] ? `${code} · ${names[code]}` : code);

/**
 * Every known code in a sentence becomes "Name (V1)". A code already followed by its name ("V1 Kaveri...") is left
 * alone, and an unknown code ("V9", or a word that only looks like one) is never touched.
 */
export function withVendorNames(text: string, names: VendorNames): string {
  return text.replace(/\bV\d{1,3}\b/g, (code, at: number) => {
    const name = names[code];
    if (!name) return code;
    const rest = text.slice(at + code.length).replace(/^\s*·?\s*/, "");
    return rest.startsWith(name) ? code : `${name} (${code})`;
  });
}
