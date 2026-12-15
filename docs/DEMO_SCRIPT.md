# Demo script

Ask these in order in one Analyst conversation (Analyst in the top bar, or Chat on the RFQ). Each answer shows its tool calls under "How this was calculated". Checked by `npm run eval:analyst` ([ANALYST_REPORT.md](ANALYST_REPORT.md)); replays cost nothing while the data is unchanged.

| # | Question | What it proves |
|---|---|---|
| 1 | Which vendors cleared the quality questionnaire, and why did the others fail? | Gates are evaluated from extracted answers, with reasons in the vendor's own words. Unclear is "unknown", never a pass. |
| 2 | Split it: cheapest per line, only among vendors who cleared quality. Total and saving vs last PO? | A scenario is code, not prose: method, eligible vendors, coverage (30 of 30), savings vs last PO on the same lines, single-source lines. |
| 3 | Same, but no vendor gets more than 50% of the value. | Constraints with an audit trail of moves and their cost. With two qualified vendors a strict 50% is infeasible, and the answer says so with the closest split. |
| 4 | What changes if the USD rate moves 3%? | Sensitivity re-runs normalization with a new FX rate. Nothing moves because no awarded line is in USD; the answer explains why instead of inventing an effect. |
| 5 | Which lines have no qualified quote? | Coverage is first-class: every line has a qualified quote, and the five single-source lines are named. |
| 6 | Landed cost for the top 2 single-vendor options, as a chart. | Charts render from tool data, not model numbers. Options covering different lines are flagged as not like-for-like. |
| 7 | How much are we saving this quarter vs last quarter in this category, and what does it do to margin and risk? | PO history analysis: prices rose each quarter; the award's savings as % of spend; concentration falling. Margin in INR is declined because revenue is not in the data. |
| 8 | What assumptions is this recommendation sensitive to? | Tests FX, freight and duty, then names the real sensitivities: eligibility, short validity, escalation clause, conditional discount, bundled price. |
| 9 | What did Shree Ganesh quote for the MCB line? | No hallucination: two MCB lines, neither priced by V5 ("same as last PO" cannot be inferred because the last PO went to Kaveri). Offers to ask the vendor. |
| 10 | Draft the award note for Vikram and export the comparison. | A memo from tool results only, with risks and open items, plus a real Excel export (comparison, exceptions, method). |
| 11 | What is the fastest delivery we can get among qualified vendors, paying at most 10% over L1 on any line? | Fastest delivery scenario: average and worst lead time, lines with no lead time stated, and the premium over the lowest price on the same lines, all from code. |
| 12 | Consolidate the award to 2 vendors. What does it cost compared with the lowest price per line? | Consolidation tries every pair of eligible vendors and states the set chosen and the premium. |

Also worth showing: the Scenarios tab (same engine; run a split with a cap, click the sensitivity chips, download CSV), and the Compare cell drawer for any number the Analyst mentions.

## After the Analyst (Phase 5)

1. **Exceptions, Clarification emails, V3 Deccan.** "Draft with Claude": one email built only from Deccan's own issues (lines not quoted, freight, lead time, NBC alternates, the 10x price on line 19 with Deccan's own figure). The green badge confirms no other vendor's name or price. Approve, Send (stub).
2. **Simulate vendor reply.** Paste "Line 19: correct price is Rs 2,287 per piece, earlier figure was a typing error." It is read as Deccan's version 2; the outlier clears, the corrected price supersedes the old one with a note, and the exception shows resolved.
3. **Award tab.** Pick the 60% cap split. Show risks (single source, concentration, V2's conditional discount). Override one line with a reason and watch totals and risks update; undo it. Approve award: the modal lists what will happen; confirm. Download the approved memo and open the source appendix.
4. **RFx Studio.** Answer the chips (categories, plant, contract type, delivery plan), add proposed lines. Type "add 100 litres of gear oil" or "line 3 qty 400" to show a live edit checked against the item master. In Questionnaire, add the suggested questions for these lines, write one custom gate question, reorder. In Send to: the directory is scored (coverage, history, past replies, last supplier); V9 and V10 are greyed out with the reason; "Select suggested", remove one, and read the coverage warning. Send: status Sent, invitations logged, then View RFx.

5. **Vendor replies.** Send V5's clarification, then "Simulate vendor reply", "Use sample reply", "Ingest as next version": 18 questions resolve (SKF net prices, line 17 declined, freight 1.5%). Do the same for V3 (the sample is a PDF with the ISO certificate): the lead-time conflict resolves and Q4 passes.
6. **AerSell.** Vendors tab, "Copy AerSell link" for V4, open it: Lionsgate sees only its own questions, no other vendor. Paste `data/demo/replies/V4_reply_v2.txt` and send: the duty question shows "Answered, buyer reviewing". Open V5's link to see its resolved questions struck through.
7. **AerSell questionnaire.** On V4's link (after a reset V4 still owes Q3 and Q5): answer them in the Questionnaire card, Save, then Submit. The questionnaire question resolves and V4 passes the gates; the buyer's Questionnaire tab shows "AerSell form".
8. **Award letters.** After approving the award with notify: the Award tab lists each letter as Sent. Open an awarded vendor's AerSell link, download the letter and acknowledge it; the buyer side shows Viewed and Acknowledged.
9. **Scenarios.** Run Fastest delivery (cap 10%) and Consolidation (2 vendors) and compare them with the earlier scenarios in the comparison table.
10. **Graceful failure.** Quote Inbox, Upload reply: a blank photo or a non-quote PDF gets a plain reason and no tokens are spent on a file that cannot be read.

Before recording again: Settings (gear icon), Reset demo, or `npm run demo:clean`.
