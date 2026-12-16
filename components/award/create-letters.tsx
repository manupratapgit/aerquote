"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createMissingLetters } from "@/app/(buyer)/rfq/[id]/award/actions";

/** Retry for letters that could not be created when the award was approved. */
export function CreateLettersButton({ rfqCode }: { rfqCode: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await createMissingLetters(rfqCode);
            if (r.ok) router.refresh();
            else setError(r.error);
          })
        }
      >
        {pending ? "Creating letters..." : "Create letters now"}
      </Button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
}
