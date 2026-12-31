---
rfc: 0158
title: List the missing operands of a coverage ratio completely
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0136
  - 0138
---

# RFC 0158: List the missing operands of a coverage ratio completely

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No formula,
window or tolerance is added or changed.

## Summary

A debt service coverage ratio or debt yield that cannot be checked is
`unverifiable`, "with actionable diagnostics". The text does not say whether a
host lists every missing input or stops at the first, so the hosts ask the author
for different things. This is the most frequent difference between the hosts.

## The text today

- Protocol §III.6: an attempted comparison with insufficient evidence is
  `unverifiable`, "with actionable diagnostics"; "Report the nearest missing
  ancestor".
- Format §4.7: "Paired coverage requires identical `coverage_period` on the
  model and loan."

## What each host does

| Statement | Missing | Reference | Python |
|---|---|---|---|
| A ratio in the loan's `sizing_metrics` | `coverage_period` on loan and model | asks for the loan's period | asks for both |
| A ratio in frontmatter `quick_metrics` | `coverage_period` on the model, no single loan | asks for the model's period | asks for the loan only |
| A ratio in `quick_metrics`, a loan that is not a senior or primary one | the matching loan | names that loan's `coverage_period` | names the `debt_structure` section |

The state is `unverifiable` in both hosts in every row.

### Example document

A `noi_model` with `net_operating_income` 60 and a `debt_structure` with
`annual_debt_service` 40 and a stated `dscr_noi` of 1.5, neither with a
`coverage_period`. The Python host asks for two periods. The reference asks for
one; when it is supplied, the next run asks for the other.

## Options

| | A — every missing operand (recommended) | B — the first, in a fixed order | C — at least one |
|---|---|---|---|
| Rule | List each operand of §4.7 that is absent and whose absence does not follow from another listed one | Selector, loan, loan period, model, model period, income, denominator; stop at the first | Hosts agree on the state only |
| Gain | One request to the author | Short reports | No work |
| Cost | Hosts must agree on "follows from" | Several rounds | The request differs by host |

Under A two rules settle "follows from": an operand inside an absent section is
reported as the section; and a loan that no rule can select is reported as
`/sections/debt_structure`, not as a member of a loan that was not selected.

## Recommendation

Option A.

## Conformance impact

One vector for each row of the table.

## Unresolved questions

- **[M]** Option A, B or C.
