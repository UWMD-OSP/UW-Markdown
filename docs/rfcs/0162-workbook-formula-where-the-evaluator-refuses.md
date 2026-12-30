---
rfc: 0162
title: Say what a workbook formula shows where the evaluator refuses
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - protocol-spec
  - core-library
  - tooling
depends_on:
  - 0135
---

# RFC 0162: Say what a workbook formula shows where the evaluator refuses

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No formula
or rounding rule is changed.

## Summary

One pack drives the evaluator and the workbook formulas, and both must agree
exactly. The evaluator refuses some records for reasons a spreadsheet formula
does not see, and the workbook then shows a number that no verifier would
give.

## The text today

- Protocol §VIII.5: both sides compute in binary64 and quantize once.
- Format §2.2: a missing or unknown currency makes "claims requiring currency
  precision unverifiable" (`REQ-02`, `REQ-05`); a number outside the source
  limits is `NUM-03` for the affected claim.

Neither says what an emitted formula shows in these cases.

## What each side does

| Record | Evaluator | Workbook formula |
|---|---|---|
| No `currency_code`, a price per unit or per square foot | refuses, `REQ-02` | a number at two places |
| An operand outside the source-number limits | refuses, `NUM-03` | a number |

### Example document

A multifamily record without `currency_code`, a purchase price of 1,000 and 8
units. The evaluator refuses the price per unit. The formula shows 125.00, at
the two places of a dollar amount nobody declared.

## Options

| | A — the cell shows no figure (recommended) | B — the figure, with a warning | C — outside the parity rule |
|---|---|---|---|
| Rule | Where the evaluator refuses, the cell is empty and the reason is among the workbook's warnings | The formula stays; the warning names it | The text states that parity covers accepted records only |
| Gain | A reader never sees a figure the record cannot support | The workbook stays live | No work |
| Cost | The cell does not come alive when the input is repaired in the sheet | A figure may be copied without its warning | The disagreement remains |

## Recommendation

Option A for a missing currency, which cannot be entered in the sheet as an
operand. For a number outside the limits, B is acceptable.

## Conformance impact

None on verifiers. The formula parity tests gain one record for each row.

## Unresolved questions

- **[M]** Option A, B or C, for each row.
