"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Any server error on a page lands here instead of a blank screen. Data and cached readings are unaffected. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-card border border-line bg-white p-8 text-center shadow-sm">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[10px] bg-danger-soft text-danger"><TriangleAlert className="h-5 w-5" /></div>
      <h1 className="text-lg font-semibold">This page could not load</h1>
      <p className="mt-2 text-sm text-muted">{/fetch failed|ENOTFOUND|ECONNREFUSED|supabase/i.test(error.message) ? "The database could not be reached. Check your connection and try again." : error.message || "Something went wrong."}</p>
      {error.digest && <p className="mt-1 text-[11px] text-muted">Reference {error.digest}</p>}
      <div className="mt-5 flex justify-center gap-2">
        <Button onClick={reset}>Try again</Button>
        <Link href="/"><Button variant="outline">Dashboard</Button></Link>
      </div>
    </div>
  );
}
