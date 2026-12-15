/** @jsxRuntime automatic */
/**
 * Award and regret letter PDFs. Every figure comes from buildLetters (lib/award/letters.ts); no model writes a letter.
 */
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatDayIST } from "@/lib/format";
import type { AwardLetterData, LetterData, RegretLetterData } from "./letters";

const C = { ink: "#111827", muted: "#6B7280", brand: "#5B3DF5", line: "#E5E7EB", soft: "#F5F3FF" };
const st = StyleSheet.create({
  page: { padding: 44, paddingBottom: 60, fontSize: 9.5, color: C.ink, fontFamily: "Helvetica", lineHeight: 1.4 },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: C.brand, paddingBottom: 10, marginBottom: 16 },
  org: { fontSize: 14, fontFamily: "Helvetica-Bold" },
  muted: { color: C.muted },
  h1: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 8 },
  p: { marginBottom: 8 },
  meta: { flexDirection: "row", flexWrap: "wrap", marginBottom: 12, backgroundColor: C.soft, padding: 8 },
  metaItem: { width: "50%", marginBottom: 3 },
  b: { fontFamily: "Helvetica-Bold" },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.ink, paddingBottom: 3, fontFamily: "Helvetica-Bold", fontSize: 8 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.line, paddingVertical: 3, fontSize: 8 },
  total: { flexDirection: "row", justifyContent: "flex-end", paddingTop: 5, fontFamily: "Helvetica-Bold" },
  terms: { marginTop: 12, marginBottom: 8 },
  termRow: { flexDirection: "row", marginBottom: 2 },
  sign: { marginTop: 28 },
  footer: { position: "absolute", bottom: 24, left: 44, right: 44, fontSize: 7, color: C.muted, borderTopWidth: 0.5, borderTopColor: C.line, paddingTop: 5 },
});

const COLS = [
  { k: "line", w: "6%", label: "Line" },
  { k: "item", w: "14%", label: "Item" },
  { k: "desc", w: "28%", label: "Description" },
  { k: "make", w: "15%", label: "Make / part no." },
  { k: "unit", w: "7%", label: "Unit" },
  { k: "qty", w: "9%", label: "Qty", right: true },
  { k: "price", w: "10%", label: "Unit price", right: true },
  { k: "value", w: "11%", label: "Line value", right: true },
] as const;

const inr = (n: number, d = 2) => n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });

function Header({ l, title }: { l: LetterData; title: string }) {
  return (
    <View style={st.head}>
      <View>
        <Text style={st.org}>{l.buyer_org}</Text>
        <Text style={st.muted}>Procurement · {l.plant}</Text>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={st.b}>{title}</Text>
        <Text style={st.muted}>{l.award_code} · {formatDayIST(l.date)}</Text>
      </View>
    </View>
  );
}

function Footer() {
  return (
    <Text style={st.footer} fixed>
      AerQuote is a prototype built for a product assignment. Companies and data are fictional except public manufacturer part numbers.
    </Text>
  );
}

function Signature({ l }: { l: LetterData }) {
  return (
    <View style={st.sign} wrap={false}>
      <Text>Yours faithfully,</Text>
      <Text style={{ marginTop: 26 }}>______________________________</Text>
      <Text style={st.b}>{l.signatory.name}</Text>
      <Text style={st.muted}>{l.signatory.title}, {l.buyer_org}</Text>
      <Text style={st.muted}>Date: {formatDayIST(l.date)}</Text>
    </View>
  );
}

function AwardDoc({ l }: { l: AwardLetterData }) {
  return (
    <Document title={`Award letter ${l.award_code} ${l.vendor.short_code}`} author={l.buyer_org}>
      <Page size="A4" style={st.page}>
        <Header l={l} title="AWARD LETTER" />
        <Text style={st.p}>To: {l.vendor.name}</Text>
        <Text style={st.h1}>Award of {l.rfq_code}: {l.rfq_title}</Text>
        <View style={st.meta}>
          <Text style={st.metaItem}><Text style={st.b}>Award: </Text>{l.award_code}</Text>
          <Text style={st.metaItem}><Text style={st.b}>RFQ: </Text>{l.rfq_code}</Text>
          <Text style={st.metaItem}><Text style={st.b}>Buyer: </Text>{l.buyer_org}</Text>
          <Text style={st.metaItem}><Text style={st.b}>Plant: </Text>{l.plant}</Text>
        </View>
        <Text style={st.p}>
          Further to your quotation, we are pleased to award you the following {l.lines.length} line{l.lines.length === 1 ? "" : "s"} at the prices below. {l.price_label}; GST is extra as applicable.
        </Text>
        <View style={st.th} fixed>
          {COLS.map((c) => <Text key={c.k} style={{ width: c.w, textAlign: "right" in c ? "right" : "left", paddingRight: 3 }}>{c.k === "qty" ? l.qty_label : c.k === "price" ? "Unit price (INR)" : c.k === "value" ? "Line value (INR)" : c.label}</Text>)}
        </View>
        {l.lines.map((x) => {
          const cells: Record<string, string> = { line: String(x.line_no), item: x.code, desc: x.description, make: x.make || "-", unit: x.unit, qty: inr(x.annual_qty, 0), price: inr(x.unit_price), value: inr(x.line_value) };
          return (
            <View key={x.line_no} style={st.tr} wrap={false}>
              {COLS.map((c) => <Text key={c.k} style={{ width: c.w, textAlign: "right" in c ? "right" : "left", paddingRight: 3 }}>{cells[c.k]}</Text>)}
            </View>
          );
        })}
        <View style={st.total}>
          <Text>Total {l.qty_label === "Annual qty" ? "annual" : ""} value: INR {inr(l.total)} (ex-GST)</Text>
        </View>
        <View style={st.terms} wrap={false}>
          <Text style={[st.b, { marginBottom: 4 }]}>Terms</Text>
          {l.terms.map((t) => (
            <View key={t.label} style={st.termRow}>
              <Text style={{ width: "28%", color: C.muted }}>{t.label}</Text>
              <Text style={{ width: "72%" }}>{t.value}</Text>
            </View>
          ))}
        </View>
        <Text style={st.p}>Purchase orders will be released against this award. Please acknowledge this letter on your AerSell page.</Text>
        <Signature l={l} />
        <Footer />
      </Page>
    </Document>
  );
}

function RegretDoc({ l }: { l: RegretLetterData }) {
  return (
    <Document title={`Letter ${l.award_code} ${l.vendor.short_code}`} author={l.buyer_org}>
      <Page size="A4" style={st.page}>
        <Header l={l} title="RFQ OUTCOME" />
        <Text style={st.p}>To: {l.vendor.name}</Text>
        <Text style={st.h1}>{l.rfq_code}: {l.rfq_title}</Text>
        <Text style={st.p}>Thank you for your quotation against {l.rfq_code}.</Text>
        <Text style={st.p}>After evaluating all quotations, we are not awarding any lines to you this time. This is not a judgement on your company, and we value your participation.</Text>
        <Text style={st.p}>We look forward to your quotations on future requirements.</Text>
        <Signature l={l} />
        <Footer />
      </Page>
    </Document>
  );
}

export function renderLetter(l: LetterData): Promise<Buffer> {
  return renderToBuffer(l.kind === "award" ? <AwardDoc l={l} /> : <RegretDoc l={l} />);
}
