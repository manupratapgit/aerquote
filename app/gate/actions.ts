"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GATE_COOKIE, gateToken, sameToken } from "@/lib/gate/token";

export async function enterGate(_: { error: string } | null, form: FormData): Promise<{ error: string } | null> {
  const password = process.env.DEMO_PASSWORD;
  const next = String(form.get("next") || "/");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (!password) redirect(safeNext);
  const given = String(form.get("password") ?? "");
  await new Promise((r) => setTimeout(r, 400)); // slows guessing a little; a prototype has no rate limiter
  const want = await gateToken(password);
  if (!sameToken(await gateToken(given), want)) return { error: "That password is not right." };
  (await cookies()).set(GATE_COOKIE, want, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 14 });
  redirect(safeNext);
}
