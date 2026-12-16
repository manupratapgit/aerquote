# AerQuote

AerQuote is a prototype AI sourcing co-pilot for an industrial buyer. A category buyer drafts an RFQ, invites vendors, and gets replies in whatever form vendors send them: a messy Excel, a letterhead PDF, prices inside Word paragraphs, a phone photo of a rate card, a one-line email. AerQuote reads every reply, maps it to the RFQ lines, normalizes units, packs, currency and tax, and shows one comparison where every number links back to the cell, page or line it came from. Gaps become exceptions and vendor clarifications. Scenarios and an award follow, with a memo, award and regret letters. **Analyst** answers plain-language questions across all RFQs with tool-computed numbers. **AerSell** is the vendor's side: questions, questionnaire, quote upload and award letters.

> AerQuote is a prototype built for a product assignment. Companies and data are fictional except public manufacturer part numbers.

**Live demo:** https://aerquote.vercel.app (password protected; ask the author for access).

## Review this repo in 10 minutes

| If you want to see | Look at |
|---|---|
| Every judgment call and why | [DECISIONS.md](DECISIONS.md) |
| How well it works, measured | [docs/EXTRACTION_REPORT.md](docs/EXTRACTION_REPORT.md), [docs/NORMALIZATION_REPORT.md](docs/NORMALIZATION_REPORT.md), [docs/ANALYST_REPORT.md](docs/ANALYST_REPORT.md), [docs/CLARIFY_REPORT.md](docs/CLARIFY_REPORT.md) |
| Where the model is used | `lib/llm/prompts/` (one versioned file per prompt) and `lib/llm/` (client, budget, errors) |
| Where the model is not used | `lib/normalize/`, `lib/compare/`, `lib/exceptions/`, `lib/scenarios/`, `lib/award/`: pure TypeScript, unit tested |
| The Analyst's tools | `lib/analyst/tools.ts` (14 tools) and `lib/analyst/run.ts` |
| Vendor confidentiality | `lib/sell/view.ts`, `lib/clarify/build.ts`, `tests/sell.test.ts`, `tests/clarify.test.ts` |
| The product in a page | [docs/ONE_PAGER.md](docs/ONE_PAGER.md) and [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) |

## Product rules the code enforces

- **The model reads; code calculates.** The model extracts what a vendor wrote and plans which tools to call. Every price, total, saving, share and ranking is computed in TypeScript. Tools hand the Analyst money as formatted strings, so it never converts or adds.
- **Only trusted values count.** A value enters totals only if it is confirmed, converted or accepted by the buyer. Inferred, assumed, conflicting or low-confidence values are shown but held out, and an open price outlier is held out until the buyer decides. Every total states its coverage ("27 of 30 lines").
- **Every number has a source.** Extracted entries keep a pointer to the file and the cell, page, paragraph, line or photo region; View source opens the file there. Exceptions show the same reference.
- **Unclear is never a pass.** A gate question with an unclear, blanket or undocumented answer is "unknown", not "pass".
- **Vendors never see each other.** AerSell, clarification emails and letters never show another vendor's name, price or rank. Clarification emails are leak-checked after the model writes them and fall back to a fixed template if the check fails.
- **No invented data.** Part numbers come only from the item master; the co-pilot's edits are validated against it. Prices are never copied from websites. Terms the RFQ did not record read "As per the RFQ".

## The buyer journey

| Step | Where | What happens |
|---|---|---|
| 1. Draft the RFQ | RFx Studio (`/rfq/new`) | A co-pilot asks for scope, proposes lines from the item master with last year's quantities, and builds a questionnaire from a question library. Free-text edits ("line 3 qty 400") become validated operations. A line list can be attached as Excel. Send needs complete scope and a due date; the template is read-only once sent. |
| 2. Invite vendors | Studio, Vendors tab | A vendor directory with a suggestion score out of 100 (category coverage, recent spend, past replies and gates, last PO share; no model). Inactive or blacklisted vendors cannot be picked, on the server too. |
| 3. Vendors reply | AerSell, email, upload | On AerSell a vendor sees only the questions that apply to what they quote, confirms answers saved in their vendor profile with one click, and sends answers and the quote with one "Send quotation". Email replies and buyer uploads go through the same pipeline. |
| 4. Read and map | Quote Inbox | Each file is checked, read once and cached. Entries are mapped to RFQ lines; the review screen puts entries needing a decision first, explains each match, and confirms exact matches in one click. |
| 5. Compare | Compare tab | Lines by category, vendors side by side, L1, last PO, ex-GST or landed cost, like-for-like or with alternates. Each cell opens its source, calculation steps, exceptions and audit. |
| 6. Resolve gaps | Exceptions tab | 18 exception types, grouped as "to fix" (could mislead a total), "follow-ups" and info. Each shows its source and offers Accept, Edit value, Ask vendor or Ignore with a reason. Clarification emails go to each vendor about their own gaps only; a vendor's reply closes what it answers. |
| 7. Check quality | Questionnaire tab | Vendors against questions, with each answer's source (document, email, WhatsApp, AerSell form, vendor profile) and the gate result with a short reason. |
| 8. Compare strategies | Scenarios tab | Cost saving, fastest delivery, consolidation, risk spread and single vendor, with share caps and minimum vendors, side by side, plus sensitivity to FX, freight and duty. |
| 9. Award | Award tab | Re-runs a saved scenario on current data, allows per-line overrides with a reason, lists risks, and freezes an approved snapshot. Produces an award memo PDF and award and regret letters, which vendors view and acknowledge on AerSell. |
| Any time | Analyst (top bar, or Chat on an RFQ) | Questions across all RFQs, items and vendors. Each answer shows the tool calls behind it. Earlier chats are listed in a sidebar. |

Also: a dashboard of open RFQs, an RFQ overview with a computed summary and timeline, an RFx tab with Excel export, and an item master with purchase history.

## Where AI is used

| Step | Model | Input | Output | What checks it |
|---|---|---|---|---|
| Read a vendor file | Sonnet 5.5 (`extract.v1`) | The file, with the RFQ lines as cached context | Items, terms and answers as written, each with a source, a confidence and a reason below 0.8 | Zod schema, one retry, then "Needs review"; bad files are rejected before any call (`lib/ingest/precheck.ts`) |
| Map what rules cannot | Haiku 5.5 (`map.v1`) | Entries left after buyer code, part number, alias and fuzzy matching | Suggested RFQ line and reason | Below 0.85 goes to the buyer; a confirmation saves an alias |
| Studio co-pilot edits | Haiku 5.5 (`copilot.v3`) | The buyer's sentence and the template | Operations | Every operation validated against the item master and the question library |
| Clarification email wording | Haiku 5.5 (`clarify.v1`) | Questions built by code from the vendor's own data | Email text | Leak check for other vendors' names, codes, prices and comparison words; template fallback |
| Analyst | Sonnet 5.5 (`analyst.v4`) | The question, the chat so far, the list of RFQs and vendors | Tool calls, then an answer | Numbers come only from tools; the eval checks tool choice and parameters |

Award memos, award and regret letters, exceptions, gates, scenarios and the RFQ summary are written by code, not by a model.

## Measured results

| Check | Result | Report |
|---|---|---|
| Extraction, 150 vendor-line cells across 7 files | 0 wrong and unflagged | [EXTRACTION_REPORT](docs/EXTRACTION_REPORT.md) |
| Normalization against the answer key | 147 of 150 cells exact, 3 held out for the buyer, 0 wrong; all 104 planted exceptions raised; all 5 gate results match | [NORMALIZATION_REPORT](docs/NORMALIZATION_REPORT.md) |
| Analyst, 12 demo questions in one conversation | 39 of 39 checks on tool calls and parameters | [ANALYST_REPORT](docs/ANALYST_REPORT.md) |
| Clarification emails, confidentiality | 5 of 5 vendors pass the leak check | [CLARIFY_REPORT](docs/CLARIFY_REPORT.md) |
| Unit tests | 228, none call the API; run by CI on every push | `tests/` |

`data/demo/answer_key.json` is used only by evals. `tests/answer-key-guard.test.ts` fails if anything in `app/`, `lib/` or `components/` references it, so the demo cannot be hardcoded to the expected answers.

## Cost control

- **Cache first.** Extractions are cached by file hash, prompt version and model, and Analyst answers by question and data version. With `DEMO_MODE=cache_first`, repeating a read or a question on unchanged data costs zero tokens and re-runs the tools on current data.
- **Prompt caching** on the RFQ context and the Analyst's system prompt and tools.
- **Daily token budget** (`DAILY_TOKEN_BUDGET`), checked before every call. Over budget, the app keeps working on cached answers and the top bar shows "Cached only".
- **Typical cost.** About $0.45 for the first read of all 7 demo files. About INR 1 to 2 per Analyst question.

## Security and data access

This is a demo, not a multi-tenant product.

- **Access.** One shared password (`DEMO_PASSWORD`) gates every page, API route and server action in production builds, AerSell included (`middleware.ts`). The cookie holds a hash of the password, never the password.
- **Database.** All reads and writes go through server code with the Supabase service-role key, which never reaches the browser. Row-level security is enabled on every table with no policies, so the public and anonymous keys can read nothing.
- **Vendor isolation on AerSell.** Each vendor has its own link token. The page is built from that vendor's own rows only (`lib/sell/view.ts`), and only vendor-safe columns are selected.
- **Secrets.** Keys live only in `.env.local`, which git ignores.
- **For production:** per-user sign-in with roles (buyer, approver, vendor), tenant-scoped row policies instead of the service-role key, signed expiring vendor links, real email sending, and storage scanning for uploads.

## Repo map

```
app/(buyer)/        buyer pages: dashboard, RFQ tabs, Studio, Analyst, item master
app/(seller)/sell/  AerSell, the vendor page
app/api/            exports (memo, letters, comparison, scenario, RFx), file preview, ingest, Analyst stream
lib/ingest/         file checks and parsing (xlsx, pdf, docx, email, photo)
lib/llm/            Anthropic client, versioned prompts, budget, error handling
lib/mapping/        rule-based line matching and alias learning
lib/normalize/      units, packs, currency, GST, statuses (no model)
lib/exceptions/     exception rules and quality gates (no model)
lib/compare/        L1 and totals under the trust rule (no model)
lib/scenarios/      award strategies and sensitivity (no model)
lib/award/          overrides, memo PDF, award and regret letters (no model)
lib/analyst/        Analyst tools and loop
lib/clarify/        clarification questions, email draft and leak check
lib/sell/           AerSell view, questionnaire and vendor profiles
lib/studio/         RFx Studio template and co-pilot operations
lib/pipeline/       recompute: normalized quotes, gates and exceptions from what was read
supabase/migrations database schema
scripts/            seed, reset, dataset generator, evals
tests/              Vitest unit tests
```

## Run locally

```bash
npm install
cp .env.example .env.local      # then fill in the values
npm run test:models             # one 10-token call per model; stops if a model ID is rejected
npx supabase link --project-ref <ref>
npm run db:push                 # applies supabase/migrations
npm run dataset                 # writes the demo vendor files into data/demo/
npm run db:seed                 # loads items, vendors, the RFQ, PO history; uploads vendor files
npm run dev                     # http://localhost:3000
```

### Env vars

| Var | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | API key |
| `ANTHROPIC_MODEL_EXTRACT` / `_CHAT` / `_LIGHT` | Model per role (Sonnet 5.5 / Sonnet 5.5 / Haiku 5.5) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_PASSWORD` | Supabase project (Mumbai) |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF` | Supabase CLI only; never deployed |
| `DEMO_MODE` | `cache_first` (default) or `live` |
| `DAILY_TOKEN_BUDGET` | Daily token cap, reset at midnight IST. Fresh input, output and cache-write tokens count; cache reads do not. |
| `FX_USD_INR`, `FX_RATE_DATE` | Locked FX rate, shown wherever USD is converted |
| `DEMO_PASSWORD` | Password gate on the deployed demo. Empty means no gate (local development). |
| `NEXT_PUBLIC_UPLOAD_LIMIT_MB` | Largest upload from the browser. Unset locally (20 MB); 4 on Vercel, which caps request bodies at 4.5 MB. |

### Scripts

| Script | What it does |
|---|---|
| `dev`, `build`, `lint`, `test` | Usual Next.js and Vitest commands; `test` never calls the API |
| `test:models` | Checks each configured model ID with a 10-token call |
| `dataset`, `dataset:replies` | Regenerate the demo vendor files and sample replies |
| `db:push`, `db:seed`, `db:reset` | Apply migrations; load the demo (idempotent); clear derived data and requeue files, keeping caches |
| `ingest` | Read vendor files through the Quote Inbox pipeline (`-- V3` for one vendor, `-- --live` to skip the cache) |
| `recompute` | Rebuild normalized quotes, gates and exceptions (no model) |
| `eval:extract`, `eval:normalize`, `eval:analyst`, `eval:clarify` | Write the reports in `docs/`; replays are free while data is unchanged |
| `fixtures`, `usage` | Save the latest extractions to `data/fixtures/`; show today's tokens and cost |
| `demo:clean` | Undo buyer activity (Studio RFQs, awards, emails, uploads, decisions) without reading any file again |

CI (`.github/workflows/ci.yml`) runs typecheck, lint and the unit tests on every push, with no secrets. End-to-end checks are a manual checklist in [docs/TEST_CASES.md](docs/TEST_CASES.md); there are no automated browser tests yet.

## Demo dataset

Buyer Narmada Auto Components (fictional). RFQ `RFQ-MRO-26-0142`: 30 lines in 4 categories (bearings and power transmission, fasteners, electrical, lubricants), about INR 3.7 Cr a year at last PO prices, five invited vendors. The files are generated deterministically by `scripts/dataset/` into `data/demo/`, each planting the problems real replies have:

| File | Vendor | What it tests |
|---|---|---|
| `RFQ-MRO-26-0142_RFx_Template.xlsx` | (buyer) | The template every vendor ignores |
| `V1_Kaveri_Quote.xlsx` | Kaveri (incumbent) | Own item codes, merged headers, subtotal rows, prices per box and per pack, a nut and washer "set" covering two lines |
| `V2_Prakash_Quotation.pdf` | Prakash | 3-page letterhead, 27 of 30 lines, wrong GST on belts, 30-day validity, steel escalation clause, discount in a footnote |
| `V3_Deccan_Offer.docx` + `V3_cover_email.txt` | Deccan | Prices inside paragraphs, unapproved alternates, one price 10x too low, lead time 15 days in the letter and 7 in the email |
| `V4_Lionsgate_RateCard.jpg` + `V4_email.txt` | Lionsgate (UAE) | Phone photo of a USD rate card, glare over prices, a handwritten correction, CIF terms, duty excluded, most questions unanswered |
| `V5_email.txt` | Shree Ganesh | One paragraph: a flat fastener price, "8% below list", "rest same as last PO", freight extra |

`data/demo/replies/` holds sample vendor replies for the clarification flow. `data/test-pack/` holds a smaller 5-line RFQ and three replies for testing Studio and the inbox from scratch. Vendors V1 and V2 have vendor profiles read from their RFQ-0142 files.

## Deploy

Vercel, region `bom1` (Mumbai, next to the Supabase project). Local and deployed share one database, so cached extractions and Analyst answers replay on the deployment at zero tokens.

```bash
npx vercel login
npx vercel link
./scripts/vercel-env.sh        # copies app env vars from .env.local to Vercel without printing them
npx vercel deploy --prod
```

Deploys go from the CLI. The Vercel project is not connected to Git, and the demo is deployed from a copy of the project without `.git` (Vercel rejects commits whose author is not a Vercel account). `.vercelignore` keeps `.env*` and build output out of every upload. Reading a file or answering an Analyst question can take up to 120 s (`maxDuration`).

## Known limits

- One buyer organisation and one shared password; no roles or approval workflow beyond the approve step.
- Sending is a stub: emails and letters are logged in an outbox, not delivered.
- FX is a locked rate with its date, not a live feed.
- AerSell is behind the demo password, like the rest of the deployment.
- End-to-end testing is manual (see above).

## Unverified part numbers

Every other part number in the catalog was checked against a public manufacturer or distributor listing (`items.source_url`). These were not:

| Item | Part number | Why |
|---|---|---|
| NAC-FST-0201 | Unbrako 119351 (M8x25, 12.9) | Supplied in the build brief as a seed SKU; no public listing found, so it is kept as given |
| NAC-PTR-0108 | Fenner Taper Lock bush 2012, 25 mm | Bought by size; no single public Fenner code confirmed |
| NAC-FST-0203 to 0208 | none | Generic DIN fasteners bought by spec, no manufacturer part number |

Prices are plausible Indian B2B figures written for this demo, never copied from a website. Item images are generic category icons, never product photos.
