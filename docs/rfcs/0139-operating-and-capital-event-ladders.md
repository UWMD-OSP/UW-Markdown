---
rfc: 0139
title: Separate operating and capital-event distribution ladders
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
depends_on:
  - 0034
  - 0035
  - 0036
  - 0051
  - 0059
---

# RFC 0139: Separate operating and capital-event distribution ladders

**Draft.** Design proposal for issue #661. No normative text, schema or
implementation changes with this document. Points marked **[M]** need a
maintainer decision. Underwriting practice choices remain proposals; their rationale and public
sources appear under "Proposed practice choices".

## Open before acceptance

- Resolve promote versus catch-up measures, including the effect on existing one-ladder figures.
- Decide same-date single-ladder handling, clawback’s preferred-return requirement, and remaining diagnostic choices.

## Summary

Let one `distribution_waterfall` state two tier ladders that share one set of
party balances: an operating ladder for ordinary distributable cash and a
capital-event ladder for the rows the document names as refinance or sale
proceeds. Unreturned capital, accrued preferred return and each party's dated
flows carry between the two because there is only one walk. Each party's
combined multiple and IRR stay the existing outcomes, and the carried balances
and the per-ladder totals become stated, verifiable claims.

## Motivation

Format § 4.27 admits one ladder, applied to every positive row of the
referenced § 4.26 series, with `return_of_capital` ahead of
`preferred_return` (`spec/UW_FORMAT_SPEC.md`, § 4.27 "Fields"; Protocol
§ VIII.10 step 3). Many partnership agreements instead:

1. pay a current preferred return out of operating cash,
2. split the remaining operating cash at a stated ratio, and
3. apply return of capital and promote tiers only to refinance or sale
   proceeds.

Under the single ladder the first operating dollar repays capital, which
shrinks the preferred-return base and pays no current return. Omitting
`return_of_capital` to avoid that means capital is never returned, even at
sale. Neither reading can state the agreement, so the stated promote, multiple
and IRR cannot be verified.

Two further facts shape the design:

- § 4.26 says of a row's `kind`: "`kind` is advisory taxonomy for renderers
  and rollups; it gates no rule." A row's ladder therefore cannot be read off
  `kind` without reversing that sentence.
- § 4.27 keys `stated_schedule` by `date`, and § 4.26 keeps equal-date rows
  separate. Final-period operating cash and sale proceeds routinely share a
  date. Read from source, not run: the TypeScript host keeps the last
  recomputed row for a date (`packages/uwmd-verify/src/waterfall.ts`, the
  `recomputedByDate` map) and the Python host sums cells by
  `(date, tier, party)` (`implementations/python/uwmd_waterfall.py`, `cells`).
  With two ladders the same tier index means different tiers on the two rows,
  so a date key cannot identify a cell at all.

## Proposed change

Three choices were weighed. Choice A is recommended.

| | Choice A — two ladders, one walk (recommended) | Choice B — two waterfall blocks with stated hand-over | Choice C — one ladder, tiers tagged by event |
|---|---|---|---|
| Shape | `operating_tiers` beside `tiers`; `capital_event_rows` names the rows | two `distribution_waterfall` variants, each with opening balances copied from the other | each tier carries `applies_to` |
| Carry | implicit: one state | stated opening balances, checked against the other block | implicit |
| Makes impossible | reading the ladder from `kind`; different pref terms per ladder; more than two ladders; a non-cumulative return; a partner loan; one partner funding alone (see "Limits") | interleaving without one block per segment (operate, refinance, operate, sell is four blocks); an IRR hurdle over the combined flows without restating them; a single combined IRR claim | a different tier order per event; the § 4.27 singleton and "final tier is an uncapped split" rules as written; reading a schedule tier index without knowing the event |

### Choice A in full

#### Fields (Format § 4.27)

```json
{
  "cash_flow_ref": { "variant": "base" },
  "equity_split": { "lp": 0.9, "gp": 0.1 },
  "tiers": [
    { "type": "return_of_capital" },
    { "type": "preferred_return", "rate": 0.08, "accrual": "compound_annual" },
    { "type": "split", "lp_share": 0.7, "gp_share": 0.3, "until_lp_irr": 0.12 },
    { "type": "split", "lp_share": 0.5, "gp_share": 0.5 }
  ],
  "operating_tiers": [
    { "type": "preferred_return", "rate": 0.08, "accrual": "compound_annual" },
    { "type": "split", "lp_share": 0.8, "gp_share": 0.2 }
  ],
  "capital_event_rows": [4, 7],
  "stated_outcomes": {
    "lp": { "contributions": 9000000, "distributions": 17362747.11, "moic": 1.9292, "xirr": 0.174901 },
    "gp": { "contributions": 1000000, "distributions": 5337252.89, "moic": 5.3373, "xirr": 0.445281 },
    "promote_total": 3067252.89,
    "profit_total": 12700000,
    "by_ladder": {
      "operating": { "lp": 4100527.36, "gp": 599472.64 },
      "capital_event": { "lp": 13262219.75, "gp": 4737780.25 }
    }
  },
  "stated_carry": [
    { "row": 4, "lp": { "unreturned": 5400000, "accrued_pref": 37728 },
                "gp": { "unreturned": 600000, "accrued_pref": 4192 } }
  ],
  "stated_schedule": [
    { "row": 4, "date": "2030-01-01", "by_tier": [ { "tier": 0, "lp": 3600000, "gp": 400000 } ] }
  ]
}
```

| Field | Type and rule |
|---|---|
| `operating_tiers` | Optional array; the § 4.27 ladder grammar unchanged (`WF-01`). When present, `tiers` is the capital-event ladder. When absent the section means exactly what it means today. |
| `capital_event_rows` | Required exactly when `operating_tiers` is present. Array of zero-based row indexes into the referenced `series`, strictly increasing, each naming a row with `amount > 0`. An empty array is valid (no event yet). |
| `stated_outcomes.by_ladder` | Optional closed object `{ operating: { lp, gp }, capital_event: { lp, gp } }`; each leaf an optional nullable finite number: the party's distributions paid through that ladder. Admitted only with `operating_tiers`. |
| `stated_carry` | Optional array, strictly increasing `row`. Each entry is closed to required `row` (integer ≥ 0, a valid row index) and optional `lp`, `gp` objects closed to optional nullable finite `unreturned` and `accrued_pref`: the balance **after** that row has accrued and been allocated. Admitted with or without `operating_tiers`. |
| `stated_schedule[i].row` | Integer row index. Required when `operating_tiers` is present; `date` stays required and MUST equal that row's date; the row MUST have `amount > 0`; `by_tier[j].tier` indexes the ladder that row uses. Entries strictly increase by `row`. |

#### Rules

1. **Routing is stated, never inferred.** A distribution row is walked through
   `tiers` when its index is in `capital_event_rows`, otherwise through
   `operating_tiers`. `kind`, `label`, amount and date select nothing; § 4.26's
   sentence on `kind` stands.
2. **One walk, one state.** Protocol § VIII.10 steps 1–5 are unchanged except
   that step 3 uses the row's ladder. Accrual, contribution rows, the profit
   measure `P` and `G` of a catch-up, the `until_lp_em` test and the
   `until_lp_irr` hurdle balance all read the single per-party state, so they
   see both ladders' earlier payments. Outcomes (`moic`, `xirr`,
   `promote_total`, `profit_total`) and the terminal `clawback` are over all
   rows.
3. **One preferred return, cumulative.** There is one accrued balance per
   party. An amount a row does not pay stays in the balance and is paid by
   the next row whose ladder reaches a `preferred_return` tier, operating
   rows included. When both ladders carry a `preferred_return` tier their
   `rate` and `accrual` MUST be equal. When only one does, accrual still runs
   and only that ladder pays it; a balance left unpaid after the last row is
   reported with the warning `WF-21` and changes no verdict.
4. **Ladder-local grammar; the document states the tier order.** The
   monotone-hurdle, singleton and terminal-split rules apply to each ladder
   separately. Within a ladder `return_of_capital` and `preferred_return`
   may stand in either order: the order written is the agreement's order and
   no order is a default. Both precede any `catch_up`, which precedes the
   splits, as today.
5. **Row order states the order on equal dates.** Equal-date rows are walked
   in source order (§ 4.26); that order is the document's statement and no
   other order is assumed. Listing the sale before or after the final
   operating row changes the allocation (W2/W3). When a row walked through
   `operating_tiers` and a row walked through `tiers` share a date, the
   notice `WF-20` names the date and the rows, so that a reader checks the
   order against the agreement. It changes no verdict.
6. **Carried balances are compared at the currency quantum.** `stated_carry`
   leaves compare at 2 decimals, half away from zero, both sides; a balance
   that quantizes to zero, including negative zero, reads `0`.
7. **Promote is the GP's receipts above its capital share.**
   `promote_total` = GP distributions − `equity_split.gp` × Σ distributions,
   over every row and both ladders. Return of capital, preferred return and
   the part of a split the GP would receive as an investor are not promote.
   The clawback cap of Protocol § VIII.10 step 5,
   `min(max(0, shortfall), max(0, promote_total))`, reads this figure. One
   name has one meaning, so a one-ladder document reads the same definition.
8. **A negative row is capital.** A row with `amount < 0` is a contribution
   split by `equity_split`, whatever caused it. An operating shortfall that
   the partners fund is therefore capital unless the document states it as
   something else, and this draft gives it nothing else to be (see "Limits").

#### Limits

Stated so that no producer approximates them:

- **A non-cumulative preferred return cannot be stated.** The one balance of
  rule 3 always carries. An agreement whose unpaid return lapses [5] is
  refused, not encoded as a cumulative tier, until the Format has a field
  that states it.
- **A partner loan cannot be stated.** Agreements that treat a shortfall
  advance as a loan repay it ahead of distributions [6]. No row kind says
  so here; the series carried into the waterfall must already be net of
  such a loan, and a document that cannot do that states no waterfall
  claims.
- **One partner funding alone cannot be shown.** Every contribution is
  divided by the fixed `equity_split`. A call that one partner covers for
  the other, with or without dilution, has no statement.

#### Codes **[M]**

Numbers are placeholders until assigned; `WF-04`–`WF-09` and `WF-14` are
unused today.

| Code | Severity | Condition |
|---|---|---|
| `WF-17` | error | `operating_tiers` without `capital_event_rows` or the reverse; an index that is not an integer, repeats, decreases, is out of range, or names a row with `amount ≤ 0` |
| `WF-18` | error | both ladders state `preferred_return` with different `rate` or `accrual` |
| `WF-19` | error | `stated_carry` or `stated_schedule` row index invalid, not increasing, `date` not the row's date, or a schedule entry on a non-distribution row; `by_ladder` or schedule `row` rules above broken |
| `WF-CARRY-DISAGREES` | failure | a stated carried balance differs from the recomputed one |
| `WF-20` | notice | an operating-ladder row and a capital-event row share a date (rule 5) |
| `WF-21` | warning | accrued preferred return remains unpaid after the last row (rule 3) |

`by_ladder` disagreements use the existing `WF-OUTCOME-DISAGREES`.

### Worked documents

All figures below were worked by hand in exact arithmetic (a separate
straight-line script using rational numbers reproduced them); none came from
the reference verifier. Day count `30/360us` with every flow on 1 January, so
each interval is exactly one year. `equity_split` is 0.9 / 0.1 throughout; a
"90/10" payment is pro-rata by balance, which the equal contributions make
0.9 / 0.1.

#### W1 — ordinary: five years, one refinance (the document shown above)

Series:

| Row | Date | Amount | `kind` (advisory) | Ladder |
|---|---|---|---|---|
| 0 | 2027-01-01 | −10,000,000 | acquisition | contribution |
| 1 | 2028-01-01 | 500,000 | operating | operating |
| 2 | 2029-01-01 | 900,000 | operating | operating |
| 3 | 2030-01-01 | 1,000,000 | operating | operating |
| 4 | 2030-01-01 | 4,000,000 | refinance | capital event |
| 5 | 2031-01-01 | 1,100,000 | operating | operating |
| 6 | 2032-01-01 | 1,200,000 | operating | operating |
| 7 | 2032-01-01 | 14,000,000 | disposition | capital event |

Row 0. LP contributes 9,000,000, GP 1,000,000. Unreturned capital 10,000,000.

Row 1 (year 1, operating 500,000). Accrual: 10,000,000 × 0.08 = 800,000.
Pref tier pays 500,000 (LP 450,000, GP 50,000). **Unpaid pref 300,000
carries.** Nothing reaches the 80/20 split.

Row 2 (year 2, operating 900,000). Compound accrual on capital plus unpaid
pref: (10,000,000 + 300,000) × 0.08 = 824,000; accrued 1,124,000. Pref pays
900,000 (LP 810,000, GP 90,000). Unpaid 224,000.

Row 3 (year 3, operating 1,000,000). Accrual (10,000,000 + 224,000) × 0.08 =
817,920; accrued 1,041,920. Pref pays 1,000,000 (LP 900,000, GP 100,000).
Unpaid 41,920 (LP 37,728, GP 4,192).

Row 4 (same date, refinance 4,000,000, capital-event ladder). No time has
passed, so nothing accrues. Tier 0 `return_of_capital` has capacity
10,000,000 and takes all 4,000,000 (LP 3,600,000, GP 400,000). **Carried out
of the event: unreturned capital 6,000,000 (LP 5,400,000, GP 600,000) and
unpaid pref 41,920**, because return of capital stands ahead of the pref tier
in the capital-event ladder.

Row 5 (year 4, operating 1,100,000). Accrual (6,000,000 + 41,920) × 0.08 =
483,353.60; accrued 525,273.60. Pref pays 525,273.60 (LP 472,746.24, GP
52,527.36). Remaining 574,726.40 at 80/20: LP 459,781.12, GP 114,945.28.

Row 6 (year 5, operating 1,200,000). Accrual 6,000,000 × 0.08 = 480,000,
paid in full (LP 432,000, GP 48,000). Remaining 720,000 at 80/20: LP 576,000,
GP 144,000.

Row 7 (same date, sale 14,000,000, capital-event ladder).

- Tier 0, return of capital: 6,000,000 (LP 5,400,000, GP 600,000). 8,000,000
  remains. Unreturned capital is now 0.
- Tier 1, preferred return: accrued balance is 0; pays nothing.
- Tier 2, 70/30 until the LP reaches 12% (Protocol § VIII.10 hurdle balance,
  `B = −xnpv(F, 0.12) × 1.12^5`). The LP's flows so far, each grown to year 5
  at 12% (1.12² = 1.2544, 1.12³ = 1.404928, 1.12⁴ = 1.57351936,
  1.12⁵ = 1.7623416832):

  | Year | LP flow | × factor | Value at year 5 |
  |---|---|---|---|
  | 0 | −9,000,000.00 | 1.7623416832 | −15,861,075.1488 |
  | 1 | 450,000.00 | 1.57351936 | 708,083.7120 |
  | 2 | 810,000.00 | 1.404928 | 1,137,991.6800 |
  | 3 | 900,000.00 | 1.2544 | 1,128,960.0000 |
  | 3 | 3,600,000.00 | 1.2544 | 4,515,840.0000 |
  | 4 | 472,746.24 | 1.12 | 529,475.7888 |
  | 4 | 459,781.12 | 1.12 | 514,954.8544 |
  | 5 | 432,000.00 | 1 | 432,000.0000 |
  | 5 | 576,000.00 | 1 | 576,000.0000 |
  | 5 | 5,400,000.00 | 1 | 5,400,000.0000 |

  The inflows sum to 14,943,306.0352, so `B` = 15,861,075.1488 −
  14,943,306.0352 = 917,769.1136. Capacity = 917,769.1136 ÷ 0.7 =
  1,311,098.7337. The tier pays LP 917,769.11 and GP 393,329.62. The
  operating distributions of years 1–5 are inside `F`: that is the combined
  test.
- Tier 3, 50/50 on the rest: 8,000,000 − 1,311,098.7337 = 6,688,901.2663;
  3,344,450.63 each.

Outcomes:

| | LP | GP |
|---|---|---|
| Contributions | 9,000,000.00 | 1,000,000.00 |
| Operating-ladder distributions | 4,100,527.36 | 599,472.64 |
| Capital-event distributions | 13,262,219.75 | 4,737,780.25 |
| Total distributions | 17,362,747.11 | 5,337,252.89 |
| Multiple | 1.9292 | 5.3373 |
| Net flow by year 0…5 | −9,000,000.00; 450,000.00; 810,000.00; 4,500,000.00; 932,527.36; 10,670,219.75 | −1,000,000.00; 50,000.00; 90,000.00; 500,000.00; 167,472.64; 4,529,780.25 |
| IRR | 0.174901 | 0.445281 |

Checks: distributions total 22,700,000.00, the sum of rows 1–7. LP net present
value is +800,764.33 at 15% and −720,497.13 at 20%, bracketing 17.4901%.
`profit_total` = 22,700,000 − 10,000,000 = 12,700,000. `promote_total` = GP
distributions 5,337,252.89 − 0.1 × 22,700,000 = 5,337,252.89 − 2,270,000 =
3,067,252.89. Of it 129,472.64 came through the operating ladder
(599,472.64 − 0.1 × 4,700,000, which is also 0.1 × the 574,726.40 and
720,000 that reached the 80/20 split). The first draft stated
3,996,725.53, every GP receipt other than capital and pref; that figure
counts the 10% of each split the GP earns as an investor. Expected verdict:
`verified`, with `WF-20` for 2030-01-01 (rows 3, 4) and 2032-01-01
(rows 6, 7).

#### W2 — edge: sale and operating cash on one date, sale listed first

Series: row 0 2027-01-01 −2,000,000; row 1 2028-01-01 +160,000; row 2
2029-01-01 +3,000,000 (sale); row 3 2029-01-01 +200,000 (operating).
`capital_event_rows: [2]`. Capital-event ladder: return of capital; 8% simple
pref; 80/20 until LP multiple 1.5; 60/40. Operating ladder: 8% simple pref;
90/10.

- Row 1: accrual 2,000,000 × 0.08 = 160,000; the cash is exactly the pref
  (LP 144,000, GP 16,000); the split receives nothing.
- Row 2: accrual 160,000. Return of capital 2,000,000 (1,800,000 / 200,000);
  pref 160,000 (144,000 / 16,000); 840,000 remains. LP distributions so far
  144,000 + 1,800,000 + 144,000 = 2,088,000; target 1.5 × 1,800,000 =
  2,700,000; gap 612,000; capacity 612,000 ÷ 0.8 = 765,000 (LP 612,000, GP
  153,000). Last 75,000 at 60/40: LP 45,000, GP 30,000.
- Row 3: same date, nothing accrues, the pref balance is 0, so all 200,000
  goes 90/10: LP 180,000, GP 20,000.

LP 2,925,000 (multiple 1.6250), GP 435,000 (2.1750); operating ladder LP
324,000 / GP 36,000; capital-event ladder LP 2,601,000 / GP 399,000;
`promote_total` 435,000 − 0.1 × 3,360,000 = 99,000; `profit_total`
1,360,000. IRR from the quadratic in `x = 1 + r`: LP
1,800,000x² − 144,000x − 2,781,000 = 0 gives 0.283624; GP
200,000x² − 16,000x − 419,000 = 0 gives 0.487964. Carried after row 2: all
balances 0. Expected verdict: `verified`, with `WF-20` for 2029-01-01
(rows 2, 3).

#### W3 — edge that must fail: the same cash with the operating row first

Rows 2 and 3 of W2 swapped, `capital_event_rows: [3]`, W2's stated outcomes
left in place. Operating 200,000 now meets the 160,000 pref (144,000 /
16,000) and 40,000 at 90/10 (36,000 / 4,000). Sale: capital 2,000,000; pref
0; LP so far 2,124,000, gap 576,000, capacity 720,000 (576,000 / 144,000);
280,000 at 60/40 (168,000 / 112,000). LP 2,868,000 (1.5933, IRR 0.270826),
GP 492,000 (2.4600, IRR 0.583243), `promote_total` 492,000 − 336,000 =
156,000. The LP receives
57,000 less than in W2 from the same cash on the same dates. The operating
totals happen to match (324,000 / 36,000) and `profit_total` is unchanged, so
those claims verify; the other nine disagree. Expected verdict: `failed`.

#### W4 — must be refused: two preferred returns

W2's series without row 3; capital-event pref `0.09 compound_annual`,
operating pref `0.08 simple`. One accrued balance cannot follow two terms.
Expected: `WF-18`, no arithmetic.

#### W5 — must be refused: an event row that is a contribution

`capital_event_rows: [0, 2]` where row 0 is the −2,000,000 acquisition.
Expected: `WF-17`.

#### W6 — must fail: a hand-over that assumes the refinance cleared the pref

W1 with `stated_carry` row 4 stating `accrued_pref: 0` for both parties. The
recomputed balances are 37,728 and 4,192. Expected: `failed`
(`WF-CARRY-DISAGREES` on the two leaves) although the stated distributions
are right.

#### W7 — the other tier order: preferred return first at an event

W1 with the first two tiers of the capital-event ladder exchanged:
`preferred_return`, `return_of_capital`, the 70/30 split to 12%, 50/50.
Rows 0–3 are as in W1; 41,920 of pref is unpaid before the refinance.

Row 4 (refinance 4,000,000). Tier 0 pays the 41,920 (LP 37,728, GP 4,192).
Tier 1 returns 4,000,000 − 41,920 = 3,958,080 of capital (LP 3,562,272, GP
395,808). Carried: unreturned capital 6,041,920 (LP 5,437,728, GP 604,192),
unpaid pref 0.

Row 5 (year 4, operating 1,100,000). Accrual 6,041,920 × 0.08 =
**483,353.60, the same amount as in W1**, where it was
(6,000,000 + 41,920) × 0.08: under compound accrual the base is capital plus
unpaid pref, and the refinance only moved 41,920 from one to the other. What
differs is that nothing is in arrears, so pref takes 483,353.60 (LP
435,018.24, GP 48,335.36) instead of 525,273.60, and 616,646.40 reaches the
80/20 split, 41,920 more than in W1: LP 493,317.12, GP 123,329.28.

Row 6 (year 5, operating 1,200,000). Accrual 483,353.60 again, paid in full;
716,646.40 at 80/20: LP 573,317.12, GP 143,329.28.

Row 7 (sale 14,000,000). Tier 0: nothing accrued. Tier 1: capital 6,041,920
(LP 5,437,728, GP 604,192); 7,958,080 remains. Tier 2: the LP's inflows
grown to year 5 at 12% are 708,083.7120 + 1,137,991.6800 + 1,128,960.0000 +
47,326.0032 + 4,468,513.9968 + 487,220.4288 + 552,515.1744 + 435,018.2400 +
573,317.1200 + 5,437,728.0000 = 14,976,674.3552, so `B` = 15,861,075.1488 −
14,976,674.3552 = 884,400.7936; capacity 884,400.7936 ÷ 0.7 =
1,263,429.7051; LP 884,400.79, GP 379,028.91. Tier 3: 7,958,080 −
1,263,429.7051 = 6,694,650.2949; 3,347,325.15 each.

| | LP | GP |
|---|---|---|
| Operating-ladder distributions | 4,096,670.72 | 603,329.28 |
| Capital-event distributions | 13,269,453.94 | 4,730,546.06 |
| Total distributions | 17,366,124.66 | 5,333,875.34 |
| Multiple | 1.9296 | 5.3339 |
| IRR | 0.174939 | 0.445202 |

`promote_total` 5,333,875.34 − 2,270,000 = 3,063,875.34, of it 133,329.28
through the operating ladder. The LP ends 17,366,124.66 − 17,362,747.11 =
3,377.55 higher than in W1 from the same cash. Expected verdict: `verified`,
with the same two `WF-20` notices.

#### W8 — a preferred return in one ladder, unpaid at the end

Series: row 0 2027-01-01 −1,000,000; row 1 2028-01-01 +50,000 (operating);
row 2 2029-01-01 +1,300,000 (sale). `capital_event_rows: [2]`. Operating
ladder: 8% simple pref; 90/10. Capital-event ladder: return of capital;
80/20. No pref tier stands in the capital-event ladder.

- Row 1: accrual 1,000,000 × 0.08 = 80,000; the 50,000 goes to pref (LP
  45,000, GP 5,000); unpaid 30,000 (27,000 / 3,000).
- Row 2: accrual 80,000, balance 110,000. Return of capital 1,000,000
  (900,000 / 100,000); 300,000 at 80/20 (240,000 / 60,000). The 110,000
  (99,000 / 11,000) is never paid.

LP 1,185,000 (multiple 1.3167), GP 165,000 (1.6500); `promote_total`
165,000 − 0.1 × 1,350,000 = 30,000; `profit_total` 350,000. Expected
verdict: `verified`, with `WF-21`.

### Rationale from the worked documents

W1 and W2 require a row-index schedule key because one date can contain
multiple rows of either ladder. W2 and W3 make equal-date order observable.
W7 distinguishes a tier-order change from an accrual change. The catch-up
target still reads distributions less returned capital, whereas proposed
rule 7 uses a different promote measure; that choice remains open. Carried
balances also require an explicit residue rule, with the pinned function of
Protocol § VIII.5.2 governing fractional-year accrual.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. A document without `operating_tiers`
is walked exactly as today, with two exceptions that the proposed choices bring: it
may now list `preferred_return` ahead of `return_of_capital` (rule 4), and
its `promote_total` has the meaning of rule 7. Reader tier admits the
new fields; Verifier tier recomputes them; no optional profile changes.
Format § 4.27, Protocol § VIII.10, `section-distribution-waterfall.schema.json`,
the `WaterfallVerification` result schema, `protocol.ts`, the diagnostics
registry and both hosts change together. § 4.26 does not change.

## Conformance impact

Existing material that moves, to be changed with the implementation and not
by this document: the 21 cases under `conformance/waterfall/` that carry a
`promote_total` member (and their generated twins), whose figure follows
rule 7, `verify-clawback-capped-at-promote` among them; and any `WF-01` case
that rejects a ladder only because `preferred_return` precedes
`return_of_capital`.

New cases, one per worked document: `verify-two-ladder-refinance` (W1),
`verify-two-ladder-same-date` (W2), `verify-two-ladder-row-order-disagrees`
(W3), `reject-two-ladder-pref-terms` (W4), `reject-event-row-contribution`
(W5), `verify-carry-disagrees` (W6), `verify-event-pref-first` (W7),
`verify-pref-unpaid-at-end` (W8); plus `reject-operating-without-event-rows`,
`reject-event-rows-unordered`, `verify-two-ladder-empty-events`,
`verify-carry-single-ladder`, and a same-date `stated_schedule` case for the
single-ladder contract so the two hosts are held to one reading. Portable
twins under `conformance/runner/` follow from the generator.

## Reference implementation

Follow-up; not part of this document.

- **Files affected:** `packages/uwmd-verify/src/waterfall.ts`,
  `validator.ts` (WF rules), `payload-admission.ts` (`WF-16` leaves),
  `protocol.ts`, `diagnostics.ts`, `section-verification.ts`;
  `implementations/python/uwmd_waterfall.py`,
  `uwmd_validation_structure.py`; the starter summary renderer and CLI text.
- **API surface:** `computeWaterfall` result gains `by_ladder` and per-row
  `carry`; schedule rows gain `row` and `ladder`. No new export.
- **Test plan:** the cases above in both hosts; a host-parity test over the
  same-date schedule; W1 asserted cell by cell against the hand table.

## Alternatives considered

Choices B and C are described in the table under "Proposed change".

- **B, two blocks with stated hand-over.** Each block is simple and today's
  verifier nearly suffices. It fails on the requirement that matters most:
  the combined multiple and IRR have no home, an IRR hurdle in the
  capital-event block cannot see operating distributions unless they are
  restated as opening flows, and a hold that operates, refinances, operates
  and sells needs four blocks whose balances a producer must copy by hand.
- **C, one ladder with tagged tiers.** Compact, but W1 needs
  `preferred_return` ahead of the operating split and behind
  `return_of_capital` at an event, which one ordered list cannot say.
- **Route by `kind`.** Rejected: it turns advisory taxonomy into a rule and
  cannot route a row whose `kind` is `other` or absent.
- **A `ladders` map replacing `tiers`.** Cleaner naming
  (`ladders.operating`, `ladders.capital_event`) at the cost of rewriting
  every existing waterfall document and case. **[M]** The prelaunch policy
  permits it; this draft keeps `tiers` so that one-ladder documents do not
  move.

## Unresolved questions

Maintainer decisions:

- **[M]** Code numbers and the name `WF-CARRY-DISAGREES`.
- **[M]** `tiers` + `operating_tiers` versus a `ladders` map (above).
- **[M]** Whether `stated_carry` should be admitted on one-ladder documents
  (drafted: yes).
- **[M]** Whether the single-ladder same-date schedule difference between the
  hosts is corrected with this RFC or separately. It was read from source and
  not run.
- **[M]** `clawback.basis: lp_preferred_shortfall` requires a pref tier
  (`WF-11`); drafted reading: a pref tier in either ladder satisfies it.
- **[M]** Rule 7 redefines `promote_total` under its existing name. The
  other way to carry the proposed measure is a new name for the new figure and the
  retirement of the old one. Either way the clawback cap reads the figure
  of rule 7.
- **[M]** Whether the catch-up target (`target_promote`, measured on `G`)
  is restated on the measure of rule 7. This draft leaves step 3 as it is.
- **[M]** The numbers and severities of `WF-20` and `WF-21`.

Deferred: more than two parties, more than two ladders, GP-side hurdles,
interim promote escrows (already deferred by RFCs 0035, 0051 and 0059); a
non-cumulative return, partner loans and unequal funding (see "Limits").

## Proposed practice choices

Proposed choices and their rationale follow. None is an accepted ruling.

| Question | Proposed choice | Reason | Source |
|---|---|---|---|
| Tier order at a capital event | The document must state it; both orders are expressible (rule 4, W1 and W7) | Signed agreements use both: capital first and preferred return first | capital first [1], [2]; preferred return first [3], [4] |
| Order of rows on one date | The document must state it; row order is the statement, with notice `WF-20` (rule 5) | The order moves money between the partners (W2/W3: 57,000) and no order is universal | judgment |
| Unpaid preferred return | It carries and is paid from operating cash (rule 3). A return that does not carry is refused until the Format can state it | A cumulative return is the one balance the walk already keeps; the other form exists and is a different agreement | non-cumulative form [5]; otherwise judgment |
| Hurdles and catch-up | They count the distributions of both ladders (rule 2) | The hurdle is on the partner's whole return, and operating cash is part of it | [6] |
| What is promote | Only the GP's receipts above its capital share (rule 7; W1 3,067,252.89, not 3,996,725.53) | The rest of a split is the GP's return as an investor | judgment |
| Preferred return in one ladder only | Admitted; warning `WF-21` when a balance is unpaid at the end (rule 3, W8) | The structure is legitimate, and an unpaid balance at the end is what a reader needs to see | judgment |
| Operating shortfalls funded by partners | Capital, unless the agreement states them as loans (rule 8, "Limits") | A loan is repaid ahead of distributions and is not capital | [6] |

## Sources

- [1] FTI Consulting, *A dealmaker's guide to JV waterfall structuring*,
  Spring 2026,
  <https://www.fticonsulting.com/-/media/files/insights/articles/2026/may/dealmakers-guide-jv-waterfall-structuring.pdf>
- [2] Agreement filed as an exhibit,
  <https://www.sec.gov/Archives/edgar/data/1503707/000150370715000039/nshiexhibit106fountainsrid.htm>
- [3] Agreement filed as an exhibit,
  <https://www.sec.gov/Archives/edgar/data/1452168/000119312511221374/dex103.htm>
- [4] Agreement filed as an exhibit,
  <https://www.sec.gov/Archives/edgar/data/1272430/000119312508080077/dex101.htm>
- [5] Agreement filed as an exhibit,
  <https://www.sec.gov/Archives/edgar/data/929545/000119312516694086/d247915dex101.htm>
- [6] Agreement filed as an exhibit (hurdles count operating cash; member
  loans are repaid ahead of distributions),
  <https://www.sec.gov/Archives/edgar/data/1622353/000114420416087544/v433885_ex10-1.htm>

## Prior art

RFC 0035 (the single ladder), RFC 0036 (the hurdle balance that makes the
combined IRR test closed-form), RFC 0065 (naming a series row by index rather
than inferring it from labels or kinds).
