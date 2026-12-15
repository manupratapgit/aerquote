# AerQuote end-to-end test cases

Run these on your local server, http://localhost:3001. The password gate is off locally; case 0 is checked on the live site after the final deploy.

Note the case ID and what you saw for anything that fails. Fixes are made and tested locally, and the live site is updated once, after all of them.

**Before you start:** Settings (gear icon) > Reset demo. This brings RFQ-MRO-26-0142 back to its seeded state and **deletes every RFQ made in Studio, including RFQ-MRO-26-0143**. Watch the "Tokens today" figure in the same menu: cached flows should not raise it.

## A. RFQ-0142: the seeded evaluation

| ID | Steps | Expected |
|---|---|---|
| A1 | Open the dashboard | One RFQ row, 5 of 5 replies. KPI cards show spend, savings, open exceptions and days open. The bell count matches the RFQ's red exceptions |
| A2 | Open RFQ-0142, then use the pager arrows and every tab | The pager shows 1 / 1 after reset. All 8 tabs open with no errors. More Actions opens a menu. Workflow jumps to the timeline |
| A3 | Vendors tab | 5 vendors, files and lines priced per vendor, quality gate (V3 fails, V4 and V5 unknown), Copy AerSell link per vendor |
| A4 | Quote Inbox > Read all replies | Cached readings are used: no live Claude call, no token increase. Each vendor shows lines mapped and a "Review mapping" link |
| A5 | Quote Inbox > V2 > Review mapping | Each vendor item is matched to an RFQ line with a confidence score. Approve or change one match, and the change sticks after a reload |
| A6 | Compare tab: switch Unit ex-GST / Landed, Like-for-like / Include alternates | Totals change between views. Click a price to see its calculation steps (unit conversion, USD rate and date, freight %) |
| A7 | Compare > More Actions > Export comparison (Excel) | An .xlsx downloads, and its numbers match the screen |
| A8 | Exceptions: filter by vendor and by red / amber | Counts in the header match the list |
| A9 | Exceptions: Accept one amber item | It leaves the open list. The value now counts in Compare totals (trust rule) |
| A10 | Exceptions: Edit value on one item, entering a number | The new value is used and the change appears in the audit trail |
| A11 | Exceptions: Ask vendor on 2 items for V4, then Clarification emails > V4 > Draft with Claude (or Use template) | The draft lists only the items you asked about, in plain vendor language |
| A12 | Approve the draft, then Send (stub), then Simulate vendor reply > Use sample reply (V4) | The reply is read. The V4 exceptions it answers show "Resolved by vendor reply v2", and the rest stay open |
| A13 | Repeat for V5 with its sample reply | Prices for the listed SKF lines are updated. Line 17 shows as declined (missing, no flag). Freight shows as "Vendor-stated: + 1.5% freight" in Landed view |
| A14 | Questionnaire tab | Gate cards per vendor and an answer grid. V3 fails with reasons. Cards fit the screen width |
| A15 | Scenarios: run "Cheapest per line", then "Quality gates passed only", then a 50% cap | Award total, savings, vendors awarded and lines without award change sensibly. Each saved run is listed on the left |
| A16 | Award: pick a scenario > Draft memo (PDF) | The PDF downloads with allocation, savings, sources and the open-exception list |
| A17 | Award > Approve award (with remarks) | Status becomes Awarded. More Actions now has "Download award memo". AerSell for V1 shows the outcome for V1 only |

## B. Analyst (questions in plain language)

| ID | Ask | Expected |
|---|---|---|
| B1 | "Which vendors cleared the quality questionnaire, and why did the others fail?" | V1, V2 pass; reasons for V3; unknown for V4 and V5. Numbers match the Questionnaire tab |
| B2 | "Split it: cheapest per line, only vendors who cleared quality. Total and saving vs last PO?" | Matches the Scenarios result for the same settings, and shows how it was calculated |
| B3 | "What if the USD rate moves 3%?" | Only V4 (USD) lines move |
| B4 | A question it can't answer from the data, e.g. "What will steel prices do next year?" | It says it can't answer from RFQ data. No made-up numbers |

## C. RFx Studio: a new RFQ end to end

| ID | Steps | Expected |
|---|---|---|
| C1 | Dashboard > New RFQ | The co-pilot asks for categories. Scope fields on the right can be edited |
| C1b | Click the paperclip and attach `data/test-pack/AerQuote_TestRFQ_5_SKUs.xlsx` (a PDF instead should give a clear message) | New item codes are added to the item master. Each row becomes a line with its quantity, and the categories are filled in |
| C2 | Type "add 200 V-belts" and "rename to Lubricants Q1 spot buy" | The line is added from the item master, with its unit. The title changes |
| C3 | Before adding the questionnaire, look at the Send button | Send is disabled, with a list of what's missing |
| C4 | Add standard questionnaire and terms, set the due date and plant | The blockers list clears |
| C5 | Untick 2 vendors > Send | The confirmation shows the new title, code and "sent to 3 vendors" |
| C6 | Open the new RFQ | Header says 3 vendors. Vendors tab lists only those 3. The pager shows 2 / 2 |
| C7 | Copy the AerSell link of an uninvited vendor, change the rfq= part to the new code, open it | "Not found": an uninvited vendor can't see the RFQ |

## D. AerSell: the vendor side

| ID | Steps | Expected |
|---|---|---|
| D1 | Open an invited vendor's AerSell link for the new RFQ | Only that vendor's own lines and questions. No other vendor's name or price anywhere on the page |
| D2 | Reply with a typed note: a price "per unit" on a litre line, "Rs 450 per kg" on a kg line | On the buyer side, the litre line is "assumed" and held out of totals. AerSell asks "please confirm that your price of ... is per litre". The kg line counts |
| D3 | Reply again with "Rs 180 per litre" for that line | The question shows "Resolved by your reply". The price counts in Compare |
| D4 | Reply with a price far above last PO (e.g. Rs 4,000 a piece for a V-belt) | Price outlier: held out of totals, and the vendor is asked to confirm |
| D5 | Reply with a USD price | Converted at the stated rate and date, and marked "converted" |
| D6 | Upload a file over 4 MB | Rejected before upload, with a size message |
| D7 | Change one character in the token in the URL | Not found |

## E. Inbox upload and mixed formats

| ID | Steps | Expected |
|---|---|---|
| E1 | On the new RFQ's Quote Inbox, pick a vendor and upload a short PDF, Excel or photo quote | It is read (one live call, the token figure rises). Lines are mapped, and exceptions are raised where the data is unclear |
| E2 | Upload the same file again | It uses the cache: no new token use |
| E3 | Upload an unsupported type (e.g. .zip) | The file picker blocks it, or a clear error appears |

## F. Shell, layout and safety

| ID | Steps | Expected |
|---|---|---|
| F1 | Narrow the window to about 800 px and visit each tab | Nothing is cut off. Tabs wrap. Tables scroll inside their card |
| F2 | Bell, Search icon, Modules menu, Analyst button | Each goes somewhere real |
| F3 | Footer on every page, including AerSell | The prototype disclaimer |
| F4 | Settings > Reset demo | RFQ-0142 is back to its seeded state, and Studio RFQs are deleted |

## 0. Live site (after the final deploy)

| ID | Steps | Expected |
|---|---|---|
| 0.1 | Open https://aerquote.vercel.app in a private window | Redirect to the password page |
| 0.2 | Wrong password, then the right one | Error message, then the dashboard |
| 0.3 | Repeat A4, A12 and D1 on live | Same results as local |
