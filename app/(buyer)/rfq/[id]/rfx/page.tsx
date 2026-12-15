import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";
import { getRfxByCode } from "@/lib/server/inbox";
import { loadRfxView } from "@/lib/server/rfx-view";
import { formatDayIST, formatINR } from "@/lib/format";

export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = { yes_no: "Yes / No", number: "Number", text: "Text", file: "Document" };

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className={value ? "text-sm font-medium text-ink" : "text-sm text-muted"}>{value ?? "Not recorded"}</div>
    </div>
  );
}

export default async function RfxTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const v = await loadRfxView(rfx.id);
  if (!v) notFound();

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[15px] font-semibold">{v.title}</div>
            <p className="text-sm text-muted">The RFQ as sent to vendors. Read-only; the last two line columns update as replies are read.</p>
          </div>
          <a href={`/api/export/rfx?rfq=${v.code}`}>
            <span className="inline-flex h-10 items-center gap-2 rounded-input border border-line bg-white px-4 text-sm font-medium hover:bg-page">
              <FileSpreadsheet className="h-4 w-4 text-success" /> Download RFx (Excel)
            </span>
          </a>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Categories" value={v.categories.join(", ") || null} />
          <Field label="Plant" value={v.plant} />
          <Field label="Contract type" value={v.contract_type} />
          <Field label="Delivery plan" value={v.delivery_plan} />
          <Field label="Issued on" value={v.issued_on ? formatDayIST(v.issued_on) : null} />
          <Field label="Quotes due" value={v.due_date ? formatDayIST(v.due_date) : null} />
          <Field label="Lines" value={String(v.lines.length)} />
          <Field label="Vendors invited" value={String(v.vendors.length)} />
        </div>
      </Card>

      <Card className="overflow-x-auto">
        <div className="px-5 pt-4 text-[15px] font-semibold">Lines</div>
        <table className="mt-2 w-full min-w-[1150px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
              {["#", "Item code", "Make / part no.", "Description", "Category", "Unit", v.qty_label, "Notes", "Approved alternates", "Quotes received", "L1 vendor"].map((h) => (
                <th key={h} className={`px-4 py-3 font-medium ${h === v.qty_label || h === "Quotes received" ? "text-right" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l) => (
              <tr key={l.id} className="border-b border-line align-top last:border-0">
                <td className="px-4 py-3 text-muted">{l.line_no}</td>
                <td className="whitespace-nowrap px-4 py-3 font-medium">{l.code}</td>
                <td className="px-4 py-3">{[l.manufacturer, l.mpn].filter(Boolean).join(" ") || "Any make, to spec"}</td>
                <td className="max-w-[280px] px-4 py-3 text-muted">{l.description}</td>
                <td className="px-4 py-3 text-xs text-muted">{l.category}</td>
                <td className="px-4 py-3">{l.uom}</td>
                <td className="num px-4 py-3 text-right">{l.qty.toLocaleString("en-IN")}</td>
                <td className="px-4 py-3 text-xs text-muted">{l.notes ?? ""}</td>
                <td className="px-4 py-3 text-xs text-muted">{l.alternates.join(", ") || "None"}</td>
                <td className="num px-4 py-3 text-right">{l.quotes_received}</td>
                <td className="whitespace-nowrap px-4 py-3">
                  {l.l1 ? (
                    <Link href={`/rfq/${v.code}/compare#line-${l.line_no}`} className="text-brand hover:underline" title={l.l1.name}>
                      {l.l1.short_code} · {formatINR(l.l1.price, { decimals: true })}
                    </Link>
                  ) : (
                    <span className="text-muted">None yet</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-5 py-3 text-xs text-muted">Quotes received and L1 follow Compare&apos;s default view: ex-GST, like-for-like, countable prices only (confirmed, converted or accepted, no open outlier).</p>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-5">
          <div className="mb-2 text-[15px] font-semibold">Questionnaire as sent</div>
          {v.questions.length === 0
            ? <p className="text-sm text-muted">No questionnaire was sent with this RFQ: every vendor is treated as qualified.</p>
            : v.issued_on && <p className="mb-2 text-xs text-muted">Sent to vendors on {formatDayIST(v.issued_on)}; questions cannot change after sending.</p>}
          <ol className="space-y-2">
            {v.questions.map((q) => (
              <li key={q.q_no} className="flex gap-3 border-b border-line pb-2 text-sm last:border-0">
                <span className="w-8 shrink-0 text-muted">Q{q.q_no}</span>
                <div className="min-w-0 flex-1">
                  <div>{q.text}</div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-muted">
                    <span>{TYPE[q.type] ?? q.type}</span>
                    {q.applies_to?.length ? <span>· {q.applies_to.join(", ")}</span> : null}
                  </div>
                </div>
                {q.is_gate && <Pill tone="brand" className="h-fit px-2 py-0 text-[10px]">GATE</Pill>}
              </li>
            ))}
          </ol>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-2 text-[15px] font-semibold">Terms</div>
            {v.terms.length === 0 && <p className="text-sm text-muted">No terms recorded.</p>}
            <dl className="space-y-2 text-sm">
              {v.terms.map(([k, val]) => (
                <div key={k} className="flex gap-3 border-b border-line pb-2 last:border-0">
                  <dt className="w-40 shrink-0 text-muted">{k}</dt>
                  <dd className="min-w-0 flex-1">{val}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card className="p-5">
            <div className="mb-2 text-[15px] font-semibold">Invited vendors</div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
                  <th className="py-2 font-medium">Vendor</th>
                  <th className="py-2 font-medium">Invited</th>
                  <th className="py-2 font-medium">Reply</th>
                </tr>
              </thead>
              <tbody>
                {v.vendors.map((x) => (
                  <tr key={x.short_code} className="border-t border-line">
                    <td className="py-2"><span className="font-medium">{x.short_code}</span> {x.name}<div className="text-xs text-muted">{x.city}</div></td>
                    <td className="py-2 text-muted">{x.invited_on ? formatDayIST(x.invited_on) : "n/a"}</td>
                    <td className="py-2">
                      {x.reply.kind === "replied" ? (
                        <Pill tone="success" className="px-2 py-0 text-[10px]">REPLIED {formatDayIST(x.reply.at).toUpperCase()}{x.reply.files > 1 ? ` · ${x.reply.files} FILES` : ""}</Pill>
                      ) : (
                        <Pill tone="neutral" className="px-2 py-0 text-[10px]">NO REPLY YET</Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </div>
  );
}

export const maxDuration = 120;
