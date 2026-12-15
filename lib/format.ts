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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A timestamp in IST as "15 Dec 2026, 18:13 IST". Built by hand, not with toLocaleString: the server's and the browser's
 * locale data differ ("pm" vs "PM"), which breaks hydration of client components.
 */
export function formatDateTimeIST(iso: string | Date): string {
  const t = new Date(new Date(iso).getTime() + 330 * 60_000); // IST is UTC+5:30, no daylight saving
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}, ${p(t.getUTCHours())}:${p(t.getUTCMinutes())} IST`;
}

/** A date (YYYY-MM-DD or ISO timestamp) as "8 Dec 2026", in IST, without locale data. */
export function formatDayIST(iso: string | null | undefined): string {
  if (!iso) return "n/a";
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : new Date(new Date(iso).getTime() + 330 * 60_000);
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
}
