---
rfc: 0165
title: Let a loan declare an appraised value or the lesser of price and value as its LTV basis
status: draft
author: UWMD maintainers
created: 2026-12-30
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0092
  - 0138
---

# RFC 0165: Let a loan declare an appraised value or the lesser of price and value as its LTV basis

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. Which value a
loan-to-value ratio divides by is a financial convention: this draft describes
the choices and does not settle one.

## Summary

A loan declares the value behind its loan-to-value ratio in
`debt_structure.ltv_basis`. The three admitted words are `purchase-price`,
`underwritten-value` and `total-project-cost`. The valuation section has a
second statement of the same fact, `value_used_for_ltv_basis`, whose words
also include the appraised value and the lesser of two values. A loan measured
either of those ways has no word for it, so its ratio cannot be verified.

## Motivation

- Format §4.6: `"value_used_for_ltv_basis": "appraised | underwritten |
  lesser_of | purchase_price"`, beside the figure `value_used_for_ltv`.
- Format §2.2 and `spec/schemas/debt-structure-ltv.schema.json`: `ltv_basis`
  is `purchase-price`, `underwritten-value` or `total-project-cost`.
- Protocol and Format, per-loan basis: the `ltv` of every class uses the
  loan's own explicit basis "and has no fallback".

The two vocabularies share two meanings, spelled differently. `appraised` and
`lesser_of` have no counterpart on the loan, and `total-project-cost` has none
in the valuation. No text relates the two fields, no check reads
`value_used_for_ltv` or its basis, and no text says which two values
`lesser_of` compares.

Take a loan of 600, a price of 1,000 and an appraised value of 900. On the
lesser of price and value the ratio is 600 / 900 = 0.666667, stated as 0.6667.

| The author writes on the loan | Result today |
|---|---|
| `appraised-value`, or a word for the lesser value | error `COVERAGE-001`; the ratio is `unverifiable` |
| `purchase-price` | the ratio is `failed` (600 / 1,000 = 0.6), and `CC-02` warns |
| nothing | the ratio is `unverifiable` |
| `underwritten-value`, with the appraised figure typed into `underwritten_value` | verifies, but the record then calls an appraiser's opinion the underwriter's own value |

A bank that finances a purchase is a common case: see the practice described
in draft RFC 0153, whose citation is still to be checked.

## Proposed change

| | A — two named bases (recommended) | B — one basis that points to the stated figure | C — no new basis |
|---|---|---|---|
| Rule | `ltv_basis` gains `appraised-value` and `lesser-of-price-and-appraised-value` | `ltv_basis` gains `value-used-for-ltv`, which selects `valuation.value_used_for_ltv` | The vocabulary stays; the text says such a ratio cannot be verified |
| Denominator | `valuation.appraised_value`, or the smaller of `valuation.purchase_price` and `valuation.appraised_value` | The stated figure, whatever it is | none |
| Gain | The denominator is built from stated facts, and a wrong choice fails | One word covers every practice | Nothing changes |
| Cost | A further practice needs a further word | A wrong figure verifies, unless a second rule ties it to `value_used_for_ltv_basis` | A correct loan stays unverifiable, or is declared on a basis it does not use |

### Option A in full

1. `appraised-value` selects `valuation.appraised_value`.
2. `lesser-of-price-and-appraised-value` selects the smaller of
   `valuation.purchase_price` and `valuation.appraised_value`. Both MUST be
   stated. The smaller of one stated figure and one absent figure is not a
   denominator: the ratio is `unverifiable` with `REQ-02`. An implementation
   MUST NOT leave this to a `min` function that passes over a null.
3. Zero and negative operands, precision and the comparison follow the
   existing `ltv` rules. There is no fallback to another value.
4. `CC-02` uses the same denominator and keeps its tolerance.
5. `conventions.ltv_basis` admits the same words and must still equal the
   loan's own basis.
6. The stack figure `ltv_through` keeps reading `underwritten_value` only.

### What each option costs an existing file

| File | A | B | C |
|---|---|---|---|
| States one of the three words | nothing | nothing | nothing |
| States no `ltv_basis` | nothing; its ratio stays `unverifiable` until the author adds a word | the same | the same |
| States `value_used_for_ltv_basis: "lesser_of"` or `"appraised"` | nothing; the author can now add the matching word on the loan | the author adds one word, and `value_used_for_ltv` becomes an operand: a stale figure there starts to fail | nothing |
| States a word outside the three | already an error; a file that already uses one of the two new words becomes valid | already an error | already an error |

No tracked example or fixture states `lesser_of` or `appraised` in
`value_used_for_ltv_basis`; those that state the field say `purchase_price`.

## Recommendation

Option A. The operands are stated facts with their own fields, so a Verifier
checks the choice as well as the division. Option B would accept any figure an
author types. The two valuation fields stay descriptive under option A; whether
they should be checked against the loan's basis, or removed, is a separate
question.

## Compatibility analysis

Prelaunch 4.x; no compatibility layer. The change adds words to a closed
vocabulary and alters no result for a file that states one of today's three.
Both tiers are affected: the Reader tier admits the words, the Verifier tier
selects the denominator. The pro-forma profile shares the registry.

## Conformance impact

No existing case changes. New shared cases, each for both hosts and worked by
hand with a loan of 600:

| Case | Basis | Price | Appraised value | Stated | Expected |
|---|---|---|---|---|---|
| appraised, agrees | `appraised-value` | 1,000 | 1,200 | 0.50 | verified: 600 / 1,200 |
| appraised, disagrees | `appraised-value` | 1,000 | 1,200 | 0.60 | failed; `CC-02` warns |
| appraised, absent | `appraised-value` | 1,000 | — | 0.60 | `unverifiable`, `REQ-02`; `CC-02` skipped |
| lesser is the value | lesser of | 1,000 | 900 | 0.6667 | verified: 600 / 900 |
| lesser is the price | lesser of | 1,000 | 1,200 | 0.60 | verified: 600 / 1,000 |
| lesser, wrong operand | lesser of | 1,000 | 900 | 0.60 | failed; `CC-02` warns |
| lesser, equal | lesser of | 1,000 | 1,000 | 0.60 | verified |
| lesser, price absent | lesser of | — | 900 | 0.6667 | `unverifiable`, `REQ-02`; `CC-02` skipped |
| lesser, value absent | lesser of | 1,000 | — | 0.60 | `unverifiable`, `REQ-02`; `CC-02` skipped |
| lesser, zero operand | lesser of | 1,000 | 0 | 0.60 | `unverifiable`, `NUM-01` |
| record convention differs | loan `appraised-value`, record `purchase-price` | 1,000 | 1,200 | 0.50 | the existing contradiction result |

## Reference implementation

A follow-up after acceptance.

- **Files affected:** `spec/metrics/builtin.json` (the `ltv` entry of all
  twelve classes) and the generated dictionary, the twelve builtin packs,
  `debt-structure-ltv.schema.json`, `pro-forma-claim.schema.json`,
  `pro-forma-types.ts`, `pro-forma-identities.ts`, `validator.ts`, the
  corresponding Python modules, and Format §§2.2 and 4.7 with the per-loan
  basis paragraph of both specifications.
- **API surface:** two more members of the basis vocabulary.
- **Test plan:** the table above in both hosts, and exact workbook parity for
  each branch, including the branch with an absent operand.

## Alternatives considered

Options B and C are in the table. Taking the basis from
`value_used_for_ltv_basis` when the loan states none was also weighed: it is a
fallback, which RFC 0092 excludes, and a record can hold several loans on
different bases beside one valuation.

## Unresolved questions

- **[M]** Option A, B or C.
- **[M]** The two values that are compared. This draft takes the price and the
  appraised value, because the estimate a lender relies on is usually the
  appraiser's. A lender that takes the lesser of the price and its own
  underwritten value needs a third word.
- **[M]** Whether "price" is the contract price or the full acquisition cost.
  `valuation.purchase_price` states the first; a rule written for cost may
  include more.
- **[M]** The names, and one naming pattern with the leasehold bases of draft
  RFC 0143 (`leasehold-lower-of`).
- **[M]** Whether `value_used_for_ltv` and its basis stay, are checked against
  the loan, or are removed.

## Prior art

RFC 0092 and RFC 0138 (an explicit basis per loan, no fallback), draft RFC
0143 (the lower of price and value for a leasehold) and draft RFC 0153
(`CC-02` without a declared basis).
