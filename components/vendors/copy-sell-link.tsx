"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

/** Copies the vendor's AerSell link (one token per vendor). The small arrow opens it, to see what the vendor sees. */
export function CopySellLink({ token, rfqCode }: { token: string; rfqCode: string }) {
  const [copied, setCopied] = useState(false);
  const path = `/sell/${token}?rfq=${rfqCode}`;
  const copy = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}${path}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button onClick={copy} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} {copied ? "Copied" : "Copy AerSell link"}
      </button>
      <a href={path} target="_blank" rel="noreferrer" className="text-muted hover:text-brand" aria-label="Open AerSell page"><ExternalLink className="h-3 w-3" /></a>
    </span>
  );
}
