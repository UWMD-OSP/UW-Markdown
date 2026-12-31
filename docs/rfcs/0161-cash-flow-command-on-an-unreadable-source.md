---
rfc: 0161
title: Fix the refusal code of verify-cash-flows on an unreadable source
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0004
  - 0157
---

# RFC 0161: Fix the refusal code of verify-cash-flows on an unreadable source

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No financial
rule is involved.

## Summary

Every portable command refuses a document it cannot read. For
`verify-cash-flows` the reference reports `CALC-CF-SERIES`; the Python host
reports the code of the defect, as both hosts do for every other command.

## The text today

- Protocol §II.6a.1: a named variant that is absent is refused with `{ error }`
  and a `CALC-` code. An unreadable source is not mentioned.
- Protocol §VIII.9.4: "A declaration naming a missing, malformed, or
  wrong-variant series raises `CALC-CF-SERIES`." This speaks of a series, not of
  the document.

## What each host does

| Document | Reference | Python |
|---|---|---|
| A frontmatter line outside the restricted form | `CALC-CF-SERIES` | `UNSUPPORTED_YAML_FEATURE` |
| A block that is not JSON | `CALC-CF-SERIES` | `SOURCE_BLOCK_MALFORMED` |
| The same, with `validate` or `parse` | the code of the defect | the same |

### Example document

Any valid record with the frontmatter line `tags: [a, b]`.

## Options

| | A — the code of the defect (recommended) | B — `CALC-CF-SERIES` for all | C — `CALC-CF-SERIES` with the defect as `cause` |
|---|---|---|---|
| Gain | One rule for all commands; the author learns what to repair | One code per command | Both facts |
| Cost | The reference changes | The message blames a series that may be sound | A nested refusal only this command has |

## Recommendation

Option A.

## Conformance impact

One case for each row of the table.

## Unresolved questions

- **[M]** Option A, B or C.
