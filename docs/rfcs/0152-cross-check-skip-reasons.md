---
rfc: 0152
title: Fix which skip reason a cross-check records
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - format-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0037
  - 0040
  - 0098
---

# RFC 0152: Fix which skip reason a cross-check records

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No
comparison, tolerance or financial rule is added or changed.

## Summary

Format §5.3 names four reasons for a skipped check and does not say which one
applies when several hold, or in what order a check looks at its inputs. Two
conforming hosts therefore give different `coverage` for almost every
document. Add one table that fixes the reason for each check.

## The text today

Format §5.3 (Coverage): a check is `evaluated` "when the comparison was
actually performed", or `skipped` "with one of four reasons —
`section_absent`, `variant_unresolvable`, `field_absent`, `not_applicable`".
Role evidence is emitted "only for selections from sections bearing roles,
even when a later field check skips comparison". Neither sentence orders the
reasons. RFC 0037 gives one example: `CC-15` without a base schedule is
`not_applicable`.

## What each host does

| Shape | Reference | Python |
|---|---|---|
| `CC-11`, no `components` section | `not_applicable` | `section_absent` |
| `CC-12`, not mixed use or no `components` | `not_applicable` | `section_absent` |
| `CC-15`, no `lease_up_schedule` | `not_applicable` | `section_absent` |
| `CC-12`, `CC-15` skipped as above, role-bearing `noi_model` | no `resolutions` | `resolutions.noi_model` |
| `CC-13`, class without a property-level size | `not_applicable` | `section_absent` |
| `CC-02`, `CC-05`, `CC-08`, `CC-09`, `CC-10`: one section absent, the other without an eligible block | `section_absent` | `variant_unresolvable` |
| `CC-01`, `CC-05`, `CC-06`: one section absent, a field of the other absent | `section_absent` | `field_absent` |
| A class rule (`CC-DC-*`) reads a section without an eligible block | `CC-16` | no `CC-16` |

The verdict never differs: coverage does not change `overall_status`.

### Example documents

1. A multifamily record with a `property` block only: `CC-11`, `CC-12` and
   `CC-15` differ.
2. A record without `due_diligence` and `sources_uses` whose one `valuation`
   block has `_role: "component"`: `CC-02`, `CC-08` and `CC-10` differ.
3. A data-center record whose one `dc_revenue` block has `_role: "component"`:
   only the reference reports `CC-16` (see also RFC 0163).

## Options

| | A — precondition, then sections, then fields (recommended) | B — sections first | C — reason is informative |
|---|---|---|---|
| Rule | Test in this order: the check's precondition (`not_applicable`); each section in the order of the §5.3 table (`section_absent`, then `variant_unresolvable`); each field (`field_absent`). The first that fails is the reason. | The same without the first step; `not_applicable` is kept for class limits | Hosts agree on `evaluated` or `skipped` only |
| Gain | A reader can tell "this check is not about you" from "you left something out" | Fewer special cases | No work |
| Cost | A precondition column in the table | An ordinary apartment record looks incomplete | The reason cannot be relied on by a tool |

Under A the preconditions are: `CC-11` a `components` section is present;
`CC-12` the class is `mixed_use` and `components` is present; `CC-13` the class
has a property-level primary size; `CC-15` a base or default lease-up schedule
is present. No other check has one.

## Recommendation

Option A. It keeps the RFC 0037 example and is what the reference does.
`resolutions` records only selections the check reached under that order.

## Conformance impact

One shared vector for each row of the table above. Existing expectations that
name a reason are read again; none is known to change under A.

## Unresolved questions

- **[M]** Option A, B or C.
- **[M]** Whether `CC-16` also names a section that only a class rule reads.
  The §5.3 table says "a section a cross-check reads"; class rules carry `CC-`
  codes but are not in that table. Recommended: yes, because the reader is
  otherwise not told that the rule did not run.
