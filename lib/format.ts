// Indian number formatting (lakh / crore grouping): INR 12,34,567
const inrFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const inrFmt2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatINR(value: number | null | undefined, opts: { decimals?: boolean } = {}): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return `INR ${(opts.decimals ? inrFmt2 : inrFmt).format(value)}`;
}

export function formatNumberIN(value: number, decimals = 0): string {
  return new Intl.NumberFormat("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
}

/** Compact crore / lakh label, e.g. INR 4.12 Cr, INR 38.5 L */
export function formatINRCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `INR ${(value / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `INR ${(value / 1e5).toFixed(1)} L`;
  return formatINR(value);
}
