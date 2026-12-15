# AerQuote

AerQuote is the buyer app of a prototype AI sourcing co-pilot. A category buyer issues an MRO RFx to five vendors; vendors reply however they like (messy Excel, letterhead PDF, Word paragraphs, a phone photo of a rate card, a one-line email). AerQuote reads every reply, maps it to RFx lines, normalizes units, packs, currency and tax, and shows one side-by-side comparison where every number links to its source and carries a confidence state. Gaps become exceptions and vendor clarification drafts. **Analyst**, the built-in assistant, answers plain-language questions with tool-computed numbers, charts and exports, through to an award memo. **AerSell** is the vendor-side reply page.

> AerQuote is a prototype built for a product assignment. Companies and data are fictional except public manufacturer part numbers.

## Run locally

```bash
npm install
cp .env.example .env.local      # then fill in the values
npm run test:models             # one 10-token call per model; stops if an ID is rejected
npx supabase link --project-ref <ref>
npm run db:push                 # applies supabase/migrations
npm run dataset                 # writes the demo vendor files into data/demo/
npm run db:seed                 # loads items, vendors, the RFx, PO history; uploads vendor files
npm run dev                     # http://localhost:3000
```

## Env vars

| Var | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | API key |
| `ANTHROPIC_MODEL_EXTRACT` / `_CHAT` / `_LIGHT` | Model per role (Sonnet 5.5 / Sonnet 5.5 / Haiku 5.5) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_PASSWORD` | Supabase project (Mumbai) |
| `DEMO_MODE` | `cache_first` (default, zero API calls when cached) or `live` |
| `DAILY_TOKEN_BUDGET` | Hard daily cap checked before every LLM call. `.env.example` and Vercel use **300000** for the demo; local build and testing used 800000. The day resets at midnight Asia/Kolkata (IST), not UTC. Fresh input, output and cache-write tokens count; cache reads do not. Settings menu shows "Tokens today: used / limit" from `llm_usage`. |
| `FX_USD_INR`, `FX_RATE_DATE` | Locked FX rate shown wherever USD is converted |
| `DEMO_PASSWORD` | Password gate on the deployed demo. Empty means no gate (local development). |
| `NEXT_PUBLIC_UPLOAD_LIMIT_MB` | Largest file the browser sends. Unset locally (20 MB); 4 on Vercel, which caps request bodies at 4.5 MB. |

## Scripts

`dev`, `build`, `lint`, `test` (Vitest, never calls the API), `test:e2e` (Playwright), `test:models`, `dataset` (regenerates `data/demo/`), `db:push`, `db:seed` (idempotent), `db:reset` (wipes derived tables, requeues vendor files, keeps `extraction_cache` and `llm_usage`), `ingest` (reads vendor files through the same pipeline as the Quote Inbox; `-- V3` for one vendor, `-- --live` to force fresh calls), `eval:extract` (accuracy report vs ground truth, writes `docs/EXTRACTION_REPORT.md`), `fixtures` (saves the latest extractions to `data/fixtures/`), `usage` (today's tokens and cost), `recompute` (rebuilds normalized quotes, gates and exceptions; no LLM), `eval:normalize` (normalization and exceptions vs the answer key, writes `docs/NORMALIZATION_REPORT.md`; no LLM), `eval:analyst` (the 10 demo questions as one conversation, checks tool calls and parameters, writes `docs/ANALYST_REPORT.md`; replays from cache at zero cost, `-- --live` to re-ask).

## How a reply is read (Phase 2)

1. **Parse** (`lib/ingest/parse.ts`): xlsx becomes a grid with cell addresses and merged ranges, docx numbered paragraphs, email numbered lines; PDF goes as a document block, photos downscaled to 1600 px.
2. **Read** (`lib/llm/prompts/extract.v1.ts`): one Sonnet call per file with the RFx line list as prompt-cached context. The model records items, terms and questionnaire answers exactly as written, each with a source pointer, a confidence and a reason below 0.8. Zod validates; one retry; then "Needs review".
3. **Cache** (`extraction_cache`): key = sha256(file) + prompt version + model. With `DEMO_MODE=cache_first` a file already read costs zero tokens; "Re-extract live" forces a call.
4. **Map** (`lib/mapping/`): buyer code, normalized part number, saved alias, fuzzy description; whatever is left (group statements like "all fasteners", bundles, vague text) goes to one Haiku call per vendor. Below 0.85 goes to review. A buyer confirmation saves an alias so the next run maps it automatically.

First full read of all 7 files cost about $0.45. Result: [docs/EXTRACTION_REPORT.md](docs/EXTRACTION_REPORT.md), 0 wrong-and-unflagged prices out of 150 vendor-line cells.

## How quotes become comparable (Phase 3)

No LLM in this step. Pure functions, unit tested; same inputs always give the same numbers.

1. **Normalize** (`lib/normalize/`): each vendor price becomes INR ex-GST per RFx unit. Units resolve from the quote, then the item master, then a standard container size (an assumption). USD converts at `FX_USD_INR` with the rate date. Every value carries readable steps, e.g. "INR 905 per box of 200 / 200 = INR 4.53 per piece".
2. **Status and trust**: confirmed, converted, inferred, assumed, conflicting, low_confidence, missing, accepted_by_buyer. Only confirmed, converted and accepted_by_buyer enter totals, and an open price outlier is held out too. Every total states its coverage.
3. **Exceptions** (`lib/exceptions/`): 18 types, red, amber or info, each with a message and a suggested action. Outlier rule: below 40% or above 250% of the median of all genuine-make quotes when 3 or more vendors priced the line, else the last PO price.
4. **Gates**: each gate question's rule is checked against the vendor's answer; unclear means unknown, never pass.
5. **Screens**: Compare (grid by category, vendor headers, L1, last PO, ex-GST or landed, like-for-like or with alternates, cell drawer with the source in the file, steps, exceptions and audit), Exceptions (by vendor and severity; Accept, Edit value, Ask vendor, Ignore with reason, Reopen), Questionnaire (vendors by questions with evidence and gate results).

Result: [docs/NORMALIZATION_REPORT.md](docs/NORMALIZATION_REPORT.md). 147 of 150 vendor-line cells match the answer key exactly, the other 3 are held out of totals for the buyer, 0 wrong; all 104 planted exceptions are raised; all 5 gate results match.

## Analyst and scenarios (Phase 4)

The Analyst is Sonnet with 11 tools (`lib/analyst/tools.ts`): comparison, questionnaire, run_scenario, sensitivity, spend trend, exceptions, source, show_table, make_chart, export, clarification questions. Every number comes from a tool; tools return money as ready-formatted strings so the model never converts or subtracts. Scenarios (`lib/scenarios/engine.ts`, unit tested) allocate only countable values: L1 per line, single vendor (ranked by coverage, then total) or split with a share cap and minimum vendors, reporting each move and its cost, and saying when a constraint cannot be met.

Each answer shows text, optional table and chart, export buttons, and "How this was calculated" with every tool call and its parameters. The Scenarios tab runs the same tool code.

Cost: about INR 1 to 2 per question (2 to 3 model calls, 10 to 25k input tokens mostly prompt-cached). With `DEMO_MODE=cache_first` a repeated question on unchanged data replays the recorded answer and re-runs its tool calls on current data, for 0 tokens. Result: [docs/ANALYST_REPORT.md](docs/ANALYST_REPORT.md), 33 of 33 checks. Script: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## Clarifications, Award and RFx Studio (Phase 5)

**Clarification emails** (Exceptions tab, "Clarification emails"): one email per vendor from that vendor's own open exceptions. Exception messages are never copied, because they are buyer-internal (an outlier names the median of other vendors' prices; a missing line can name the incumbent). Questions are built from fixed wording per exception type, the RFx line data and the vendor's own quoted values (`lib/clarify/build.ts`). Haiku polishes the email from that payload only; a leak check then looks for any other vendor's name, code or price and for comparison words, and checks every line asked about is still there. If anything fails, or the model is unavailable or over budget, the deterministic template is used and the screen says why. The buyer edits (re-checked on save), approves and sends; sending is a stub that logs to `outbox` and marks the questions "asked". An outlier stays held out of totals while asked. Confidentiality: `tests/clarify.test.ts` and `npm run eval:clarify` on the real data ([docs/CLARIFY_REPORT.md](docs/CLARIFY_REPORT.md), 5 of 5 vendors pass).

**Simulate vendor reply:** paste the vendor's answer; it is stored as their next file version (email channel, linked to the clarification) and goes through the same extraction, mapping and recompute as any file. A price in a reply supersedes the earlier file's price (with a note) instead of being flagged as a conflict; asked exceptions that stop firing are marked resolved.

**Award tab:** pick a saved scenario; it is re-run on current data. Allocation by vendor and line, savings vs last PO, risks (single-source share, vendor concentration, unresolved exceptions, alternates, conditional discounts, FX exposure, lines without an award, awards outside the scenario's eligible vendors). Change any line's vendor to another countable price with a mandatory reason; totals recompute in TypeScript (`lib/award/award.ts`, unit tested; with no overrides the award equals its scenario to the paisa). "Approve award" freezes a snapshot (`awards`), sets the RFx to Awarded, logs stubbed award letters and the audit entry. The **award memo PDF** (`/api/export/award-memo`) has recommendation, rationale with every override and reason, savings, assumptions, open risks, audit summary, value to each seller and a source appendix (file and cell or page for every awarded price). It is written deterministically; no model writes the memo. The Analyst's `export award_memo_pdf` returns the approved memo, or a draft memo for a scenario.

**RFx Studio** (`/rfq/new`): co-pilot on the left, template on the right. Intake questions with chips and Skip (category, plant, contract type, delivery plan), lines proposed from the item master with last year's quantities, missing-field checks (quantity, unit), a note on lines without approved alternates, the standard questionnaire filtered by category and the terms. "Start from RFQ-MRO-26-0142" preloads the demo RFx. Free-text edits ("add 100 litres of gear oil", "line 3 qty 400") are one Haiku call that returns operations; every operation is validated against the item master (`lib/studio/studio.ts`), so no part number can be invented. The table is directly editable too. "Send to vendors" creates the RFx, lines and questionnaire, sets status Sent and logs 5 invitations with each vendor's AerSell link (the AerSell page itself is Phase 6 stretch).

`npm run demo:clean` undoes Phase 5 buyer activity (awards, outbox, drafts, simulated replies, Studio RFxs, "asked" statuses) without re-reading any file.

## Hardening and AerSell (Phase 6)

**Bad files never reach the model.** `lib/ingest/precheck.ts` checks the bytes first, for free: empty, over 20 MB, unsupported or old formats (.xls, .doc, .exe), a PDF without a PDF header, password-protected or over 100 pages, an .xlsx or .docx that is not a zip, binary data posing as text, and photos that are too small, blank, too dark, overexposed or too blurred (sharpness measured with a Laplacian filter; the demo photo scores 35.5, a blurred copy 3.0, the threshold is 5). Each gives a reason the buyer can act on. After a successful read, a file with no prices, terms or answers, or whose entries match no RFx line, goes to "Needs review" as possibly not a quote. Tests: `tests/precheck.test.ts`, `tests/not-a-quote.test.ts`.

**Claude down or over budget.** Every caller turns SDK errors into one plain sentence (`lib/llm/errors.ts`): unreachable, overloaded, rate limited, key rejected or budget reached. A failed live re-read keeps the earlier reading in use. Clarification emails fall back to the template, the co-pilot points to the table, and the Analyst says cached answers still work. The top bar shows "Live", or "Cached only" once the daily budget is used. Verified by pointing the SDK at a closed port.

**Upload** (Quote Inbox): the buyer can add any vendor file; it becomes the vendor's next version and goes through the same pipeline. Uploaded files and simulated replies can be removed; original replies cannot.

**Empty and loading states:** a data-driven dashboard (spend under evaluation, savings, open exceptions, days open or cycle days, every RFQ with replies and status), an Overview tab with qualified L1, savings, coverage, a computed summary (labelled as not written by a model) and the RFQ timeline, a Vendors tab (contact, invite, replies, lines priced, quality gate, AerSell link), skeleton loaders, an error page and a not-found page.

**Reset demo** (Settings menu, or `npm run demo:clean`): removes Studio RFQs, awards, emails, uploads and simulated replies, reopens every exception decision, deletes buyer scenarios and chats, and restores the RFx status and landed estimates. Nothing is read again; zero tokens.


## Vendor replies and AerSell

AerSell was moved into scope as a minimal seller side for clarifications. Three ways a vendor's answer comes in, all through the same ingestion:

- **Simulate vendor reply** (Clarification emails, on a sent email): pick the vendor, paste text or drop a file, choose email or WhatsApp. "Use sample reply" fills it from `data/demo/replies/` (generated by `npm run dataset:replies`; never loaded into the inbox on their own).
- **AerSell** (`/sell/<token>?rfq=CODE`, "Copy AerSell link" on the Vendors tab, one token per vendor): header with the vendor's name, RFQ ID and due date; "Your open questions" in plain language ("Line 19 (Schneider Electric LC1D18M7): please confirm your price per piece; you quoted INR 228.7 per piece"), each marked Open, Answered (buyer reviewing) or Resolved by your reply; a reply box for text and any file; after award, "Awarded: N lines, INR X" or "Not awarded this time".
- **Upload** in the Quote Inbox, for a file the buyer received elsewhere.

A reply is saved as the vendor's next version (v2, v3...) and read like any other file. Then, deterministically:

- **Latest version wins per field.** A reply's price for a line replaces the earlier price (the earlier value is kept in the conversion notes); a reply's lead time, freight or duty term replaces the same kind of term from earlier files; a reply's questionnaire answer replaces the earlier answer, which is kept inside the new row. Without a reply, different values across files stay a conflict for the buyer.
- **Only the reply's own items are mapped.** The vendor's original quote is not re-mapped (that cost tokens and could change how the original was read).
- **"We do not supply this item"** in a reply answers a missing line: the line stays unquoted, with that note, and is no longer a question. **A stated freight percentage** replaces the buyer's freight estimate in landed cost ("Vendor-stated: + 1.5% freight").
- **What the reply answered closes automatically**: status resolved, audit entry `exception_resolved_by_reply` with "resolved by vendor reply v2".

With the samples: V5's reply gives net prices for the four SKF lines, declines line 17 and states freight at 1.5%, resolving 18 questions. V3's PDF (letter plus ISO 9001 certificate page) fixes the lead time at 15 days, which resolves the lead-time conflict, and turns Q4 into a pass with evidence. V4's text confirms duty is extra and gives HS codes; duty is still excluded, so that question shows as answered and stays with the buyer.

**Confidentiality.** The seller view is built by one pure function (`lib/sell/view.ts`) from this vendor's own exceptions (type, line, status; never the buyer-internal message), its own quoted values and its own award row. `tests/sell.test.ts` feeds it other vendors' names, prices, ranks and exception messages and checks none comes out. The loader selects only vendor-safe columns, because in development React sends every query result a server component awaits to the browser; the award outcome comes from the `award_outcomes` view, one row per vendor, so the award snapshot is never loaded. Seller pages use their own layout (no buyer navigation) and are not indexed. File problems (blank photo, wrong format) are told to the vendor in their terms; nothing else about the buyer's analysis is.

## Demo dataset

Buyer Narmada Auto Components (fictional), RFx `RFQ-MRO-26-0142`, 30 lines in 4 categories, about INR 3.7 Cr annual value at last PO prices. Generated deterministically by `scripts/dataset/` into `data/demo/`:

| File | Vendor | What it tests |
|---|---|---|
| `RFQ-MRO-26-0142_RFx_Template.xlsx` | (buyer) | The template every vendor ignores: Lines, Terms, Questionnaire tabs |
| `V1_Kaveri_Quote.xlsx` | Kaveri (incumbent) | Own item codes, 3 tabs, merged headers, subtotal rows mid-sheet, fasteners per box, bearings per pack of 10, a nut+washer "set" row |
| `V2_Prakash_Quotation.pdf` | Prakash | 3-page letterhead, 27 of 30 lines, 12% GST on belts (should be 18%), 30-day validity, steel escalation clause, 2.5% discount in a page-3 footnote |
| `V3_Deccan_Offer.docx` + `V3_cover_email.txt` | Deccan | Prices inside paragraphs, 3 non-approved NBC alternates, one price 10x too low, grease per kg, 15 days in the doc vs 7 days in the email |
| `V4_Lionsgate_RateCard.jpg` + `V4_email.txt` | Lionsgate (UAE) | Phone photo of a USD rate card, glare over two prices, one handwritten correction, CIF Nhava Sheva, duty excluded, 4 of 12 questions answered |
| `V5_email.txt` | Shree Ganesh | One line: flat Rs 4.20 for all fasteners, "SKF 8% below list", "rest same as last PO", freight extra |

`answer_key.json` holds the expected normalized price, status and exceptions per vendor and line. It is for evaluation only: `tests/answer-key-guard.test.ts` fails if anything under `app/`, `lib/` or `components/` references it.

The rate card is rendered from SVG and degraded to look photographed. For the most authentic demo, print it and replace it with a real phone photo.

## Deploy

Vercel, region `bom1` (Mumbai, next to the Supabase project), same Supabase database as local, so every cached extraction, mapping and Analyst answer replays on the deployment at zero tokens.

```bash
npx vercel login
npx vercel link
./scripts/vercel-env.sh        # copies app env vars from .env.local to Production and Preview, printing no value
npx vercel deploy --prod
```

Deploys go from the CLI only; the Vercel project is not connected to Git. Vercel blocks deploys whose latest commit author is not a Vercel account (this repo's commits use the Mac's default address), so the demo was deployed from a copy of the project without `.git`. `.vercelignore` keeps `.env*`, build output and local tooling out of every upload.

`scripts/vercel-env.sh` refuses to run without `DEMO_PASSWORD`, skips CLI-only secrets (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`), and sets `DAILY_TOKEN_BUDGET=300000` and `NEXT_PUBLIC_UPLOAD_LIMIT_MB=4` for the demo.

**Password gate** (`middleware.ts`, production builds only; `npm run dev` stays open): every page, API route and server action, AerSell included, redirects to `/gate` until the demo password is entered. The cookie holds a SHA-256 of the password, never the password, is httpOnly, and lasts 14 days; changing `DEMO_PASSWORD` signs everyone out.

**Limits on Vercel:** reading a file or answering an Analyst question can take up to 120 s (`maxDuration` on the routes and on pages whose server actions call Claude); uploads are capped at 4 MB by the browser because Vercel rejects request bodies over 4.5 MB.

## Unverified MPNs

Every other part number in the catalog was checked against a public manufacturer or distributor listing (`items.source_url`). These were not:

| Item | Part number | Why |
|---|---|---|
| NAC-FST-0201 | Unbrako 119351 (M8x25, 12.9) | Supplied in the build brief as a verified seed SKU. No public listing found for this code, so it is kept exactly as given. |
| NAC-PTR-0108 | Fenner Taper Lock bush 2012, 25 mm | Bought by size; no single public Fenner code confirmed. |
| NAC-FST-0203 to 0208 | none | Generic DIN 931 / 934 / 125A / 127B / 7991 / 933 fasteners, bought by spec, no manufacturer part number. |

Prices are our own plausible Indian B2B figures, never copied from a website. Item images are generic category icons, never product photos.

## Docs

- [DECISIONS.md](DECISIONS.md): every judgment call
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md): the 10 Analyst questions
- [docs/ONE_PAGER.md](docs/ONE_PAGER.md): product note
