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
| C3 | Before setting the scope, look at the Send button | Send is disabled, with a list of what's missing: categories, plant, contract type, delivery plan, a due date from tomorrow to 60 days out, and lines. The questionnaire is not on the list |
| C4 | Set the scope and the due date; leave the questionnaire empty | The blockers clear. An info note says "No questionnaire: every vendor is treated as qualified" |
| C5 | In Send to, click "Select suggested", then remove 3 chips > Send | The confirmation shows the new title, code and "sent to 3 vendors". View RFx opens the RFx tab |
| C6 | Open the new RFQ | Header says 3 vendors. Vendors tab lists only those 3. The pager shows 2 / 2 |
| C7 | Copy the AerSell link of an uninvited vendor, change the rfq= part to the new code, open it | "Not found": an uninvited vendor can't see the RFQ |

## G. Questionnaire builder (Studio)

| ID | Steps | Expected |
|---|---|---|
| G1 | Start from RFQ-MRO-26-0142, scroll to Questionnaire | 12 questions. "Suggested for this RFQ" lists the category questions for these lines (no Safety one: no PPE lines) |
| G2 | Add a suggestion; write a custom question, tick Gate, click Add without "Qualifies on" | Refused: "For a yes/no gate, say which answer qualifies". With Yes chosen it is added as the last question |
| G3 | Move a question up, edit one, delete one | Numbers stay 1, 2, 3... with no gaps |
| G4 | Delete every Electrical line | The switchgear question shows an amber "No lines in Electrical and switchgear any more" with Remove. Nothing is deleted on its own |
| G5 | Type in the co-pilot "add the MSDS question and remove question 10" | Both applied; an unknown library question is refused |
| G6 | Open RFQ-0142's Questionnaire tab | "Sent to vendors on 24 Nov 2026; questions cannot change after sending" |

## H. AerSell questionnaire

| ID | Steps | Expected |
|---|---|---|
| H1 | Open a vendor's AerSell link on RFQ-0142 | A Questionnaire card above Reply. Gate questions say "Required to qualify"; nothing says what answer qualifies. Email answers are prefilled with "From your email of ..., please confirm" |
| H2 | As a vendor with an open questionnaire question (V4 after a reset), answer, Save, reload | The draft is still there; the buyer side is unchanged |
| H3 | Submit | The questionnaire question shows "Resolved by your reply". The buyer's Questionnaire tab shows "AerSell form" with the time. The form becomes read-only once nothing is open and the due date has passed |
| H4 | Type "two weeks" in a number question and Save | "Enter a number" under that question |

## I. Award letters

| ID | Steps | Expected |
|---|---|---|
| I1 | Approve an award with notify ticked | The Award tab lists an award letter per awarded vendor and a regret letter per invited vendor that quoted and won nothing, each "Sent" |
| I2 | View a letter; Download all | The PDF has only that vendor's lines, prices and total, the RFQ's terms and a signature block. The zip has every letter |
| I3 | Open an awarded vendor's AerSell link | "You have been awarded N lines, INR X a year" with its lines only. Download the letter: the buyer side shows Viewed. Acknowledge with a name: Acknowledged by that name |
| I4 | Open a regret vendor's link | "Not awarded this time" and Download letter; no prices or ranks |

## J. Scenarios

| ID | Steps | Expected |
|---|---|---|
| J1 | Scenarios tab, Strategy dropdown | Cost saving, Fastest delivery, Consolidation, Risk spread, Single vendor; each shows only its own inputs |
| J2 | Fastest delivery, cap 10%, qualified only | Average and worst lead time, lines with no lead time stated, and the premium over Cost saving on the same lines |
| J3 | Consolidation, max 2 vendors | Two vendors used, the vendor set and how many sets were tried, uncovered lines with the reason |
| J4 | Compare saved scenarios table | Total, savings, coverage, vendors used, average lead time and max share for each |
| J5 | Analyst: "Consolidate the award to 2 vendors" | It runs the consolidation scenario and quotes the tool's figures |

## K. Vendor directory (Studio Send step)

| ID | Steps | Expected |
|---|---|---|
| K1 | Start from RFQ-0142, scroll to Send to | 10 vendors, scored. Category chips default to the RFQ's 4 categories. SUGGESTED badges with up to 3 reasons each |
| K2 | Look at V9 and V10 | Greyed out with the reason (GST suspended; blacklisted after an audit); their boxes cannot be ticked |
| K3 | Search a GSTIN fragment, e.g. 27AAJCS | Only V7 |
| K4 | Select suggested, then remove all but V1 and V5 | "Only 1 vendor covers Electrical and switchgear" and "Only 1 vendor covers Lubricants" |
| K5 | Send | The audit log records what was suggested and what was selected |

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
