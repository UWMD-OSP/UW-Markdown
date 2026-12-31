---
rfc: 0154
title: Define the bytes and lines of a source document
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0102
---

# RFC 0154: Define the bytes and lines of a source document

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No financial
rule is involved.

## Summary

The Format calls a document "a UTF-8 encoded plain text file" and gives
line-based rules for frontmatter and blocks. It does not say what ends a line,
what a reader does with bytes that are not UTF-8, or how exact the `---`
delimiter is. The same file is a valid record for one host and refused, or read
with fewer sections, by the other.

## The text today

- Format §2.1: UTF-8 text; frontmatter "delimited by `---` / `---`".
- Format §2.4: a block opens and closes on *a line* with a stated content.
- Protocol §VI.3 requires strict UTF-8 for the institution configuration only.

## What each host does

| Input | Reference | Python |
|---|---|---|
| Lines end in a bare carriage return everywhere | `UNSUPPORTED_FORMAT_VERSION` | accepted |
| Bare carriage returns inside the frontmatter only | `UNSUPPORTED_YAML_FEATURE` | accepted |
| A CRLF file with one more carriage return after a frontmatter number | the text `28000000\r` | the number |
| Bare carriage returns around one block | accepted, block not seen | accepted, block read |
| A byte that is not UTF-8, in prose | accepted, replaced by U+FFFD | refused without a code |
| First `---` with a space before or after it | accepted | `UNSUPPORTED_FORMAT_VERSION` |
| Second `---` with a space after it | accepted | refused without a code |
| No second `---` | `UNSUPPORTED_YAML_FEATURE` | refused without a code |

A leading byte order mark, CRLF, and U+2028 in prose are read alike by both.
The third row is the serious one: a section disappears without any message.

### Example documents

1. A valid record saved with a bare carriage return after every line.
2. A valid record with the byte `FF` in a prose paragraph.
3. A valid record whose first line is three hyphens and one space.

## Options

| | A — strict and coded (recommended) | B — tolerant | C — bare carriage return refused |
|---|---|---|---|
| Line end | LF, CRLF or bare CR | LF, CRLF or bare CR | LF or CRLF; a bare CR outside a JSON string is refused |
| Not UTF-8 | refused with a registered code | replaced by U+FFFD | refused with a registered code |
| `---` | exactly three hyphens, then only spaces or tabs, as §2.4 has for a closing fence | the same, with leading spaces allowed | as A |
| No second `---` | refused with a registered code | the same | the same |

Under every option a section can no longer vanish silently.

## Recommendation

Option A. A byte that cannot be decoded must not be replaced: a digest over the
source and the figures read from it would no longer describe the same text.

## Conformance impact

One case for each row of the table, in bytes. A runner must pass the file
through without changing line ends.

## Unresolved questions

- **[M]** Option A, B or C for the bare carriage return.
- **[M]** Whether the two new refusals get their own codes or share
  `SOURCE_BLOCK_MALFORMED`. Recommended: one new code each, since neither
  concerns a block.
