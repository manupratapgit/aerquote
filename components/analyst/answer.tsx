"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Download, Database, Wrench, CircleAlert } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AnalystAnswer } from "@/lib/analyst/run";
import type { Artifact } from "@/lib/analyst/tools";
import { cn } from "@/lib/utils";

const COLORS = ["#5b3df5", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#dc2626"];

const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${(n / 1e5).toFixed(1)} L`;
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const cell = (v: unknown, col: string) => {
  if (v == null) return "n/a";
  if (typeof v === "number") return /pct|share/.test(col) ? `${v}%` : /qty|lines|line_no|po_lines/.test(col) ? v.toLocaleString("en-IN") : v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
};

const LABELS: Record<string, string> = {
  baseline_same_lines: "Last PO, same lines", total: "Total", savings: "Savings", lines_covered: "Lines covered", share_pct: "Share %", value: "Value",
  annual_value: "Annual value", unit_price: "Unit price", last_po_price: "Last PO price", saving_vs_last_po: "Saving vs last PO", spend: "Spend",
  savings_vs_prev_quarter: "Savings vs previous quarter", price_change_pct: "Price change %", top_vendor_share_pct: "Top vendor share %",
};
const header = (c: string) => LABELS[c] ?? c.replace(/_/g, " ").replace(/\bpct\b/, "%").replace(/\binr\b/i, "(INR)");

/** Bold, short paragraphs and "- " bullet lists. The prompt asks for nothing richer. */
function Prose({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>));
  return (
    <div className="space-y-2.5 text-[14px] leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*[-*]\s/.test(l) || !l.trim()))
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.filter((l) => l.trim()).map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*]\s/, ""))}</li>)}
            </ul>
          );
        const head = lines.findIndex((l) => /^\s*[-*]\s/.test(l));
        if (head > 0)
          return (
            <div key={i}>
              <p>{inline(lines.slice(0, head).join(" "))}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">{lines.slice(head).filter((l) => l.trim()).map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*]\s/, ""))}</li>)}</ul>
            </div>
          );
        return <p key={i} className="whitespace-pre-line">{inline(b)}</p>;
      })}
    </div>
  );
}

function Table({ a }: { a: Extract<Artifact, { kind: "table" }> }) {
  return (
    <div className="overflow-hidden rounded-input border border-line bg-white">
      <div className="border-b border-line bg-page px-3 py-2 text-xs font-semibold">{a.title}</div>
      <div className="max-h-[360px] overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-white">
            <tr>{a.columns.map((c) => <th key={c} className="whitespace-nowrap border-b border-line px-3 py-1.5 text-left font-medium text-muted">{header(c)}</th>)}</tr>
          </thead>
          <tbody>
            {a.rows.map((r, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                {a.columns.map((c) => <td key={c} className={cn("whitespace-nowrap px-3 py-1.5", typeof r[c] === "number" && "num text-right")}>{cell(r[c], c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Chart({ a }: { a: Extract<Artifact, { kind: "chart" }> }) {
  const Comp = a.type === "line" ? LineChart : BarChart;
  return (
    <div className="rounded-input border border-line bg-white p-3">
      <div className="mb-2 text-xs font-semibold">{a.title}</div>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <Comp data={a.rows} margin={{ top: 4, right: 8, left: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#ececf2" vertical={false} />
            <XAxis dataKey={a.x} tick={{ fontSize: 11 }} interval={0} />
            <YAxis tickFormatter={compact} tick={{ fontSize: 11 }} width={64} />
            <Tooltip formatter={(v) => (typeof v === "number" ? `INR ${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : String(v))} />
            {a.y.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {a.y.map((y, i) =>
              a.type === "line" ? (
                <Line key={y} dataKey={y} name={header(y)} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot />
              ) : (
                <Bar key={y} dataKey={y} name={header(y)} fill={COLORS[i % COLORS.length]} stackId={a.type === "stacked_bar" ? "s" : undefined} radius={a.type === "stacked_bar" ? 0 : [4, 4, 0, 0]} />
              ),
            )}
          </Comp>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function AnswerView({ answer }: { answer: AnalystAnswer }) {
  const [open, setOpen] = useState(false);
  const exports = answer.artifacts.filter((x) => x.kind === "export") as Extract<Artifact, { kind: "export" }>[];
  return (
    <div className="space-y-3">
      {answer.stopped && (
        <div className="flex items-center gap-2 rounded-input bg-warning-soft px-3 py-2 text-xs text-warning">
          <CircleAlert className="h-4 w-4" /> {answer.stopped}
        </div>
      )}
      <Prose text={answer.text} />
      {answer.artifacts.map((a, i) => (a.kind === "table" ? <Table key={i} a={a} /> : a.kind === "chart" ? <Chart key={i} a={a} /> : null))}
      {exports.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {exports.map((e) => (
            <a key={e.href} href={e.href} className="inline-flex items-center gap-1.5 rounded-input border border-line bg-white px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft">
              <Download className="h-4 w-4" /> {e.label}
            </a>
          ))}
        </div>
      )}
      <div className="rounded-input border border-line bg-white">
        <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-muted hover:text-ink">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} How this was calculated
          <span className="ml-auto flex items-center gap-1 font-normal">
            <Database className="h-3 w-3" />
            {answer.cached ? "Cached answer, tools re-run on current data, 0 tokens" : `${answer.usage.calls} model calls, ${(answer.usage.input + answer.usage.output + answer.usage.cacheWrite).toLocaleString("en-IN")} tokens`}
          </span>
        </button>
        {open && (
          <div className="space-y-2 border-t border-line px-3 py-2">
            <p className="text-xs text-muted">Every number above comes from these tool calls, run as deterministic code over the stored quotes. The model chose the calls and wrote the explanation.</p>
            {answer.trace.length === 0 && <p className="text-xs text-muted">No tools were called.</p>}
            {answer.trace.map((t, i) => (
              <div key={i} className="text-xs">
                <div className="flex items-center gap-1.5 font-medium">
                  <Wrench className={cn("h-3 w-3", t.ok ? "text-brand" : "text-danger")} /> {t.name}
                  <span className="font-normal text-muted">{t.ok ? `: ${t.summary}` : `: failed (${t.summary})`}</span>
                </div>
                <pre className="mt-0.5 overflow-x-auto rounded bg-page px-2 py-1 text-[11px] text-muted">{JSON.stringify(t.input)}</pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
