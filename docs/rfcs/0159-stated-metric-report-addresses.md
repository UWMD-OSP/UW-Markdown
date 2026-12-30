---
rfc: 0159
title: Fix how a stated-metrics report addresses a block and an absent class
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0092
---

# RFC 0159: Fix how a stated-metrics report addresses a block and an absent class

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No figure or
comparison is changed.

## Summary

The report of `verify-metrics` says where each figure is stated. For a single
block that names a variant on its fence, one host leaves the variant out. For a
document without an asset class, one host leaves the member out and the other
writes null, which the report schema does not admit.

## The text today

`spec/schemas/stated-metrics-report.schema.json`: `path` is "Where the document
states it, e.g. `quick_metrics.dscr_noi` or `valuation[base].cap_rate`", and
`asset_class` is a required string (`required` includes `asset_class`). Neither says when the variant is written, or what
stands for an absent class.

## What each host does

| Document | Reference | Python |
|---|---|---|
| One `property` block with `variant=alt` | `property.total_units` | `property[alt].total_units` |
| One `debt_structure` block with `variant=alt` | `debt_structure.sizing_metrics.dscr_noi[0].value` | `debt_structure[alt].sizing_metrics.dscr_noi[0].value` |
| No `asset_class`, or null | member absent | `asset_class: null` |

### Example document

A record whose one `debt_structure` block is opened with `variant=alt` and
states a coverage ratio. The reference's address does not tell the reader that
the figure belongs to the alternative loan.

## Options

| | A — the variant whenever the fence states one (recommended) | B — only where the section has several |
|---|---|---|
| Gain | The address does not change when a second variant is added | It matches the Format §2.2d pointer of a direct block |
| Cost | It differs from that pointer | The same figure gets another address later |

For the class: omit the member (recommended, removing `asset_class` from the schema's
`required` array while retaining its string type when present), or admit null
in its type while retaining it in `required`.

## Recommendation

Option A, and omit an absent class. The proposal includes removing
`asset_class` from `spec/schemas/stated-metrics-report.schema.json`'s `required`
array and synchronizing the report type and normative report text. The schema
is unchanged until this proposal is accepted.

## Conformance impact

One vector for each row of the table.

## Unresolved questions

- **[M]** Option A or B.
- **[M]** Omit an absent class, or admit null in the schema.
