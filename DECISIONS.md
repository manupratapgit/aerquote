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

## Out of scope (logged, not built)

- Attribute governance, taxonomy management, digital asset management (item master is a lightweight buyer catalog, not a PIM).
- Should-cost modelling, autonomous negotiation, ERP PO push, real email / WhatsApp sending, multi-tenant auth.
