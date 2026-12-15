"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sellerReply } from "@/app/(seller)/sell/[token]/actions";

export function SellerReply({ token, rfqCode }: { token: string; rfqCode: string }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      ref={ref}
      action={(fd) =>
        start(async () => {
          setMsg(null);
          const r = await sellerReply(token, rfqCode, fd);
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) ref.current?.reset();
          router.refresh();
        })
      }
      className="space-y-3"
    >
      <textarea name="text" rows={5} placeholder="Type your answer, or paste your price list..." className="w-full rounded-input border border-line px-3 py-2 text-sm" />
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-brand">
          <Paperclip className="h-4 w-4" />
          <input name="file" type="file" accept=".pdf,.xlsx,.docx,.jpg,.jpeg,.png,.webp,.txt" className="text-xs text-muted file:hidden" />
        </label>
        <Button type="submit" className="ml-auto" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send reply</Button>
      </div>
      {msg && (
        <p className={`flex items-start gap-1.5 text-sm ${msg.ok ? "text-success" : "text-warning"}`}>
          {msg.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />} {msg.text}
        </p>
      )}
    </form>
  );
}
