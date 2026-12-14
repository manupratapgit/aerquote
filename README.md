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
npm run db:seed                 # Phase 1
npm run dev                     # http://localhost:3000
```

## Env vars

| Var | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | API key |
| `ANTHROPIC_MODEL_EXTRACT` / `_CHAT` / `_LIGHT` | Model per role (Sonnet 5.5 / Sonnet 5.5 / Haiku 5.5) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_PASSWORD` | Supabase project (Mumbai) |
| `DEMO_MODE` | `cache_first` (default, zero API calls when cached) or `live` |
| `DAILY_TOKEN_BUDGET` | Hard daily cap checked before every LLM call |
| `FX_USD_INR`, `FX_RATE_DATE` | Locked FX rate shown wherever USD is converted |
| `DEMO_PASSWORD` | Password gate on the deployed demo |

## Scripts

`dev`, `build`, `lint`, `test` (Vitest), `test:e2e` (Playwright), `test:models`, `db:push`, `db:seed`, `db:reset` (keeps `extraction_cache`), `usage` (today's tokens and cost).

## Deploy

Phase 7: Vercel, env vars for Production and Preview, password gate via middleware.

## Unverified MPNs

Filled in during Phase 1.

## Docs

- [DECISIONS.md](DECISIONS.md): every judgment call
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md): the 10 Analyst questions
- [docs/ONE_PAGER.md](docs/ONE_PAGER.md): product note
