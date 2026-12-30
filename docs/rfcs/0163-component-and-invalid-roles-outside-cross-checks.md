---
rfc: 0163
title: Say what a component or invalid block role means outside the cross-checks
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0040
  - 0066
  - 0080
---

# RFC 0163: Say what a component or invalid block role means outside the cross-checks

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. Whether a
figure of a part may stand for the whole property is a financial question: this
draft describes the choices and does not settle one.

## Summary

A block whose `_role` is `component` speaks for a part of the property; a block
with an unknown or null role has no valid role. The general §5.3 cross-check
selection rule excludes both.
The hosts differ on capital-stack operand selection and on class field
contracts. These are separate questions: the Format already extends existing
role/variant resolution to the additive class sections, while the stack
verifier needs its own reading of the operand-selection text.

## The text today

- Format §5.3 (cross-checks): "Exclude component-role blocks and invalid roles
  before every selection step, including standalone".
- Protocol §VIII.2 (calculations): the same for a map of variants, and "a
  standalone block without an explicit selection resolves as before".
- Format §4.24: the sizing figures read `noi_model.net_operating_income`,
  total cost and value. No rule names the block.
- Format, “Official class sections” introductory paragraph: "These additive
  sections use the same bare block body and role/variant resolution as existing
  standard sections." It continues: "Fixed field contracts are enforced by core
  (CLS-04 invalid stated field; missing sections are stage gaps under §5.1)."
  The first sentence materially supports excluding component/invalid roles
  during class selection. Whether field contracts also validate each authored
  component independently must be addressed separately from selection.

## What each host does

| Document | Reference | Python |
|---|---|---|
| Stack figure `ltv_through`; the one `valuation` block has `_role: "component"` | `verified` | `unverifiable` |
| The same with `_role: null` (also `ROLE-01` in both hosts) | `verified` | `unverifiable` |
| Stack figure `coverage`; the one `noi_model` block has `_role: "component"` | `verified` | `unverifiable` |
| The one `capital_stack` block itself has `_role: "component"` or `_role: null` | `verified` | refuses, `CALC-RESOLVE-002` |
| A `dc_power` or `dc_revenue` block with `_role: "component"` and required fields missing | `CC-16`, no field finding | `CLS-04` for each field, no `CC-16` |

### Example document

Tranches of 600 and 100, a stated `ltv_through` of 0.70 at position 2, and one
`valuation` block with `underwritten_value` 1,000 and `_role: "component"`.
700 / 1,000 = 0.70 agrees, but the value is that of a part of the property.

## Stack verifier options

| | A — one rule for all property-level reads (recommended) | B — a standalone block always counts | C — component excluded, invalid role read |
|---|---|---|---|
| Rule | A component or invalid role is never a property-level operand: the figure is `unverifiable` | The role matters only among several blocks | The role `component` is respected; a bad role is only reported |
| Gain | One rule; no part stands for the whole | Fewer unverifiable figures | A typing mistake does not hide a figure |
| Cost | A lone block with a wrong role yields no figure | A component's value is verified as the property's | Two rules |

## Class field contracts

The existing additive-section sentence already imports role/variant resolution;
none of the stack options decides whether fixed-field validation also visits
blocks excluded by that resolution.

| | C1 — validate selected eligible blocks | C2 — validate every authored class block |
|---|---|---|
| Selection | Existing role/variant resolution | The same existing resolution |
| Field validation | A component or invalid-role block supplies no selected property-level contract | Its authored fields are checked independently even though it cannot supply property-level operands |
| Required clarification | State that fixed-field checks share selection eligibility | Distinguish authored-block validation from property-level selection |

## Recommendation

For stack verifier operands, option A. For class contracts, first apply the
existing additive-section resolution sentence: do not treat this as an absence
of a selection rule. Clarify separately whether every authored component owes
the fixed field contract even when it is excluded from property selection.
Acceptance must state each decision independently.

## Conformance impact

One vector for each row of the table.

## Unresolved questions

- **[M]** Stack verifier operands: option A, B or C.
- **[M]** Class contracts: does the existing resolution sentence govern only
  selection, or also which authored blocks receive fixed-field validation?
- **[M]** Whether the calculation rule for a standalone block (§VIII.2) follows.
