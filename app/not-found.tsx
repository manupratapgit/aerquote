import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-card border border-line bg-white p-8 text-center shadow-sm">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[10px] bg-brand-soft text-brand"><SearchX className="h-5 w-5" /></div>
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="mt-2 text-sm text-muted">That RFQ, vendor link or page does not exist. It may have been removed by Reset demo.</p>
      <div className="mt-5"><Link href="/"><Button>Dashboard</Button></Link></div>
    </div>
  );
}
