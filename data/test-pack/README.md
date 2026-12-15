# Test pack: 5 new SKUs and 3 vendor replies

Regenerate with `npx tsx scripts/dataset/gen-test-pack.ts`. Companies and prices are fictional. Part numbers are public manufacturer part numbers.

| File | What it is |
|---|---|
| AerQuote_TestRFQ_5_SKUs.xlsx | 5 new items, one per category (bearings, electrical, fasteners, lubricants, a new "Safety and PPE"), with RFQ quantities |
| V1_Kaveri_Quote_TEST.xlsx | Kaveri, Excel, all 5 items, per piece or litre, freight included |
| V2_Prakash_Quotation_TEST.pdf | Prakash, PDF, all 5 items. Bolts are priced per box of 100 and oil per 20 L pail. Freight is 2% extra |
| V3_Deccan_RateCard_TEST.jpg | Deccan, a phone photo of a rate card with 3 of the 5 items (no bearing, no oil). Freight is extra at actuals |

## Steps

1. **RFx Studio > New RFQ**: click the paperclip in the co-pilot chat and attach `AerQuote_TestRFQ_5_SKUs.xlsx`. You should see "Added 5 new items to the item master", the 5 lines with their quantities, and all 5 categories selected, including the new "Safety and PPE".
   - Alternative: import the file in **Item master > Import CSV or Excel**, then type in Studio: `add 800 NAC-BRG-0120, 120 NAC-ELE-0320, 25000 NAC-FST-0220, 2000 litre NAC-LUB-0420, 6000 NAC-SAF-0501`
2. Finish the RFQ in Studio:
   - Answer the questions: Hosur, Spot buy, Single delivery.
   - Click Add questionnaire and terms, and set a due date.
   - Optionally rename it, e.g. "rename to Test RFQ 5 SKUs".
   - Untick V4 and V5, then Send.
3. **Quote Inbox**: upload each file against its vendor (V1, V2, V3).

## Expected results (INR, ex-GST, per RFQ unit)

| Line | Kaveri | Prakash | Deccan | L1 |
|---|---|---|---|---|
| 1 SKF 6308-2RS1, piece | 742 | 705 | not quoted | Prakash |
| 2 Schneider LC1D09M7, piece | 1,640 | 1,725 | 1,590 | Deccan |
| 3 Bolt M12x40 8.8, piece | 9.80 | 10.50 (1,050 per box of 100) | 9.40 | Deccan |
| 4 Mobil DTE 25, litre | 238 | 232.50 (4,650 per 20 L pail) | not quoted | Prakash |
| 5 3M 8210, piece | 115 | 118 | 109 | Deccan |

Exceptions to expect (all amber):
- Deccan: freight excluded; missing lines 1 and 4.
- Prakash: validity 30 days.
- All three vendors: questionnaire unanswered.

Landed view adds Prakash's 2% freight; Deccan's "at actuals" freight is flagged, not counted. Savings show n/a because the new items have no last PO price.
