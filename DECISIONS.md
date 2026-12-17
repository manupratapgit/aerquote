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
- **Award memo PDF and full clarification emails came in Phase 5** (see below). In Phase 4 `draft_clarification` returned the vendor's own open questions grouped by issue, built only from that vendor's exceptions (an outlier is described without the other vendors' prices).
- **Sensitivity deltas are relative** (FX +3% means 84.50 to 87.035; duty +25% means 8.25% to 10.31%), stated in every result.

## Phase 5

- **Confidentiality by construction, then checked.** Clarification questions never reuse exception messages; they are written from per-type wording, RFx line data and the vendor's own quoted values. The model sees only that payload. `findLeaks` then rejects any other vendor's name (full and distinctive short form), short code, quoted price (raw or normalized), PO price with another vendor, and words like median, L1, other vendors, benchmark. Numbers that appear in the RFx's own item text (bearing 6305, 230 V) are allowed, since every vendor has that text. Buyer edits are checked the same way before save and approve.
- **Template fallback, said out loud.** If the model is unavailable, over budget, leaks, drops a line or uses an em dash, the deterministic template is used and the reason is shown on the draft. The email still gets sent; nothing is faked.
- **Clarification drafts include "asked" exceptions** (marked from the Exceptions tab) as well as open ones, so marking an exception "Ask vendor" puts it in the next email. Sending marks the included open ones as asked.
- **An asked outlier stays held out of totals.** Sending the question does not make a 10x price countable; the reply or a buyer decision does.
- **Asked exceptions that stop firing after a recompute are marked resolved** ("cleared by the vendor's reply") and kept as a record. Open ones that stop firing are still removed; accepted and edited ones are still never touched.
- **A reply supersedes, it does not conflict.** Files linked to a clarification (`vendor_files.reply_to_draft`) win over earlier files for the same line, with a note naming the replaced value. Two ordinary files that disagree are still a conflict.
- **Award = scenario re-run on current data + overrides.** Overrides may only pick a vendor with a countable price on that line; a reason is required; picking a vendor outside the scenario's eligible set (for example a failed quality gate) is allowed but raised as a red risk. Approving freezes a snapshot so the approved memo never changes later; draft memos use current data.
- **Single-source means only one vendor has a countable price for the line** (any make), measured on the award, and reported as count, value and share.
- **The award memo is deterministic.** Every sentence is a template over computed values. Spending model tokens on prose here would add risk (numbers restated by a model) and no information.
- **Award codes** are `AWD-26-1001` onward. Re-approving withdraws the previous approved award for that RFx.
- **RFx Studio intake is scripted, edits are not.** The intake questions and line proposals are deterministic (item master by category, last RFx quantities). Only free-text edits call the model, and only to propose add/update/remove operations that `applyOps` validates: unknown item codes and units that are not the item's base unit or pack labels are rejected and reported.
- **Studio state lives in the browser until "Send to vendors"**, which creates the RFx in one go. A half-built RFQ is not stored; acceptable for a prototype, noted.
- **Sending is stubbed everywhere** (clarifications, invitations, award letters): rows in `outbox`, nothing leaves the app.
- **Today's token budget ran out during the build** (401,189 of 400,000), so the live Haiku paths (clarification polish, co-pilot edits) and live reading of a pasted reply were verified only for their budget fallback. They need a live check after the daily reset or a higher `DAILY_TOKEN_BUDGET`.

## Phase 6

- **The extraction prompt was not touched.** Changing it bumps the prompt version and invalidates the cache, which would re-bill every demo file. Hardening sits around the model call: free byte checks before it, a deterministic "not a quote" check after it.
- **Photo thresholds were set against the real demo photo,** not guessed: sharpness 35.5 for the phone photo, 3.0 for a 4 px blur, mean 10.7 for a dark copy. Thresholds (sharpness 5, mean 25, stdev 6) leave a wide margin on both sides. A borderline photo still goes to the model, whose own rule is to return null for any unclear digit.
- **"Not a quote" is a review state, not a rejection.** A file with nothing priced, no terms and no answers, or whose entries map to no line, is kept and flagged; the buyer decides.
- **A failed live re-read keeps the earlier reading.** API down, rate limit or budget: the file stays "Extracted" on its last good reading and the error is shown beside it.
- **Overview summary is computed and says so.** The reference calls the card "AI Summary"; ours is a template over the qualified L1 scenario, labelled "Computed from normalized quotes, not written by a model", with a link to ask the Analyst. Paying for a model to restate four numbers adds risk and no information.
- **Reset demo keeps what was read** (files, extracted items, mappings) and every cache, so a reset costs nothing and the Analyst's recorded answers replay again. Mapping decisions are kept too; re-running mapping is a separate step.
- **Buyer and seller pages are separate route groups** (`app/(buyer)`, `app/(seller)`), so the seller page cannot render buyer navigation, names or the RFQ list.
- **Vendors are told about file problems only** (unreadable, wrong format), phrased for them. Budget, mapping or exception details stay with the buyer.
- **Unknown RFQ codes show the not-found page with HTTP 200,** because the loading skeleton starts streaming before the check runs. Accepted for a prototype; the page itself is correct.
- **`next build` can run beside `next dev`** by building into `NEXT_DIST_DIR=.next-build`.

- **Budget day and limits.** The daily token window starts at midnight Asia/Kolkata on every server (Vercel runs in UTC, so local midnight would have reset at 05:30 IST). The deployed demo runs at 300,000 tokens a day, which covers about ten fresh Analyst questions plus re-reading a file or two, while replays stay free; local build and testing used 800,000. An unset value falls back to 300,000.

## AerSell and vendor replies (scope change)

- **AerSell is in scope, minimal, as part of clarifications.** It shows a vendor its own open questions, takes a reply in any format and shows the award outcome. No vendor accounts, no quote builder, no messaging thread.
- **AerSell shows the vendor's open questions directly, without waiting for the buyer to send an email.** The wording is the same fixed, vendor-safe wording as the clarification emails, built from exception type, line and the vendor's own quoted value. Exception messages are never shown (they can name other vendors, the incumbent or the median).
- **Three question states.** Resolved: the reply made the exception stop firing (closed automatically, audited). Answered, buyer reviewing: the reply carried something of the right kind (a duty term for a duty question, a price for that line) but the exception still applies, like duty still excluded. Open: nothing yet. "Answered" never closes anything; the buyer decides.
- **Latest version wins only for replies.** A reply (linked to a clarification, or sent on AerSell) supersedes earlier values field by field. Two original files that disagree stay a conflict, as before; the planted V3 lead-time conflict still fires until Deccan answers.
- **"Not supplied" counts only in a reply.** In an original quote the same words leave the line flagged as missing, because the buyer still has a coverage gap to act on; in a reply it is the answer to "quote or confirm you will not".
- **Stated freight replaces the estimate only as a percentage.** A flat amount per consignment cannot be spread over unit prices without guessing order sizes, so it stays an open freight question.
- **A reply maps only its own items.** Re-mapping the vendor's whole history on every reply cost tokens and, in testing, let the model re-read V5's original "rest: same rate as last PO" onto the fastener lines. Earlier mappings are left exactly as they were.
- **Questionnaire history.** One answer row per vendor and question is kept; a reply's answer replaces it and carries the earlier answer inside `source.supersedes`. Reset demo restores those earlier answers.
- **Award outcome view.** `award_outcomes` (migration 20261218000000) gives one row per vendor per award, so the vendor page reads only its own row and never loads the snapshot, which holds every vendor's allocation.
- **Sample replies are files, not seed data.** They live in `data/demo/replies/` and enter the system only when submitted, so the demo starts from the original seven files.
- **The sell token is the only credential**, as in a magic link. A production version would add expiry and per-RFQ tokens.

## Phase 7

- **One database for local and deployed.** The deployment uses the same Supabase project, so the extraction, mapping, clarification and Analyst caches built while testing replay on Vercel at zero tokens. Reset demo works the same on both. A reviewer's actions on the deployment change the same demo data; Reset demo puts it back.
- **Everything behind the gate, AerSell too.** A vendor's link would normally be its own credential; for this demo there is one audience, and gating every route also protects the token budget from anyone who finds a link.
- **Gate cookie is a hash of the password,** compared in constant time, with a short delay on each attempt. No rate limiter or user accounts: a prototype with one shared password.
- **Budget 300,000 tokens a day on Vercel,** resetting at midnight IST. Cached replays cost nothing; the budget covers roughly ten fresh Analyst questions and a few new files.
- **4 MB browser upload limit on Vercel.** The platform rejects request bodies over 4.5 MB before the app sees them; saying so in the browser beats an opaque platform error. The demo files are all well under it.
- **Region bom1 (Mumbai),** next to the Supabase project, to keep the many small queries per page fast.

- **The gate is off under `next dev`.** It applies to production builds (Vercel, `next start`) when `DEMO_PASSWORD` is set, so local testing never asks for the password that the deployment needs.
- **RFx Studio fix (found in deploy testing).** The co-pilot could only edit lines and the scope fields were read-only, so a buyer who typed instead of using the chips could not set the plant or add the questionnaire, and "send" got a reply claiming the RFQ was ready when it was not. Now: scope fields and the questionnaire can be set directly in the template; the co-pilot (prompt copilot.v2) can also set title, scope, due date and questionnaire, each value checked against the same option lists; the Send button is disabled with the missing items listed; and a request to send is answered by the app's own check, never by the model.

- **The buyer picks the vendors when sending a Studio RFQ** (all five pre-selected). The choice is stored in `rfx.terms.invited_vendor_ids` rather than a new table, since a list of ids on the RFQ is all that is needed; the seeded demo RFQ has no list and counts as sent to everyone. The header count, Vendors tab, Quote Inbox and dashboard replies use the list, and AerSell returns not-found to a vendor who was not invited, checked with count-only queries so other vendors' ids never reach a vendor's page.

- **"Per unit" on a litre or kg line is read as the RFx unit, as an assumption.** A vendor writing "Rs 1,000 per unit" for hydraulic oil almost always means per litre; refusing to read it left the line unpriced and asked a question the vendor could not make sense of. The value is held out of totals (status assumed) until the vendor confirms or the buyer accepts, and the vendor is asked "please confirm that your price of Rs 1,000 per unit is per litre". On a piece line, "unit" and "each" are pieces.
- **A reply that gives the value replaces the older file's flags** for that line ("price not readable" in v1 no longer stays open once v2 states the price).
- **UI sweep before deploy:** real previous/next RFQ pager (was a fixed "1 / 5"), notification bell counts open red exceptions and opens that RFQ's exceptions (was a fixed 3), More Actions menu with real exports, Workflow opens the timeline, Search opens the item master, tabs wrap instead of hiding Award, Overview says why nothing is countable when replies exist, responsive questionnaire cards and Studio chat.

- **A blanket "yes to all" does not settle a gate that needs a "no".** Q3 asks about NCLT proceedings or blacklisting; reading "All yes" as "yes, we have them" failed vendors who meant the opposite. Such a gate is now unknown, and AerSell asks the vendor to answer it on its own. A specific "yes" still fails.
- **Evidence gates need a named document or reference.** Free text such as "No certificate attached" or the blanket reply itself no longer counts as evidence. References like "certificate no. QMS/PB/2291" or "letter dated 02-Apr-2026" still do, so the seeded vendors V1 and V2 keep passing.
- **Exceptions closed by a vendor reply reopen if their rule fires again**, as a new question with a new time and an "exception_reopened" audit entry. Buyer decisions are never reopened.

## Out of scope (logged, not built)

- Attribute governance, taxonomy management, digital asset management (item master is a lightweight buyer catalog, not a PIM).
- Should-cost modelling, autonomous negotiation, ERP PO push, real email / WhatsApp sending, multi-tenant auth.

## Dynamic questionnaire (item 1)
- Questions come from a `question_library` table (12 standard plus 8 category-specific), keyed by a stable `key` so a question is never suggested twice.
- Suggestions follow the categories of the RFQ's lines, not the scope chips: the lines are what vendors quote on.
- Only yes/no and document questions can be gates; a yes/no gate must say which answer qualifies, a document gate always needs evidence.
- A suggested question whose category loses all its lines gets an amber note and a Remove button; nothing the buyer added is deleted automatically. An edited question counts as the buyer's and is never flagged.
- The questionnaire is optional. With no gate questions every vendor that replies passes the gate, so scenarios, Overview and the Analyst need no special case.
- The questionnaire is frozen once sent: the record only shows it, with the send date.
- Co-pilot prompt bumped to copilot.v3 with add/edit/remove question operations, checked by the same validation as the form; library keys must exist.

## AerSell questionnaire (item 2)
- A saved draft lives inside the answer row's source (`aersell_draft`), so the buyer's gates never read it and the email answer stays in force until the vendor submits. No new table.
- Submit allows blanks: a gate may not apply to what the vendor quoted (category or "only if alternates"), and the vendor cannot see that rule. The reply names the required questions left blank instead.
- A blank on submit leaves the buyer's existing answer alone; only filled answers are written.
- Newest answer wins. The replaced answer goes to the audit log and into the new row's `supersedes`, which Reset demo restores from. An email file read later only overrides an AerSell answer if the file arrived after it.
- Answers are open until the due date, and after it only while the buyer has a questionnaire question open to that vendor (the way a late answer is asked for). Never after award.
- A file question is Yes/No plus a document or a certificate number and date; a Yes without either is stored as partial.
- Uploaded certificates are stored as AerSell vendor files with status needs_review: for the buyer to look at, never sent to the model, and not requeued by db:reset.

## Award letters (item 8)
- Letters are generated on every approval and stored; they are marked sent (and logged in the outbox, nothing emailed) only when the buyer ticks notify.
- Regret letters go to invited vendors that quoted at least one line and won nothing. Invited vendors that never quoted get no letter.
- AerSell never loads the award snapshot (it holds every vendor). Each letter is stored with a JSON copy of that vendor's own letter data, which the vendor page reads.
- The letter's price column follows the award basis: "Unit price (INR, ex-GST)", or "Landed unit price" for a landed-cost award. GST is stated as extra.
- Terms the RFQ did not record (delivery plan on RFQ-0142) read "As per the RFQ"; nothing is invented.
- "Viewed" is set the first time the vendor downloads the letter from AerSell, not when the page loads.
- Acknowledgement records the typed name once; a regret letter needs none.

## Scenario strategies (item 7)
- Five named strategies: Cost saving (l1_per_line), Fastest delivery (least_lead_time), Consolidation, Risk spread (split), Single vendor.
- Fastest delivery: per line the shortest stated lead time, ties to the lower price. A line where no allowed quote states a lead time goes to the lowest price and is listed as "no lead time stated".
- The premium of Fastest delivery and Consolidation is measured against the lowest price on the same lines they cover, so a scenario covering fewer lines is not shown as cheaper.
- Consolidation tries every set of up to N eligible vendors (N from 1 to 5), at most 5,000 sets, and says when it stops there. The set covering the most lines wins, then the lowest total. A share cap uses the same moves as Risk spread; if no set can meet it, the cheapest set is shown, marked as not meeting the cap.
- Average lead time is a simple mean over awarded lines with a stated lead time, not weighted by value; lines without one are listed apart.
- Scenarios saved before lead times were tracked show "re-run" in the comparison strip rather than a guessed figure.
- Analyst prompt bumped to analyst.v3; two eval checks added (fastest delivery within 10% of L1 among qualified vendors; consolidate to 2 vendors). The eval was not run: the prompt bump invalidates the answer cache, so a run spends tokens.

## Vendor directory and suggestions (items 3 and 4)
- The directory has 10 vendors: V1 to V5 (invited to RFQ-0142) and 5 more. A vendor can cover several categories. V9 is inactive (GST suspended) and V10 blacklisted; both are shown with the reason and cannot be selected, and Send refuses them on the server too.
- "Metro Industrial Traders", which existed only as a name on old POs, became V6, so all PO rows link to a vendor.
- V3 and V4 got a few POs in older quarters so all five test vendors have purchase history; every line's last PO (price and vendor) is unchanged, so the demo figures do not move.
- RFQ-0142 now stores its invite list (V1 to V5). Recompute, the Analyst context and the scenario vendor list use the invite list, so the five new vendors never appear on 0142.
- Suggestion score out of 100: category coverage 40, spend in the RFQ's categories over the last 4 quarters weighted 1, 0.75, 0.5, 0.25 by quarter and scaled to the highest (30), past RFQ replies and gates (20), last PO supplier share of the lines (10). No LLM.
- "Past RFQ behaviour" uses whether the vendor replied and whether it failed a gate (stored gate results). Quote ranks are not used and never shown.
- A vendor with no RFQ history gets 0 of the 20 behaviour points: the score counts evidence, not potential.
- Excluded from suggestions: inactive, blacklisted, or failed the gates on both of its last two RFQs.
- "Suggested" is the top 6 eligible vendors that cover at least one of the RFQ's categories; Select suggested adds them.
- Search, scoring and paging run on the server; the browser gets one page of 20 and the vendors already selected.
- The suggestion and the final selection (with which picks came from suggestions) are written to the audit log on Send.
- db:reset now also sets awarded RFQs back to in progress, since it clears the awards.
- AerSell shows a questionnaire question as "Answered, buyer reviewing" only when the vendor's reply answered every question it names, not when any answer arrived.
- A discount with no minimum order is still not applied to prices; the vendor is asked whether unit prices already include it or for net prices, instead of the per-PO or per-contract threshold question.
- "Prices are firm" or "no escalation" is not an escalation clause, and neither is an exchange rate given for reference.
- Lead times conflict only when two different values cover the same scope; "21 days for lines 1 and 2, 30 days for line 4" is not a conflict.
- A discount's minimum order counts as stated in any currency (USD included); the threshold itself is only compared when it is in INR. A withdrawn discount is not a discount.
- "Inclusive of customs duty" and DDP prices count as duty included.
- Lead times and validity in weeks or months are read as days (1 week = 7, 1 month = 30). "Ex-stock" or "immediate" with no number is 0 days.
- Each line gets the lead time whose scope names it (line numbers first, then the kind of item for its category); otherwise an unscoped one; otherwise the vendor's first. Text after "except" is not a match.
- AerSell questionnaire: Submit is the main action and sends every answer and file at once; Save draft is optional and only keeps unfinished answers.
- Compare groups lines by category in a fixed order and then lists any other category, so no line is left out.
- Buyers preview a vendor's images and PDFs in place (Quote Inbox and questionnaire evidence) through /api/files/[id]; other file types download. Files are served from storage, behind the demo gate.
- Vendor profiles: library questions are "company" (GST, MCA, NCLT or blacklist, ISO 9001, MSME, ESG, authorized dealer) or "rfq" (everything else, including on-time delivery %, which the brief did not list). An RFQ question is linked to the library by its exact text, so a question the buyer reworded is never filled from a profile.
- A valid profile answer is shown collapsed on AerSell; it reaches the buyer and the gates only when the vendor confirms it (Confirm all profile answers, or Submit). Until then the gate stays unknown, so gates are scored the same way as before.
- For a company question an answer already given for this RFQ (form or quote) wins over the profile; then a saved draft; then the profile. An expired answer is shown open and empty with a note, never prefilled.
- A company answer typed on AerSell updates the vendor's profile, valid for one year from that day. A profile answer that is only confirmed does not extend its own validity.
- The authorized-dealer profile answer lists brands. It is reused only if it covers every brand the vendor quoted in that question's categories (before a quote: the RFQ's makes). A yes adds this RFQ's brands; a no leaves the profile alone, since it is a no for these brands only.
- AerSell shows only the questions that apply, with the same rule as the gates: category questions for the categories the vendor quoted (before a quote: the RFQ's categories), "only if alternates" questions only after an alternate. The buyer tab shows the rest as "Does not apply" (n/a, never a fail). Gate questions come first.
- The AerSell header estimate is rough: 1 minute per yes/no or number, 2 per text answer, 3 per document, plus 1 to confirm prefilled answers.
- An answer read from the vendor's quote is prefilled with "From your quote of <date>, please confirm"; Confirm sends that one answer as an AerSell answer that names the file it came from.
- Demo vendor profiles are read from V1's and V2's own RFQ-0142 files (V1_Kaveri_Quote.xlsx, V2_Prakash_Quotation.pdf), not typed in: each company answer as the file gave it, valid one year from the day the file arrived; dealer brands are the makes the answer names (V1: SKF, Schneider, L&T; V2: SKF). One demo setting: V2's ISO 9001 profile answer is marked expired on 30 Nov 2026. None for V3 to V5. npm run ingest and Reset demo rebuild them; an AerSell answer given later updates them until the next reset.
- Before a vendor prices any line, the buyer Questionnaire tab and the gate scorer use the RFQ's categories, as AerSell does, so a question the vendor is asked never shows as n/a. Once they price lines, only the quoted categories count.
- Evidence that is already a sentence or a file name ("ISO9001_Kaveri_2025.pdf") is passed on as written; only a bare reference gets the "Certificate number" label.
- Quote Inbox vendor review keeps its table (entries needing a decision first). Improvements in place: a header with "X to review · Y matched · Z not on RFx" and "Confirm all exact matches"; match reasons in words (Exact code, Part number, Description (78% similar), AI suggestion), with no percentage on exact matches; read confidence only as a "Hard to read" tag below 0.8; a View source icon; the vendor's raw words only when they say more than the parsed fields; GST written the same on every line of a file shown once in the terms card; and an amber note under the mapped line when the unit or make differs from the RFx line, with its consequence ("will convert to INR 183.50 per piece", "not an approved alternate").
- A unit differs when it reads to a different base quantity ("box of 100" against "piece"); "Nos" and "piece" are the same. "L&T" and "L&T (Lauritz Knudsen)" are the same make.
- "Confirm all exact matches" confirms only automatic buyer-code, saved-alias and full part-number matches (score 1) on entries that need no review: not hard to read, no alternate, no unit or make difference, no open suggestion. The server works out the set itself; it never takes ids from the page. One audit_log row per confirmed mapping.
- View source opens the file where the entry was read: spreadsheet cells around the cell, email or Word lines around the line or paragraph holding the quoted words, a PDF at its page, a photo whole with the region named.
- Buyer Questionnaire tab: each answer shows where it came from in one line (Document, Email, WhatsApp, AerSell form or Vendor profile, with the day); the file name, validity and time are on hover. Gate results show a short reason ("Needs \"yes\"", "Not a clear yes or no", "No document or reference") with the full reason on hover, in the cells and in the vendor cards. Columns have fixed widths and the question column stays in place when the table scrolls sideways.
- RFx Studio: once an RFQ is sent, the template turns read-only (every field and button is disabled, and edits are refused in code), the co-pilot stops taking changes, and a note links to the sent RFQ and to a new, empty Studio. Sending stores the RFQ, so edits made afterwards would never reach it.
- AerSell: one send per page. "Send quotation" sends the questionnaire answers and the quote (a file and/or a message) together; above it, the page lists what is missing (no quote added, gate questions left blank) without blocking the send. Save draft and the one-click Confirm buttons stay. An answer already sent and unchanged is not written again, so sending a revised quote later adds no "replaces an earlier answer" entries and no extra recompute.
- Vendor names on decision screens: the engines, saved scenarios and exports keep vendor codes (V1, V2...), and the pages show names with them. Scenarios, the award workspace, the RFQ overview summary, the Exceptions vendor filter and the award memo PDF name every vendor; engine sentences ("Line 7: V2 to V1") are shown as "Line 7: Prakash Bearings & Transmission (V2) to Kaveri Industrial Supplies (V1)". Display only (lib/vendor-names.ts); nothing stored changes. The scenario CSV gains a vendor_name column at the end, so existing columns keep their order.
- Navigation: the Modules menu lists modules only (Dashboard, RFx Studio, Item master); RFQs are reached from the Dashboard and the RFQ arrows. The RFQ header's Workflow button and the floating Analyst button are removed; the Analyst stays in the top bar and as Chat on each RFQ.
- One Analyst across AerQuote. Every RFQ tool takes an rfq code; opened from an RFQ (Chat), that RFQ is the default and the answer says so; opened from the top bar, the model calls list_rfqs and answers per RFQ or asks which. New tools: list_rfqs (status, replies, open exceptions, approved award per RFQ), search_items (item master with last PO and the RFQs that include the item) and list_vendors (directory with status and invitations). Conversations are stored without an RFQ (chat_messages.rfx_id null, the opening RFQ kept as focus), so no migration; earlier RFQ-0142-only chats stay in the database but are not listed. The answer cache key covers every RFQ's data version and the prompt is now analyst.v4, so earlier cached answers are not reused.
- Analyst starter tiles: four that each work on their own (RFQ status, quality gates, cheapest qualified award, lines with no qualified quote). Follow-up questions ("Same, but...", sensitivity, "this recommendation") were dropped from the tiles because they need an earlier answer; they still work when typed.
- Analyst opens on a new chat. Earlier chats are listed in a sidebar (newest first, titled by the first question, with the date, number of questions and the RFQ it was opened from); ?c=<id> opens one. A new chat takes its own address after the first answer, so reloading keeps it.
- **Exception counts wording:** the Comparison vendor header and the RFQ top bar say "N to fix" (red) and "N follow-ups" (amber) instead of "red" and "amber". The colours stay. Each Comparison badge links to Exceptions filtered to that vendor, and its tooltip says what counts.
- **Exception source:** each exception on the Exceptions screen shows where it was raised from, with the same file · place, quoted words and View source as the mapping screen. Nothing new is stored: a line exception follows its normalized quote to the extracted entries, a whole-quote one to the stated term (freight, duty, validity, escalation, discount, lead time), a questionnaire one to the answers it names. A missing line says which files were checked. The screen also says "to fix" and "follow-ups" in place of red and amber.
- **Scenarios after cross-RFQ Analyst:** the Scenarios tab runs the same tools as the Analyst, which now need an RFQ. Its server actions pass their own RFQ as the focus, so Run scenario and sensitivity work again.
- **PDF fonts on Vercel:** pdfkit now loads its standard fonts (Helvetica and others) from js/standard-fonts at runtime. Vercel left that folder out, so the award memo and any PDF made on AerSell failed live while working locally. next.config adds it to outputFileTracingIncludes.
- **Letters that failed at approval:** approval keeps the award even if its letters fail (logged as award_letters_failed). The Award page now says so, shows the reason, and offers "Create letters now", which issues them from the frozen snapshot with the notify choice made at approval, and refuses if letters already exist. Used once for AWD-26-1002, whose letters failed on the PDF font bug.
- **Repo hygiene for review:** the Analyst prompt file is named analyst.v4.ts to match its PROMPT_VERSION. The unused Playwright script and package are removed (end-to-end checks are the manual list in docs/TEST_CASES.md). GitHub Actions runs typecheck, lint and unit tests on every push; it needs no secrets because no test calls the API or the database.
- **Close at award:** approving an award closes every exception still open or asked of a vendor as accepted, with the reason "Closed at award <code>" and one audit_log row each (action exception_closed_at_award, with the earlier status). The award snapshot is frozen before this, so its risk list still shows what was unresolved at approval. The memo counts these as "closed as accepted at award", apart from exceptions the buyer accepted one by one. The approve dialog says it will happen. Reset demo reopens them like any decision. RFQ-0147 (AWD-26-1002), approved before this rule, was closed the same way by hand.

- Vercel Web Analytics: `<Analytics />` from `@vercel/analytics/next` in the root layout. It is cookieless and records page views only (no custom events, no form values). It only collects on Vercel deployments once Web Analytics is enabled for the project in the Vercel dashboard; local dev sends nothing.
