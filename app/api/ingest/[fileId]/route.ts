import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { ingestFile } from "@/lib/ingest/ingest";
import { BudgetExceededError } from "@/lib/llm/client";

export const maxDuration = 120;

/** POST /api/ingest/:fileId  body {live?: boolean}. cache_first unless live. */
export async function POST(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const body = await req.json().catch(() => ({}));
  try {
    const result = await ingestFile(db(), fileId, { live: body?.live === true });
    return NextResponse.json(result);
  } catch (e) {
    const status = e instanceof BudgetExceededError ? 429 : 500;
    return NextResponse.json({ status: "failed", error: e instanceof Error ? e.message : String(e) }, { status });
  }
}
