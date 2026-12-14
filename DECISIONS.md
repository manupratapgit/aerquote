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

## Out of scope (logged, not built)

- Attribute governance, taxonomy management, digital asset management (item master is a lightweight buyer catalog, not a PIM).
- Should-cost modelling, autonomous negotiation, ERP PO push, real email / WhatsApp sending, multi-tenant auth.
