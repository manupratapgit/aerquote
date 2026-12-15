"use client";

import { useActionState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enterGate } from "./actions";

export function GateForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(enterGate, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next} />
      <input name="password" type="password" autoFocus required placeholder="Demo password" autoComplete="current-password" className="w-full rounded-input border border-line px-3 py-2 text-sm" />
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Enter</Button>
    </form>
  );
}
