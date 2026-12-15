import { notFound } from "next/navigation";
import { FilePreview } from "@/components/ui/file-preview";
import { BadgeCheck, CircleHelp, CircleX, FileText, Globe, ListChecks, Mail, MessageCircle, Paperclip, Minus, UserRound } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { getRfxByCode } from "@/lib/server/inbox";
import { db } from "@/lib/server/db";
import { formatDateTimeIST, formatDayIST } from "@/lib/format";
import { checkGate, evaluateGates, isApplicable, shortReason, type AnswerInput, type GateResult, type QuestionInput } from "@/lib/exceptions/gates";
import { cn } from "@/lib/utils";
import { answerSource, type FileInfo } from "@/lib/sell/answer-source";

export const dynamic = "force-dynamic";

function GateIcon({ r }: { r: GateResult | "pass" | "fail" | "unknown" }) {
  if (r === "pass") return <BadgeCheck className="h-4 w-4 text-success" />;
  if (r === "fail") return <CircleX className="h-4 w-4 text-danger" />;
  if (r === "n/a") return <Minus className="h-4 w-4 text-muted" />;
  return <CircleHelp className="h-4 w-4 text-warning" />;
}

const SOURCE_ICON = { profile: UserRound, aersell: Globe, email: Mail, whatsapp: MessageCircle, document: FileText } as const;

function AnswerSource({ source, files }: { source: Record<string, unknown> | null | undefined; files: Map<string, FileInfo> }) {
  const s = answerSource(source, files);
  if (!s) return null;
  const Icon = SOURCE_ICON[s.kind];
  return (
    <div className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-[10px] text-muted" title={`${s.title} · ${formatDateTimeIST(s.at)}${source?.supersedes ? " · replaces an earlier answer" : ""}`}>
      <Icon className="h-3 w-3 shrink-0" /> {s.label} · {formatDayIST(s.at).replace(/ \d{4}$/, "")}
    </div>
  );
}

const OVERALL = {
  pass: { label: "Gates pass", cls: "bg-success-soft text-success" },
  fail: { label: "Gates fail", cls: "bg-danger-soft text-danger" },
  unknown: { label: "Gates unknown", cls: "bg-warning-soft text-warning" },
} as const;

export default async function QuestionnairePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const [qR, sR, vR, aR, nR, fR, lR] = await Promise.all([
    db().from("questionnaire_questions").select("id, q_no, text, type, is_gate, gate_rule, applies_to_category").eq("rfx_id", rfx.id).order("q_no"),
    db().from("rfx").select("terms, created_at").eq("id", rfx.id).single(),
    db().from("vendors").select("id, short_code, name").order("short_code"),
    db().from("questionnaire_answers").select("vendor_id, question_id, answer_text, answer_value, evidence_file, status, source"),
    db().from("normalized_quotes").select("vendor_id, is_alternate, status, rfx_lines!inner(rfx_id, items(category))").eq("rfx_lines.rfx_id", rfx.id),
    db().from("vendor_files").select("id, channel, received_at, file_name, vendor_id").eq("rfx_id", rfx.id),
    db().from("rfx_lines").select("items(category)").eq("rfx_id", rfx.id),
  ]);
  const rfqCategories = [...new Set(((lR.data ?? []) as unknown as { items: { category: string } }[]).map((l) => l.items.category))];
  // an evidence answer names the uploaded file ("cert.png (uploaded on AerSell)"); find that vendor's latest file of that name
  const evidenceFile = (vendorId: string, evidence: string | null) => {
    const name = evidence?.match(/^(.+?) \(uploaded on AerSell\)/)?.[1];
    if (!name) return null;
    return (fR.data ?? []).filter((f) => f.vendor_id === vendorId && f.file_name === name).sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)))[0] ?? null;
  };
  const fileMap = new Map((fR.data ?? []).map((f) => [f.id as string, { channel: f.channel as string, received_at: f.received_at as string, file_name: f.file_name as string }]));
  const questions = (qR.data ?? []) as (QuestionInput & { type: string })[];
  const qIds = new Set(questions.map((q) => q.id));
  const answers = ((aR.data ?? []) as (AnswerInput & { vendor_id: string })[]).filter((a) => qIds.has(a.question_id));
  type NQ = { vendor_id: string; is_alternate: boolean; status: string; rfx_lines: { items: { category: string } } };
  const nq = (nR.data ?? []) as unknown as NQ[];
  const vendors = (vR.data ?? []).filter((v) => nq.some((q) => q.vendor_id === v.id) || answers.some((a) => a.vendor_id === v.id));
  const sentOn = ((sR.data?.terms as { issued_on?: string } | null)?.issued_on ?? (sR.data?.created_at as string | undefined)?.slice(0, 10)) || null;
  if (!questions.length)
    return <EmptyState icon={<ListChecks className="h-5 w-5" />} title="No questionnaire" body="This RFQ was sent without a questionnaire, so every vendor is treated as qualified." />;
  if (!vendors.length)
    return <EmptyState icon={<ListChecks className="h-5 w-5" />} title="No answers yet" body="Questionnaire answers appear once vendor replies are read." />;

  // same rule as AerSell: what the vendor quoted, or before a quote the RFQ's categories (so nothing asked shows as n/a)
  const ctx = (vid: string) => {
    const quoted = nq.filter((q) => q.vendor_id === vid && q.status !== "missing");
    if (!quoted.length) return { categoriesQuoted: rfqCategories, offersAlternates: false };
    return { categoriesQuoted: [...new Set(quoted.map((q) => q.rfx_lines.items.category))], offersAlternates: quoted.some((q) => q.is_alternate) };
  };
  const ans = (vid: string, qid: string) => answers.find((a) => a.vendor_id === vid && a.question_id === qid);
  const summaries = new Map(vendors.map((v) => [v.id, evaluateGates(questions, answers.filter((a) => a.vendor_id === v.id), ctx(v.id))]));

  return (
    <div className="space-y-4">
      {sentOn && <p className="text-xs text-muted">Sent to vendors on {formatDayIST(sentOn)}; questions cannot change after sending.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {vendors.map((v) => {
          const s = summaries.get(v.id)!;
          return (
            <Card key={v.id} className="p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">{v.short_code}</span>
                <span className="truncate text-sm font-semibold" title={v.name}>{v.name}</span>
              </div>
              <span className={cn("mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium", OVERALL[s.overall].cls)}>{OVERALL[s.overall].label}</span>
              <ul className="mt-2 space-y-0.5 text-[11px] text-muted">
                {s.overall === "pass"
                  ? s.reasons.map((r, i) => <li key={i}>{r}</li>)
                  : s.checks.filter((c) => c.result === "fail" || c.result === "unknown").map((c) => (
                      <li key={c.question_id} title={c.reason}>
                        <span className={c.result === "fail" ? "text-danger" : "text-warning"}>Q{c.q_no}</span> {shortReason(c) || "Not answered"}
                      </li>
                    ))}
              </ul>
            </Card>
          );
        })}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full table-fixed text-sm" style={{ minWidth: 300 + vendors.length * 210 }}>
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="sticky left-0 z-10 w-[300px] bg-white px-4 py-3 font-medium border-r border-line shadow-[4px_0_6px_-4px_rgba(0,0,0,0.12)]">Question</th>
              {vendors.map((v) => (
                <th key={v.id} className="border-l border-line px-3 py-3 font-medium"><span className="block truncate" title={v.name}>{v.short_code} · {v.name}</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {questions.map((q) => (
              <tr key={q.id} className="border-b border-line align-top">
                <td className="sticky left-0 z-10 bg-white px-4 py-3 border-r border-line shadow-[4px_0_6px_-4px_rgba(0,0,0,0.12)]">
                  <div className="flex items-start gap-2">
                    <span className="text-xs text-muted">Q{q.q_no}</span>
                    <div>
                      <div>{q.text}</div>
                      {q.is_gate ? (
                        <span className="mt-1 inline-block rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
                          GATE{q.gate_rule?.expect ? `: must be ${q.gate_rule.expect}` : ""}{q.gate_rule?.requires_evidence ? ", with evidence" : ""}
                          {q.gate_rule?.only_if === "alternates_offered" ? ", if alternates offered" : ""}
                          {q.applies_to_category?.length ? `, ${q.applies_to_category.map((c) => c.split(" ")[0].toLowerCase()).join(" and ")} only` : ""}
                        </span>
                      ) : (
                        <span className="mt-1 inline-block text-[10px] text-muted">Info</span>
                      )}
                    </div>
                  </div>
                </td>
                {vendors.map((v) => {
                  const a = ans(v.id, q.id);
                  const g = q.is_gate ? checkGate(q, a, ctx(v.id)) : null;
                  const unanswered = !a || a.status === "unanswered";
                  // not asked of this vendor (category not quoted, or no alternate offered): n/a, never a fail
                  if (unanswered && !isApplicable(q, ctx(v.id)))
                    return (
                      <td key={v.id} className="border-l border-line px-3 py-3 text-muted" title="Not shown to this vendor: it does not apply to what they quoted.">
                        <span className="inline-flex items-center gap-1.5"><Minus className="h-4 w-4" /> Does not apply</span>
                      </td>
                    );
                  return (
                    <td key={v.id} className="border-l border-line px-3 py-3">
                      <div className="flex items-start gap-1.5">
                        {g && <span title={g.reason}><GateIcon r={g.result} /></span>}
                        <div className="min-w-0 break-words">
                          <div className={cn(unanswered && "text-muted")}>{unanswered ? "Not answered" : a!.answer_text || String(a!.answer_value ?? "")}</div>
                          {!unanswered && <AnswerSource source={a!.source as Record<string, unknown> | null} files={fileMap} />}
                          {a?.status === "conflicting" && <div className="text-[11px] font-medium text-danger">Conflicting across files</div>}
                          {a?.status === "partial" && <div className="text-[11px] text-warning">Partial</div>}
                          {a?.evidence_file && (
                            <div className="mt-0.5 flex items-start gap-1 text-[11px] text-muted">
                              <Paperclip className="mt-0.5 h-3 w-3 shrink-0" />
                              <span>
                                {a.evidence_file}
                                {(() => {
                                  const ef = evidenceFile(v.id, a.evidence_file);
                                  return ef ? <FilePreview fileId={ef.id as string} name={ef.file_name as string} className="ml-1.5 align-middle text-[11px]" /> : null;
                                })()}
                              </span>
                            </div>
                          )}
                          {g && shortReason(g) && <div className={cn("mt-0.5 text-[11px]", g.result === "fail" ? "text-danger" : "text-warning")} title={g.reason}>{shortReason(g)}</div>}
                        </div>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-muted">
        A gate passes only on a clear answer that meets its rule, with evidence where the rule asks for it. Anything unclear stays unknown until the vendor answers.
      </p>
    </div>
  );
}
