"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { resetDemo } from "@/lib/demo/reset";

export async function resetDemoAction(): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await resetDemo(db());
    revalidatePath("/", "layout");
    return { ok: true, message: `Demo reset: ${r.reopened} exceptions reopened, ${r.removedFiles} added files and ${r.removedRfx.length} Studio RFQs removed. No file was read again.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
