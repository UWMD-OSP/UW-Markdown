---
rfc: 0164
title: Say whether a quoted debt service stands in for a payment outside the number limits
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0135
  - 0138
---

# RFC 0164: Say whether a quoted debt service stands in for a payment outside the number limits

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. What a quoted
total may prove is a financial question: this draft describes the choices and
does not settle one.

## Summary

A loan can state both a payment schedule and an annual total. When one payment
is written with more digits than the limits allow, the schedule cannot be
added. The reference then divides by the stated total and verifies the
coverage ratio; the Python host leaves the ratio unverifiable.

## The text today

- Protocol §II.2.1: "With incomplete rows identify missing intervals and allow
  conditional division on a positive quote of the same basis."
- The same section: apply "resource limits per claim (`NUM-03`)".
- RFC 0138: "A positive quoted total suffices for division, not verification of
  the payments."

A row whose amount is outside the limits is complete in form. The text does not
say whether it counts as an incomplete row, or as invalid evidence of the ratio.

## What each host does

| Document | Reference | Python |
|---|---|---|
| One interest amount over the limits, annual total stated | ratio `verified` | ratio `unverifiable`, `NUM-03` |
| The same without the annual total | `unverifiable`, `NUM-03` | the same |
| An operating line over the limits, NOI stated | ratio `unverifiable`, `NUM-03` | the same |

Both hosts leave the annual total itself unverifiable in the first row.

### Example document

NOI 60, `annual_debt_service` 40, a stated `dscr_noi` of 1.5 and one scheduled
payment with principal 10 and interest `1.9999999999999999999999999`.
60 / 40 = 1.5 agrees with the quote; the schedule adds to about 12.

## Options

| | A — the limit reaches the ratio (recommended) | B — the quote suffices |
|---|---|---|
| Rule | Evidence that is present but invalid or outside the limits makes the ratio unverifiable, as it does for the numerator | A positive quote of the same basis is always enough |
| Gain | Numerator and denominator follow one rule; a quote cannot cover a bad payment | One long token does not hide a ratio |
| Cost | One long token leaves the ratio open | The ratio can be verified against a total the schedule contradicts |

## Recommendation

Option A.

## Conformance impact

One vector for each row of the table.

## Unresolved questions

- **[M]** Option A or B.
