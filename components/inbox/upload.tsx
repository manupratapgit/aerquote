"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tooLarge } from "@/lib/upload-limit";
import { removeVendorFile, uploadVendorFile } from "@/app/(buyer)/rfq/[id]/inbox/actions";

export function UploadFile({ rfqCode, vendors }: { rfqCode: string; vendors: { id: string; short_code: string; name: string }[] }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      ref={ref}
      className="flex flex-wrap items-center gap-2"
      action={(fd) =>
        start(async () => {
          setMsg(null);
          const big = tooLarge(fd.get("file") as File | null);
          if (big) return setMsg({ ok: false, text: big });
          const r = await uploadVendorFile(rfqCode, fd);
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) ref.current?.reset();
          router.refresh();
        })
      }
    >
      <select name="vendor_id" required defaultValue="" className="rounded-input border border-line bg-white px-2 py-1.5 text-sm">
        <option value="" disabled>Vendor...</option>
        {vendors.map((v) => <option key={v.id} value={v.id}>{v.short_code} {v.name}</option>)}
      </select>
      <input name="file" type="file" required accept=".pdf,.xlsx,.docx,.jpg,.jpeg,.png,.webp,.txt,.eml" className="max-w-[240px] text-xs file:mr-2 file:rounded-input file:border file:border-line file:bg-white file:px-2 file:py-1 file:text-xs" />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {pending ? "Checking and reading..." : "Upload reply"}</Button>
      {msg && <span className={`basis-full text-right text-xs ${msg.ok ? "text-success" : "text-warning"}`}>{msg.text}</span>}
    </form>
  );
}

export function RemoveFile({ rfqCode, fileId, name }: { rfqCode: string; fileId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      aria-label={`Remove ${name}`}
      title="Remove this file and everything read from it"
      disabled={pending}
      onClick={() => {
        if (!confirm(`Remove ${name} and everything read from it?`)) return;
        start(async () => {
          const r = await removeVendorFile(rfqCode, fileId);
          if (!r.ok) alert(r.message);
          router.refresh();
        });
      }}
      className="p-1 text-muted hover:text-danger disabled:opacity-50"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
    </button>
  );
}
