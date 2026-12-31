---
rfc: 0156
title: State where reserved object names are refused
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

# RFC 0156: State where reserved object names are refused

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No financial
rule is involved.

## Summary

`__proto__`, `constructor` and `prototype` are ordinary words to an author and
dangerous keys in some programming languages. The text refuses them for signing
only. The reference refuses them for every reader as a section or variant, and
drops them without a message as a frontmatter key.

## The text today

- Protocol §V.13.2 (signing): "Unsafe section/variant/annotation keys …
  MUST refuse. These names also refuse as frontmatter mapping keys."
- Protocol §II.6a.6: the parse projection states "every frontmatter key,
  verbatim".
- `RESERVED_SELECTION_KEY` is registered for `parse`, with no rule that says
  when a base reader emits it.

## What each host does

| Input | Reference | Python |
|---|---|---|
| `uw:section=constructor` | `RESERVED_SELECTION_KEY` | accepted |
| `variant=__proto__` | `RESERVED_SELECTION_KEY` | accepted |
| Frontmatter `constructor: 1` | accepted, key dropped | accepted, key kept |
| Frontmatter key `null:` (not a string in YAML) | accepted as text | `UNSUPPORTED_YAML_FEATURE` |
| A member of a block with such a name | accepted | accepted |

### Example documents

1. A valid record with a further block `uw:section=constructor`.
2. A valid record with the frontmatter line `constructor: 1`.

## Options

| | A — refuse everywhere outside a block body (recommended) | B — accept everywhere | C — refuse as selection keys only |
|---|---|---|---|
| Rule | The three names are refused with `RESERVED_SELECTION_KEY` as section, variant, annotation key and frontmatter key at any depth, by every reader | They are plain text; each implementation protects itself | As the reference for sections and variants; kept verbatim in frontmatter |
| Gain | A record that can be read can also be signed; nothing is dropped | No reserved words in the Format | No refusal for an unselected key |
| Cost | Three words are lost to authors | A record that verifies cannot be signed | Two rules for one risk |

## Recommendation

Option A. Dropping a stated key without a message, as today, is not among the
options: it contradicts §II.6a.6.

## Conformance impact

One case for each row of the table. The reference test that pins the dropped
frontmatter key changes with the accepted rule.

## Unresolved questions

- **[M]** Option A, B or C.
- **[M]** Whether a bare frontmatter key that YAML reads as null, a boolean or
  a number is refused or read as text. Recommended: refused, since the restricted
  form has string keys only.
