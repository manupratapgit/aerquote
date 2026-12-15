import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateToken, sameToken } from "@/lib/gate/token";

/**
 * Password gate for the deployed demo. Applies to production builds (Vercel, next start) when DEMO_PASSWORD is set;
 * `next dev` stays open so local testing needs no password. Every page, API route and server action is behind it,
 * AerSell included: the demo has one audience, and the gate also protects the token budget.
 */
export async function middleware(req: NextRequest) {
  const password = process.env.DEMO_PASSWORD;
  if (!password || process.env.NODE_ENV === "development") return NextResponse.next();
  const cookie = req.cookies.get(GATE_COOKIE)?.value;
  if (cookie && sameToken(cookie, await gateToken(password))) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Enter the demo password first." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/gate";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // everything except the gate itself and static assets
  matcher: ["/((?!gate|_next/static|_next/image|favicon.ico|catalog/).*)"],
};
