/**
 * Demo password gate. The cookie holds a SHA-256 of the password (never the password), so changing DEMO_PASSWORD
 * logs everyone out. Web Crypto only, so it runs in middleware (Edge) and in server actions alike.
 */
export const GATE_COOKIE = "aq_gate";

export async function gateToken(password: string): Promise<string> {
  const data = new TextEncoder().encode(`aerquote-demo:${password}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Length-independent comparison, so the check does not leak how much of a guess matched. */
export function sameToken(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
