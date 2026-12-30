---
rfc: 0157
title: Fix which refusal a document with several defects gets
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0102
  - 0154
---

# RFC 0157: Fix which refusal a document with several defects gets

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No financial
rule is involved.

## Summary

A reader refuses a document with one code. When the document has two defects the
text does not say which code that is, so two hosts give different reasons for
the same refusal.

## The text today

The codes are registered in `spec/diagnostics/registry.json`. Protocol §III.6
separates an unsupported version (`valid: null`) from malformed content
(`valid: false`), which makes the choice visible in an assessment. No order is
stated for a source that is both.

## What each host does

| Document | Reference | Python |
|---|---|---|
| A frontmatter line outside the restricted form, and a block that is not JSON | `UNSUPPORTED_YAML_FEATURE` | `SOURCE_BLOCK_MALFORMED` |
| Another `uw_version`, and a block that is not JSON | `UNSUPPORTED_FORMAT_VERSION` | `SOURCE_BLOCK_MALFORMED` |
| A block that is not JSON, and a byte that is not UTF-8 | `SOURCE_BLOCK_MALFORMED` | refused without a code |

The reference reads the frontmatter first. The Python host reads the blocks
first.

### Example document

Frontmatter with `uw_version: "9.0"` and one block whose body is `{a: 1}`. The
reference answers that it does not know the version; the Python host answers
that the block is malformed.

## Options

| | A — reading order (recommended) | B — all defects | C — any one of them |
|---|---|---|---|
| Rule | Bytes, delimiters, frontmatter form, version, then blocks in source order. The first defect is the refusal. | A refusal lists every defect in that order | The code is informative; hosts agree on the refusal only |
| Gain | A document of another version is never judged by this version's block rules | An author repairs a file once | No work |
| Cost | None known | Later defects may only follow from the first | A tool cannot act on the code |

## Recommendation

Option A. It follows from the version rule: a reader that does not know the
version cannot say that its blocks are malformed.

## Conformance impact

One case for each row of the table.

## Unresolved questions

- **[M]** Option A, B or C.
