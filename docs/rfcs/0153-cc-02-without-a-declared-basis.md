---
rfc: 0153
title: State what CC-02 does when the loan declares no LTV basis
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0037
  - 0079
  - 0143
---

# RFC 0153: State what CC-02 does when the loan declares no LTV basis

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. Which value a
loan-to-value ratio divides by is a financial convention: this draft describes
the choices and does not settle one.

## Summary

`CC-02` compares the value behind the stated loan-to-value ratio with
`valuation`. When the loan does not say which value that is (`ltv_basis`), one
host skips the check and the other assumes a value and may warn.

## The text today

- Format §5.3: "UW value in `valuation` must match value used for LTV in
  `debt_structure`."
- Protocol and Format, per-loan basis: every class's `ltv` "uses that same
  selected loan and explicit basis … and has no fallback. … `CC-02` uses the
  same loan's declared basis and retains its existing tolerance/applicability."

"Declared basis" and "no fallback" point to a skip. "Retains its existing
applicability" can be read as keeping the older behavior, which ran without a
basis (RFC 0079).

## What each host does

| Record | Reference | Python |
|---|---|---|
| `ltv` stated, no `ltv_basis`, `valuation` present | `skipped`, `field_absent` | `evaluated` against `underwritten_value`, else `purchase_price`; may warn |
| Recognized `ltv_basis`, positive stated basis value, loan and ratio | `evaluated` against the declared value | `evaluated` against the declared value |
| Recognized `ltv_basis`, its value absent | `skipped`, `field_absent` | `skipped`, `field_absent` |
| No basis, both valuation values present, ratio agrees only with purchase price | no `CC-02` warning; otherwise clean validation can stay `clean` | `CC-02` warning; validation becomes `warnings` |
| `assess` on the first record | the check is listed as skipped | the check is listed as skipped, and the same report can still carry its `CC-02` warning |

Declared bases are already decided by RFC 0092: `purchase-price` selects
`valuation.purchase_price`, `underwritten-value` selects
`valuation.underwritten_value`, and `total-project-cost` selects
`sources_uses.total_project_cost`. The Python implementation now honors these
choices without falling back when the selected value is absent. That repair
is independent of this draft; no undeclared-basis behavior changes.

### Example document

`debt_structure`: `loan_amount` 600, `ltv` 0.6, no `ltv_basis`.
`valuation`: `purchase_price` 1,000, `underwritten_value` 1,200. The stated
ratio agrees with the price (600 / 1,000 = 0.6) and not with the underwritten
value (600 / 1,200 = 0.5). The reference says nothing. The Python host warns
that 0.6 does not match, although the author never said which value was meant.

### Why an assumed order can warn on a correct loan

On the purchase of an existing property a United States bank is understood to
divide by the lesser of the acquisition cost and the estimated value: 12 CFR
Part 34, Subpart D, Appendix A, definition of "Value". **To be checked before
acceptance:** the text of the appendix was not read for this draft; the
citation and the paraphrase come from memory and from draft RFC 0143, source
[11].

A fixed order that starts with `underwritten_value` differs from that
practice whenever the price is the lower figure, and one that starts with
`purchase_price` whenever the value is. In the example the lesser of 1,000 and
1,200 is 1,000, and 600 / 1,000 = 0.6 is what such a bank states: the loan is
correct and Python warns. With a price of 1,200 and a value of 1,000 the same
bank states 600 / 1,000 = 0.6, and an order that starts with the price would
compare 0.5 and warn. No fixed order fits both, and other lenders use other
rules. Only the author can say which value was meant.

## Options

| | A — skip with `field_absent` (recommended) | B — assume `underwritten_value`, then `purchase_price` | C — skip, and add a finding asking for the basis |
|---|---|---|---|
| Rule | No declared basis, no comparison | A fixed order of assumed values | As A, with a new informational finding |
| Gain | Same rule as the `ltv` metric; no guessed convention | A check runs on more records | The author learns what is missing |
| Cost | Fewer records are compared | A false warning on a correct record | A new code; `assess` already asks for the basis |

## Recommendation

Option A, for the consistency of `CC-02` with the metric it explains, and
because an assumed order can warn on a correct loan.

A skip must be visible. Under option A both hosts list `CC-02` as not
compared, in the coverage of `validate` and in `skipped` of `assess`: status
`skipped`, reason `field_absent`, with a detail that names
`debt_structure.ltv_basis`. Neither host reports a `CC-02` finding beside that
entry. A reader then sees that the ratio was not checked, not that it passed.

A loan measured on the lesser of price and value cannot declare that basis
today; draft RFC 0165 describes that gap. Option A does not depend on it.

## Conformance impact

Shared vectors already cover agreement, disagreement and an absent value for
each declared basis. Acceptance of this draft additionally needs a vector
without a basis, for `validate` and for `assess`, that requires the skip entry
and no `CC-02` finding. Tests of the undeclared assumed order (from RFC 0079) remain
unchanged until that decision.

## Unresolved questions

- **[M]** Option A, B or C.
- **To be checked.** The wording of 12 CFR Part 34, Subpart D, Appendix A,
  "Value", against the published text.
