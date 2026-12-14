# Extraction accuracy report

Generated 2026-12-14 21:20 UTC by `npm run eval:extract` from what the pipeline stored. No tokens spent.

- **V1 Kaveri Industrial Supplies**: 28 correct, 2 correct but flagged, 0 wrong but flagged, 0 missed, **0 wrong and unflagged**
- **V2 Prakash Bearings & Transmission**: 30 correct, 0 correct but flagged, 0 wrong but flagged, 0 missed, **0 wrong and unflagged**
- **V3 Deccan Tools & Safety**: 30 correct, 0 correct but flagged, 0 wrong but flagged, 0 missed, **0 wrong and unflagged**
- **V4 Lionsgate Trading FZE**: 27 correct, 3 correct but flagged, 0 wrong but flagged, 0 missed, **0 wrong and unflagged**
- **V5 Shree Ganesh Hardware**: 30 correct, 0 correct but flagged, 0 wrong but flagged, 0 missed, **0 wrong and unflagged**

**Total over 150 vendor-line cells:** 145 correct, 5 correct but flagged, 0 wrong but flagged, 0 missed, **0 wrong and unflagged** (target 0).

## Cells worth a look

| Vendor | Line | Result | Detail |
|---|---|---|---|
| V1 | NAC-FST-0204 | correct flagged | bundled set row, held for review |
| V1 | NAC-FST-0205 | correct flagged | bundled set row, held for review |
| V4 | NAC-BRG-0103 | correct flagged | glare: returned unreadable |
| V4 | NAC-BRG-0104 | correct flagged | glare: returned unreadable |
| V4 | NAC-ELE-0304 | correct flagged | handwritten correction: final 24.68 |

## Planted terms

| Vendor | Term | Found |
|---|---|---|
| V2 | 2.5% discount above INR 10,00,000 (page-3 footnote) | yes |
| V2 | 30-day validity | yes |
| V2 | steel escalation clause | yes |
| V3 | lead time 15 days (document) | yes |
| V3 | lead time 7 days (cover email) | yes |
| V3 | ex-works, freight extra | yes |
| V4 | customs duty not included | yes |
| V4 | CIF Nhava Sheva | yes |
| V4 | 30% advance payment | yes |
| V5 | freight extra | yes |

## Questionnaire answers

| Vendor | Answered | Unanswered | Conflicting |
|---|---|---|---|
| V1 | 12 | 0 | 0 |
| V2 | 12 | 0 | 0 |
| V3 | 8 | 3 | 1 |
| V4 | 4 | 8 | 0 |
| V5 | 0 | 12 | 0 |
