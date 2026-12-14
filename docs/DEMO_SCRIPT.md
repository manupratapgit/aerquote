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

Also worth showing: the Scenarios tab (same engine; run a split with a cap, click the sensitivity chips, download CSV), and the Compare cell drawer for any number the Analyst mentions.
