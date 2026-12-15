/**
 * Reads extracted vendor terms into facts the math needs. Pure and deterministic: keyword rules over the text the
 * extractor copied from the vendor's file. The rules are listed in DECISIONS.md.
 */

export interface TermInput {
  vendor_id: string;
  term_type: string;
  value: { text?: string | null; amount?: number | null; unit?: string | null; applies_to?: string | null } | null;
  condition: string | null;
}

export interface DiscountTerm {
  pct: number;
  text: string;
  /** INR threshold on order value, when the condition names one */
  minOrderValueInr: number | null;
  /** a minimum order is stated in any currency ("above USD 15,000 per PO"), even when not in INR */
  thresholdStated: boolean;
  /** "8% below list": a discount off a list price the vendor did not give */
  offListPrice: boolean;
}

export interface VendorTermFacts {
  freightExcluded: boolean;
  freightText: string | null;
  /** Freight the vendor stated as a percentage of value ("freight 1.5% of basic value"). Replaces the buyer's estimate. */
  freightPct: number | null;
  dutyExcluded: boolean;
  dutyText: string | null;
  validityDays: number | null;
  validityText: string | null;
  escalation: string[];
  discounts: DiscountTerm[];
  /** scope is what the vendor said it applies to ("lines 1 and 2", "oil"), or null for everything */
  leadTimes: { days: number; text: string; scope: string | null }[];
  paymentText: string | null;
  paymentDays: number | null;
}

const FREIGHT_EXCLUDED = /(freight|carriage|transport)[^.]{0,40}\b(extra|excluded|not included|at actuals|to (?:the )?buyer|buyer'?s account|to pay|charged at)\b|\bex[- ]?works\b|\bCIF\b|\bFOB\b|\bto buyer'?s account\b/i;
const FREIGHT_INCLUDED = /\b(included|inclusive|F\.?O\.?R\.?\s*destination|door delivery|free delivery)\b/i;
/** "prices are firm", "no escalation": the opposite of an escalation clause */
const NO_ESCALATION = /\bno (price )?escalation\b|\b(firm|fixed)\b[^.]{0,40}\b(prices?|rates?|contract|period|validity)\b|\b(prices?|rates?)\b[^.]{0,20}\b(firm|fixed)\b|\bnot subject to (any )?(price )?(change|escalation|revision)\b/i;
/** an exchange rate given for reference only, which does not let the price move */
const FX_REFERENCE = /\b(reference|indicative|for your information)\b[^.]{0,30}\b(fx|exchange|conversion) rate\b|\b(fx|exchange|conversion) rate\b[^.]{0,40}\b(reference|indicative)\b|^\s*(reference )?(fx|exchange) rate\b/i;
/** a discount the vendor withdrew or says it does not offer */
const NO_DISCOUNT = /\bwithdr[ae]wn?\b|^\s*(no|nil|without)( any)? discounts?\b/i;
const DUTY_EXCLUDED = /(duty|customs|clearance)[^.]{0,60}\b(not included|excluded|extra|buyer|borne by)\b|\b(buyer|borne by)[^.]{0,40}(duty|customs)/i;

/** Indian number words: "10,00,000" or "10 lakh" or "1 crore". */
export function parseInrAmount(text: string): number | null {
  const lakh = text.match(/(\d+(?:\.\d+)?)\s*(lakh|lac|lakhs)\b/i);
  if (lakh) return Number(lakh[1]) * 1e5;
  const crore = text.match(/(\d+(?:\.\d+)?)\s*(crore|cr)\b/i);
  if (crore) return Number(crore[1]) * 1e7;
  const num = text.match(/(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d+)?)/i);
  if (num) return Number(num[1].replace(/,/g, ""));
  return null;
}

const PER_UNIT: [RegExp, number][] = [[/^days?$|working days?/i, 1], [/^weeks?$|^wks?$/i, 7], [/^months?$/i, 30]];

/** "21 days", "2 weeks" (14), "1 month" (30). Lead times and validity in any of these units, as days. */
export function parseDuration(text: string | null | undefined): number | null {
  if (text && /\bex[- ]?stock\b|\bfrom (ready )?stock\b|\bimmediate(ly)?\b|\bsame day\b/i.test(text) && !/\d+\s*(working\s+)?(days?|weeks?|wks?|months?)\b/i.test(text)) return 0;
  const m = text?.match(/(\d+(?:\.\d+)?)\s*(working\s+days?|days?|weeks?|wks?|months?)\b/i);
  if (!m) return null;
  const f = PER_UNIT.find(([re]) => re.test(m[2].trim()))?.[1] ?? 1;
  return Math.round(Number(m[1]) * f);
}

function days(t: TermInput): number | null {
  const v = t.value;
  if (v?.amount != null) {
    if (!v.unit) return Number(v.amount);
    const f = PER_UNIT.find(([re]) => re.test(v.unit!.trim()))?.[1];
    if (f) return Math.round(Number(v.amount) * f);
  }
  return parseDuration(v?.text);
}

export function analyzeTerms(terms: TermInput[]): VendorTermFacts {
  const f: VendorTermFacts = {
    freightExcluded: false, freightText: null, freightPct: null, dutyExcluded: false, dutyText: null, validityDays: null, validityText: null,
    escalation: [], discounts: [], leadTimes: [], paymentText: null, paymentDays: null,
  };
  for (const t of terms) {
    const text = [t.value?.text, t.condition].filter(Boolean).join(" ");
    switch (t.term_type) {
      case "freight":
        if (FREIGHT_EXCLUDED.test(text)) {
          f.freightExcluded = true;
          f.freightText = t.value?.text ?? text;
          const pct = t.value?.unit === "%" && t.value.amount != null ? Number(t.value.amount) : Number(text.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? NaN);
          if (Number.isFinite(pct) && pct > 0 && pct < 50) f.freightPct = pct;
        } else if (!f.freightExcluded && FREIGHT_INCLUDED.test(text)) f.freightText = t.value?.text ?? text;
        if (DUTY_EXCLUDED.test(text)) {
          f.dutyExcluded = true;
          f.dutyText ??= t.value?.text ?? text;
        }
        break;
      case "duty":
        if (DUTY_EXCLUDED.test(text) || !/\b(included|inclusive|including|DDP)\b/i.test(text)) {
          f.dutyExcluded = true;
          f.dutyText ??= t.value?.text ?? text;
        }
        break;
      case "validity": {
        const d = days(t);
        if (d != null && (f.validityDays == null || d < f.validityDays)) {
          f.validityDays = d;
          f.validityText = t.value?.text ?? text;
        }
        break;
      }
      case "escalation":
        if (!NO_ESCALATION.test(text) && !FX_REFERENCE.test(text)) f.escalation.push(t.value?.text ?? text);
        break;
      case "discount": {
        const pct = t.value?.amount ?? Number(text.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? NaN);
        if (!Number.isFinite(pct) || NO_DISCOUNT.test(t.value?.text ?? "")) break;
        f.discounts.push({
          pct: Number(pct),
          text: t.value?.text ?? text,
          minOrderValueInr: /above|over|exceed|more than|minimum/i.test(text) ? parseInrAmount(text) : null,
          thresholdStated: /\b(above|over|exceed\w*|more than|minimum)\b[^.]{0,20}(INR|Rs\.?|₹|USD|US\$|\$|EUR|AED|\d)/i.test(text),
          offListPrice: /\blist\b/i.test(text),
        });
        break;
      }
      case "lead_time": {
        const d = days(t);
        if (d != null) f.leadTimes.push({ days: d, text: t.value?.text ?? text, scope: t.value?.applies_to ?? null });
        break;
      }
      case "payment":
        if (!f.paymentText) {
          f.paymentText = t.value?.text ?? text;
          f.paymentDays = days(t);
        }
        break;
    }
  }
  return f;
}

/** Distinct lead times the vendor wrote. More than one means the files disagree. */
export function distinctLeadTimes(f: VendorTermFacts): number[] {
  return [...new Set(f.leadTimes.map((l) => l.days))].sort((a, b) => a - b);
}

/**
 * Lead times that disagree: two different values for the same scope. "21 days for lines 1 and 2, 30 days for line 4"
 * is not a conflict; "7 days" and "15 days" for everything is.
 */
export function conflictingLeadTimes(f: VendorTermFacts): number[] {
  const byScope = new Map<string, Set<number>>();
  for (const l of f.leadTimes) {
    const k = (l.scope ?? "").toLowerCase().replace(/\s+/g, " ").trim() || "all";
    byScope.set(k, (byScope.get(k) ?? new Set()).add(l.days));
  }
  const clash = [...byScope.values()].find((s) => s.size > 1);
  return clash ? [...clash].sort((a, b) => a - b) : [];
}

/** Words that tie a vendor's scope ("bearings and contactors", "the oil") to an item category. */
const CATEGORY_WORDS: [RegExp, RegExp][] = [
  [/bearing|transmission/i, /bearing|belt|coupling|chain|transmission|pulley/i],
  [/electrical|switchgear/i, /contactor|mcb|mccb|breaker|relay|switch|electrical|cable|overload/i],
  [/lubricant/i, /\boil|grease|lubricant|lube/i],
  [/fastener/i, /bolt|nut|screw|washer|fastener|stud/i],
  [/safety|ppe/i, /respirator|mask|glove|helmet|goggle|ppe|safety/i],
];

/**
 * The lead time for one RFQ line: the one whose scope names the line ("lines 1 and 2", "line 4") or its kind of item
 * ("bearings", "oil"); otherwise one with no scope; otherwise the first stated. Text after "except" is not a match.
 */
export function leadTimeForLine(leads: VendorTermFacts["leadTimes"], line: { line_no: number; category: string }): number | null {
  if (!leads.length) return null;
  const scopeOf = (l: (typeof leads)[number]) => (l.scope ?? "").split(/\bexcept\b|\bexcluding\b|\bother than\b/i)[0];
  const namesLine = (s: string) => {
    const m = s.match(/\blines?\s+([\d,\sand&-]+)/i);
    if (!m) return false;
    const nums = m[1].split(/[^\d-]+/).filter(Boolean).flatMap((p) => {
      const [a, b] = p.split("-").map(Number);
      return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a];
    });
    return nums.includes(line.line_no);
  };
  const words = CATEGORY_WORDS.find(([cat]) => cat.test(line.category))?.[1];
  const hit = leads.find((l) => namesLine(scopeOf(l))) ?? (words ? leads.find((l) => words.test(scopeOf(l))) : undefined);
  if (hit) return hit.days;
  const general = leads.find((l) => !l.scope || /\b(all|every|standard|general)\b/i.test(scopeOf(l)));
  return (general ?? leads[0]).days;
}

/** Freight stated on an extracted item itself ("all fasteners Rs 4.20 per pc ... freight extra"). */
export function lineSaysFreightExtra(condition: string | null | undefined): boolean {
  return !!condition && /freight[^.;]{0,20}\b(extra|excluded|not included|at actuals)\b|\bex[- ]?works\b/i.test(condition);
}
