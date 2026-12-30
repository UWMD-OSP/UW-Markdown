---
rfc: 0160
title: Say what a sizing figure is over a repeated tranche id or outside the number range
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - format-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0026
  - 0121
---

# RFC 0160: Say what a sizing figure is over a repeated tranche id or outside the number range

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. Which tranche
a coverage figure means is a financial statement of the author: this draft
describes the choices and does not settle one.

## Summary

A `coverage` figure names one tranche by id (`over`). When two tranches carry
that id, one host takes the first and can report the figure as `verified`; the
other reports it as `unverifiable`. The hosts also differ on a figure whose
computation leaves the binary64 range.

## The text today

Format §4.24: `id` MUST be unique within the section (`CS-01`), and `over`
selects "a single tranche `id`". "A figure that reads a tranche field the
document does not supply is `unverifiable`." The text does not say what the
figures of a stack with a repeated id are; `CS-01` is a finding of `validate`,
not of the stack verifier.

## What each host does

| Stack | Reference | Python |
|---|---|---|
| `coverage` over an id that two tranches carry | uses the first; `verified` or `failed` | `CS-SIZING-UNEVALUABLE`, `unverifiable` |
| A figure whose recomputation is infinite | `CS-SIZING-DISAGREES`, `failed` | `CS-SIZING-UNEVALUABLE`, `unverifiable` |

### Example documents

1. Net operating income 60. Tranches `b` (mezzanine, 100 at 5%) and a second
   `b` (mezzanine, 50 at 5%), interest only. A stated `coverage` over `b` of
   12.00 is 60 / 5, the first tranche. For the second it would be
   60 / 2.50 = 24.00.
2. A stated `ltv_through` over an `underwritten_value` of 1e-308.

## Options

| | A — unverifiable (recommended) | B — the first in stack order |
|---|---|---|
| Gain | No figure is verified on a reading the author did not state | A result for every stack |
| Cost | A repeated id hides a correct figure until it is repaired | 12.00 is verified while 24.00 is as good a reading |

For a figure outside the range: `unverifiable`, as for every other unusable
operand (recommended), or `failed`.

## Recommendation

Option A, and `unverifiable` for a figure outside the range.

## Conformance impact

One vector for each row of the table. The reference test that pins `failed` for
the second row changes with the accepted rule.

## Unresolved questions

- **[M]** Option A or B.
- **[M]** The state of a figure outside the binary64 range.
