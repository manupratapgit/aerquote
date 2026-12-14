# Decisions

Every judgment call, with a one-line why. Newest at the bottom of each section.

## Phase 0

- **Single-tenant demo, RLS on with no policies.** The app reads and writes only server-side with the service role key (which bypasses RLS), so the anon key can read nothing. Multi-tenant auth is out of scope.
- **Tailwind v4 tokens live in `app/globals.css` (`@theme`).** create-next-app@15 ships Tailwind v4, which has no `tailwind.config.ts`; the `@theme` block is the one file to change the palette.
- **UI primitives hand-written in the shadcn style (cva + tailwind-merge) instead of running the shadcn CLI.** The CLI rewrites `globals.css` and would fight the token file; individual shadcn components get added per phase when they pay off (dialog, drawer, dropdown).
- **Reference screenshots added to `docs/ui-reference/` (ref-01 to ref-10).** Shell adjusted to match: lavender avatar with violet initials and a role line, tabs inside a white card with an underlined active tab, AI Summary as a full-gradient card with plain check items. The references show a real vendor's product; only layout and style are borrowed, never its name or logo.
- **Structured output uses a strict tool with `tool_choice: auto`, not a forced tool.** `claude-sonnet-5-5` returns 400 on forced `tool_choice` (`any` / `tool`). Equivalent guarantee: one tool, `strict: true`, prompt instructs the model to call it, Zod validates, retry once, then "needs review". Structured outputs (`output_config.format`) is the fallback if tool-calling proves unreliable.
- **Model IDs are never switched automatically.** `npm run test:models` stops on any rejected ID.
- **Exception and KPI placeholders show "n/a", not zeros.** A zero would be a false number; "n/a" is honest until the data exists.
- **Table `rfx` has a human `code` column (`RFQ-MRO-26-0142`)** in addition to the UUID, because URLs and the record header use the code.
- **`vendor_files.status` and `extraction_runs.from_cache` added** beyond the spec, to drive the Quote Inbox status list and the "Cached" badge without extra joins.
- **`baseline_prices.qty` added** so quarter-over-quarter spend (not just price) can be computed for Analyst question 7.
- **`normalized_quotes` is unique on (line, vendor, is_alternate)** so a vendor can show both a like-for-like and an alternate price for the same line.

- **Supabase project `aerquote` created via CLI in ap-south-1 (Mumbai), free tier.** DB password generated locally and stored only in `.env.local`; the personal access token is used by the CLI only, never by the app.

## Phase 1

- **Contract period is calendar 2027** ("MRO annual rate contract CY2027"). An RFx issued in Nov 2026 for FY2026-27 would cover a year that is two-thirds over.
- **L&T MNX 25 is part number CS94110BOOO** (240 V AC coil). CS94111 is the MNX 32, so it is not used.
- **Grease is requested per 18 kg pail, oils per litre.** That plants the pail-vs-kg trap (V2 and V3 quote per kg) and the barrel-vs-litre trap (V1 quotes per 210 L barrel).
- **Quantities give about INR 3.7 Cr annual value at last PO prices**, a realistic size for one plant-cluster MRO rate contract.
- **Generic DIN fasteners carry no MPN and `mpn_verified=false`.** Real MRO buyers buy them by spec; inventing a manufacturer code would break "never invent a part number".
- **Alternates I could not confirm publicly were removed** (an ABB alternate for the Acti9 MCB and a Schneider alternate for the ABB MCB). Those lines have no approved alternate.
- **The V4 rate card is rendered with sharp from SVG** (skew, rotation, glare, vignette, JPEG at quality 58), not a Playwright screenshot. Same result with no browser in the data pipeline. Handwriting uses the macOS Bradley Hand font.
- **Price outlier rule: below 40% or above 250% of the median of all genuine-make quotes on the line, when at least 3 vendors priced it; otherwise against the last PO price.** "Median of the other vendors" misfired: with only two others, one wild quote (V5 at Rs 4.20 for a Rs 0.45 washer) dragged the median and flagged the honest vendors instead. The app uses the same rule.
- **Vendor channels:** V4's rate card arrives on WhatsApp and its questionnaire answers by email; everything else by email. Shows one vendor reply split across channels.
- **`db:seed` is idempotent** (deletes and reloads the demo RFx, items and vendors). `db:reset` keeps `llm_usage` as well as `extraction_cache`, so the spend log survives replays.
- **CSV-imported items are always `mpn_verified=false`** until a buyer checks them against a public source.

## Phase 2

- **Extraction tool is not schema-strict; Zod is the guard.** The API caps strict tools at 16 nullable fields and the extraction schema has 41. The tool still uses `tool_choice: auto` (Sonnet 5.5 rejects forced tool choice), the prompt requires the call, Zod validates every reply (omitted optional fields become null), one retry, then "Needs review". The small mapping tool stays strict.
- **Extraction `max_tokens` is 16,000, not the spec's 8,000.** The 30-line spreadsheet with a source per line needed about 11,000 output tokens; 8,000 would truncate it. Only tokens used are billed, and the daily budget guard still applies.
- **Sonnet calls carry the server-side refusal fallback (`fallbacks: "default"`); Haiku calls do not** (Haiku 5.5 has none) and run with thinking off, since mapping is a lookup and thinking ate the 1,000-token budget.
- **Group statements are one extracted entry, not expanded by the reader.** "All fasteners Rs 4.20 per pc", "SKF bearings 8% below list" and "rest same rate as last PO" stay as the vendor wrote them; mapping decides which lines they cover. "Rest" is resolved against the lines the vendor priced elsewhere, and goes to review because it is vague.
- **The AI mapping pass waits until all of a vendor's files are read.** "Rest" depends on the whole reply, and a stable input keeps the mapping cacheable (without this, reading Deccan's two same-timestamp files in a different order cost a fresh call).
- **Approved alternate = a different make whose part number is on the approved list.** SKF 6206-2Z/C3 and the approved FAG 6206-2Z-C3 normalize to the same string; the make decides.
- **Bundled rows (one price for nut + washer) always go to review**, even when the match is confident: a buyer has to decide how to split the price.
- **Questionnaire answers from two files that disagree are stored as `conflicting`** with both values, never last-write-wins (Deccan: 15 days in the offer, 7 days in the email).
- **Extra columns on `extracted_items`** (scope, group_text, bundle_components, against_reference, printed_price_before_correction, condition) and `line_mappings` (approved_alternate, reason), migration `20261216000000`.
- **Mapping review lives under the Quote Inbox** (`/rfq/[id]/inbox/[vendor]`): Confirm, Confirm all (for group statements), Map to line, Reject. Every action writes `audit_log`.
- **Accuracy is measured against what each file says, not the normalized answer.** Normalization is Phase 3; the extraction report checks that the written price reached the right line, or that the screen admits it could not.

## Phase 3

- **All math is in pure TypeScript** (`lib/normalize`, `lib/exceptions`, `lib/compare`), unit tested, no LLM. `lib/pipeline/recompute.ts` only loads and writes. It runs after every ingestion, mapping decision, exception decision and landed-estimate change, and is idempotent (a second run changes nothing).
- **Pack size order:** the quote, then the item master pack options, then the standard container (pail 18 kg, can 20 L, barrel or drum 210 L). Only the last is an assumption (`assumed`, `pack_size_assumed`). A written size beats the container word: Lionsgate's "20L pail" is litres.
- **Unit prices are rounded to paise; totals use the rounded price**, as a PO would. INR 905 per box of 200 is INR 4.53 per piece, and 1,000 pieces cost INR 4,530.
- **Read confidence below 0.7 makes a value `low_confidence`** (held out of totals). This also catches Lionsgate's handwritten correction (read at 0.6): the final value is used, but the buyer confirms it before it counts. The answer key treats it as plain `converted`; holding it is the safer side.
- **An open price outlier holds the value out of L1 and totals**, even when its status is `confirmed`. Deccan's INR 228.70 contactor (a decimal slip) would otherwise win L1. Accept or Edit value releases it.
- **Line-level vs vendor-level freight.** Freight written on an item itself ("all fasteners Rs 4.20 per pc ... freight extra") flags each priced line; freight in the general terms (ex-works, CIF) is one vendor-level exception. Landed cost adds the freight estimate in both cases.
- **Term reading uses keyword rules over the vendor's own words** (ex-works, CIF, "to buyer's account", "not included", "above INR 10,00,000", "below list", "same rate as last PO"). Deterministic and listed in `lib/normalize/terms.ts`; no second LLM call.
- **Conditional discounts are never applied to unit prices.** Prakash's 2.5% over INR 10 lakh "total order value" could mean per PO or per contract; the exception states that the annual value clears the threshold and suggests asking. Scenarios (Phase 4) can model it.
- **"8% below list" with no list price** is `missing` plus `list_price_unknown` on each matched line; never a guessed list price.
- **"Same rate as last PO"** is `inferred` from the latest PO only where that PO was with this vendor; otherwise `missing` with `missing_line`.
- **Validity short means under 60 days.** The RFx asks for 90; 60 is the minimum that covers evaluation, negotiation and award. Deccan's 60 days is shown but not flagged.
- **Landed cost estimates:** duty 8.25% on imports (basic duty 7.5% plus 10% social welfare surcharge on it; IGST is creditable so excluded) and freight 2% where excluded. Editable on the Compare tab, stored in `rfx.terms.landed_estimates`, always labelled "estimate".
- **Gates never pass on an unclear answer.** Yes or no must be clear, evidence must be present where the rule asks, and a gate applies only to categories the vendor quoted (gate 5) or when alternates are offered (gate 6). Deccan fails on gate 4 ("no"); gates 5 and 6 show unknown with the vendor's words, which the answer key lists as fails. The overall result matches.
- **`questionnaire_unanswered` fires when an applicable gate question has no answer at all**, not for partial answers (those show in the Questionnaire tab).
- **Buyer decisions are the record.** Accept and Edit value are stored on the exception (`status`, `resolution`) and re-applied on every recompute; a decided exception is never deleted or auto-resolved, even when its rule stops firing (an edited value clears its own outlier). Edit value and Ignore require a reason. Reopen undoes a decision. Every action writes `audit_log`.
- **Severity:** red for values that could mislead a total (outlier, unapproved alternate, conflicting values, low-confidence read, ambiguous unit); amber for anything needing a buyer or vendor follow-up; info for currency conversion and alternates offered.
- **PDF source view** embeds the stored PDF at the cited page with the quoted text shown highlighted beside it, rather than drawing a highlight on the rendered page (that needs a PDF renderer; noted for Phase 6 if time allows).

## Phase 4

- **The model never does arithmetic.** Tools return money as display strings ("INR 3.67 Cr"); differences between scenarios come from `run_scenario(compare_to_scenario_id)`; sensitivity returns the change itself. The eval fails any answer with a raw unformatted amount. The first run showed why: the model converted rupees to crore itself and subtracted two totals.
- **Analyst `max_tokens` is 4,000, not the spec's 2,000.** Thinking counts toward the limit and the award note in question 10 runs about 1,200 output tokens. Billed per token used; typical answers use 400 to 1,400.
- **Analyst thinking: adaptive at medium effort, with the server-side refusal fallback**, same as extraction. History inside one answer is append-only (assistant turns go back unchanged); earlier answers are sent as plain text plus a one-line record of their tool calls, so follow-ups can reuse a scenario id.
- **Answer cache:** key = prompt version + model + conversation so far + a hash of every normalized value, exception decision and FX/landed parameter. A hit re-runs the recorded tool calls, so tables, charts and saved scenarios come from the current database. Any data change misses the cache.
- **Scenario ids are derived from parameters and data version,** so a replayed answer points at the same saved scenario, and re-running the same scenario upserts rather than duplicating.
- **Split heuristic:** start from L1, then repeatedly move the line with the lowest extra cost per rupee moved off the vendor above the cap, to the cheapest alternative that stays under the cap. Deterministic, explained move by move, not guaranteed optimal; when no move fits it reports the closest split found. With two qualified vendors a strict 50% cap is infeasible (closest is 50.91% / 49.09%), and the Analyst says so.
- **Single-vendor options are ranked by lines covered, then total,** and the answer warns that totals covering different lines are not comparable.
- **Spend trend uses PO history only.** "Savings this quarter vs last" = this quarter's quantities at last quarter's prices minus actual (negative when prices rose). Margin impact is savings as % of spend; INR margin is declined because company revenue is not in the data. Concentration is top-vendor share.
- **`get_source` takes vendor and line, not a `normalized_quote_id`.** Normalized rows are rebuilt on every recompute, so their ids are not stable across a conversation; vendor plus line is.
- **Award memo PDF and full clarification emails are Phase 5.** The export tool says so, and `draft_clarification` returns the vendor's own open questions grouped by issue, built only from that vendor's exceptions (an outlier is described without the other vendors' prices).
- **Sensitivity deltas are relative** (FX +3% means 84.50 to 87.035; duty +25% means 8.25% to 10.31%), stated in every result.

## Out of scope (logged, not built)

- Attribute governance, taxonomy management, digital asset management (item master is a lightweight buyer catalog, not a PIM).
- Should-cost modelling, autonomous negotiation, ERP PO push, real email / WhatsApp sending, multi-tenant auth.
