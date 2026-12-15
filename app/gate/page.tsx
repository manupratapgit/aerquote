import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { GateForm } from "./form";

export const metadata: Metadata = { title: "AerQuote", robots: { index: false, follow: false } };

export default async function GatePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-[80vh] items-center justify-center px-6">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-1 text-xl font-bold tracking-tight">Aer<span className="text-brand">Quote</span></div>
        <p className="mb-5 text-sm text-muted">A prototype for a product assignment. Enter the demo password you were given.</p>
        <GateForm next={next ?? "/"} />
      </Card>
    </main>
  );
}
